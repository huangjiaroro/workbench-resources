---
name: engineering-handbook
description: 研发项目的岗位、工程协作方法、成果及检查证据。
---
从 [团队方法](playbook.md) 确认目标、范围及验收。按职责读取 role-*.md；[产物契约](artifacts.yaml) 给出阶段证据。代码、文件、Git 与 CI 一律从当前真实项目读取；没有运行记录不是通过。

仓库与 CI：在工程对话发现 GitHub 扩展的 github_repository、github_pull_request、github_pr_checks，直接调用已选连接。核对 PR 编号和 checks 的状态及结论；未配置连接、无记录或调用失败都不能标记通过。
