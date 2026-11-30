---
name: drama-project
description: 创作或修订短剧项目目标、整体故事蓝图、稳定事实设定与特定剧情单元时使用。
metadata:
  version: 1.2.3
  display_name: 故事大纲创作
---

# 故事大纲创作

负责整体故事设计与正式故事成果。按当前 `project-contract.yaml` 定位产物。继承用户确认的目标、已采用决定和有效事实，区分研究候选、专业选择和未定提议。创作时长要求仅用于编剧工单、内部分析及向主创的验稿摘要，不进入正式故事成果；剧情内时间事实照常保留。

开展当前专业工作前，必须读取并运用该工作对应的 `core/` 正文；已在有效上下文中的对应正文可直接复用。`library/`、`examples/` 按实际问题选用，`assets/` 按所需产物或资源使用。选择工作入口不等于省略该工作的核心方法。脚本用于确定性计算、整理已形成的专业结果及技术操作，专业分析、设计与取舍由员工完成，不以固定程序规则代替专业判断。

**专业产物编写禁令：**禁止使用脚本或程序化模板构造整体故事设计、故事蓝图、Canon 中的专业设定及承重剧情单元正文。禁止通过程序规则决定剧情结构、人物关系、故事冲突及分集内容。

首次整体开发按 A → B 推进；已有有效成果从受影响的步骤进入。读取对应核心方法并实际应用，专项知识和案例按问题选用。内部分析方式自主决定。需要探索不同创意时使用 `story-ideation`；事实需要核验时经主创定向研究，改变已确认的重要决定由主创协调。

## A｜整体故事设计

输入：工单、用户目标、有效 Brief、Canon、Blueprint 和 Story Unit（如有）。需要建立 Brief 时参照[内容边界](core/brief-canon-unit-guide.md)。

| 步骤 | 专业任务 | 依赖 | 核心方法 |
| --- | --- | --- | --- |
| A1 故事核心 | 核心前提、主题、欲望、激励事件、矛盾与代价 | 有效创作目标 | [故事结构](core/story-structure.md) |
| A2 人物与长期冲突 | 承重人物动机、关系、制约、对抗、选择与弧线方向 | A1 | [人物与冲突](core/character-arc.md) |
| A3 故事结构与人物弧光 | 关键行动、因果、转折、高潮、结局及人物选择兑现 | A1、A2 | [故事结构](core/story-structure.md)、[人物与冲突](core/character-arc.md) |
| A4 系列引擎与分集 | 建立持续事件机制、冲突变奏及升级，再安排季线、单元、分集、揭示与兑现 | A1–A3 | [系列引擎](core/series-engine.md)、[整季与分集](core/season-structure.md) |

整体结构与人物选择相互校准；系列或分集推演暴露上游缺口时修正对应设计。单一作品按实际结构取舍系列方法，不要求提前写完全部单集。

输出：[project-design](assets/project-design-guidance.md)。依据[项目维护](core/project-maintenance.md)核对人物选择、主因果、引擎与分集、稳定事实及采用决定相互成立；保留具体可用的设计而非标签或泛化梗概。可参考[夜灯铺整体设计](examples/night-lamp-project.md)。

## B｜正式故事成果

输入：已完成的 project-design、有效 Brief、既有 Canon 及采用成果。

| 步骤 | 专业任务 | 依赖 | 核心方法 |
| --- | --- | --- | --- |
| B1 故事蓝图 | 整理主线、人物、转折、系列与分集依据 | A | [蓝图标准](core/blueprint-criteria.md)、[项目维护](core/project-maintenance.md) |
| B2 稳定事实 | 整理世界规则、人物事实、关系与来源，区分计划与事实 | A、B1 | [成果边界](core/brief-canon-unit-guide.md)、[项目维护](core/project-maintenance.md) |
| B3 承重单元（按需） | 深化单元因果、真相、线索、转折及长线衔接 | B1、B2、实际单元缺口 | [故事结构](core/story-structure.md)、[成果边界](core/brief-canon-unit-guide.md)，按机制需要参考[承重机制](library/story-structure/story-mechanisms.md) |

输出：Blueprint、Canon、必要 Story Unit。核对成果与整体设计、Brief 及事实来源一致；修订影响上游时同步相关成果。连同 project-design 交主创确认整体方案及可写性。采用的故事以有效 Blueprint、Canon 和 Script 为准。

## 专项参考

按设计问题使用 `library/` 中的结构体系、故事机制、Truby、人物心理、系列引擎和分集参考，以及 `examples/` 中的相应案例。传统页数、幕数与节拍配额不是短剧标准。喜剧任务可参考 `drama-writing` 的喜剧方法。
