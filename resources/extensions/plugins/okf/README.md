# OKF 知识库扩展

通过统一 .wbplugin 安装。后端、前端、官方技能与 Python 资源均为真实目录文件；不包含原始 ZIP 或 Manifest 内嵌程序。

Prepare 先检测本机 Python 3.10 及以上版本；WB_OKF_PYTHON 可明确指定解释器，指定失败会报错。未检测到合适解释器时，从 python-build-standalone 的固定发行版下载当前平台的独立 Python，校验完整 SHA-256，再安装到本扩展的工具环境。不会修改系统 Python、全局 PATH 或全局 pip。安装失败在插件管理中修复或重试 Prepare，不在知识库业务调用时安装。

vendor/okf 包含官方实现、Workbench 服务适配及 PyYAML；skills/okf-generate、skills/okf-consume 保留官方方法、脚本与引用，skills/okf-workbench 说明当前服务入口。业务资料由宿主授予的独立数据空间保存，升级和卸载保留知识库。

解释器来源：[python-build-standalone 固定发行版](https://github.com/astral-sh/python-build-standalone/releases/tag/20261208)。
