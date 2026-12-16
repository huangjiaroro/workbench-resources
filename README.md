# Workbench 资源

这里维护 Workbench 的团队 provider、插件和技能源码，也保留旧组织包的业务资料供离线检查。

| 资源 | 定义入口 | 内容 |
| --- | --- | --- |
| 团队工作区 provider | [短剧团队](resources/extensions/plugins/short-drama-team/plugin.yaml)、[研发团队](resources/extensions/plugins/engineering-team/plugin.yaml) | 以独立插件交付；安装后通过团队导航创建工作区 |
| 旧组织模板（离线资料） | [`resources/packs/<id>/pack.yaml`](resources/packs/drama-commercialization/pack.yaml) | 组织简介、岗位、员工定义 ID 和版本、组织插件引用，以及同目录的岗位指引、组织工作手册和成果目录约定。岗位简介默认使用员工简介，有组织专属职责时可在岗位上填写 `description` |
| 员工 | [`resources/employees/<id>.yaml`](resources/employees/screenwriter.yaml) | 员工身份、工作手册和执行偏好，引用的 Markdown 一并维护；不声明技能绑定 |
| 插件 | [`resources/extensions/plugins/<id>/plugin.yaml`](resources/extensions/plugins/github/plugin.yaml) | 连接字段、命令入口、使用指引和插件自带技能。连接值与密钥由 Workbench 管理 |
| 业务扩展 | [OKF](resources/extensions/plugins/okf/README.md)、[定时任务](resources/extensions/plugins/workbench.schedules/README.md) | 同一插件规范下的真实后端、页面、技能和业务资源，由 Cordis 运行 |
| 独立技能 | [`resources/extensions/skills/<id>/SKILL.md`](resources/extensions/skills/drama-writing/SKILL.md) | 技能标识、版本、方法和配套资料。需要声明能力时使用同目录的 `workbench.yaml` |

第一方技能和插件与其他资源在本仓库维护。应用通过默认资源清单从 Hub 获取技能和插件的准确版本；引擎扩展自行声明和准备其厂商客户端。模板依赖引用具体发布来源、版本和摘要。

