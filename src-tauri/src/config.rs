use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::RwLock;

fn default_auth_mode() -> String {
    "apikey".to_string()
}

fn default_preferred_player() -> String {
    "system".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default)]
    pub server_url: String,
    #[serde(default = "default_auth_mode")]
    pub auth_mode: String, // "bearer" | "apikey"
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: String,
    #[serde(default)]
    pub download_dir: String,
    #[serde(default = "default_chunk_size")]
    pub upload_chunk_size: u64,
    #[serde(default = "default_concurrency")]
    pub upload_concurrency: usize,
    #[serde(default)]
    pub upload_encryption: bool,
    #[serde(default = "default_conflict_policy")]
    pub upload_conflict_policy: String,
    #[serde(default = "default_retries")]
    pub upload_retries: usize,
    #[serde(default = "default_concurrency")]
    pub download_threads: usize,
    #[serde(default = "default_preferred_player")]
    pub preferred_player: String, // "builtin" | "system" | "iina" | "vlc" | "infuse" | "quicktime" | "mpv" | "custom"
    #[serde(default)]
    pub custom_player_command: String,
    #[serde(default = "default_theme")]
    pub theme: String,
}

fn default_chunk_size() -> u64 {
    32 * 1024 * 1024
}
fn default_concurrency() -> usize {
    4
}
fn default_conflict_policy() -> String {
    "rename".to_string()
}
fn default_retries() -> usize {
    3
}
fn default_theme() -> String {
    "system".to_string()
}

impl Default for AppConfig {
    fn default() -> Self {
        let download_dir = dirs::download_dir()
            .or_else(dirs::home_dir)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| "/tmp".to_string());

        Self {
            server_url: String::new(),
            auth_mode: default_auth_mode(),
            api_key: String::new(),
            access_token: String::new(),
            refresh_token: String::new(),
            download_dir,
            upload_chunk_size: default_chunk_size(),
            upload_concurrency: default_concurrency(),
            upload_encryption: false,
            upload_conflict_policy: default_conflict_policy(),
            upload_retries: default_retries(),
            download_threads: default_concurrency(),
            preferred_player: default_preferred_player(),
            custom_player_command: String::new(),
            theme: default_theme(),
        }
    }
}

impl AppConfig {
    pub fn auth_header(&self) -> Option<(&'static str, String)> {
        if self.auth_mode == "bearer" && !self.access_token.trim().is_empty() {
            return Some(("Authorization", format!("Bearer {}", self.access_token.trim())));
        }
        if !self.api_key.trim().is_empty() {
            return Some(("X-Api-Key", self.api_key.trim().to_string()));
        }
        if !self.access_token.trim().is_empty() {
            return Some(("Authorization", format!("Bearer {}", self.access_token.trim())));
        }
        None
    }
}

pub struct ConfigManager {
    path: PathBuf,
    config: Arc<RwLock<AppConfig>>,
}

impl ConfigManager {
    pub fn new(config_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&config_dir);
        let path = config_dir.join("config.json");
        let mut loaded = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<AppConfig>(&s).ok())
            .unwrap_or_default();

        if loaded.download_dir.trim().is_empty() {
            loaded.download_dir = AppConfig::default().download_dir;
        }
        if loaded.preferred_player.trim().is_empty() || loaded.preferred_player == "builtin" {
            loaded.preferred_player = "system".to_string();
        }

        Self {
            path,
            config: Arc::new(RwLock::new(loaded)),
        }
    }

    pub async fn get(&self) -> AppConfig {
        self.config.read().await.clone()
    }

    pub async fn save(&self, mut next: AppConfig) -> Result<AppConfig, String> {
        next.server_url = next.server_url.trim().trim_end_matches('/').to_string();
        next.api_key = next.api_key.trim().to_string();
        next.access_token = next.access_token.trim().to_string();
        next.refresh_token = next.refresh_token.trim().to_string();
        next.upload_concurrency = next.upload_concurrency.clamp(1, 16);
        next.download_threads = next.download_threads.clamp(1, 16);
        next.upload_retries = next.upload_retries.clamp(0, 10);
        if next.upload_chunk_size < 16 * 1024 * 1024 {
            next.upload_chunk_size = 16 * 1024 * 1024;
        }
        if next.download_dir.trim().is_empty() {
            next.download_dir = AppConfig::default().download_dir;
        }

        let json = serde_json::to_string_pretty(&next)
            .map_err(|e| format!("Failed to serialize config: {e}"))?;
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create config directory: {e}"))?;
        }
        fs::write(&self.path, json).map_err(|e| format!("Failed to save config: {e}"))?;

        let mut guard = self.config.write().await;
        *guard = next.clone();
        Ok(next)
    }

    pub async fn update_tokens(
        &self,
        access_token: String,
        refresh_token: String,
    ) -> Result<AppConfig, String> {
        let mut cur = self.get().await;
        cur.auth_mode = "bearer".to_string();
        cur.access_token = access_token;
        cur.refresh_token = refresh_token;
        self.save(cur).await
    }
}

pub fn normalize_api_base(server_url: &str) -> String {
    let trimmed = server_url.trim().trim_end_matches('/');
    if trimmed.ends_with("/api") {
        trimmed.to_string()
    } else {
        format!("{trimmed}/api")
    }
}
