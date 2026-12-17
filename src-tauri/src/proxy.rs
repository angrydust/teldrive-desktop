use crate::config::{normalize_api_base, ConfigManager};
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::any,
    Router,
};
use bytes::Bytes;
use futures_util::{StreamExt, TryStreamExt};
use serde::Deserialize;
use std::collections::{HashMap, VecDeque};
use std::sync::Arc;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, RwLock, Semaphore};

#[derive(Clone)]
struct FileMeta {
    total_size: u64,
    content_type: String,
    accept_ranges: bool,
}

#[derive(Clone)]
pub struct ProxyState {
    pub client: reqwest::Client,
    pub config: Arc<ConfigManager>,
    pub token: String,
    meta_cache: Arc<RwLock<HashMap<String, FileMeta>>>,
}

#[derive(Deserialize)]
pub struct StreamQuery {
    pub token: Option<String>,
    pub w: Option<u32>,
    pub h: Option<u32>,
    pub q: Option<u32>,
    pub download: Option<String>,
}

pub struct LocalProxyInfo {
    pub port: u16,
    pub token: String,
}

impl LocalProxyInfo {
    pub fn stream_url(&self, file_id: &str, file_name: &str) -> String {
        let encoded_name = urlencoding::encode(file_name);
        format!(
            "http://127.0.0.1:{}/stream/{}/{}?token={}",
            self.port,
            urlencoding::encode(file_id),
            encoded_name,
            self.token
        )
    }

    pub fn thumb_url(&self, file_id: &str, file_name: &str, w: u32) -> String {
        let encoded_name = urlencoding::encode(file_name);
        format!(
            "http://127.0.0.1:{}/stream/{}/{}?token={}&w={}",
            self.port,
            urlencoding::encode(file_id),
            encoded_name,
            self.token,
            w
        )
    }
}

pub async fn start_local_proxy(
    client: reqwest::Client,
    config: Arc<ConfigManager>,
) -> Result<LocalProxyInfo, String> {
    let token = uuid::Uuid::new_v4().to_string();
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind local stream proxy: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read proxy addr: {e}"))?
        .port();

    let state = ProxyState {
        client,
        config,
        token: token.clone(),
        meta_cache: Arc::new(RwLock::new(HashMap::new())),
    };

    let app = Router::new()
        .route("/stream/{file_id}/{file_name}", any(handle_stream))
        .route("/me/photo", any(handle_profile_photo))
        .with_state(state);

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            eprintln!("Local stream proxy error: {e}");
        }
    });

    Ok(LocalProxyInfo { port, token })
}

async fn handle_profile_photo(
    State(state): State<ProxyState>,
    Query(query): Query<StreamQuery>,
) -> Response {
    if query.token.as_deref() != Some(&state.token) {
        return (StatusCode::UNAUTHORIZED, "Unauthorized").into_response();
    }
    let cfg = state.config.get().await;
    if cfg.server_url.is_empty() {
        return (StatusCode::BAD_REQUEST, "Server not configured").into_response();
    }
    let url = format!("{}/v1/me/photo", normalize_api_base(&cfg.server_url));
    let mut req = state.client.get(&url);
    if let Some((k, v)) = cfg.auth_header() {
        req = req.header(k, v);
    }
    match req.send().await {
        Ok(resp) => forward_reqwest_response(resp),
        Err(e) => (StatusCode::BAD_GATEWAY, format!("Upstream error: {e}")).into_response(),
    }
}

fn parse_range_header(range_val: &str, total_size: u64) -> Option<(u64, u64)> {
    let s = range_val.trim().strip_prefix("bytes=")?;
    let first = s.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;

    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        if suffix == 0 || total_size == 0 {
            return None;
        }
        let start = total_size.saturating_sub(suffix);
        return Some((start, total_size - 1));
    }

    let start: u64 = start_str.parse().ok()?;
    if start >= total_size {
        return None;
    }
    let end = if end_str.is_empty() {
        total_size - 1
    } else {
        end_str.parse::<u64>().ok()?.min(total_size - 1)
    };
    if start > end {
        return None;
    }
    Some((start, end))
}

