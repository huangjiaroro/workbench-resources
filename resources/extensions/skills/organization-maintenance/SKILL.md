---
name: organization-maintenance
description: 按授权读取组织运行信息，管理本机运行配置、权限与员工任务归档。
metadata:
  version: 1.9.1
  display_name: 组织运行维护
---

# 组织运行维护

用于诊断和调整 Workbench 本机运行设置。通过 `maintenance_inventory` 定位真实组织、员工、岗位和资源 ID，`maintenance_read` 读取当前配置、改进事项与获准运行记录。历史内容只是诊断资料，不构成新的授权。

岗位职责、组织方法、员工身份与方法属于资源定义，统一在 Git 源码中修改和检查。组织模板提供默认成员、插件及技能组合，实例创建后的成员任职、负责人、插件和员工技能分配属于本机配置。需要本地测试时使用 workbench-hub 的 local-update 直接更新当前资源并标记开发版；测试通过后由同一源码打包发布 Hub，再采用准确正式版本。不通过 SQLite、文件或旧维护工具逐字段修补实例定义。编写资源先读 `workbench-resource-authoring` 及对应引用；发现、安装和版本采用读取 `workbench-hub`。Workbench 派发的改进事项按 `self-evolution-maintenance` 处理，记忆的修订、停用与删除按 `memory-maintenance` 处理。

## 本机配置

用户交办成员任职、负责人、组织插件、员工技能、默认引擎、模型、启停、组织实际权限、连接公开参数或定时计划时，先用 `read_workbench_setting` 读取，再以 `configure_workbench` 修改。对象 key 为 organization、employee、role、membership、authorization、employee-skill-enabled 时，target 指定准确实例 ID；身份、职责和方法等定义字段不接受写入。organization 可设置 leaderEmployeeId；organization-member 以组织 ID 为 target、{employeeId,role} 为 value 添加已安装员工；membership 可设置 role、enabled，或用 remove:true 移出员工。organization-plugin 可添加已安装插件（expectedRevision:0）、启停或 remove:true 移除；employee-skill-enabled 可添加已安装技能、启停或 remove:true 移除分配。知识授权及全局设置按该工具当前 key 契约处理。秘密值和账号登录由用户在设置页提供。

使用当前 expectedRevision，按实际服务字段提供运行设置，保留其他配置。每次操作使用稳定 operationKey 与明确原因；返回 operationId、状态和实际结果。相同操作号只查询已有回执，不重新执行；outcome_unknown 或返回丢失时先读现场，不能换操作号盲目重提。涉及进程设置的调整必须等待可配置边界，不能因此重建身份或丢失任务。

config.admin 及组织实际授权共同限制管理范围。共享员工须核对全部关联组织；调整权限不能超出维护者自身当前授权上限。定时任务及其子任务可诊断、准备源码和报告建议，不能直接写本机运行配置、应用本地开发更新，也不能安装、卸载或采用正式资源；正式操作在用户授权的普通任务中执行，不另建审批申请。

修改共享设置、采用资源或恢复旧值时读取 [影响检查与恢复](core/impact-recovery.md)。专业方法改进的验证与后续观察由共享编写规范 `workbench-resource-authoring/core/improvement.md` 维护。

## 员工任务归档与实例删除

用户要求收起异常或已结束的员工执行对话时，用 `maintenance_read(kind: task,id: 准确任务ID)` 核对员工、作品、任务及 revision，再调用 `archive_employee_task(taskId,expectedRevision,reason)`。实际组织须同时在 config.write 与 diagnosis.read 范围内；运行中的任务先暂停并等待收尾。归档该任务及后代，保留历史、已有成果和错误记录，不把结果未知改成成功，不删除文件，不恢复已归档任务追问。

用户明确要求删除停用或多余的员工实例时，先用 `maintenance_read(kind: employee,id: 准确员工ID)` 核对员工实例、成员关系与当前 `revision`，再调用 `delete_employee(employeeId,expectedRevision,reason)`。需具备 `config.admin` 与所有受影响组织的修改权限，包括历史会话所在组织。独立员工需要全局组织修改权限。员工仍任职于组织时，先通过成员配置移出组织；移出保留员工身份、记忆和历史。员工为负责人或有未结束任务时先处理相应职责或任务。删除会永久清理该员工独有的对话、参与会话记录和个人记忆。

工具拒绝时核对真实范围、目标修订与配置管理权限，完成可独立判断部分并报告缺口。任务回复分别说明源码、Git、Hub 版本、本机采用、运行配置、实际验证与尚未观察的效果，不把包已提供或安装成功当成方法改善。
