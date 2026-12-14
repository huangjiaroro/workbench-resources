---
name: comfyui-operations
description: 使用 zp-comfy 生成视频（h3-flex/h3 多参考、h3-flex-fl 首尾帧）与 MiniMax Music 3 音乐，下载结果并恢复中断任务。
metadata:
  version: 1.0.0
---

**员工托管工具**：使用 comfy_queue 或 comfy_generate，后者仅接收 kind 和 text，提交固定 5 秒视频或 30 秒音乐工作流。没有可用连接时请停止并请所有者配置。以下原生 CLI 是本机人工使用说明，员工不可查找令牌、登录目录或连接文件。


# ComfyUI 操作与恢复

本技能只承担插件操作、实际输入约束与任务恢复，不负责镜头、音乐或模型艺术设计。使用 [插件命令说明](../../WORKBENCH-TOOLS.md) 获取实际调用参数；底层节点与参数见 [工作流资料](../../README.md)。专业生成方案、参考素材选择与 Prompt 由调用岗位使用相应专业技能确定。

## 工作流与输入约束

| 工作流 | 模式和输入 | 规格 |
|---|---|---|
| `h3-flex` | ref2va；提示词、0–9 张参考图、0–1 个参考视频、0–3 个参考音频 | `aspectRatio` 可选 16:9（默认）、9:16、1:1、4:3、3:4；默认 0.98 MP，`quality: low` 短边 480 像素 |
| `h3` | ref2va；同上；可选 `--turbo`（4 步蒸馏 LoRA，默认 20 步） | 指定 `aspectRatio`，0.4 MP |
| `h3-flex-fl` | fl2va；提示词、必需 `firstFrame`、可选 `lastFrame`；不接受多参考素材或独立画幅参数 | 按首帧尺寸对齐到 32 像素倍数，`quality: low` 按首帧比例缩至短边 480 像素后对齐 |
| `music3` | `caption`、`lyrics`、`maxDurationSeconds`、可选 seed | MP3；最大时长 0.04–360 秒，不保证精确输出长度；不接受视频或参考素材 |

运行 `zp-comfy video generate` 或 `zp-comfy music generate`，按实际连接和输入参数提交任务；将输出下载至 outputs 并保存对应回执。Flex 的低清档可用 `--quality low` 或 JSON 顶层 `"quality": "low"`。首尾帧参数为 `--first-frame` 与可选 `--last-frame`。具体调用示例见插件入口。

## 技术约束与任务恢复

1. **参数与路径**：
   - 记录请求文件、所选连接路径与回执路径，严禁输出密钥内容。
   - 所有输入参数均可写入 work 下的 JSON 请求文件，或通过命令行直接参数传入（二选一，不得混用）。
2. **长视频与超时管理**：
   - H3 视频生成较耗时，应使用 `--timeout 0` 进行不限时等待，外层 Windows/宿主命令工具的 `timeoutSeconds` 亦设为 0。
   - 有限时等待返回 `pending` 并不代表远端失败，切勿重新发起新生成。
3. **回执与单进程锁**：
   - 生成命令在向 ComfyUI 提交前会持久化落盘 `.job.json` 回执并加排他锁 `.lock`。
   - 同一回执只能有一个活动进程执行。若使用 `--no-wait`，须等提交命令退出后再对原回执运行 `task wait --timeout 0`。
   - 提交中断或状态未知时，先在服务侧核验真实任务 ID，通过 `task wait --job <ID>` 补录，严禁新建回执或重新提交原任务。
4. **技术结果**：读取真实任务回执，确认成功状态、下载的实际媒体路径及文件存在性，交给调用岗位处理。
