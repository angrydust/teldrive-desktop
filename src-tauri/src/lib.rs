mod api;
mod config;
mod download;
mod player;
mod proxy;
mod upload;

use api::{execute_api_request, ApiRequestInput, ApiResponseOutput};
use config::{AppConfig, ConfigManager};
use download::{DownloadManager, DownloadTaskState, StartDownloadInput};
use player::{detect_players, launch_external_player, reveal_in_file_manager, DetectedPlayer};
use proxy::{start_local_proxy, LocalProxyInfo};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};
use upload::{StartUploadInput, UploadManager, UploadTaskState};

pub struct AppState {
    pub config: Arc<ConfigManager>,
    pub client: reqwest::Client,
    pub proxy: LocalProxyInfo,
    pub uploads: UploadManager,
    pub downloads: DownloadManager,
}

#[tauri::command]
async fn get_config(state: State<'_, AppState>) -> Result<AppConfig, String> {
    Ok(state.config.get().await)
}

#[tauri::command]
async fn save_config(state: State<'_, AppState>, config: AppConfig) -> Result<AppConfig, String> {
    state.config.save(config).await
}

#[tauri::command]
async fn api_request(
    state: State<'_, AppState>,
    input: ApiRequestInput,
) -> Result<ApiResponseOutput, String> {
    execute_api_request(&state.client, &state.config, input).await
}

#[tauri::command]
fn get_stream_url(
    state: State<'_, AppState>,
    file_id: String,
    file_name: String,
    width: Option<u32>,
) -> String {
    match width {
        Some(w) => state.proxy.thumb_url(&file_id, &file_name, w),
        None => state.proxy.stream_url(&file_id, &file_name),
    }
}

#[tauri::command]
fn get_profile_photo_url(state: State<'_, AppState>) -> String {
    format!(
        "http://127.0.0.1:{}/me/photo?token={}",
        state.proxy.port, state.proxy.token
    )
}

#[tauri::command]
fn list_players() -> Vec<DetectedPlayer> {
    detect_players()
}

#[tauri::command]
async fn play_with_external_player(
    state: State<'_, AppState>,
    file_id: String,
    file_name: String,
    player_id: Option<String>,
) -> Result<String, String> {
    let cfg = state.config.get().await;
    if cfg.server_url.is_empty() {
        return Err("请先配置服务器地址".to_string());
    }
    let url = state.proxy.stream_url(&file_id, &file_name);
    let chosen = player_id.unwrap_or_else(|| cfg.preferred_player.clone());
    launch_external_player(&url, &chosen, &cfg.custom_player_command)?;
    Ok(url)
}

#[tauri::command]
async fn start_upload(
    app: AppHandle,
    state: State<'_, AppState>,
    input: StartUploadInput,
) -> Result<UploadTaskState, String> {
    state
        .uploads
        .start_upload(input, state.client.clone(), state.config.clone(), app)
        .await
}

#[tauri::command]
async fn list_uploads(state: State<'_, AppState>) -> Result<Vec<UploadTaskState>, String> {
    Ok(state.uploads.list_tasks().await)
}

#[tauri::command]
async fn cancel_upload(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> Result<(), String> {
    state
        .uploads
        .cancel_task(&task_id, &state.client, &state.config, &app)
        .await
}

#[tauri::command]
async fn clear_finished_uploads(state: State<'_, AppState>) -> Result<(), String> {
    state.uploads.clear_finished().await;
    Ok(())
}

#[tauri::command]
async fn start_download(
    app: AppHandle,
    state: State<'_, AppState>,
    input: StartDownloadInput,
) -> Result<DownloadTaskState, String> {
    state
        .downloads
        .start_download(input, state.client.clone(), state.config.clone(), app)
        .await
}

#[tauri::command]
async fn list_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadTaskState>, String> {
    Ok(state.downloads.list_tasks().await)
}

#[tauri::command]
async fn cancel_download(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> Result<(), String> {
    state.downloads.cancel_task(&task_id, &app).await
}

#[tauri::command]
async fn clear_finished_downloads(state: State<'_, AppState>) -> Result<(), String> {
    state.downloads.clear_finished().await;
    Ok(())
}

#[tauri::command]
fn reveal_file(path: String) -> Result<(), String> {
    reveal_in_file_manager(&path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("teldrive-desktop"));
            let config = Arc::new(ConfigManager::new(config_dir));
            let client = reqwest::Client::builder()
                .pool_max_idle_per_host(32)
                .build()
                .expect("failed to build HTTP client");

            // Dedicated HTTP/1.1 client for media streaming & multi-TCP range prefetch:
            // Avoids HTTP/2 single-TCP head-of-line blocking and ensures instant TCP teardown on seek.
            let stream_client = reqwest::Client::builder()
                .http1_only()
                .tcp_nodelay(true)
                .pool_max_idle_per_host(24)
                .build()
                .expect("failed to build streaming HTTP/1.1 client");

            let proxy = tauri::async_runtime::block_on(start_local_proxy(
                stream_client,
                config.clone(),
            ))
            .expect("failed to start local stream proxy");

            app.manage(AppState {
                config,
                client,
                proxy,
                uploads: UploadManager::new(),
                downloads: DownloadManager::new(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config,
            api_request,
            get_stream_url,
            get_profile_photo_url,
            list_players,
            play_with_external_player,
            start_upload,
            list_uploads,
            cancel_upload,
            clear_finished_uploads,
            start_download,
            list_downloads,
            cancel_download,
            clear_finished_downloads,
            reveal_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Teldrive Desktop");
}
