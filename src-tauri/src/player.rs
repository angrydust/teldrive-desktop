use serde::Serialize;
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedPlayer {
    pub id: String,
    pub name: String,
    pub available: bool,
    pub description: String,
}

pub fn detect_players() -> Vec<DetectedPlayer> {
    let mut players = vec![DetectedPlayer {
        id: "system".to_string(),
        name: "系统默认播放器（默认）".to_string(),
        available: true,
        description: "优先调用本机已安装的 IINA / VLC / QuickTime，零缓冲直连流式播放".to_string(),
    }];

    #[cfg(target_os = "macos")]
    {
        let mac_apps = [
            ("iina", "IINA", "/Applications/IINA.app", "推荐：macOS 现代开源播放器，原生支持 HTTP 流与字幕"),
            ("vlc", "VLC", "/Applications/VLC.app", "全能跨平台播放器，支持几乎所有音视频格式"),
            ("infuse", "Infuse", "/Applications/Infuse.app", "高质量 Apple 生态播放器"),
            ("quicktime", "QuickTime Player", "/System/Applications/QuickTime Player.app", "macOS 内置播放器（适合 MP4/MOV/M4A）"),
        ];

        for (id, name, app_path, desc) in mac_apps {
            let user_app = dirs::home_dir()
                .map(|h| h.join("Applications").join(format!("{name}.app")))
                .map(|p| p.exists())
                .unwrap_or(false);
            let available = Path::new(app_path).exists() || user_app;
            players.push(DetectedPlayer {
                id: id.to_string(),
                name: name.to_string(),
                available,
                description: desc.to_string(),
            });
        }

        let mpv_available = Command::new("which")
            .arg("mpv")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
            || Path::new("/opt/homebrew/bin/mpv").exists()
            || Path::new("/usr/local/bin/mpv").exists();

        players.push(DetectedPlayer {
            id: "mpv".to_string(),
            name: "MPV".to_string(),
            available: mpv_available,
            description: "轻量高性能命令行播放器".to_string(),
        });
    }

    #[cfg(target_os = "windows")]
    {
        players.push(DetectedPlayer {
            id: "vlc".to_string(),
            name: "VLC".to_string(),
            available: Path::new(r"C:\Program Files\VideoLAN\VLC\vlc.exe").exists(),
            description: "全能跨平台播放器".to_string(),
        });
        players.push(DetectedPlayer {
            id: "potplayer".to_string(),
            name: "PotPlayer".to_string(),
            available: Path::new(r"C:\Program Files\DAUM\PotPlayer\PotPlayerMini64.exe").exists(),
            description: "Windows 高性能播放器".to_string(),
        });
        players.push(DetectedPlayer {
            id: "mpv".to_string(),
            name: "MPV".to_string(),
            available: true,
            description: "轻量高性能播放器（需在 PATH 中）".to_string(),
        });
    }

    players.push(DetectedPlayer {
        id: "custom".to_string(),
        name: "自定义播放器命令".to_string(),
        available: true,
        description: "在设置中自定义播放器路径或命令".to_string(),
    });

    players
}

#[cfg(target_os = "macos")]
fn launch_iina(stream_url: &str) -> Result<(), String> {
    let cli_candidates = [
        Some(std::path::PathBuf::from("/Applications/IINA.app/Contents/MacOS/iina-cli")),
        dirs::home_dir().map(|h| h.join("Applications/IINA.app/Contents/MacOS/iina-cli")),
    ];

    if let Some(cli) = cli_candidates.into_iter().flatten().find(|p| p.exists()) {
        Command::new(cli)
            .args([
                "--no-stdin",
                "--mpv-cache=yes",
                "--mpv-demuxer-max-bytes=150MiB",
                "--mpv-demuxer-max-back-bytes=50MiB",
                "--mpv-demuxer-readahead-secs=60",
                "--mpv-network-timeout=30",
                "--mpv-force-seekable=yes",
                stream_url,
            ])
            .spawn()
            .map_err(|e| format!("无法启动 IINA: {e}"))?;
        return Ok(());
    }

    Command::new("open")
        .args(["-a", "IINA", stream_url])
        .spawn()
        .map_err(|e| format!("无法启动 IINA: {e}"))?;
    Ok(())
}

