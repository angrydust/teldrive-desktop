use crate::config::{normalize_api_base, ConfigManager};
use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::any,
    Router,
};
use futures_util::TryStreamExt;
use serde::Deserialize;
use std::sync::Arc;
use tokio::net::TcpListener;

#[derive(Clone)]
pub struct ProxyState {
    pub client: reqwest::Client,
    pub config: Arc<ConfigManager>,
    pub token: String,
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

    let mut upstream_url = format!(
        "{}/v1/files/{}/content/{}",
        normalize_api_base(&cfg.server_url),
        urlencoding::encode(&file_id),
        urlencoding::encode(&file_name)
    );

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

    let req_method = if method == Method::HEAD {
        reqwest::Method::HEAD
    } else {
        reqwest::Method::GET
    };

    // Zero-overhead 1:1 streaming passthrough:
    // Preserves TelDrive server's native multi-thread MTProto stream buffer & ensures instant seek cancellation.
    let mut upstream_req = state.client.request(req_method, &upstream_url);
    if let Some((k, v)) = cfg.auth_header() {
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
