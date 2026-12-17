# Teldrive Desktop

基于 **Tauri v2 (Rust + React + TypeScript + Tailwind CSS)** 构建的 [tgdrive/teldrive](https://github.com/tgdrive/teldrive) 跨平台桌面客户端（当前优先适配 macOS，架构天然支持后续打包 Windows）。

## 核心特性

- **服务器与 API Key 配置**：支持自定义 Teldrive 服务器地址与 `X-Api-Key` 认证，内置连接测试与本地持久化配置。
- **Rust 原生多线程分块上传**：上传弹窗与设置中均可自由选择 **Chunk Size**（16 MiB ~ 1 GiB）和 **并发线程数**（1 ~ 16），支持服务端加密上传、同名冲突策略、断点续传与失败重试。
- **Rust 原生多线程 Range 下载**：自动探测 `Accept-Ranges`，按设置中的下载线程数（1 ~ 16）并发分段下载，实时展示进度与速度，完成后一键在 Finder 中定位。
- **系统播放器直连播放**：内置本地流媒体代理（自动注入 `X-Api-Key` 并透传 `Range` 请求），支持一键调用 **IINA / VLC / Infuse / QuickTime Player / MPV / 自定义播放器** 流畅播放网盘音视频并拖动进度条。
- **完整对齐 Teldrive Web 端功能**：我的文件（列表/网格视图、缩略图、多选批量操作、新建/重命名/移动/复制/分享/详情）、已收藏、全局搜索（按分类筛选）、我的分享、共享给我、回收站（还原/永久删除/清空）、存储统计（分类占比 & 近 14 天上传趋势）、服务端后台任务与队列管理、频道管理、Bot 管理、API Keys、会话管理、定时任务、深浅色主题切换。

## 本地开发与打包

```bash
# 安装依赖
npm install

# 启动桌面端开发模式（macOS）
npm run tauri dev

# 构建 macOS 安装包 (.app / .dmg)
npm run tauri build
```
