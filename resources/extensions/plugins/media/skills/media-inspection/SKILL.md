---
name: media-inspection
description: 读取获准媒体的实际参数，按指定时间或自动抽帧、提取音频、生成图片缩略及总览，保存来源哈希与检查范围。
metadata:
  version: 1.0.1
  display_name: 媒体检查
---

# 媒体检查

需要读取实际媒体参数或派生获准的画面、音频文件时使用。本技能提供确定性技术能力，不承担艺术判断；实际内容观察及音频派生遵循调用任务的授权与所属组织限制；提取音频仅限获准用途。命令见 [插件入口](../../WORKBENCH-TOOLS.md)，字段与支持边界见 [参数说明](../../README.md)。

1. 取得准确文件路径与 SHA-256；直接使用作品成果或本轮 inputs/work/outputs 路径。缺少路径时回查对应记录，不扫描电脑寻找同名文件。
2. 先查看准确来源对应的已有输出；所需时间点缺失、清晰度不足或来源版本变化时再补抽。在本轮 work 写 JSON：`path` 为准确文件；按目的选择 `frameTimes`（秒）和 `extractAudio`（可用 audioRange 的 startSeconds/endSeconds 指定第一条音轨的相对时间范围，须 extractAudio:true）。仅需媒体信息时只传 path；需要自动总览时可传 contactSheet:true 并省略 frameTimes，由实际时长均匀取样。需要指定时间时传 frameTimes。静态图片或纯音频不传抽帧时间。
3. 运行 `wb-media inspect --input <参数文件绝对路径> --output-dir <本轮 outputs 绝对路径>`。macOS 和 Windows 参数相同；含空格路径作为一个完整参数。读取退出码、state 和真实 resultFile，失败保留原错误，不换程序或重写工具。
4. 结果记录来源哈希、请求和实际源帧时间、派生文件路径。作品任务的 outputs 属于本作品共享工作区，有权限的员工通过准确文件与 result.json 引用直接读取，无需复制或重复处理；旧版本输出保留。
5. 抽帧、提取音频或读取媒体信息任务以真实派生文件和结果记录交付。仅当调用任务需要观察实际内容时，才使用获准的看图、播放或听音能力；技术操作成功不代表已经观察内容。

工具缺失或损坏交由插件维护页修复，不全盘搜索 FFmpeg、不修改系统环境。专业连续性、创作或音乐判断继续使用相应独立技能。

## 缩略图与总览

`wb-media thumbnail --input <参数 JSON 绝对路径> --output-dir <outputs 绝对路径>` 支持 `paths`（原图绝对路径列表）和 `maxEdge`（默认 768）；`wb-media compose-images` 使用相同 CLI 参数，JSON 中 `images` 为按需排序的路径或 `{path,label}` 对象，按实际需要传 `columns` / `maxEdge` / `pageSize`（默认16，最大25）/ `thumbnails`（默认 true，可关闭）/ `thumbnailMaxEdge`。聚合自动分页，以 pages 及全局编号定位。使用回执中的真实输出路径，保留来源。视频 `inspect` 同次传 `contactSheet:true`、`thumbnailMaxEdge:768` 与指定 `frameTimes` 或自动抽帧，直接取得实际时间标注的总览及每帧缩略图，原始帧照常保留。员工按实际专业需要自主决定是否查看、选择何种图片；总览不是单帧参考输入，技术派生不等于观察或验收。

合法尾部时间点若无更晚的帧，工具回退至真实末帧，按 `actualSeconds` 使用并保留 `selection`。回执若有 `derivativeWarnings`，保留成功原帧及已有派生，缺失的缩略图/总览按需单独补齐，不因派生失败重抽或否定原始成果；不得登记未返回的派生路径。
