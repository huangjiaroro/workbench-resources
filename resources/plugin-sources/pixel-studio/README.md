# 像素工作室素材

- `assets/characters/character-01` 至 `character-08` 各含 28 段透明 VP9 WebM 与 `manifest.json`。修改动作时保留 192×272 画布、24 FPS、脚底锚点 `[96,250]`、角色高度 230 和无声规格，更新动作实际时长与是否循环。
- `assets/office/` 包含七张场景 WebP 和用于编辑的 `source-atlas.png`。替换 WebP 时沿用现有画面区域，区域坐标和桌椅绘制由插件的场景脚本维护。

准备带 libvpx-vp9 的 FFmpeg，默认从 PATH 查找，也可用 `FFMPEG` 指定。素材重建将原视频的颜色和透明通道编码到同一个 WebM 视频帧中。从资源仓库根目录运行 `node resources/plugin-sources/pixel-studio/rebuild-assets.mjs`，重新生成 [插件目录](../../extensions/plugins/pixel-studio/README.md) 中的 `ui/office-assets.js` 和 `ui/webm-assets.js`。这两个生成文件随插件分发。通过 Workbench WebView 检查首帧、透明度、任务状态打断、暂停与恢复，以及八位员工同时在场的播放表现。
