# Hub 操作

宿主工具与广场界面共用资源服务。先读取 sources；多个来源时明确 sourceId，分页沿 nextCursor 读取，不把一页当作完整库存。技能／插件 kind 为 skill／plugin；员工／组织另见 [模板操作](templates.md)。

| hub_query operation | 参数 |
| --- | --- |
| sources | 无；公开来源元数据 |
| search | kind、可选 sourceId、query、cursor |
| versions | kind、id、可选 sourceId、cursor |
| local | kind、可选 query、cursor；本机已获取与安装状态 |
| package | kind、id、version、可选 sourceId |
| updates | kind、可选 sourceId、cursor；不自动切换 |
| operation | operationId；按当前权限读取操作结果 |

hub_manage 写入均需要 operationKey、reason：

| operation | 参数 |
| --- | --- |
| local-update | kind、id、root、可选 instanceId、includeDependencies；preview: true 读取源码与当前目标，返回 expectedRevision、sourceDigest 和影响范围；preview: false 携带这两个值直接更新本地开发版，不访问 Hub |
| acquire | kind、id、version、可选 sourceId；获取包，不安装 |
| prepare-install | kind、id、version、可选 sourceId；返回 planId、fingerprint 与影响预览 |
| apply-install | planId、fingerprint、可选 allowCached |
| uninstall | kind、id、version、expectedRevision、可选 sourceId |

local-update 的 root 必须是用户绑定的组织资源源码目录；组织和员工指定准确 instanceId。includeDependencies 明确包含关联源码，技能／插件全局引用会受影响。核对预览列出的全局引用及方法变化；现有成员、任职和任务保留，有成员的退役岗位继续保留。预览和执行分别使用稳定操作键；执行只接受该次预览的 sourceDigest 与 expectedRevision。当前资源直接更新为 X.Y.Z-dev.N，源码版本保持原样。只替换已有资源或明确纳入的组织依赖；默认技能和插件通过普通资源流程维护。组合版本与实例定义一并提交。结果失败或未知时用 hub_query operation 查询原 operationId。

本地测试通过后由资源仓库工具从同一源码打包发布，按正常 Hub 计划采用正式版。正式版可覆盖同基线开发版；员工和组织的采用计划同时列出需恢复的准确正式依赖。

读取计划后检查版本、来源、摘要、脚本、引用和配置变化。应用时再次校验当前授权与基线，失效计划重新准备。未知结果查询原 operationId，不能换操作键重试。卸载保留历史任务所需准确包，但删除插件连接及秘密，重新使用需重新安装配置。
