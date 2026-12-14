# 员工与组织模板

kind 为 employee／organization。正式采用的定义来自 Hub 模板包，本地开发更新规则见 [Hub 操作](commands.md)；安装可保存多个版本，不会自动改写现有实例。创建和版本切换都要求明确授权和准确计划。模板不携带维护授权、秘密或连接实例。

先以 hub_query search／versions／package 核对来源与版本，再通过 hub_manage acquire、prepare-install、apply-install 安装准确包。

| hub_manage operation | 参数 |
| --- | --- |
| prepare-create | kind、id、version、可选 sourceId、name、workMode、employeeVersions |
| create-instance | planId、fingerprint、可选 allowCached |
| prepare-adoption | kind、instanceId、id、version、可选 sourceId |
| apply-adoption | planId、fingerprint、可选 allowCached |

所有写入需要 operationKey、reason。准备结果未 ready 时先按 dependencies 分别安装准确员工、技能和插件，不能自动替用户切换全局依赖。员工版本范围必须有界且声明语义，创建计划固定最终准确版本与摘要。

版本切换采用完整目标定义，不接受 fields。先核对全部定义变化、共享影响和依赖，再执行。保留实例身份、历史、引擎模型、启停、连接与权限；成员任职、负责人、组织插件与员工技能分配原样保留，目标默认清单不覆盖实例配置。新增岗位提供职责定义，不自动加入员工；有成员的旧岗位保留，空缺的退役岗位可移除。原组织创建且未独立换版的非共享员工可随组织更新方法；共享、替换或独立换版的员工单独维护。

计划过期、对象修订、安装状态、权限或依赖变化时重新准备。离线缓存必须明确允许，已知撤回与摘要冲突继续拒绝。卸载模板保留已创建实例。源码改进在 Git 仓库完成，应用不提供定义编辑或发布入口。
