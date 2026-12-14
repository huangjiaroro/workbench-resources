# 能力扩展插件包

`plugin.yaml` 描述包、依赖和能力入口，使用格式 4，完整安装包沿用 `.wbplugin` 的 `gallery.json + payload/` 结构。CLI、脚本、可执行文件和 HTTP 客户端均可由插件自行选择；Workbench 不解释其运行参数或输出。组织加入后，所有员工通过本轮工具目录获得说明和入口。

```yaml
format: 4
id: example-tool
version: 0.0.0
name: 示例工具
description: 按输入资料执行本工具提供的工作。
docs: README.md
entrypoints:
  - id: cli
    path: scripts/tool.py
    interpreter: python3
    description: 命令参数与输出见 README.md。
    args: []
skills:
  - skills/example-method
ui: []
```

源码目录可用 `package.json.files` 列出安装包所需的真实文件或目录，不使用 glob；plugin.yaml 和 package.json 自动纳入。未声明时读取完整目录。导出、Hub 发布与 Workbench 本地更新共用同一选择规则。构建源码或大体积原始素材不必再与构建产物一起分发。

`main` 可选，指向包内构建后的 JavaScript 后端文件；`provides` 声明服务、数据作用域与方法的读写属性，实际服务由后端通过 Cordis 注册。清单不携带源码、页面正文或 Base64 资源。后端、前端、标准技能、CLI、素材和第三方依赖按需提供真实文件，纯工具或纯页面扩展不增加空后端。当前统一运行接入状态以 Workbench 实施计划为准，包校验通过不能视为服务已激活。

可选 `docs` 指向实际包内说明；未声明时使用清单作为发现入口。`entrypoints` 的 path 是包内相对路径，interpreter 可省略，此时文件本身为可执行入口。参数由 args 和说明共同表达；文档也可以描述系统工具或远程服务，不必都通过同一个适配层。`dependencies.packages` 记录随包携带的固定依赖，实际文件放在 `dependencies/<id>/<version>/<entry>`；`dependencies.extensions` 声明其他可安装扩展的 id、range 和可选 optional，`dependencies.runtimes` 声明 Node／Python 最低版本。服务消费单独放在 `consumes`，声明 provider、service、range、methods；宿主服务不是需要另行下载安装的业务扩展。插件可携带完整依赖；需要编译或安装命令时，声明可选 prepare。

`prepare` 声明包内 path、可选 interpreter、args 和 timeoutSeconds（默认 120，上限 600）。宿主通过 stdin 提供 `{packageRoot,targetRoot,platform,arch,runtimePaths:{node}}`；入口只读 packageRoot，将可运行程序写入 targetRoot，退出 0 表示完成。`commands` 声明 name、targetRoot 内相对 path、可选 interpreter。安装和切换版本时先准备，成功后采用，失败保留原版本；按包摘要、平台与运行时复用环境。Agent 的 PATH 获得对应命令目录，旧任务仍使用固定包。纯页面插件省略两项，不写空钩子。后端通过 ctx.packageRoot 读取程序文件，通过 ctx.toolsRoot 读取已准备的环境；业务数据只使用已授权调用中的 dataDir。准备阶段可检测已有运行环境，缺失时按固定版本及 SHA-256 下载独立环境，不更改系统安装。

准备代码不得读取个人账号配置或发起业务生成，连接只在实际调用时显式选择。不要将构建产物写回签名包，也不要要求员工读取 Workbench 源码或临时拼装提交／轮询脚本。环境损坏通过插件维护页修复；不能自动重新提交结果未知的外部任务。

`configuration.schema` 是可选的命名配置表单。配置独立于包版本；writeOnly 字段由宿主私有保存，员工通过本轮配置路径使用。也可以由 CLI 自己管理配置，无需声明此字段。多个命名配置不自动合并、换账号或推断默认值。

`ui` 可贡献组织或作品页面，声明 slot、entry、styles、scripts、height、contexts 与数据读取 permissions。页面使用现有宿主数据桥和 iframe 隔离；页面与 CLI 的执行方式分别约定。容器页可省略 entry 并声明 outlet。desktop.window 声明 owner、window、文件入口和准确动作，通过同一 RPC 调用自己的所有者服务。普通 CLI 插件不必声明 UI。

`integrations.embeddings` 是可选的宿主向量接口：声明 entrypoint 和 args。Workbench 调该入口时追加 --input、--output、--config、--output-dir；输入为 texts/inputType，输出文件为 model/dimensions/vectors。它只服务需要该集成的插件，不约束其他工具的命令或输出。

说明应交代用途、入口、所需环境、实际参数、结果位置和失败处理。长任务自行定义查询、取消与恢复；有外部副作用时说明怎样定位原任务。不要依赖已退役的工作台插件执行网关。

资源定义在获准的 Git 源码目录维护，使用资源仓库已有结构检查及适当行为验证。源码提交、正式发布和 Workbench 安装分别报告；本地开发测试与正式包采用统一使用 workbench-hub 的对应入口，当前资源直接替换；正式发布由资源仓库工具完成。

`skills` 为可选包内标准技能目录数组，每个目录必须含 SKILL.md，资料和执行资源遵循标准技能包目录分工。目录不得重叠，技能身份不得在同一插件内重复；Markdown 相对引用可使用父插件的共享资源，但不得缺失或越界。全部文件及执行标记参与父插件摘要和签名。组织启用后所有成员自动发现，按需读正文，不另建独立技能安装或员工分配记录。原生发现名称带插件命名空间，正文和脚本保留原包位置；相对路径以原始技能入口为准。工具、技能与依赖固定同一父插件版本，更新只影响新任务。recommendedSkills 只是外部推荐。