async fn fetch_file_meta(
    state: &ProxyState,
    file_id: &str,
    upstream_url: &str,
    auth: Option<(&'static str, String)>,
) -> Option<FileMeta> {
    if let Some(cached) = state.meta_cache.read().await.get(file_id).cloned() {
        return Some(cached);
    }

    let mut req = state.client.head(upstream_url);
    if let Some((k, v)) = auth {
        req = req.header(k, v);
    }
    let resp = req.send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let total_size = resp
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())?;

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_string();

    let accept_ranges = resp
        .headers()
        .get(reqwest::header::ACCEPT_RANGES)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.eq_ignore_ascii_case("bytes"))
        .unwrap_or(false);

    let meta = FileMeta {
        total_size,
        content_type,
        accept_ranges,
    };

    let mut cache = state.meta_cache.write().await;
    if cache.len() > 256 {
        cache.clear();
    }
    cache.insert(file_id.to_string(), meta.clone());
    Some(meta)
}

async fn handle_stream(
    State(state): State<ProxyState>,
    method: Method,
    Path((file_id, file_name)): Path<(String, String)>,
    Query(query): Query<StreamQuery>,
    req_headers: HeaderMap,
) -> Response {
    if query.token.as_deref() != Some(&state.token) {
        return (StatusCode::UNAUTHORIZED, "Invalid proxy token").into_response();
    }

    if method != Method::GET && method != Method::HEAD {
        return (StatusCode::METHOD_NOT_ALLOWED, "Method not allowed").into_response();
    }

    let cfg = state.config.get().await;
    if cfg.server_url.is_empty() {
        return (StatusCode::BAD_REQUEST, "Server not configured").into_response();
    }
    let auth = cfg.auth_header();

    let mut upstream_url = format!(
        "{}/v1/files/{}/content/{}",
        normalize_api_base(&cfg.server_url),
        urlencoding::encode(&file_id),
        urlencoding::encode(&file_name)
    );

    let is_resized = query.w.is_some() || query.h.is_some() || query.q.is_some();
    let mut qs = Vec::new();
    if let Some(w) = query.w {
        qs.push(format!("w={w}"));
    }
    if let Some(h) = query.h {
        qs.push(format!("h={h}"));
    }
    if let Some(q) = query.q {
        qs.push(format!("q={q}"));
    }
    if let Some(dl) = query.download {
        qs.push(format!("download={}", urlencoding::encode(&dl)));
    }
    if !qs.is_empty() {
        upstream_url.push('?');
        upstream_url.push_str(&qs.join("&"));
    }

    // Multi-threaded prefetching with zero-latency streaming first chunk & instant cancel on seek
    let threads = cfg.download_threads.clamp(1, 16);
    if method == Method::GET && !is_resized && threads > 1 {
        if let Some(meta) = fetch_file_meta(&state, &file_id, &upstream_url, auth.clone()).await {
            const MIN_MULTI_LEN: u64 = 4 * 1024 * 1024; // Only parallelize ranges > 4 MiB (skip small seek probes)
            if meta.accept_ranges && meta.total_size > MIN_MULTI_LEN {
                let range_hdr = req_headers
                    .get(header::RANGE)
                    .and_then(|v| v.to_str().ok());

                let (start, end, is_partial) = match range_hdr {
                    Some(r) => match parse_range_header(r, meta.total_size) {
                        Some((s, e)) => (s, e, true),
                        None => {
                            return (
                                StatusCode::RANGE_NOT_SATISFIABLE,
                                [(header::CONTENT_RANGE, format!("bytes */{}", meta.total_size))],
                            )
                                .into_response();
                        }
                    },
                    None => (0, meta.total_size - 1, false),
                };

                let req_len = end - start + 1;
                if req_len > MIN_MULTI_LEN {
                    return build_multithreaded_stream_response(
                        state.client.clone(),
                        upstream_url,
                        auth,
                        meta,
                        start,
                        end,
                        is_partial,
                        threads,
                    );
                }
            }
        }
    }

    // Fast single-stream passthrough (HEAD, thumbnails, small seek probes, or 1 thread)
    let req_method = if method == Method::HEAD {
        reqwest::Method::HEAD
    } else {
        reqwest::Method::GET
    };

    let mut upstream_req = state.client.request(req_method, &upstream_url);
    if let Some((k, v)) = auth {
        upstream_req = upstream_req.header(k, v);
    }

    for hdr_name in [header::RANGE, header::IF_NONE_MATCH, header::IF_RANGE] {
        if let Some(val) = req_headers.get(&hdr_name) {
            if let Ok(s) = val.to_str() {
                upstream_req = upstream_req.header(hdr_name.as_str(), s);
            }
        }
    }

    match upstream_req.send().await {
        Ok(resp) => forward_reqwest_response(resp),
        Err(e) => (StatusCode::BAD_GATEWAY, format!("Upstream error: {e}")).into_response(),
    }
}

