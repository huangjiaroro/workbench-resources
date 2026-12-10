---
name: media-assembly
description: 已有准确采用清单，需要按确定顺序拼接实际视频，选择保留原声或静音导出，或向实际视频剪入背景音乐时调用本技能。
metadata:
  version: 1.0.0
  display_name: 视频拼接与配乐混音
---

# 视频拼接与配乐混音

需要把已确定的实际视频按顺序导出时使用。艺术切点、音频采用与时间安排由调用岗位提供；本技能只负责确定性媒体操作和真实结果核对，不开展内容审查。先读 [插件入口](../../WORKBENCH-TOOLS.md) 和 [支持边界](../../README.md)；检查源素材时读 [媒体检查](../media-inspection/SKILL.md)。

- **输入依据**：从准确采用清单读取每段的顺序、mediaId、哈希、版本和实际获准路径。不能从文件夹选“最新”视频，也不重复片段凑数量。仅一段整片可直接复用原文件，部分取用用 segments。
- **请求参数**：在本轮 work 写参数 JSON：`paths` 为 2 至 100 个有序绝对路径，或 `segments` 为 1 至 100 个含 path、startSeconds、endSeconds 的有序区间（两者互斥）；`audioPolicy` 明确 preserve 或 mute。默认保留原声，静音必须符合已确定的方案。混合分辨率、帧率、方向或声音布局时先明确规范化方案；本命令会拒绝，不能靠静音或裁切绕过。
- **调用**：运行 `wb-media assemble --input <参数文件绝对路径> --output-dir <本轮 outputs 绝对路径>`。macOS 和 Windows 相同，路径按当前 Shell 正确引用。检查真实退出码、state 和 resultFile。
- **实际结果**：读取各段来源哈希、起点、时长及区间模式的 requestedRange/sourceRange（按最近帧边界对齐），核对实际导出视频参数与声音策略，保存导出视频到成果或输出目录。登记真实有序来源和输出哈希。
- **交接**：根据实际回执、来源记录与媒体参数确认导出结果、顺序及实际时长，记录实际范围与缺口。

插件支持明确源音轨接入，但不提供字幕烧录、自动对白分离或复杂转场。缺少工具或环境损坏时报告并修复当前插件，不能搜索整盘、安装系统工具或临时改写导出脚本。

长时间导出使用本插件的 `wb-media assemble`、`wb-media mix-bgm` 或 `wb-media mix-audio`；它们不设固定 FFmpeg 执行期限，外层 Windows 命令工具的 `timeoutSeconds` 也保持 0。不要从插件工具环境提取 FFmpeg 路径后在 PowerShell 中自行拼接滤镜标签。

## 背景音乐混音

依据采用的视频、曲目与实际成片时间位置，使用 `wb-media mix-bgm` 将背景音乐剪入整条视频（单段视频也可直接使用）。参数示例：

```json
{"videoPath":"<采用视频绝对路径>","tracks":[{"path":"<真实音乐绝对路径>","startSeconds":5,"durationSeconds":12,"sourceStartSeconds":0,"gain":0.2,"fadeSeconds":0.15}]}
```

时间单位为秒；默认源起点 0、音乐线性音量 0.2、每端淡入淡出最多 0.15 秒。可明确设为 0 秒淡入淡出。各曲目以实际成片时间安排，可留白或重叠；超出真实时长的区间应调整或协调音乐补制，不自动循环或拉伸。原声保留，画面不重编码。核对真实输出及使用区间，按已确定的音量参数执行，保存对应成片及采用记录。完整字段和限制见 [README](../../README.md)。

## 指定音轨接入与替换

明确委派的专项声音处理使用 `wb-media mix-audio`，字段同 mix-bgm，每条 track 增加 mode: mix 或 replace；默认 gain=1、fadeSeconds=0。replace 移除指定区间全部原声，再按给定来源和时段接入声音，不是对白分离。局部静音可用 gain:0 的 replace；来源仍须是有效音轨。按准确时间与来源执行，核对实际输出和 replacedRanges，不将技术结果宣称为对白、音色或口型已经核实。常规视频生成原声与 BGM 路线不变。
