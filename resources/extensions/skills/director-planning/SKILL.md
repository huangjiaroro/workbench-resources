---
name: director-planning
description: 将锁定剧本转化为导演总体方案、完整表演设计、镜头及动态时序、背景音乐方案；用于整集导演规划或相应阶段的局部修订。
license: MIT
metadata:
  version: 1.4.8
  display_name: 导演视听规划
---

# 导演视听规划

Script 决定剧情事实、原文对白及关键动作，已有编剧设计提供人物动机与潜台词。只有锁定 Script 时从正文提炼戏剧意图，承重疑点交主创协调编剧。导演决定完整表演及其视听表达。自然时长由表演、发声与观看需要独立推导；工单或材料中的预设单集目标时长、段落预算、篇幅配额、市场推荐时长及模型生成长度不得作为规划或验收约束。剧情内时间事实照常处理。

开展当前专业工作前，必须读取并运用该工作对应的 `core/` 正文；已在有效上下文中的对应正文可直接复用。`library/`、`examples/` 按实际问题选用，`assets/` 按所需产物或资源使用。选择工作入口不等于省略该工作的核心方法。脚本用于确定性计算、整理已形成的专业结果及技术操作，专业分析、设计与取舍由员工完成，不以固定程序规则代替专业判断。

**专业产物编写禁令：**禁止使用脚本或程序化模板构造导演整体方案、表演设计、镜头设计及配乐设计的专业正文，包括将人工编写的数据记录通过循环或模板填充生成专业正文。禁止通过程序规则决定表演划分、观看路径、镜头边界、摄影设计、声画关系、动作先后及并行关系或动态时序。

首次整集规划按 A → P → D → M 推进；局部修订复用仍然有效且满足当前工作需要的前置成果；发现影响本轮工作的专业缺口时，先补齐相关设计并同步直接依赖，不重做未受影响的有效成果。各阶段按当前产物契约交付正式成果。先形成整体戏剧、视觉和空间基准，再完成可独立复排的完整表演；镜头设计以该表演为依据，先逐 P 确定观看路径，再综合设计动态画面、摄影、声画与时间，依据观看价值和摄影连续性确定 Shot 边界；配乐承接实际镜头设计。内部分析和记录载体自主决定，可以共享载体，但后续决定须以前序已形成的专业结果为依据，不把表演、镜头、秒数预填为同一组行，也不由程序按 P 序号推导 Shot。技术 Clip 和模型 Prompt 由视频制作人负责。

## A｜导演整体方案

输入：锁定 Script、适用视听要求，已有 episode-design、Canon、State 和正式资产按需继承。

| 步骤 | 专业任务 | 依赖 | 核心方法 |
| --- | --- | --- | --- |
| A1 戏剧理解与导演意图 | 逐场 Beat、人物意图、情绪、观众知情与表达重点 | Script、已有编剧设计 | [戏剧理解](core/directing-principles.md) |
| A2 视觉定调 | 整体视觉风格、世界光源、光影与色彩 | A1 | [灯光色彩](core/lighting-and-color.md) |
| A3 空间与状态基准 | 场景地标、出入口、初始站位、朝向、关系轴、移动条件、物件与逐场继承状态 | A1、A2、已有资产 | [场景空间](core/scene-geography.md)、[连续性](core/continuity.md) |

输出：[director-plan](assets/director-plan-template.md)。逐场表达、视觉、空间及状态相互一致，资产缺口明确；多人互动、复杂走位、道具交接或方位易混的场面必须建立可核对的空间基准，采用[俯视图或等价锚点文字](assets/scene-map-template.md)。

## P｜表演设计

输入：锁定 Script、有效 director-plan、已有 episode-design 及必要连续性依据。