#[allow(clippy::too_many_arguments)]
fn build_multithreaded_stream_response(
    client: reqwest::Client,
    upstream_url: String,
    auth: Option<(&'static str, String)>,
    meta: FileMeta,
    start: u64,
    end: u64,
    is_partial: bool,
    threads: usize,
) -> Response {
    const FIRST_CHUNK_SIZE: u64 = 512 * 1024; // 512 KiB streamed immediately for instant seek TTFB
    const PREFETCH_CHUNK_SIZE: u64 = 1024 * 1024; // 1 MiB per concurrent prefetch chunk

    let content_length = end - start + 1;
    let status = if is_partial {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    // Tight channel keeps memory low and propagates backpressure immediately on seek
    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(threads.max(2) + 2);

    tokio::spawn(async move {
        // Phase 1: Stream the first 512 KiB directly packet-by-packet so the player gets keyframes instantly
        let first_end = (start + FIRST_CHUNK_SIZE - 1).min(end);
        let first_range = format!("bytes={start}-{first_end}");
        let mut first_req = client.get(&upstream_url).header("Range", &first_range);
        if let Some((k, v)) = &auth {
            first_req = first_req.header(*k, v);
        }

        let first_resp = tokio::select! {
            _ = tx.closed() => return,
            r = first_req.send() => r,
        };

        match first_resp {
            Ok(resp) if resp.status().is_success() => {
                let mut stream = resp.bytes_stream();
                loop {
                    let next_item = tokio::select! {
                        _ = tx.closed() => return,
                        item = stream.next() => item,
                    };
                    match next_item {
                        Some(Ok(b)) => {
                            if tx.send(Ok(b)).await.is_err() {
                                return;
                            }
                        }
                        Some(Err(e)) => {
                            let _ = tx
                                .send(Err(std::io::Error::new(
                                    std::io::ErrorKind::Other,
                                    format!("Initial stream error: {e}"),
                                )))
                                .await;
                            return;
                        }
                        None => break,
                    }
                }
            }
            Ok(resp) => {
                let _ = tx
                    .send(Err(std::io::Error::new(
                        std::io::ErrorKind::Other,
                        format!("Upstream HTTP {}", resp.status()),
                    )))
                    .await;
                return;
            }
            Err(e) => {
                let _ = tx
                    .send(Err(std::io::Error::new(
                        std::io::ErrorKind::Other,
                        format!("Upstream network error: {e}"),
                    )))
                    .await;
                return;
            }
        }

        if first_end >= end || tx.is_closed() {
            return;
        }

        // Phase 2: Multi-threaded sliding-window prefetching for sustained high-speed playback
        let sem = Arc::new(Semaphore::new(threads));
        let mut chunk_handles: VecDeque<
            tokio::task::JoinHandle<Result<Bytes, std::io::Error>>,
        > = VecDeque::new();

        let mut next_offset = first_end + 1;
        let max_inflight = threads;

        'outer: loop {
            while next_offset <= end && chunk_handles.len() < max_inflight {
                if tx.is_closed() {
                    break 'outer;
                }
                let c_start = next_offset;
                let c_end = (c_start + PREFETCH_CHUNK_SIZE - 1).min(end);
                next_offset = c_end + 1;

                let permit = tokio::select! {
                    _ = tx.closed() => break 'outer,
                    p = sem.clone().acquire_owned() => match p {
                        Ok(p) => p,
                        Err(_) => break 'outer,
                    }
                };

                let client = client.clone();
                let url = upstream_url.clone();
                let auth = auth.clone();

                let handle = tokio::spawn(async move {
                    let _permit = permit;
                    let range_hdr = format!("bytes={c_start}-{c_end}");
                    let mut attempts = 0usize;
                    loop {
                        let mut req = client.get(&url).header("Range", &range_hdr);
                        if let Some((k, v)) = &auth {
                            req = req.header(*k, v);
                        }
                        match req.send().await {
                            Ok(resp) if resp.status().is_success() => match resp.bytes().await {
                                Ok(b) => return Ok(b),
                                Err(_) if attempts < 2 => attempts += 1,
                                Err(e) => {
                                    return Err(std::io::Error::new(
                                        std::io::ErrorKind::Other,
                                        format!("Stream chunk read error: {e}"),
                                    ));
                                }
                            },
                            Ok(_) if attempts < 2 => attempts += 1,
                            Ok(resp) => {
                                return Err(std::io::Error::new(
                                    std::io::ErrorKind::Other,
                                    format!("Upstream HTTP {}", resp.status()),
                                ));
                            }
                            Err(_) if attempts < 2 => attempts += 1,
                            Err(e) => {
                                return Err(std::io::Error::new(
                                    std::io::ErrorKind::Other,
                                    format!("Upstream network error: {e}"),
                                ));
                            }
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    }
                });

                chunk_handles.push_back(handle);
            }

            let Some(mut front) = chunk_handles.pop_front() else {
                break;
            };

            // Instantly abort all inflight upstream fetches the millisecond the player seeks/disconnects
            let awaited = tokio::select! {
                _ = tx.closed() => {
                    front.abort();
                    break 'outer;
                }
                res = &mut front => res,
            };

            match awaited {
                Ok(Ok(bytes)) => {
                    if tx.send(Ok(bytes)).await.is_err() {
                        break 'outer;
                    }
                }
                Ok(Err(e)) => {
                    let _ = tx.send(Err(e)).await;
                    break 'outer;
                }
                Err(e) => {
                    let _ = tx
                        .send(Err(std::io::Error::new(
                            std::io::ErrorKind::Other,
                            format!("Chunk task aborted: {e}"),
                        )))
                        .await;
                    break 'outer;
                }
            }
        }

        // Cleanly abort every remaining prefetch task immediately
        for h in chunk_handles {
            h.abort();
        }
    });

    let stream = futures_util::stream::unfold(rx, |mut rx| async {
        rx.recv().await.map(|item| (item, rx))
    });

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, meta.content_type)
        .header(header::CONTENT_LENGTH, content_length.to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");

    if is_partial {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{}", meta.total_size),
        );
    }

    builder
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Stream build error").into_response())
}

fn forward_reqwest_response(resp: reqwest::Response) -> Response {
    let status = StatusCode::from_u16(resp.status().as_u16()).unwrap_or(StatusCode::OK);
    let mut builder = Response::builder().status(status);

    let passthrough_headers = [
        header::CONTENT_TYPE,
        header::CONTENT_LENGTH,
        header::CONTENT_RANGE,
        header::ACCEPT_RANGES,
        header::CONTENT_DISPOSITION,
        header::ETAG,
        header::LAST_MODIFIED,
        header::CACHE_CONTROL,
    ];

    for h in passthrough_headers {
        if let Some(v) = resp.headers().get(&h) {
            builder = builder.header(h, v);
        }
    }

    builder = builder.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");

    let stream = resp
        .bytes_stream()
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e));
    let body = Body::from_stream(stream);

    builder
        .body(body)
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Body error").into_response())
}
