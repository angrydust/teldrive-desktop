use crate::config::{normalize_api_base, AppConfig, ConfigManager};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::OnceLock;
use tokio::sync::Mutex;

static REFRESH_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiRequestInput {
    pub method: String,
    pub path: String,
    pub query: Option<HashMap<String, String>>,
    pub headers: Option<HashMap<String, String>>,
    pub body: Option<serde_json::Value>,
    pub override_server_url: Option<String>,
    pub override_api_key: Option<String>,
    pub override_access_token: Option<String>,
    #[serde(default)]
    pub skip_auth: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiResponseOutput {
    pub status: u16,
    pub ok: bool,
    pub headers: HashMap<String, String>,
    pub body_text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RefreshResp {
    access_token: String,
    refresh_token: String,
}

pub async fn execute_api_request(
    client: &reqwest::Client,
    config_mgr: &ConfigManager,
    input: ApiRequestInput,
) -> Result<ApiResponseOutput, String> {
    let cfg = config_mgr.get().await;
    let res = send_once(client, &cfg, &input).await?;

    // Auto-refresh Bearer token on 401 when using saved bearer session
    let can_refresh = res.status == 401
        && !input.skip_auth
        && input.override_api_key.is_none()
        && input.override_access_token.is_none()
        && !input.path.starts_with("/v1/auth/")
        && cfg.auth_mode == "bearer"
        && !cfg.refresh_token.is_empty();

    if can_refresh {
        if refresh_tokens_if_needed(client, config_mgr, Some(&cfg.access_token)).await {
            let refreshed_cfg = config_mgr.get().await;
            return send_once(client, &refreshed_cfg, &input).await;
        }
    }

    Ok(res)
}

/// Serialized Bearer token refresh. If another concurrent request already rotated the
/// access token, returns `true` immediately without re-sending the old refresh token.
pub(crate) async fn refresh_tokens_if_needed(
    client: &reqwest::Client,
    config_mgr: &ConfigManager,
    failed_access_token: Option<&str>,
) -> bool {
    let lock = REFRESH_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().await;

    let cfg = config_mgr.get().await;
    if cfg.auth_mode != "bearer" || cfg.refresh_token.is_empty() || cfg.server_url.is_empty() {
        return false;
    }
    if let Some(old_tok) = failed_access_token {
        if !cfg.access_token.is_empty() && cfg.access_token != old_tok {
            return true;
        }
    }

    let base = normalize_api_base(&cfg.server_url);
    let url = format!("{base}/v1/auth/refresh");
    let resp = client
        .post(&url)
        .json(&serde_json::json!({ "refreshToken": cfg.refresh_token }))
        .send()
        .await;
    if let Ok(r) = resp {
        if r.status().is_success() {
            if let Ok(pair) = r.json::<RefreshResp>().await {
                return config_mgr
                    .update_tokens(pair.access_token, pair.refresh_token)
                    .await
                    .is_ok();
            }
        }
    }
    false
}

async fn send_once(
    client: &reqwest::Client,
    cfg: &AppConfig,
    input: &ApiRequestInput,
) -> Result<ApiResponseOutput, String> {
    let server_url = input
        .override_server_url
        .as_deref()
        .unwrap_or(&cfg.server_url)
        .trim();

    if server_url.is_empty() {
        return Err("请先配置 TelDrive 服务器地址".to_string());
    }

    let base = normalize_api_base(server_url);
    let rel_path = if input.path.starts_with('/') {
        input.path.clone()
    } else {
        format!("/{}", input.path)
    };
    let full_url = if rel_path.starts_with("/health") {
        format!("{}{}", server_url.trim_end_matches('/'), rel_path)
    } else {
        format!("{base}{rel_path}")
    };

    let method = reqwest::Method::from_str(&input.method.to_uppercase())
        .map_err(|e| format!("Invalid HTTP method: {e}"))?;

    let mut req = client.request(method, &full_url);

    if let Some(q) = &input.query {
        let pairs: Vec<(String, String)> = q
            .iter()
            .filter(|(_, v)| !v.is_empty())
            .map(|(k, v)| (k.clone(), v.clone()))
            .collect();
        if !pairs.is_empty() {
            req = req.query(&pairs);
        }
    }

    let mut header_map = HeaderMap::new();
    if !input.skip_auth {
        if let Some(tok) = input.override_access_token.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Ok(val) = HeaderValue::from_str(&format!("Bearer {}", tok.trim())) {
                header_map.insert(HeaderName::from_static("authorization"), val);
            }
        } else if let Some(key) = input.override_api_key.as_deref().filter(|s| !s.trim().is_empty()) {
            if let Ok(val) = HeaderValue::from_str(key.trim()) {
                header_map.insert(HeaderName::from_static("x-api-key"), val);
            }
        } else if let Some((hname, hval)) = cfg.auth_header() {
            if let (Ok(name), Ok(val)) = (HeaderName::from_str(hname), HeaderValue::from_str(&hval)) {
                header_map.insert(name, val);
            }
        }
    }

    if let Some(hdrs) = &input.headers {
        for (k, v) in hdrs {
            if let (Ok(name), Ok(val)) = (HeaderName::from_str(k), HeaderValue::from_str(v)) {
                header_map.insert(name, val);
            }
        }
    }
    req = req.headers(header_map);

    if let Some(body) = &input.body {
        req = req.json(body);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("网络请求失败: {e}"))?;

    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let mut out_headers = HashMap::new();
    for (k, v) in resp.headers().iter() {
        if let Ok(s) = v.to_str() {
            out_headers.insert(k.to_string(), s.to_string());
        }
    }

    let body_text = resp
        .text()
        .await
        .map_err(|e| format!("读取响应内容失败: {e}"))?;

    Ok(ApiResponseOutput {
        status,
        ok,
        headers: out_headers,
        body_text,
    })
}
