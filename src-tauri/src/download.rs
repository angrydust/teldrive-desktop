use crate::config::{normalize_api_base, ConfigManager};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::fs::{File, OpenOptions};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTaskState {
    pub id: String,
    pub file_id: String,
    pub file_name: String,
    pub save_path: String,
    pub total_bytes: u64,
    pub downloaded_bytes: u64,
    pub threads: usize,
    pub speed_bps: u64,
    pub status: String, // running | completed | failed | cancelled
    pub error: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartDownloadInput {
    pub file_id: String,
    pub file_name: String,
    pub file_size: Option<u64>,
    pub save_dir: Option<String>,
    pub threads: Option<usize>,
}

pub struct DownloadManager {
    tasks: Arc<Mutex<HashMap<String, DownloadTaskState>>>,
    cancel_flags: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
}

impl DownloadManager {
    pub fn new() -> Self {
        Self {
            tasks: Arc::new(Mutex::new(HashMap::new())),
            cancel_flags: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn list_tasks(&self) -> Vec<DownloadTaskState> {
        let map = self.tasks.lock().await;
        let mut list: Vec<DownloadTaskState> = map.values().cloned().collect();
        list.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        list
    }

    pub async fn cancel_task(&self, task_id: &str, app: &AppHandle) -> Result<(), String> {
        if let Some(flag) = self.cancel_flags.lock().await.get(task_id) {
            flag.store(true, Ordering::SeqCst);
        }
        let mut map = self.tasks.lock().await;
        if let Some(t) = map.get_mut(task_id) {
            t.status = "cancelled".to_string();
            t.speed_bps = 0;
            let _ = app.emit("download-progress", t.clone());
        }
        Ok(())
    }

    pub async fn clear_finished(&self) {
        let mut map = self.tasks.lock().await;
        map.retain(|_, t| t.status == "running");
    }

    pub async fn start_download(
        &self,
        input: StartDownloadInput,
        client: reqwest::Client,
        config_mgr: Arc<ConfigManager>,
        app: AppHandle,
    ) -> Result<DownloadTaskState, String> {
        let cfg = config_mgr.get().await;
        if cfg.server_url.is_empty() {
            return Err("请先配置服务器地址".to_string());
        }

        let dir = input
            .save_dir
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| cfg.download_dir.clone());
        tokio::fs::create_dir_all(&dir)
            .await
            .map_err(|e| format!("无法创建下载目录: {e}"))?;

        let threads = input.threads.unwrap_or(cfg.download_threads).clamp(1, 16);
        let save_path = unique_dest_path(Path::new(&dir), &input.file_name);
        let save_path_str = save_path.to_string_lossy().to_string();

        let task_id = uuid::Uuid::new_v4().to_string();
        let cancel_flag = Arc::new(AtomicBool::new(false));

        let initial_state = DownloadTaskState {
            id: task_id.clone(),
            file_id: input.file_id.clone(),
            file_name: input.file_name.clone(),
            save_path: save_path_str.clone(),
            total_bytes: input.file_size.unwrap_or(0),
            downloaded_bytes: 0,
            threads,
            speed_bps: 0,
            status: "running".to_string(),
            error: None,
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
        let _ = app.emit("download-progress", initial_state.clone());

        let tasks_ref = self.tasks.clone();
        let cancel_ref = self.cancel_flags.clone();

        let server_url = cfg.server_url.clone();
        let config_mgr_clone = config_mgr.clone();

        tokio::spawn(async move {
            let result = run_download_job(
                &task_id,
                &input.file_id,
                &input.file_name,
                input.file_size,
                &save_path,
                threads,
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
                        Ok(final_bytes) => {
                            t.status = "completed".to_string();
                            t.total_bytes = final_bytes;
                            t.downloaded_bytes = final_bytes;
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
                let _ = app.emit("download-progress", t.clone());
            }
            cancel_ref.lock().await.remove(&task_id);
        });

        Ok(initial_state)
    }
}

fn unique_dest_path(dir: &Path, file_name: &str) -> PathBuf {
    let safe_name = file_name.replace(['/', '\\'], "_");
    let candidate = dir.join(&safe_name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(&safe_name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| safe_name.clone());
    let ext = Path::new(&safe_name)
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();

    for i in 1..10000 {
        let next = dir.join(format!("{stem} ({i}){ext}"));
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{stem}_{}{ext}", uuid::Uuid::new_v4()))
}

#[allow(clippy::too_many_arguments)]
async fn run_download_job(
    task_id: &str,
    file_id: &str,
    file_name: &str,
    known_size: Option<u64>,
    dest_path: &Path,
    threads: usize,
    server_url: &str,
    config_mgr: Arc<ConfigManager>,
    client: reqwest::Client,
    cancel_flag: Arc<AtomicBool>,
    tasks: Arc<Mutex<HashMap<String, DownloadTaskState>>>,
    app: AppHandle,
) -> Result<u64, String> {
    let url = format!(
        "{}/v1/files/{}/content/{}",
        normalize_api_base(server_url),
        urlencoding::encode(file_id),
        urlencoding::encode(file_name)
    );

    // 1. Probe via HEAD to check Content-Length and Accept-Ranges (with automatic 401 token refresh)
    let mut total_size = known_size.unwrap_or(0);
    let mut supports_range = false;

    let head_resp_opt = {
        let cfg_now = config_mgr.get().await;
        let mut head_req = client.head(&url);
        if let Some((k, v)) = cfg_now.auth_header() {
            head_req = head_req.header(k, v);
        }
        match head_req.send().await {
            Ok(r) if r.status() == reqwest::StatusCode::UNAUTHORIZED => {
                if crate::api::refresh_tokens_if_needed(
                    &client,
                    &config_mgr,
                    Some(&cfg_now.access_token),
                )
                .await
                {
                    let cfg_new = config_mgr.get().await;
                    let mut retry_req = client.head(&url);
                    if let Some((k, v)) = cfg_new.auth_header() {
                        retry_req = retry_req.header(k, v);
                    }
                    retry_req.send().await.ok()
                } else {
                    Some(r)
                }
            }
            Ok(r) => Some(r),
            Err(_) => None,
        }
    };

    if let Some(head_resp) = head_resp_opt {
        if head_resp.status().is_success() {
            if let Some(cl) = head_resp
                .headers()
                .get(reqwest::header::CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
            {
                total_size = cl;
            }
            if let Some(ar) = head_resp
                .headers()
                .get(reqwest::header::ACCEPT_RANGES)
                .and_then(|v| v.to_str().ok())
            {
                supports_range = ar.eq_ignore_ascii_case("bytes");
            }
        }
    }

    {
        let mut map = tasks.lock().await;
        if let Some(t) = map.get_mut(task_id) {
            t.total_bytes = total_size;
            let _ = app.emit("download-progress", t.clone());
        }
    }

    let part_path = PathBuf::from(format!("{}.tdpart", dest_path.to_string_lossy()));
    let downloaded_counter = Arc::new(AtomicU64::new(0));
    let reporter_done = Arc::new(AtomicBool::new(false));

    let reporter_handle = {
        let reporter_done = reporter_done.clone();
        let downloaded_counter = downloaded_counter.clone();
        let tasks = tasks.clone();
        let app = app.clone();
        let task_id = task_id.to_string();
        tokio::spawn(async move {
            let mut last_bytes = 0u64;
            let mut last_time = Instant::now();
            while !reporter_done.load(Ordering::Relaxed) {
                tokio::time::sleep(Duration::from_millis(300)).await;
                let now_bytes = downloaded_counter.load(Ordering::Relaxed);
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
                    t.downloaded_bytes = now_bytes;
                    t.speed_bps = speed;
                    let _ = app.emit("download-progress", t.clone());
                } else {
                    break;
                }
            }
        })
    };

    let min_multi_threshold: u64 = 2 * 1024 * 1024; // 2 MiB
    let dl_result: Result<u64, String> =
        if supports_range && total_size >= min_multi_threshold && threads > 1 {
            download_multi_threaded(
                &url,
                config_mgr.clone(),
                &part_path,
                total_size,
                threads,
                client,
                cancel_flag.clone(),
                downloaded_counter.clone(),
            )
            .await
        } else {
            download_single_stream(
                &url,
                config_mgr.clone(),
                &part_path,
                client,
                cancel_flag.clone(),
                downloaded_counter.clone(),
            )
            .await
        };

    reporter_done.store(true, Ordering::Relaxed);
    let _ = reporter_handle.await;

    match dl_result {
        Ok(final_bytes) if !cancel_flag.load(Ordering::SeqCst) => {
            tokio::fs::rename(&part_path, dest_path)
                .await
                .map_err(|e| format!("保存文件失败: {e}"))?;
            Ok(final_bytes)
        }
        Ok(_) => {
            let _ = tokio::fs::remove_file(&part_path).await;
            Err("下载已取消".to_string())
        }
        Err(e) => {
            let _ = tokio::fs::remove_file(&part_path).await;
            Err(e)
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn download_multi_threaded(
    url: &str,
    config_mgr: Arc<ConfigManager>,
    part_path: &Path,
    total_size: u64,
    threads: usize,
    client: reqwest::Client,
    cancel_flag: Arc<AtomicBool>,
    downloaded_counter: Arc<AtomicU64>,
) -> Result<u64, String> {
    // Pre-allocate target file
    {
        let file = File::create(part_path)
            .await
            .map_err(|e| format!("创建临时文件失败: {e}"))?;
        file.set_len(total_size)
            .await
            .map_err(|e| format!("预分配磁盘空间失败: {e}"))?;
    }

    let chunk = (total_size + threads as u64 - 1) / threads as u64;
    let mut handles = Vec::new();

    for i in 0..threads {
        let start = i as u64 * chunk;
        if start >= total_size {
            break;
        }
        let end = ((i as u64 + 1) * chunk - 1).min(total_size - 1);

        let url = url.to_string();
        let config_mgr = config_mgr.clone();
        let part_path = part_path.to_path_buf();
        let client = client.clone();
        let cancel_flag = cancel_flag.clone();
        let downloaded_counter = downloaded_counter.clone();

        handles.push(tokio::spawn(async move {
            let mut file = OpenOptions::new()
                .write(true)
                .open(&part_path)
                .await
                .map_err(|e| format!("打开临时文件失败: {e}"))?;

            let mut cur_pos = start;
            let mut retries = 0usize;

            while cur_pos <= end {
                if cancel_flag.load(Ordering::SeqCst) {
                    return Err("下载已取消".to_string());
                }

                let cfg_now = config_mgr.get().await;
                let range_header = format!("bytes={cur_pos}-{end}");
                let mut req = client.get(&url).header("Range", &range_header);
                if let Some((k, v)) = cfg_now.auth_header() {
                    req = req.header(k, v);
                }

                let resp = match req.send().await {
                    Ok(r) if r.status().is_success() => r,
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
                        return Err("分片下载认证失败 (401 Unauthorized)".to_string());
                    }
                    Ok(r) => {
                        if retries >= 3 {
                            return Err(format!("分片下载失败 ({})", r.status()));
                        }
                        retries += 1;
                        tokio::time::sleep(Duration::from_millis(600 * retries as u64)).await;
                        continue;
                    }
                    Err(e) => {
                        if retries >= 3 {
                            return Err(format!("分片网络错误: {e}"));
                        }
                        retries += 1;
                        tokio::time::sleep(Duration::from_millis(600 * retries as u64)).await;
                        continue;
                    }
                };

                file.seek(std::io::SeekFrom::Start(cur_pos))
                    .await
                    .map_err(|e| format!("文件定位失败: {e}"))?;

                let mut stream = resp.bytes_stream();
                let mut stream_err = false;
                while let Some(item) = stream.next().await {
                    if cancel_flag.load(Ordering::SeqCst) {
                        return Err("下载已取消".to_string());
                    }
                    match item {
                        Ok(chunk_bytes) => {
                            let remaining = (end - cur_pos + 1) as usize;
                            let to_write = chunk_bytes.len().min(remaining);
                            file.write_all(&chunk_bytes[..to_write])
                                .await
                                .map_err(|e| format!("写入文件失败: {e}"))?;
                            cur_pos += to_write as u64;
                            downloaded_counter.fetch_add(to_write as u64, Ordering::Relaxed);
                            if cur_pos > end {
                                break;
                            }
                        }
                        Err(e) => {
                            if retries >= 3 {
                                return Err(format!("数据流读取错误: {e}"));
                            }
                            retries += 1;
                            stream_err = true;
                            tokio::time::sleep(Duration::from_millis(600 * retries as u64)).await;
                            break;
                        }
                    }
                }
                if !stream_err && cur_pos <= end {
                    if retries >= 3 {
                        return Err("服务端提前关闭连接".to_string());
                    }
                    retries += 1;
                }
            }

            file.flush()
                .await
                .map_err(|e| format!("刷新磁盘缓存失败: {e}"))?;
            Ok::<(), String>(())
        }));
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
                    first_err = Some(format!("下载协程异常: {e}"));
                }
            }
        }
    }

    if let Some(e) = first_err {
        return Err(e);
    }

    Ok(total_size)
}

async fn download_single_stream(
    url: &str,
    config_mgr: Arc<ConfigManager>,
    part_path: &Path,
    client: reqwest::Client,
    cancel_flag: Arc<AtomicBool>,
    downloaded_counter: Arc<AtomicU64>,
) -> Result<u64, String> {
    let mut resp = {
        let cfg_now = config_mgr.get().await;
        let mut req = client.get(url);
        if let Some((k, v)) = cfg_now.auth_header() {
            req = req.header(k, v);
        }
        req.send().await.map_err(|e| format!("下载请求失败: {e}"))?
    };
    if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        let failed_tok = config_mgr.get().await.access_token;
        if crate::api::refresh_tokens_if_needed(&client, &config_mgr, Some(&failed_tok)).await {
            let cfg_new = config_mgr.get().await;
            let mut req = client.get(url);
            if let Some((k, v)) = cfg_new.auth_header() {
                req = req.header(k, v);
            }
            resp = req.send().await.map_err(|e| format!("下载请求失败: {e}"))?;
        }
    }
    if !resp.status().is_success() {
        return Err(format!("下载失败 ({})", resp.status()));
    }

    let mut file = File::create(part_path)
        .await
        .map_err(|e| format!("创建文件失败: {e}"))?;
    let mut stream = resp.bytes_stream();
    let mut written = 0u64;

    while let Some(item) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            return Err("下载已取消".to_string());
        }
        let bytes = item.map_err(|e| format!("读取下载流失败: {e}"))?;
        file.write_all(&bytes)
            .await
            .map_err(|e| format!("写入文件失败: {e}"))?;
        written += bytes.len() as u64;
        downloaded_counter.fetch_add(bytes.len() as u64, Ordering::Relaxed);
    }

    file.flush()
        .await
        .map_err(|e| format!("刷新磁盘缓存失败: {e}"))?;
    Ok(written)
}
