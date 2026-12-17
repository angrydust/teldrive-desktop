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
use std::io::Write;
use std::sync::Arc;
use std::time::Instant;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, RwLock};
use tokio::task::JoinHandle;

fn log_proxy(msg: &str) {
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open("/tmp/teldrive-proxy.log")
    {
        let ts = chrono::Local::now().format("%H:%M:%S%.3f");
        let _ = writeln!(f, "[{ts}] {msg}");
    }
}

const CHUNK_SIZE: u64 = 8 * 1024 * 1024; // 8 MiB aligned chunk per long-lived TCP stream
const MAX_CACHED_CHUNKS: usize = 12; // Up to 96 MiB in-memory chunk cache for instant seek/replay
const PREFETCH_UNLOCK_BYTES: u64 = 1024 * 1024; // Unlock multi-thread prefetch only after 1 MiB real playback (avoids probe storms)

#[derive(Default)]
struct ChunkCache {
    map: HashMap<(String, u64), Bytes>,
    order: VecDeque<(String, u64)>,
}

impl ChunkCache {
    fn get(&self, file_id: &str, chunk_idx: u64) -> Option<Bytes> {
        self.map.get(&(file_id.to_string(), chunk_idx)).cloned()
    }

    fn insert(&mut self, file_id: String, chunk_idx: u64, data: Bytes) {
        let key = (file_id, chunk_idx);
        if self.map.contains_key(&key) {
            return;
        }
        while self.order.len() >= MAX_CACHED_CHUNKS {
            if let Some(old) = self.order.pop_front() {
                self.map.remove(&old);
            }
        }
        self.order.push_back(key.clone());
        self.map.insert(key, data);
    }
}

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
    chunk_cache: Arc<RwLock<ChunkCache>>,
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
        chunk_cache: Arc::new(RwLock::new(ChunkCache::default())),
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

    // Large-chunk (8 MiB) aligned streaming multi-thread accelerator with 96 MiB in-memory cache:
    // - Serves hits from ChunkCache at 0ms latency (instant seek/header re-read)
    // - Streams chunk 0 packet-by-packet immediately (zero TTFB)
    // - Only unlocks multi-thread prefetch after 1 MiB is consumed so IINA/FFmpeg seek probes never flood upstream
    // - Instantly aborts all background tasks the moment the player disconnects/seeks
    let threads = cfg.download_threads.clamp(1, 6);
    if method == Method::GET && !is_resized && threads > 1 {
        if let Some(meta) = fetch_file_meta(&state, &file_id, &upstream_url, auth.clone()).await {
            if meta.accept_ranges && meta.total_size > CHUNK_SIZE {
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
                if req_len > CHUNK_SIZE {
                    return build_streaming_multithread_response(
                        state.client.clone(),
                        state.chunk_cache.clone(),
                        file_id,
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

    // Single-stream passthrough for HEAD, thumbnails, short seek probes, or 1 thread
    if !is_resized {
        let range_str = req_headers
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("none");
        log_proxy(&format!(
            "PASSTHROUGH {} fid={} range={}",
            method,
            &file_id[..file_id.len().min(8)],
            range_str
        ));
    }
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

struct StreamingChunkWorker {
    rx: mpsc::Receiver<Result<Bytes, std::io::Error>>,
    handle: JoinHandle<()>,
}

fn spawn_streaming_chunk_worker(
    client: reqwest::Client,
    chunk_cache: Arc<RwLock<ChunkCache>>,
    file_id: String,
    url: String,
    auth: Option<(&'static str, String)>,
    start: u64,
    end: u64,
    total_size: u64,
) -> StreamingChunkWorker {
    // Enough channel slots to buffer an entire 8 MiB chunk even with 4 KiB TLS records
    let (tx, rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(2048);

    let handle = tokio::spawn(async move {
        let chunk_idx = start / CHUNK_SIZE;
        let aligned_start = chunk_idx * CHUNK_SIZE;
        let aligned_end = ((chunk_idx + 1) * CHUNK_SIZE - 1).min(total_size - 1);
        let is_full_aligned = start == aligned_start && end == aligned_end;

        // 1. Fast path: check 8 MiB aligned chunk cache (0ms latency on seeks/header re-reads)
        if end <= aligned_end {
            if let Some(cached) = chunk_cache.read().await.get(&file_id, chunk_idx) {
                let rel_start = (start - aligned_start) as usize;
                let rel_end = (end - aligned_start + 1) as usize;
                if rel_end <= cached.len() && rel_start < rel_end {
                    let slice = cached.slice(rel_start..rel_end);
                    // Emit in 256 KiB slices so backpressure and cancellation stay responsive
                    let mut pos = 0usize;
                    while pos < slice.len() {
                        let next_pos = (pos + 256 * 1024).min(slice.len());
                        if tx.send(Ok(slice.slice(pos..next_pos))).await.is_err() {
                            return;
                        }
                        pos = next_pos;
                    }
                    return;
                }
            }
        }

        // 2. Network streaming path (also populates cache when reading a full aligned chunk)
        let mut cache_buf: Option<Vec<u8>> = if is_full_aligned {
            Some(Vec::with_capacity((end - start + 1) as usize))
        } else {
            None
        };

        let mut cur = start;
        let mut attempts = 0usize;

        while cur <= end {
            if tx.is_closed() {
                return;
            }
            let range_hdr = format!("bytes={cur}-{end}");
            let mut req = client.get(&url).header("Range", &range_hdr);
            if let Some((k, v)) = &auth {
                req = req.header(*k, v);
            }

            let resp = tokio::select! {
                _ = tx.closed() => return,
                r = req.send() => r,
            };

            let resp = match resp {
                Ok(r) if r.status().is_success() => r,
                Ok(r) => {
                    if attempts >= 2 {
                        let _ = tx
                            .send(Err(std::io::Error::new(
                                std::io::ErrorKind::Other,
                                format!("Upstream HTTP {}", r.status()),
                            )))
                            .await;
                        return;
                    }
                    attempts += 1;
                    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    continue;
                }
                Err(e) => {
                    if attempts >= 2 {
                        let _ = tx
                            .send(Err(std::io::Error::new(
                                std::io::ErrorKind::Other,
                                format!("Upstream network error: {e}"),
                            )))
                            .await;
                        return;
                    }
                    attempts += 1;
                    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    continue;
                }
            };

            let mut stream = resp.bytes_stream();
            let mut stream_failed = false;

            loop {
                let next_item = tokio::select! {
                    _ = tx.closed() => return,
                    item = stream.next() => item,
                };
                match next_item {
                    Some(Ok(b)) => {
                        let remaining = (end - cur + 1) as usize;
                        let slice = if b.len() > remaining {
                            b.slice(0..remaining)
                        } else {
                            b
                        };
                        if let Some(buf) = cache_buf.as_mut() {
                            buf.extend_from_slice(&slice);
                        }
                        cur += slice.len() as u64;
                        if tx.send(Ok(slice)).await.is_err() {
                            return;
                        }
                        if cur > end {
                            if let Some(buf) = cache_buf.take() {
                                if buf.len() as u64 == (end - start + 1) {
                                    chunk_cache.write().await.insert(
                                        file_id,
                                        chunk_idx,
                                        Bytes::from(buf),
                                    );
                                }
                            }
                            return;
                        }
                    }
                    Some(Err(e)) => {
                        if attempts >= 2 {
                            let _ = tx
                                .send(Err(std::io::Error::new(
                                    std::io::ErrorKind::Other,
                                    format!("Stream read error: {e}"),
                                )))
                                .await;
                            return;
                        }
                        attempts += 1;
                        stream_failed = true;
                        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                        break;
                    }
                    None => break,
                }
            }

            if !stream_failed && cur <= end {
                if attempts >= 2 {
                    return;
                }
                attempts += 1;
            }
        }
    });

    StreamingChunkWorker { rx, handle }
}

#[allow(clippy::too_many_arguments)]
fn build_streaming_multithread_response(
    client: reqwest::Client,
    chunk_cache: Arc<RwLock<ChunkCache>>,
    file_id: String,
    upstream_url: String,
    auth: Option<(&'static str, String)>,
    meta: FileMeta,
    start: u64,
    end: u64,
    is_partial: bool,
    threads: usize,
) -> Response {
    let content_length = end - start + 1;
    let status = if is_partial {
        StatusCode::PARTIAL_CONTENT
    } else {
        StatusCode::OK
    };

    let (out_tx, out_rx) = mpsc::channel::<Result<Bytes, std::io::Error>>(128);

    tokio::spawn(async move {
        let req_t0 = Instant::now();
        let mut first_byte_logged = false;
        let mut prefetch_logged = false;
        let mut workers: VecDeque<StreamingChunkWorker> = VecDeque::new();
        let mut next_offset = start;
        let total_size = meta.total_size;
        let log_fid = file_id.clone();

        log_proxy(&format!(
            "STREAM START fid={} range={}..{} ({:.1}MiB) threads={}",
            &log_fid[..log_fid.len().min(8)],
            start,
            end,
            content_length as f64 / 1048576.0,
            threads
        ));

        // Align first chunk boundary to CHUNK_SIZE so every subsequent chunk is 8 MiB aligned and cacheable
        let first_chunk_end = (((next_offset / CHUNK_SIZE) + 1) * CHUNK_SIZE - 1).min(end);
        workers.push_back(spawn_streaming_chunk_worker(
            client.clone(),
            chunk_cache.clone(),
            file_id.clone(),
            upstream_url.clone(),
            auth.clone(),
            next_offset,
            first_chunk_end,
            total_size,
        ));
        next_offset = first_chunk_end + 1;

        let mut bytes_sent: u64 = 0;

        'outer: while let Some(mut active) = workers.pop_front() {
            loop {
                // Only unlock multi-thread prefetch once the player has consumed >= 1 MiB of real playback data
                // (prevents short IINA/FFmpeg header & seek probes from firing wasted concurrent requests)
                if bytes_sent >= PREFETCH_UNLOCK_BYTES {
                    if !prefetch_logged {
                        prefetch_logged = true;
                        log_proxy(&format!(
                            "PREFETCH UNLOCK fid={} offset={} (+{:.2}s)",
                            &log_fid[..log_fid.len().min(8)],
                            start,
                            req_t0.elapsed().as_secs_f64()
                        ));
                    }
                    while next_offset <= end && (workers.len() + 1) < threads {
                        if out_tx.is_closed() {
                            active.handle.abort();
                            break 'outer;
                        }
                        let c_start = next_offset;
                        let c_end = (((c_start / CHUNK_SIZE) + 1) * CHUNK_SIZE - 1).min(end);
                        next_offset = c_end + 1;
                        workers.push_back(spawn_streaming_chunk_worker(
                            client.clone(),
                            chunk_cache.clone(),
                            file_id.clone(),
                            upstream_url.clone(),
                            auth.clone(),
                            c_start,
                            c_end,
                            total_size,
                        ));
                    }
                }

                let item = tokio::select! {
                    _ = out_tx.closed() => {
                        active.handle.abort();
                        break 'outer;
                    }
                    it = active.rx.recv() => it,
                };

                match item {
                    Some(Ok(bytes)) => {
                        if !first_byte_logged {
                            first_byte_logged = true;
                            log_proxy(&format!(
                                "FIRST BYTE fid={} offset={} ttfb={:.2}s",
                                &log_fid[..log_fid.len().min(8)],
                                start,
                                req_t0.elapsed().as_secs_f64()
                            ));
                        }
                        bytes_sent += bytes.len() as u64;
                        if out_tx.send(Ok(bytes)).await.is_err() {
                            active.handle.abort();
                            break 'outer;
                        }
                    }
                    Some(Err(e)) => {
                        log_proxy(&format!(
                            "STREAM ERR fid={} offset={} err={}",
                            &log_fid[..log_fid.len().min(8)],
                            start,
                            e
                        ));
                        let _ = out_tx.send(Err(e)).await;
                        active.handle.abort();
                        break 'outer;
                    }
                    None => {
                        // If chunk 0 was smaller than 1 MiB (e.g. seek landed near an 8 MiB boundary),
                        // ensure the next chunk is queued even before PREFETCH_UNLOCK_BYTES is reached.
                        if workers.is_empty() && next_offset <= end {
                            let c_start = next_offset;
                            let c_end = (((c_start / CHUNK_SIZE) + 1) * CHUNK_SIZE - 1).min(end);
                            next_offset = c_end + 1;
                            workers.push_back(spawn_streaming_chunk_worker(
                                client.clone(),
                                chunk_cache.clone(),
                                file_id.clone(),
                                upstream_url.clone(),
                                auth.clone(),
                                c_start,
                                c_end,
                                total_size,
                            ));
                        }
                        break;
                    }
                }
            }
        }

        // Abort all remaining prefetched workers instantly on seek/disconnect
        for w in workers {
            w.handle.abort();
        }
        let elapsed = req_t0.elapsed().as_secs_f64().max(0.001);
        log_proxy(&format!(
            "STREAM END fid={} offset={} sent={:.2}MiB dur={:.2}s avg={:.2}MiB/s",
            &log_fid[..log_fid.len().min(8)],
            start,
            bytes_sent as f64 / 1048576.0,
            elapsed,
            (bytes_sent as f64 / 1048576.0) / elapsed
        ));
    });

    let stream = futures_util::stream::unfold(out_rx, |mut rx| async {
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
