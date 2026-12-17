use crate::config::{normalize_api_base, ConfigManager};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::sync::{Mutex, Semaphore};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadTaskState {
    pub id: String,
    pub file_path: String,
    pub file_name: String,
    pub parent_id: Option<String>,
    pub total_bytes: u64,
    pub uploaded_bytes: u64,
    pub total_parts: usize,
    pub completed_parts: usize,
    pub chunk_size: u64,
    pub concurrency: usize,
    pub speed_bps: u64,
    pub status: String, // queued | running | completed | failed | cancelled
    pub error: Option<String>,
    pub upload_id: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartUploadInput {
    pub file_path: String,
    pub parent_id: Option<String>,
    pub chunk_size: Option<u64>,
    pub concurrency: Option<usize>,
    pub encryption: Option<bool>,
    pub conflict_policy: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadSessionResp {
    id: String,
    part_size: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadPartItem {
    part_no: usize,
    state: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadPartsPage {
    items: Vec<UploadPartItem>,
    next_cursor: Option<String>,
}

pub struct UploadManager {
    tasks: Arc<Mutex<HashMap<String, UploadTaskState>>>,
    cancel_flags: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
}

impl UploadManager {
    pub fn new() -> Self {
        Self {
            tasks: Arc::new(Mutex::new(HashMap::new())),
            cancel_flags: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn list_tasks(&self) -> Vec<UploadTaskState> {
        let map = self.tasks.lock().await;
        let mut list: Vec<UploadTaskState> = map.values().cloned().collect();
        list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        list
    }

    pub async fn cancel_task(
        &self,
        task_id: &str,
        client: &reqwest::Client,
        config_mgr: &ConfigManager,
        app: &AppHandle,
    ) -> Result<(), String> {
        if let Some(flag) = self.cancel_flags.lock().await.get(task_id) {
            flag.store(true, Ordering::SeqCst);
        }
        let upload_id = {
            let mut map = self.tasks.lock().await;
            if let Some(t) = map.get_mut(task_id) {
                t.status = "cancelled".to_string();
                t.speed_bps = 0;
                let _ = app.emit("upload-progress", t.clone());
                t.upload_id.clone()
            } else {
                None
            }
        };

        if let Some(uid) = upload_id {
            let cfg = config_mgr.get().await;
            if !cfg.server_url.is_empty() {
                let url = format!(
                    "{}/v1/uploads/{}",
                    normalize_api_base(&cfg.server_url),
                    urlencoding::encode(&uid)
                );
                let mut req = client.delete(&url);
                if let Some((k, v)) = cfg.auth_header() {
                    req = req.header(k, v);
                }
                let _ = req.send().await;
            }
        }
        Ok(())
    }

    pub async fn clear_finished(&self) {
        let mut map = self.tasks.lock().await;
        map.retain(|_, t| t.status == "running" || t.status == "queued");
    }

    pub async fn start_upload(
        &self,
        input: StartUploadInput,
        client: reqwest::Client,
        config_mgr: Arc<ConfigManager>,
        app: AppHandle,
    ) -> Result<UploadTaskState, String> {
        let path = Path::new(&input.file_path);
        let meta = tokio::fs::metadata(path)
            .await
            .map_err(|e| format!("无法读取本地文件: {e}"))?;
        if !meta.is_file() {
            return Err("只能上传文件，不能直接上传目录".to_string());
        }

        let file_name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "unnamed".to_string());
        let total_bytes = meta.len();

        let cfg = config_mgr.get().await;
        if cfg.server_url.is_empty() {
            return Err("请先配置服务器地址".to_string());
        }

        let chunk_size = input.chunk_size.unwrap_or(cfg.upload_chunk_size).max(16 * 1024 * 1024);
        let concurrency = input.concurrency.unwrap_or(cfg.upload_concurrency).clamp(1, 16);
        let encryption = input.encryption.unwrap_or(cfg.upload_encryption);
        let conflict_policy = input
            .conflict_policy
            .unwrap_or_else(|| cfg.upload_conflict_policy.clone());
        let retries = cfg.upload_retries;

        let task_id = uuid::Uuid::new_v4().to_string();
        let cancel_flag = Arc::new(AtomicBool::new(false));

        let initial_state = UploadTaskState {
            id: task_id.clone(),
            file_path: input.file_path.clone(),
            file_name: file_name.clone(),
            parent_id: input.parent_id.clone(),
            total_bytes,
            uploaded_bytes: 0,
            total_parts: ((total_bytes.max(1) + chunk_size - 1) / chunk_size) as usize,
            completed_parts: 0,
            chunk_size,
            concurrency,
            speed_bps: 0,
            status: "running".to_string(),
            error: None,
            upload_id: None,
            created_at: chrono::Utc::now().timestamp_millis(),
        };

        self.tasks
            .lock()
            .await
            .insert(task_id.clone(), initial_state.clone());
        self.cancel_flags
            .lock()
            .await
            .insert(task_id.clone(), cancel_flag.clone());
        let _ = app.emit("upload-progress", initial_state.clone());

        let tasks_ref = self.tasks.clone();
        let cancel_ref = self.cancel_flags.clone();

        let server_url = cfg.server_url.clone();
        let config_mgr_clone = config_mgr.clone();

        tokio::spawn(async move {
            let result = run_upload_job(
                &task_id,
                &input.file_path,
                &file_name,
                input.parent_id.as_deref(),
                total_bytes,
                chunk_size,
                concurrency,
                encryption,
                &conflict_policy,
                retries,
                &server_url,
                config_mgr_clone,
                client,
                cancel_flag.clone(),
                tasks_ref.clone(),
                app.clone(),
            )
            .await;

            let mut map = tasks_ref.lock().await;
            if let Some(t) = map.get_mut(&task_id) {
                if cancel_flag.load(Ordering::SeqCst) {
                    t.status = "cancelled".to_string();
                    t.speed_bps = 0;
                } else {
                    match result {
                        Ok(()) => {
                            t.status = "completed".to_string();
                            t.uploaded_bytes = t.total_bytes;
                            t.completed_parts = t.total_parts;
                            t.speed_bps = 0;
                            t.error = None;
                        }
                        Err(e) => {
                            t.status = "failed".to_string();
                            t.speed_bps = 0;
                            t.error = Some(e);
                        }
                    }
                }
                let _ = app.emit("upload-progress", t.clone());
            }
            cancel_ref.lock().await.remove(&task_id);
        });

        Ok(initial_state)
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_upload_job(
    task_id: &str,
    file_path: &str,
    file_name: &str,
    parent_id: Option<&str>,
    total_bytes: u64,
    preferred_chunk_size: u64,
    concurrency: usize,
    encryption: bool,
    conflict_policy: &str,
    retries: usize,
    server_url: &str,
    config_mgr: Arc<ConfigManager>,
    client: reqwest::Client,
    cancel_flag: Arc<AtomicBool>,
    tasks: Arc<Mutex<HashMap<String, UploadTaskState>>>,
    app: AppHandle,
) -> Result<(), String> {
    let base = normalize_api_base(server_url);
    let mime = mime_guess::from_path(file_name)
        .first_or_octet_stream()
        .to_string();

    let mod_time = tokio::fs::metadata(file_path)
        .await
        .ok()
        .and_then(|m| m.modified().ok())
        .map(|st| chrono::DateTime::<chrono::Utc>::from(st).to_rfc3339())
        .unwrap_or_else(|| chrono::Utc::now().to_rfc3339());

    // 1. Create upload session (with automatic 401 token refresh)
    let mut create_body = serde_json::json!({
        "name": file_name,
        "size": total_bytes,
        "mimeType": mime,
        "modTime": mod_time,
        "encryption": encryption,
        "conflictPolicy": conflict_policy,
        "preferredPartSize": preferred_chunk_size,
    });
    if let Some(pid) = parent_id {
        if !pid.is_empty() {
            create_body["parentId"] = serde_json::Value::String(pid.to_string());
        }
    }

    let idem_key = uuid::Uuid::new_v4().to_string();
    let mut resp = {
        let cfg = config_mgr.get().await;
        let mut req = client
            .post(format!("{base}/v1/uploads"))
            .header("Idempotency-Key", &idem_key)
            .json(&create_body);
        if let Some((k, v)) = cfg.auth_header() {
            req = req.header(k, v);
        }
        req.send()
            .await
            .map_err(|e| format!("创建上传会话失败: {e}"))?
    };

    if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        let failed_tok = config_mgr.get().await.access_token;
        if crate::api::refresh_tokens_if_needed(&client, &config_mgr, Some(&failed_tok)).await {
            let cfg = config_mgr.get().await;
            let mut req = client
                .post(format!("{base}/v1/uploads"))
                .header("Idempotency-Key", &idem_key)
                .json(&create_body);
            if let Some((k, v)) = cfg.auth_header() {
                req = req.header(k, v);
            }
            resp = req
                .send()
                .await
                .map_err(|e| format!("创建上传会话失败: {e}"))?;
        }
    }

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("创建上传会话失败 ({status}): {text}"));
    }

    let session: UploadSessionResp = resp
        .json()
        .await
        .map_err(|e| format!("解析上传会话失败: {e}"))?;

    let part_size = session.part_size.max(1);
    let total_parts = if total_bytes == 0 {
        0usize
    } else {
        ((total_bytes + part_size - 1) / part_size) as usize
    };

    {
        let mut map = tasks.lock().await;
        if let Some(t) = map.get_mut(task_id) {
            t.upload_id = Some(session.id.clone());
            t.chunk_size = part_size;
            t.total_parts = total_parts;
            let _ = app.emit("upload-progress", t.clone());
        }
    }

    // 2. Query any already-stored parts (for resumable uploads)
    let mut stored_parts = std::collections::HashSet::new();
    let mut cursor: Option<String> = None;
    loop {
        let mut url = format!(
            "{base}/v1/uploads/{}/parts?limit=200",
            urlencoding::encode(&session.id)
        );
        if let Some(c) = &cursor {
            url.push_str(&format!("&cursor={}", urlencoding::encode(c)));
        }
        let mut req = client.get(&url);
        if let Some((k, v)) = config_mgr.get().await.auth_header() {
            req = req.header(k, v);
        }
        if let Ok(r) = req.send().await {
            if r.status().is_success() {
                if let Ok(page) = r.json::<UploadPartsPage>().await {
                    for p in page.items {
                        if p.state == "stored" {
                            stored_parts.insert(p.part_no);
                        }
                    }
                    cursor = page.next_cursor.filter(|s| !s.is_empty());
                    if cursor.is_none() {
                        break;
                    }
                    continue;
                }
            }
        }
        break;
    }

    // 3. Upload remaining parts concurrently
    let uploaded_counter = Arc::new(AtomicU64::new(0));
    let completed_parts_counter = Arc::new(AtomicU64::new(stored_parts.len() as u64));

    // Account for already stored bytes
    for &pno in &stored_parts {
        let start = (pno as u64 - 1) * part_size;
        let end = (start + part_size).min(total_bytes);
        if end > start {
            uploaded_counter.fetch_add(end - start, Ordering::Relaxed);
        }
    }

    // Spawn progress reporter
    let reporter_done = Arc::new(AtomicBool::new(false));
    let reporter_handle = {
        let reporter_done = reporter_done.clone();
        let uploaded_counter = uploaded_counter.clone();
        let completed_parts_counter = completed_parts_counter.clone();
        let tasks = tasks.clone();
        let app = app.clone();
        let task_id = task_id.to_string();
        tokio::spawn(async move {
            let mut last_bytes = uploaded_counter.load(Ordering::Relaxed);
            let mut last_time = Instant::now();
            while !reporter_done.load(Ordering::Relaxed) {
                tokio::time::sleep(Duration::from_millis(350)).await;
                let now_bytes = uploaded_counter.load(Ordering::Relaxed);
                let elapsed = last_time.elapsed().as_secs_f64().max(0.05);
                let delta = now_bytes.saturating_sub(last_bytes);
                let speed = (delta as f64 / elapsed) as u64;
                last_bytes = now_bytes;
                last_time = Instant::now();

                let mut map = tasks.lock().await;
                if let Some(t) = map.get_mut(&task_id) {
                    if t.status != "running" {
                        break;
                    }
                    t.uploaded_bytes = now_bytes.min(t.total_bytes);
                    t.completed_parts = completed_parts_counter.load(Ordering::Relaxed) as usize;
                    t.speed_bps = speed;
                    let _ = app.emit("upload-progress", t.clone());
                } else {
                    break;
                }
            }
        })
    };

    let sem = Arc::new(Semaphore::new(concurrency));
    let mut handles = Vec::new();

    for part_no in 1..=total_parts {
        if stored_parts.contains(&part_no) {
            continue;
        }
        let permit = sem
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| "Semaphore closed".to_string())?;

        let client = client.clone();
        let base = base.clone();
        let session_id = session.id.clone();
        let config_mgr = config_mgr.clone();
        let file_path = file_path.to_string();
        let cancel_flag = cancel_flag.clone();
        let uploaded_counter = uploaded_counter.clone();
        let completed_parts_counter = completed_parts_counter.clone();

        let handle = tokio::spawn(async move {
            let _permit = permit;
            if cancel_flag.load(Ordering::SeqCst) {
                return Err("上传已取消".to_string());
            }

            let offset = (part_no as u64 - 1) * part_size;
            let len = part_size.min(total_bytes - offset) as usize;

            let mut file = File::open(&file_path)
                .await
                .map_err(|e| format!("打开文件失败: {e}"))?;
            file.seek(std::io::SeekFrom::Start(offset))
                .await
                .map_err(|e| format!("定位文件分片失败: {e}"))?;
            let mut buf = vec![0u8; len];
            file.read_exact(&mut buf)
                .await
                .map_err(|e| format!("读取文件分片失败: {e}"))?;
            let payload = bytes::Bytes::from(buf);

            let url = format!(
                "{base}/v1/uploads/{}/parts/{part_no}",
                urlencoding::encode(&session_id)
            );

            let mut attempt = 0;
            loop {
                if cancel_flag.load(Ordering::SeqCst) {
                    return Err("上传已取消".to_string());
                }
                let cfg_now = config_mgr.get().await;
                let mut req = client
                    .put(&url)
                    .header("Content-Type", "application/octet-stream")
                    .body(payload.clone());
                if let Some((k, v)) = cfg_now.auth_header() {
                    req = req.header(k, v);
                }
                match req.send().await {
                    Ok(r) if r.status().is_success() => {
                        uploaded_counter.fetch_add(len as u64, Ordering::Relaxed);
                        completed_parts_counter.fetch_add(1, Ordering::Relaxed);
                        return Ok(());
                    }
                    Ok(r) if r.status() == reqwest::StatusCode::UNAUTHORIZED => {
                        if crate::api::refresh_tokens_if_needed(
                            &client,
                            &config_mgr,
                            Some(&cfg_now.access_token),
                        )
                        .await
                        {
                            continue;
                        }
                        let txt = r.text().await.unwrap_or_default();
                        return Err(format!("分片 #{part_no} 认证失败 (401): {txt}"));
                    }
                    Ok(r) => {
                        let status = r.status();
                        let txt = r.text().await.unwrap_or_default();
                        if attempt >= retries {
                            return Err(format!("分片 #{part_no} 上传失败 ({status}): {txt}"));
                        }
                    }
                    Err(e) => {
                        if attempt >= retries {
                            return Err(format!("分片 #{part_no} 网络错误: {e}"));
                        }
                    }
                }
                attempt += 1;
                tokio::time::sleep(Duration::from_millis(800 * attempt as u64)).await;
            }
        });
        handles.push(handle);
    }

    let mut first_err: Option<String> = None;
    for h in handles {
        match h.await {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                if first_err.is_none() {
                    first_err = Some(e);
                }
            }
            Err(e) => {
                if first_err.is_none() {
                    first_err = Some(format!("上传协程异常: {e}"));
                }
            }
        }
    }

    reporter_done.store(true, Ordering::Relaxed);
    let _ = reporter_handle.await;

    if let Some(err) = first_err {
        return Err(err);
    }
    if cancel_flag.load(Ordering::SeqCst) {
        return Err("上传已取消".to_string());
    }

    // 4. Complete upload session (with automatic 401 token refresh)
    let complete_idem = uuid::Uuid::new_v4().to_string();
    let complete_url = format!(
        "{base}/v1/uploads/{}/complete",
        urlencoding::encode(&session.id)
    );
    let mut complete_resp = {
        let cfg = config_mgr.get().await;
        let mut req = client
            .post(&complete_url)
            .header("Idempotency-Key", &complete_idem);
        if let Some((k, v)) = cfg.auth_header() {
            req = req.header(k, v);
        }
        req.send()
            .await
            .map_err(|e| format!("完成上传请求失败: {e}"))?
    };

    if complete_resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        let failed_tok = config_mgr.get().await.access_token;
        if crate::api::refresh_tokens_if_needed(&client, &config_mgr, Some(&failed_tok)).await {
            let cfg = config_mgr.get().await;
            let mut req = client
                .post(&complete_url)
                .header("Idempotency-Key", &complete_idem);
            if let Some((k, v)) = cfg.auth_header() {
                req = req.header(k, v);
            }
            complete_resp = req
                .send()
                .await
                .map_err(|e| format!("完成上传请求失败: {e}"))?;
        }
    }

    if !complete_resp.status().is_success() {
        let status = complete_resp.status();
        let text = complete_resp.text().await.unwrap_or_default();
        return Err(format!("完成上传失败 ({status}): {text}"));
    }

    Ok(())
}