pub fn launch_external_player(
    stream_url: &str,
    player_id: &str,
    custom_command: &str,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        match player_id {
            "iina" => {
                launch_iina(stream_url)?;
            }
            "vlc" => {
                Command::new("open")
                    .args(["-a", "VLC", stream_url])
                    .spawn()
                    .map_err(|e| format!("无法启动 VLC: {e}"))?;
            }
            "infuse" => {
                let infuse_url = format!("infuse://x-callback-url/play?url={}", urlencoding::encode(stream_url));
                Command::new("open")
                    .arg(&infuse_url)
                    .spawn()
                    .map_err(|e| format!("无法启动 Infuse: {e}"))?;
            }
            "quicktime" => {
                Command::new("open")
                    .args(["-a", "QuickTime Player", stream_url])
                    .spawn()
                    .map_err(|e| format!("无法启动 QuickTime Player: {e}"))?;
            }
            "mpv" => {
                let bin = if Path::new("/opt/homebrew/bin/mpv").exists() {
                    "/opt/homebrew/bin/mpv"
                } else if Path::new("/usr/local/bin/mpv").exists() {
                    "/usr/local/bin/mpv"
                } else {
                    "mpv"
                };
                Command::new(bin)
                    .arg(stream_url)
                    .spawn()
                    .map_err(|e| format!("无法启动 mpv: {e}"))?;
            }
            "custom" => {
                let cmd = custom_command.trim();
                if cmd.is_empty() {
                    return Err("请先在设置中填写自定义播放器命令".to_string());
                }
                if cmd.ends_with(".app") {
                    Command::new("open")
                        .args(["-a", cmd, stream_url])
                        .spawn()
                        .map_err(|e| format!("无法启动自定义应用: {e}"))?;
                } else {
                    Command::new(cmd)
                        .arg(stream_url)
                        .spawn()
                        .map_err(|e| format!("无法启动自定义命令: {e}"))?;
                }
            }
            _ => {
                // "system": prefer IINA > VLC > QuickTime Player so streaming URLs open in a real media player rather than Safari
                if Path::new("/Applications/IINA.app").exists()
                    || dirs::home_dir()
                        .map(|h| h.join("Applications/IINA.app").exists())
                        .unwrap_or(false)
                {
                    launch_iina(stream_url)?;
                } else if Path::new("/Applications/VLC.app").exists() {
                    Command::new("open")
                        .args(["-a", "VLC", stream_url])
                        .spawn()
                        .map_err(|e| format!("无法启动 VLC: {e}"))?;
                } else {
                    Command::new("open")
                        .args(["-a", "QuickTime Player", stream_url])
                        .spawn()
                        .map_err(|e| format!("无法启动 QuickTime Player: {e}"))?;
                }
            }
        }
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        match player_id {
            "vlc" => {
                Command::new(r"C:\Program Files\VideoLAN\VLC\vlc.exe")
                    .arg(stream_url)
                    .spawn()
                    .map_err(|e| format!("无法启动 VLC: {e}"))?;
            }
            "potplayer" => {
                Command::new(r"C:\Program Files\DAUM\PotPlayer\PotPlayerMini64.exe")
                    .arg(stream_url)
                    .spawn()
                    .map_err(|e| format!("无法启动 PotPlayer: {e}"))?;
            }
            "mpv" => {
                Command::new("mpv")
                    .arg(stream_url)
                    .spawn()
                    .map_err(|e| format!("无法启动 mpv: {e}"))?;
            }
            "custom" if !custom_command.trim().is_empty() => {
                Command::new(custom_command.trim())
                    .arg(stream_url)
                    .spawn()
                    .map_err(|e| format!("无法启动自定义播放器: {e}"))?;
            }
            _ => {
                Command::new("cmd")
                    .args(["/C", "start", "", stream_url])
                    .spawn()
                    .map_err(|e| format!("无法启动默认播放器: {e}"))?;
            }
        }
        Ok(())
    }

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let bin = if player_id == "custom" && !custom_command.trim().is_empty() {
            custom_command.trim()
        } else {
            "xdg-open"
        };
        Command::new(bin)
            .arg(stream_url)
            .spawn()
            .map_err(|e| format!("无法启动播放器: {e}"))?;
        Ok(())
    }
}

pub fn reveal_in_file_manager(file_path: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", file_path])
            .spawn()
            .map_err(|e| format!("无法打开 Finder: {e}"))?;
        Ok(())
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .args(["/select,", file_path])
            .spawn()
            .map_err(|e| format!("无法打开资源管理器: {e}"))?;
        Ok(())
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let parent = Path::new(file_path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| file_path.to_string());
        Command::new("xdg-open")
            .arg(parent)
            .spawn()
            .map_err(|e| format!("无法打开目录: {e}"))?;
        Ok(())
    }
}
