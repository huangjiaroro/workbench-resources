---
name: post-production
description: 按已采用的视频片段顺序拼接，依据 BGM 规划剪入背景音乐，保留原声并导出真实成片；按具体任务处理专项后期。
metadata:
  version: 1.1.3
  display_name: 剪辑与成片
---

# 剪辑与成片

常规剧集后期依据当前 Production 索引、bgm-plan、所需 music-track 与真实媒体完成视频拼接、背景音乐混音和交付。

开展当前专业工作前，必须读取并运用该工作对应的 `core/` 正文；已在有效上下文中的对应正文可直接复用。`library/`、`examples/` 按实际问题选用，`assets/` 按所需产物或资源使用。选择工作入口不等于省略该工作的核心方法。脚本用于确定性计算、整理已形成的专业结果及技术操作，专业分析、设计与取舍由员工完成，不以固定程序规则代替专业判断。

| 工作 | 方法 | 依据 |
|---|---|---|
| 视频拼接 | [素材取用与拼接](core/editing.md) | Production 当前顺序、实际视频与取用范围 |
| BGM 混音 | [音乐剪入](core/sound-editing-and-mixing.md) | 实际拼接时序、bgm-plan、真实音频 |
| 导出交付 | [最终交付](core/final-delivery.md) | 实际文件、技术回执和采用范围 |

使用 [媒体操作](library/media-operations.md) 获取实际工具能力。常规任务以实际媒体和技术回执确认拼接、混音及导出结果，无需看视频、读图、试听、逐镜内容核对或视听验收。

专项剪辑、字幕及视听问题定位仅在任务明确要求时，按需使用 [剪辑技法](library/editing-techniques.md)、[字幕](core/subtitles.md)、[视听诊断](library/audiovisual-diagnostics.md)。

## 交付标准

按当前采用顺序及取用范围完整组装实际媒体；按 BGM 规划放置音乐并保留原声，记录真实输出与采用来源。缺少素材或工具时明确缺口，不以删减、加速或重排掩盖。按 assembly 契约保存实际成片与记录，发布和投放需独立授权。
