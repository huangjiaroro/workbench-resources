# 编写方法

通过 `list_extension_services` 确认当前组织可用的 OKF 工具和版本。所有者先安装并启用 OKF，授予本组织使用及共享写权限。使用 `libraries` 查看现有库；新建时由获准人员通过 `create` 提供 `{library,title,description}`。知识库是插件维护的共享 Markdown，不是独立作品或原生知识快照。

制作过程可以在获准作品中整理附件和草稿。原生文件工具只读取本轮实际获准的附件与成果路径；PDF、图片和网页材料按实际可用能力取得文本。`concepts/<topic>` 讲概念和方法，`sources/<sourceId>` 说明来源；服务按概念 ID 保存 Markdown，维护 `index.md` 和变更日志，员工不直接操作插件的数据目录。

除入口和日志外，页面以 YAML frontmatter 开头，至少有非空 `type`，建议 `title`、`description`、`tags`、`sources` 和 `status`。示例：

```markdown
---
type: concept
title: 增量编译
description: 适用范围、步骤与失效条件
tags: [编译, 维护]
sources: [sources/compiler-guide.md]
status: draft
---
# 增量编译

先说明什么问题适用、需要哪些前提，再给出有依据的做法与限制。

依据见 [编译器使用说明](../sources/compiler-guide.md)。
```

先用 `knowledge-search` 查重并阅读相关全文，一个页面围绕一个可复用问题组织。摘录保持必要长度，综合结论写清依据，推论标明推论。来源页记录原件名称、附件 ID／实际路径、原始日期、所读范围、摘要和局限；共享链接只指向库内页面或可核验的 HTTP(S) 来源，不暴露私有附件和本机绝对路径。来源定位文字不意味着消费方能下载原件。

编辑在约定的成果目录交付草稿、依据和未决问题，负责人按组织方法审查。获准写入共享库时，使用 `put` 提供 `{library,id,raw,expected}`；新页的 `expected` 为 `new`，修改使用 `read` 返回的 SHA256。单篇正文上限为 48 KB，按实际内容拆分。服务记录生成者及变更，不允许模型伪造人工验证。

共享库写入后即可按现有授权读取。过程审查与临时笔记保存在任务目录，不混入知识正文。结构检查不能代替内容和来源审查。
