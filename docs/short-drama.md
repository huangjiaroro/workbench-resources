# 短剧组织：源码、协作与 Hub 维护

本页路径相对于本资源仓库。开发工具使用 `WORKBENCH_APP_ROOT` 指定应用项目，默认读取旁边的 `zero-point-workbench`。

本页面向资源维护者，说明源码、发布及安装采用关系，不属于专业员工的运行指引。专业方法以资源包正文为准，通用工具参数见[资源管理](https://github.com/huangjiaroro/zero-point-workbench/blob/v1.0.0/docs/resource-management.md)和[员工与组织广场](https://github.com/huangjiaroro/zero-point-workbench/blob/v1.0.0/docs/organization-gallery.md)。实际版本从源码、所选 Hub 和本机采用记录分别核实。

## 先区分三种对象

| 对象 | 权威位置 | 修改或发布的含义 |
| --- | --- | --- |
| 源码定义 | `resources/packs/short-drama`、`resources/employees`、相应技能目录 | 开发中的内容；保存源码不等于发布或升级本机 |
| Hub 正式模板与能力包 | 明确来源、发布者、资源标识、正式版本及摘要 | 供他人下载安装；发布组织不自动发布员工或技能 |
| 本机实际组织与员工 | 工作台持久化配置、模板来源和采用记录 | 有独立实例 ID、定制、权限与历史；安装模板不等于已采用 |

下载的 `short-drama-bundle-vX.Y.Z.zip` 是源码交付集合。组织、员工、技能分别映射到现有源码，核对新增、修改、删除和相对链接；它不是上传一次就更新全部资源的 Hub 组织包。v5.8.34 为组织、员工与技能源码集合，附 MiniMax CLI、ComfyUI、Media 三个插件的配套技能及原技术源码。工作室插件不附、不改；无配套 Skill 的作品资料插件沿用现有安装，组织原有插件引用保持不变。本次省略不代表卸载。两项应用内置技能 project-coordination、memory-management 只保留员工原引用，不随组织源码分发，不覆盖应用版本。知识资料作为独立交付物，未来由 Workbench 知识库插件统一导入、发现与访问；专业技能不绑定知识库目录、名称或查询命令。不假定知识库插件已经实现。

使用 `pnpm bundle:pack --no-desktop` 从当前源码生成交付集合；构建先在临时目录校验组织、员工与技能，成功后替换 `dist/short-drama-bundle/` 并生成 ZIP。缺少源码依赖或结构不合法时停止并保留原目录，不沿用旧包内容。正式发布及已有实例更新见[一键同步](#一键同步)。

源码组织版本、员工定义版本、技能开发版本、Hub 正式版本各自管理。源码包版本不作为判断 Hub 正式版本的依据；正式版本由 Hub 分配。回取核验正式完整包后按[应用资源约定](../README.md)同步扩展源码，不只手改版本号。

## 资源身份：沿用原有发布关系

这套组织在源码和 Hub 中均使用 **`short-drama`**。发布者 `huangjiaroro` 记录在 Hub 的发布者字段中。同步命令用清单中的资源 ID 查询同一 Hub 的正式版本。

| 岗位 | 源码与 Hub 员工标识 |
| --- | --- |
| 主创 | `project-lead` |
| 编剧 | `screenwriter` |
| 创作研究员 | `creative-researcher` |
| 视觉设计师 | `visual-designer` |
| 分镜导演 | `storyboard-director` |
| AI 视频制作人 | `video-producer` |
| 音乐制作人 | `music-producer` |
| 后期制作人 | `post-producer` |

技能和插件按各自的资源 ID、发布者和来源核对。

发布前从当前配置的 Hub 列出资源及全部分页，核对来源、发布者、标识、版本历史和本机来源记录。用猜测的标识查询得到 404，不能据此认定资源从未发布；同名卡片也不能证明同一资源。若已有资源的更新预览显示“首次发布”，先核对目标身份与历史匹配，避免创建平行模板。

本机组织实例 ID 只用于定位该机器已有组织，不进入分发包。本机 `sourceId` 同样不能作为跨机器身份；实际来源和信任信息从工作台读取，不在文档中保存令牌。

## 修改内容放在哪里

| 要修改的内容 | 源码入口 |
| --- | --- |
| 组织岗位组合、员工定义引用与插件清单 | [pack.yaml](../resources/packs/short-drama/pack.yaml) |
| 团队协作与交接 | [组织工作方法](../resources/packs/short-drama/playbook.md) |
| 各岗位在本组织中的职责 | `resources/packs/short-drama/{role}.md`，例如 [director.md](../resources/packs/short-drama/director.md) |
| 产物目录约定 | [artifacts.yaml](../resources/packs/short-drama/artifacts.yaml) |
| 员工通用身份、个人方法与默认技能清单 | `resources/employees/{定义标识}.yaml` 及其引用的 Markdown |
| 故事构思、创作与专业审核 | `drama-project`、`drama-writing`、`story-ideation`（本组织实际安装清单以 `pack.yaml` 为准） |
| 导演四份成果设计、视频制作、后期 | `director-planning`、[video-shot-generation（含 Prompt 编译）](../resources/extensions/skills/video-shot-generation/SKILL.md)、[post-production](../resources/extensions/skills/post-production/SKILL.md) |

完整依赖以组织和员工定义为准，表格不是额外的安装清单。组织管分工与交接，员工身份明确职责和职业标准，个人 PLAYBOOK 表达工作态度与协作方式，技能管核心专业能力与方法；独立知识库管通用理论、作品研究与案例；插件管确定性技术操作，Memory 管有条件的经验与偏好，项目管实际作品事实与成果。同一要求在所属位置维护，其他位置按需引用。修改前按[资源编写规范](https://github.com/huangjiaroro/zero-point-workbench/blob/v1.0.0/resources/builtin/skills/workbench-resource-authoring/SKILL.md)检查归属。

`artifacts.yaml` 是组织模板中的目录约定源码；执行时宿主将当前作品目录约定写入会话根目录的 `project-contract.yaml`。员工从该会话文件解析 `${WB_PROJECT_ROOT}/artifacts` 下的产物路径。

短剧组织模板引用员工定义，不重复配置岗位的技能清单。主创只安装本职的协调、记忆与共创方法；了解专业员工能力时先查询成员职责，必要时用 `get_organization_employee` 获取该员工的技能目录，并以返回的准确摘要和包内路径读取方法。查阅支持共创、派工和审阅，不改变专业执行归属，也不向主创安装被参考的技能。宿主工具负责读取资料，受限执行模式无需访问其他员工的会话目录。

员工定义被多个组织引用时，还要检查其他 `pack.yaml` 的准确版本引用，避免引用不存在的定义导致加载失败。只同步相关定义与必要引用，不因此升级其他实际组织。

## 日常讨论的共同理解

主创与用户共创、定方向和委派。编剧完成单集正文与 State 后自检，导演完成画面规划后自检，随后均由主创直接验收并决定采用。有具体问题需要额外专业意见时，主创委派合适的专业员工定向分析。原作者负责返修，主创验收修订。完整方法以[组织 PLAYBOOK](../resources/packs/short-drama/playbook.md)为准。

工单与共同背景由`project-coordination` 技能指导，维护必要上下文，具体专业方案交作者发展，保留用户决定与团队采用方案的真实来源。编剧的整体开发和单集专业方法分别以 [drama-project](../resources/extensions/skills/drama-project/SKILL.md)、[drama-writing](../resources/extensions/skills/drama-writing/SKILL.md) 为准，导演总体、表演、镜头与 BGM 统一以 [director-planning](../resources/extensions/skills/director-planning/SKILL.md) 为准；按真实依赖与专业方法开展工作；知识库按问题自主发现，不要求全包通读或逐场重读，专业方法和设计深度不在工单复制。

| 成果 | 负责人和用途 |
| --- | --- |
| `brief` | 用户目标、作品定位、有效要求与授权范围；不复述故事 |
| `blueprint` | 编剧的完整故事蓝图，保留人物发展、冲突、因果、系列机制、关键取舍与分集规划 |
| `canon` | 稳定人物、世界规则、能力边界及固定空间等事实；未来事件归 Blueprint |
| `story-unit` | 按需深化承重单元，非通用必交产物 |
| `episode` / `episode-state` | 单集正文与精简续作状态；设计及内部草稿由编剧自主管理 |
| `director-plan` / `performance-plan` / `shot-plan` / `bgm-plan` | 分镜导演交付的四份视听设计文件；创作可共同演进，Shot Plan 每个实际镜号独立记录一次、以单镜自然时长及局部时序为准；导演切点在镜头规划内；画面规划自检后交主创验收，无需等待 BGM；局部返修只更新受影响内容 |
| `video-production` / `clip-prompt` | 视频制作人维护 production.json 当前 Clip 顺序、Shot 覆盖及取用范围；各 Clip 目录保存正式视频、实际 Prompt 和必要关键帧 |
| `music-track` | 按需要承接 bgm-plan 的配乐意图，结合当前实际时序生成配乐并记录音乐版本；由后期按真实时序剪入和混音，不强制每 Shot 一首 |

全组织声音按设计生成，仅核对实际媒体文件及必要技术参数，不开展音频内容检查。常规后期按当前 Production 的采用顺序与明确区间组合视频，保留原声并按已确定的音频安排接入曲目或已交付音轨，在 `assembly` 记录真实时间轴与导出。不自行重新剪辑、音频分析或修复；可按需使用已有或补抽的关键帧、聚合图观察明显相邻画面衔接问题，源片问题交主创协调。主创依据实际输出、采用范围及已知缺口决定采用。

Shot 是连续摄影镜头，素材 Clip ID 属于视频制作人。导演按叙事与表演需要决定镜头边界，制作人按实际模型能力安排技术生成并独立索引；技术执行不修改已审定的导演设计，需要改变时交回导演修订。

以连续表演的实现质量与真实模型能力安排 Clip；强连续依赖的相邻 Shot 在实际模式可承载时优先考虑共同生成，必要时精确技术拆分与状态承接。不默认一 Shot 一 Clip，不为合并压缩自然时序。当前 Clip 的范围、参考、模式和 Prompt 可共同演进，真实生产按实际依赖自主组织生成、观察、修订与登记。技术长度以 `video-shot-generation` 模型适配方法和真实工具能力为准。本组织出图优先员工原生能力，受限后使用获准插件，具体顺序见[制作插件选择](../resources/packs/short-drama/playbook.md#制作插件选择)。

本页只作沟通摘要，正式产物的专业结构与记录方法分别由 [director-planning](../resources/extensions/skills/director-planning/SKILL.md) 和 [video-shot-generation](../resources/extensions/skills/video-shot-generation/SKILL.md) 的技能入口导航。

## 一键同步

先启动 Workbench，在设置中确认原来的 Hub 来源已启用。准备该发布者的令牌文件，令牌须有 `read`、`upload`、`publish` 权限和相应包的授权。令牌文件留在仓库外，限制为当前用户可读。提供当前工作台数据目录、来源 ID 及现有组织实例 ID。

```sh
pnpm sync:pack --pack short-drama \
  --data-dir /工作台数据目录 \
  --source-id 来源ID \
  --token-file /发布令牌文件 \
  --instance-id 组织实例ID
```

如果所选来源已在 Workbench 保存为公网 HTTP 地址，运行时附加 `--allow-http`。这会通过明文 HTTP 发送发布令牌，预览也需要认证。脚本仍核对已保存的 Hub 实例标识和签名公钥。

上面的命令预览需发布的包、线上基线和已有技能引用。核对后在同一条命令末尾加 `--apply`，执行发布、下载安装和原位切换。组织及员工模板默认分配补丁版本，需声明其他变更等级时用 `--release-type minor` 或 `--release-type major`。

扩展技能按源码发布，内容一致的正式包复用。员工引用准确技能版本，组织引用准确员工版本。插件引用已有正式包，优先使用同一 Hub 的本机已安装版本。内置技能随 Workbench 应用交付，修改内置技能时更新其版本并随应用打包，组织包引用对应的内置能力。岗位权限、连接和用户执行配置由本机采用服务管理，源码清单中的默认引擎或模型不作为正式员工模板字段发布。

新增资源确需首次发布时，核对标识后加 `--allow-new`。技能当前版切换可能影响其他员工，命令会列出引用并要求用 `--allow-global-switch` 明确允许组织外影响。组织岗位、成员或发布来源不符合当前原位升级条件时，Workbench 会拒绝切换。

Hub 和本机逐包提交，日志输出各包版本、摘要以及发布操作号。中断后先核对原发布回执及本机已应用的安装计划。再次运行时会复用相同内容的正式发布；线上基线在准备期间变化时会拒绝提交。文档和技能源码改动由 Git 管理，命令从当前工作目录的源码读取内容。

## 完成时核对与回报

- **源码**：列出实际改动，检查完整包、Markdown 链接、脚本入口和组织／员工引用；文档修改运行 `pnpm check:docs`，其他检查按实际变更选择。
- **Hub**：查询真实远端记录，报告来源、组织和员工标识、准确正式版本及依赖；回取完整包核对文件、摘要和执行标记。确认没有误建同名平行资源。
- **本机**：分别检查已安装版本、已采用版本与实际内容／定制；核对原身份、成员、设置及作品保留。`modified` 标志反映与模板有差异，需读取具体差异，不能直接当作损坏或覆盖理由。
- **验证边界**：源码检查、正式发布、本机采用、客户端构建、安装包升级和真实创作效果分别陈述。结构检查通过不能证明真实导演或生成质量。

误发平行资源时，先修复并核验原资源的发布与采用关系，再按用户授权撤回错误资源、取消其本机模板安装资格。保留审计、历史准确包和未知提交的恢复证据，不连带删除原组织或作品。

以后可直接这样提出维护任务：

> 按 `docs/short-drama.md` 维护原短剧组织。以本次指定源码为准，核对原 Hub 身份和实际差异，完成已授权的发布及本机原位升级，保留已有员工、组织、设置和作品；分别报告源码、Hub、本机结果及验证边界。
