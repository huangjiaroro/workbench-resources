---
name: document-inspect-method
description: 检查本任务 UTF-8 文档附件
metadata:
  version: 1.0.0
  workbench_discovery: public-static
---

调用 document_inspect。输入 attachmentId，检查当前任务收到的 UTF-8 文本文档，返回 SHA-256、字符/词/行计数及有限标题；不渲染、不访问路径。

也可以只传 artifactPath，必须是当前团队工作区内 artifacts/ 开头的相对路径；不能传绝对路径或跨作品引用。
