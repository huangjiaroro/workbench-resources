---
name: organization-resource-development
description: 在绑定的 Git 资源仓库中开发、验证与交付 Workbench 组织、员工、插件和技能时使用。
metadata:
  version: 1.1.0
  display_name: 组织资源开发
---

# 组织资源开发

以当前任务给出的 Git 仓库和目标资源为准。阅读仓库内的 AGENTS.md 和维护说明（若有），用 Git 核对当前分支、基线及已有改动。开发直接使用获准的工作树。通过清单定位文件和关联引用，保留任务范围之外的改动。

| 开发对象 | 源码入口 | 选择的方法 |
| --- | --- | --- |
| 组织 | `resources/packs/<id>/pack.yaml` | `workbench-resource-authoring` 的 `core/organization.md`，核对岗位、工作手册、员工和插件引用 |
| 员工 | `resources/employees/<id>.yaml` | `workbench-resource-authoring` 的 `core/employee.md`，按清单读取身份、个人方法和技能引用 |
| 技能 | `resources/extensions/skills/<id>/SKILL.md` | `workbench-skill-creator` 的包格式和校验要求，以及 `workbench-resource-authoring` 的 `core/skill.md` |
| 插件 | `resources/extensions/plugins/<id>/plugin.yaml` | `workbench-plugin-creator` 的包格式、连接和运行验证方法，核对同包命令、页面和配套技能 |

```mermaid
flowchart TD
    A["核对本次任务、获准仓库和已有改动"] --> B["按清单找到源码、有效参考和受影响引用"]
    B --> C["实现必要变更并运行相关结构与行为检查"]
    C --> T{"获准在本地验证？"}
    T -->|需要本地测试| U["按 workbench-hub 本地更新当前资源，标记开发版"]
    U --> V["以正常新任务验证实际效果并记录准确版本"]
    T -->|仅交付源码或无需本地测试| D{"实际结果满足验收要求？"}
    V --> D
    D -->|存在具体缺口| C
    D -->|满足或已明确验证范围| E["回传可审阅差异、验证和版本影响"]
    E --> F{"获准进入正式交付？"}
    F -->|按交办范围交付| G["提交 Git、发布 Hub 或采用准确版本"]
    F -->|本次交付开发成果| H["保留差异及结果供审阅"]
```

相邻类型的规则分别写入其所属资源。官方依赖按现有正式身份和版本引用，制作个人派生资源时记录来源与准确版本，采用可独立发布的 ID。检查结构、引用和行为所需的资料，以实际仓库、包和可用连接为准。本地测试按 `workbench-hub` 的 local-update 方法读取用户绑定的源码目录、预览准确实例和全局引用影响，再由具有资源安装及实际配置权限的员工执行。当前资源直接更新并带开发标识，不维护开发副本、草稿库或覆盖层；Git 负责源码历史。关联依赖仅在交办范围内明确纳入。已有任务沿用固定包，以正常新任务验证本地效果，记录任务、开发版本及实际回执。

测试通过后以同一份源码固定明确的文件和 Git 提交，打包发布 Hub，再更新本地为准确正式版本。Hub 正式包直接替换当前开发内容，不用手改数据库或仅移除版本后缀冒充发布成功。GitHub 远端操作读取组织已启用插件的工作流，Hub 版本采用按 `workbench-hub` 处理。回传实际变更、检查结果、未验证范围及本次交付达到的状态。
