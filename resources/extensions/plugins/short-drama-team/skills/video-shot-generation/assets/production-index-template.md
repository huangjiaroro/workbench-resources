# Production：Scene / Shot ↔ 技术 Clip 来源与取用索引

唯一正式制作索引为当前契约的 `video-production`（production.json）。它服务于生产覆盖、当前媒体定位、必要状态承接及后期取用，不承担导演摘要、工具探测报告或准备审批记录。

## 最小记录及信息归属

- `sources` 集中记录当前采用的导演依据（相对 artifacts 的路径、版本或哈希）；同一依据不在每条 Shot 重复，只有真实来源差异才在相关条目补充引用。
- `shots` 按导演 Scene → Shot 顺序逐一登记全部获准 Shot（未生成也列出），包含 `scene`、`shot`、`naturalDurationSeconds`、客观 `status` 与实际采用的 `segments`。关联表演和局部时序按导演原文读取，不复写正文。一个 Clip 可覆盖多 Shot，一个 Shot 也可由多 Clip 承接；分组方法见[Clip 规划](../references/clip-planning.md)。
- `clips` 数组按当前交接顺序排列，ID 是稳定身份，不随插入重编号。保存 `id`、`name`、`scene`、`prompt`、`status`，已有真实输出时保存 `video`、实际 `duration`、`sha256`、`frames` 。`notes` 仅在需要时记录具体取用说明、已知缺口或后期待办；不为未生成逐条复制相同说明。
- `references` 定位本集辅助参考的实际文件/提示词、来源和用途；共同依赖或缺口集中记录一次，相关 Clip 以引用或简短说明承接。真实模型绑定顺序与参数、完整实际 Prompt 留在对应 `prompt.md`，不在索引重复复制。实际观察仅记录下游需要的状态及来源帧/时间，仍适用时复用，不新增状态报告。

路径统一相对 artifacts。以下为同一索引的精简字段示意，不代表实际生成结果。计划尚未生成时可按需在当前 Clip 记录 `plannedMappings`（scene、shot、shotRange、clipRange），或直接从当前 Prompt 与导演依据定位。计划只用于生成，不写入 `segments`；已采用实际区间成立后不再重复维护无用途的计划副本。未生成的准备稿使用已有 `PENDING` / `BLOCKED` 状态，无需新 schemaVersion、准备采用状态体系或独立准备索引。

```json
{
  "sources": {
    "shotPlan": {"path":"episodes/EP01/director/shot-plan/shot-plan.md","version":"DP01","sha256":"实际哈希"}
  },
  "clips": [
    {"id":"C001","name":"进入法庭","scene":"SC01","prompt":"episodes/EP01/production/clips/C001/prompt.md","status":"GENERATED","video":"episodes/EP01/production/clips/C001/video.mp4","sha256":"实际哈希","duration":5,"notes":"按计划映射技术取用；实际画面切点未核实","frames":[{"path":"episodes/EP01/production/clips/C001/frames/t2.png","time":2}]},
    {"id":"C002","name":"听者反应","scene":"SC01","prompt":"episodes/EP01/production/clips/C002/prompt.md","status":"BLOCKED","notes":"待正式角色参考","plannedMappings":[{"scene":"SC01","shot":"S003","shotRange":[0,4],"clipRange":[0,4]}]}
  ],
  "shots": [
    {"scene":"SC01","shot":"S001","naturalDurationSeconds":2.5,"status":"GENERATED","segments":[{"clipId":"C001","shotRange":[0,2.5],"clipRange":[0,2.5]}]},
    {"scene":"SC01","shot":"S002","naturalDurationSeconds":2.5,"status":"GENERATED","segments":[{"clipId":"C001","shotRange":[0,2.5],"clipRange":[2.5,5]}]},
    {"scene":"SC01","shot":"S003","naturalDurationSeconds":4,"status":"PENDING","segments":[]}
  ],
  "references":[]
}
```

例中仅演示 Shot Plan 来源；实际使用的 director-plan、performance-plan 等同样在 sources 集中登记。没有真实媒体时省略视频、实际时长、输出哈希等字段，不虚填。非必要字段按实际业务使用；不把示例扩展为固定填表流程，不长期维护工具探测过程、重复导演摘要、全局盘点快照或分组理由。若特殊任务需要准备稿，沿用同一索引和客观生产状态；采用准备方案不等于生成授权、输入就绪或媒体采用。

## 真实覆盖与连续性

`shotRange`、`clipRange`、`duration` 及帧 `time` 单位为秒。状态采用 `PENDING`、`RUNNING`、`GENERATED`（真实文件存在）、`FAILED`、`BLOCKED` 等客观值。`segments` 只登记当前确定交给后期使用的真实媒体技术取用区间；未采用候选、已知错误范围与计划覆盖不计入。若区间来自计划换算，在对应 Clip 的 `notes` 简要注明实际切点未核实。技术取用不代表逐镜内容或视听验收；未观察内容不得声称已核实，未知不自动阻塞正常技术交付。

按每个获准 Shot 的导演自然时序核对 `shotRange` 并集覆盖完整局部时间，`clipRange` 对应实际存在的源媒体及有效时长；有效重叠只计一次，不以重复文件、预计时长或源视频总长度填补缺口。按真实生成和采用情况更新索引，避免并发覆盖。关键帧 `frames[].path` 为真实高清图，`time` 为源内时间；按实际需要补充来源哈希、用途与必要观察。聚合图及缩略图按需生成，不作为正式索引必填内容；更新视频时同步实际帧和受影响的状态引用，失效图不得作为当前依据。抽帧不是观察，按[连续性](../references/continuity.md)判断实际表现与依赖。无需另建帧索引。

当前媒体、实际 Prompt、绑定与帧对应保存；内部尝试自由管理，需保留的备选/旧结果放该对象 archive/，不要求另建版本索引或正式尝试表。候选不覆盖既有采用结果。替换 Clip 时同步更新受影响的实际取用与状态依赖，按[状态版本](../references/continuity.md#状态版本)定位真正受影响范围；补充过渡 Clip 按实际位置插入，不重编号或擅改艺术切点。需要改变导演艺术设计时交主创协调原作者，剧情、关键动作及对白变更由主创协调编剧并重新采用。

## 后期取用

后期按 `shots` 导演顺序及各 Shot 局部区间排序，依据 `segments` 定位真实 `clips`。同一 Clip 的相邻连续源区间且无另行声音安排时合为一次取用，不在计划切点反复裁剪。必要声轨待补在对应 `notes` 写明 Shot、片段内时段、所需声音、可用音源或缺口；补对白另注明发声者、原文、声线依据及接入要求，供 `assembly` 对照处理。实际能力未经核实的后期方案不当作已有兜底。专业质量判断与技术覆盖分别成立。