编写资源时参考应用项目的[员工、组织与技能编写规范](resources/extensions/skills/workbench-resource-authoring/SKILL.md)和[插件包规范](https://github.com/huangjiaroro/zero-point-workbench/blob/v1.0.0/docs/plugin-packages.md)。字段类型、校验和加载行为以应用项目的[资源加载器](https://github.com/huangjiaroro/zero-point-workbench/tree/v1.0.0/packages/resource-loader/src)为准。

Git 记录源码改动。资源通过独立发布流程进入 Workbench Hub，用户在 Workbench 内安装所需版本。开发测试可通过 Workbench 开发页或获准员工的本地更新入口直接替换当前资源并标记开发版，不维护开发副本；Git 管理源码历史。测试通过后从同一份源码通过本仓库的同步命令发布，Workbench 再更新本地为正式版本。已创建的组织、用户定制、成员授权、连接值和任务历史保存在 Workbench 内。

旧组织包仅作为历史源码集合，仍保留岗位职责、组织协作方法及团队专业技能引用，可通过 `bundle:pack` 离线归档。它们不是新团队的安装入口；归档成功不表示已发布或可创建工作区。


## 引擎插件

四个引擎位于 `resources/extensions/plugins/{codex,antigravity,claude-code,minimax-code}`，各自维护协议适配、认证、模型与页面。Workbench 维护通用 SDK、Cordis 注册、权限、任务及安装生命周期，不在运行时读取资源源码仓库。

- `node scripts/package/build-engines.mjs` 更新包内固定 SDK、依赖与页面文件；扩展主清单只声明真实入口。
- `node scripts/maintenance/check-engines.mjs` 检查实际包内源码与 SDK 类型。
- `node scripts/package/export-plugins.mjs` 导出统一 .wbplugin；引擎与其他插件使用同一发布、安装和授权入口。
- 默认 CLI 由插件 Prepare 按固定版本锁下载、校验并原子准备。已有外置 CLI 路径与账号设置由宿主持有。开发工具 `prepare-engine-clients.mjs` 用于准备锁定厂商客户端；真实账号、模型及媒体调用另需授权。

## 开发环境

使用支持直接执行 TypeScript 的 Node.js 24 或更新版本。建议将本仓库与 `zero-point-workbench` 放在同一父目录，先在应用项目安装锁定依赖。其他目录布局可设置 `WORKBENCH_APP_ROOT` 为应用项目绝对路径。工具复用应用中的资源加载、分发格式及 Hub 客户端实现，格式验证以应用当前代码为准。

所有以下命令在本资源仓库执行。插件完整包导出和涉及固定工具依赖的回归先执行 `pnpm prepare:plugins`，准备结果由 `.gitignore` 排除。

| 命令 | 用途 |
| --- | --- |
| `pnpm build:schedules` | 检查目录式定时任务包的声明与真实入口 |
| `pnpm build:okf` | 检查目录式 OKF 包及三个真实技能目录 |
| `pnpm prepare:plugins` | 准备插件源码声明的固定发布依赖 |
| `pnpm export:plugins` | 导出 `dist/plugins` 下的完整插件包和索引 |
| `pnpm export:skills` | 导出 `dist/skills` 下的完整技能包和索引 |
| `pnpm bundle:pack --pack drama-commercialization` | 校验组织及其员工、技能依赖，生成源码集合与 ZIP |
| `pnpm sync:plugin --plugin <id>` | 发布团队工作区 provider 插件；旧组织模板发布及采用命令 `sync:pack` 已退役。 |
| `pnpm sync:skill --skill <id> --apply` | 发布单个技能并更新本机当前版本。已分配该技能的员工在新任务中使用新版 |
| `pnpm sync:plugin --help` | 预览插件发布与本机更新。准备插件依赖后，按范围选择 `--apply` 或 `--apply --publish-only` |
| `pnpm check:hub-sources --data-dir /绝对路径/工作台数据 --source-id 来源ID` | 只读比较技能、插件、员工、组织源码与 Hub 正式完整包，并检查准确依赖；可用 `--pack ID,ID` 限定组织及依赖 |
| `pnpm test` | 验证组织打包、重建失败时的原包保留以及作品资料插件界面 |
| `pnpm check:docs` | 检查资源和维护说明的本地链接与标题引用 |

源码提交、正式发布、版本切换及真实服务调用按每次任务的明确授权执行。连接账号、秘密值、组织实例和采用计划由 Workbench 的持久化及宿主接口管理。

## 扩展分发

所有插件使用格式 4 的 `plugin.yaml` 与统一 `.wbplugin`。清单只声明能力和入口；代码、页面、技能和依赖均为真实文件。`package.json.files` 可列出发布需要的文件或目录，源码编辑目录不必重复打入安装包。导出、发布与宿主本地更新共用同一文件选择规则。

执行对应构建命令后运行 `export:plugins`，`dist/plugins/index.json` 记录准确包摘要。`sync:plugin --plugin <id>` 默认预览；获准后 `--apply` 发布并采用，或加 `--publish-only` 只发布。版本与发布状态以 Hub 的正式包及验证回执为准，源码包导出不等于已经发布。

应用随包默认 bundle 只声明正式准确依赖，从 Hub 获取资源；保留用户的版本、启停和卸载选择。可执行后端由宿主批准完整包摘要。统一格式的正式发布、默认 bundle 固定版本和 Mac／Windows 安装包验收仍待完成。

## 组织维护

- [项目维护者的岗位与源码维护](docs/project-maintainers.md)
- [知识库制作组织与依赖](docs/knowledge-production.md)
- [短剧创作组织及已有实例更新](docs/short-drama.md)
- [研发工程部的岗位、依赖和打包](docs/engineering-team.md)
- [短剧运营中心的维护与打包](docs/drama-commercialization.md)
- [导演方法参考来源](docs/director-method-archive/sources.md)

短剧创作与研发工程团队使用独立团队扩展，不再使用组织模板：[短剧](docs/short-drama.md)、[研发](docs/engineering-team.md)。