| 步骤 | 专业任务 | 依赖 | 核心方法 |
| --- | --- | --- | --- |
| P1 视听具象化 | 逐场必须发生的事件、可见可听变化及关键结果 | A、Script | [视听具象化](core/visualization.md) |
| P2 人物表演 | 行动目标、语言意图、表演推进、互动反应与触发关系；长对白内的表演变化 | P1、A1 | [人物表演](core/acting-direction.md) |
| P3 场面调度 | 持续在场的人物、移动路径、站位、朝向、接触、持物与多人分工 | P1、P2、A3 | [场面调度](core/blocking-and-staging.md) |
| P4 完整表演编排 | 根据具体表演变化划分 P，编排完整动作、原文对白、同步反应及状态继承 | P1–P3、前场离开状态 | [表演序列](core/action-sequence.md)、[连续性](core/continuity.md) |

输出：[performance-plan](assets/performance-plan-template.md)。复排整场，核对原文覆盖、节拍颗粒度、长对白推进、触发与同步关系、动作因果、全场人物的进出与状态继承；不提前安排摄影、切镜或具体秒数。P 不等于 Shot。表演专项按需参考[动画](library/specialties/animation-performance.md)、[动作场面](library/specialties/action-choreography.md)、[特效动作](library/specialties/vfx-choreography.md)，案例见[破晓之刺表演](examples/dawn-assassination-performance.md)。

## D｜镜头规划

输入：锁定 Script、有效 director-plan 与 performance-plan。

| 步骤 | 专业任务 | 依赖 | 核心方法 |
| --- | --- | --- | --- |
| D1 观看设计 | 逐 P 明确表达重点、可见可听变化及其到达过程，形成覆盖完整表演的观看路径 | A、P | [表演到镜头](core/performance-to-shot.md) |
| D2 逐 P 动态画面演绎与镜头组织 | 取得有对白 P 的可靠估时，逐 P 综合设计景别、构图、机位、实际可见范围、运动、声画关系及动态时序，判断同镜延续或实际切点，推导自然时长 | D1、P、A3 | [对白估时](core/dialogue-timing.md)、[电影镜头语言](core/cinematic-language.md)、[剪辑语言](core/editing-language.md)、[动态画面演绎与镜头组织](core/dynamic-shot-design.md) |

输出：[shot-plan](assets/shot-plan-template.md)。按[覆盖与时序检查](core/coverage-validation.md)核对原文及 P 内实际表演转译、实际发声窗口、观看节奏、身体动作容量、摄影可执行性与计划连续性。所有有对白的 P 均核算；准确估时或实录可复用；中文首次估时或对白改变时实际调用[估时脚本](scripts/estimate-dialogue.mjs)。正式成果使用对应模板，实际填写专业内容而非摘要；正式镜头表以 P 的画面演绎为行单位，Shot ID 标识连续摄影；同一 Shot 的多个 P 使用同一连续局部时钟，新 Shot 从 0 起算。一个 P 跨镜时按实际动作或词句边界分行，保留原 P ID。镜内区间是当前行实际占用的 Shot 时间范围；各 Shot 自然时长按完整播放区间确定，重叠不重复计时。P 与 Shot 不按编号或行数自动映射。一句对白可跨镜连续发声，镜内允许多个表演变化。按实际播放关系汇总自然时长，不因外部时长目标缩减表演。案例见[破晓之刺镜头](examples/dawn-assassination-shots.md)，风格参考见[导演风格](library/director-styles/index.md)。

## M｜背景音乐规划

输入：有效 A、P、D 成果，已有采用画面时据实校准。

M1 完整配乐设计：依据[背景音乐设计](core/bgm-design.md)，确定配乐功能、情绪、风格、力度、起止变化及留白；不抢占关键对白、动作声、笑点或反转。

输出：[bgm-plan](assets/bgm-plan-template.md)。配乐范围及事件锚点与画面和表演一致，不阻塞画面采用和视频生产。实际音乐制作、对轨及混音归相应岗位。

## 交接

四阶段共享同一采用版本的空间、表演和连续性依据，返修同步直接依赖及受影响引用，不将旧镜号或旧状态当作新版依据。交主创验收实际成果、采用依据及未决事项。剧情事实或对白调整由主创协调编剧。
