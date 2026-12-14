---
name: comfy-managed
description: ComfyUI 员工托管方法
metadata:
  version: 1.0.0
  workbench_discovery: public-static
---

先调用 comfy_queue 查看队列。真实生成需当前工作区所有者单独授权。调用 comfy_generate(kind,text,requestKey)，为同一请求复用同一 requestKey，记录 receiptId。comfy_status(receiptId) 可只读查询已提交、进行中、完成或失败状态。提交时响应丢失可能是结果未知，禁止为此换键重提。任务不会自动下载成品。
找不到工具时请检查工作区连接；公开方法说明本身不提供任何账号或执行权限。
