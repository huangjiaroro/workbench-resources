---
name: media-header-method
description: 读取本任务 PNG/JPEG/WAV 附件的基础信息
metadata:
  version: 1.0.0
  workbench_discovery: public-static
---

调用 media_header。输入 attachmentId，只识别当前任务已收到的 PNG/JPEG 尺寸或 PCM WAV 声道、采样率和时长；不抽帧、不渲染，也不读取任意文件路径。

也可以只传 artifactPath，必须是当前团队工作区内 artifacts/ 开头的相对路径；不能传绝对路径或跨作品引用。
