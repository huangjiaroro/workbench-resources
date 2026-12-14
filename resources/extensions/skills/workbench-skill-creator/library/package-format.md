# Workbench 标准技能包

唯一必需入口是 SKILL.md。使用 YAML frontmatter 的 name（小写字母开头，仅字母、数字和横线，最多 64 字符）与 description（触发场景和方法简介，最多 1024 字符）。metadata.version 为三段版本号，缺省 1.0.0；metadata.display_name 可写中文显示名。正文通过相对路径引用完整包内的资料和执行资源。目录分工按共享编写规范 workbench-resource-authoring 的 core/skill.md 编排。

```markdown
---
name: example-method
description: 根据当前需求执行示例方法，必要时运行包内脚本。
metadata:
  version: 1.0.0
  display_name: 示例方法
---

需要详细契约时读 library/topic.md；执行脚本 scripts/example.py，结果写入当前任务 outputs/。
```

资源定义在获准的 Git 源码目录维护，使用资源仓库已有结构检查及适当行为验证。源码提交、正式发布和 Workbench 安装分别报告；本地开发测试与正式包采用统一使用 workbench-hub 的对应入口，当前资源直接替换；正式发布由资源仓库工具完成。

Git 保存完整文件与修订；正式发布由广场分配不可变版本，改变正式包不能覆盖原字节。发布与全局更新分别记录。运行目录 .agents/skills/<name>/ 软链到对应完整固定版本。脚本使用本轮获准的本机执行权限，在 tasks/<taskId>/work 或 outputs 写结果；技能本身不授予 shell、服务或宿主文件权限。Workbench 引擎进程禁用 Python 字节码缓存，避免导入包内模块时改变技能内容。

只有声明专业方法所需能力时才增加可选 workbench.yaml：
```yaml
requiredCapabilities: [document.inspect]
```

技能可独立分配给员工，也可按同一标准目录随插件交付。插件携带技能使用 plugin.yaml 的 skills 目录声明，组织启用后全体成员可发现，版本与工具随父插件固定，不再单独安装或分配。技能不承载页面；页面、连接和工具生命周期由插件提供。脚本、跨平台或联网需求本身不决定必须做插件；需要一套工具与其配套方法统一安装和更新时使用 workbench-plugin-creator。
