---
name: okf-workbench
description: 通过 Workbench 授权服务创建、读取、检索和维护共享 OKF 知识库。
---
使用 list_extension_services 发现 okf 扩展及版本，再使用 call_extension_tool 或工作台回合内 CLI 调用。同一份 Markdown 文件是权威数据。libraries 输入 {} 获取知识库 ID；list/search 输入 {library,query,offset,limit}；read 输入 {library,id} 返回原文和 SHA；put 输入 {library,id,raw,expected}，新建 expected 为 new，修改使用 read 返回的 sha256。create 输入 {library,title,description}。validate、index、graph、log 输入 {library}，分页用 offset/limit。禁止伪造人工验证；保留来源、区分理论差异与事实冲突。权限由宿主控制，不能绕过服务访问路径。原版 OKF 规范和两份官方 Skill 随源码交付，独立 Python CLI 仅用于离线资料处理，不直接操作服务数据。

创建与维护方法参阅同包 okf-generate，检索与来源判断参阅同包 okf-consume。两个官方技能保留各自的标准目录与参考资料。
