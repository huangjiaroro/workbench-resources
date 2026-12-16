# Ollama 向量化

通过明确选择的 OpenAI 兼容 embeddings 连接生成向量，Workbench 的记忆语义检索通过公开 `ollama-embeddings.semantic.rank` 托管任务服务调用；默认不发送文本，须明确选中连接并批准 `semantic_rank`。独立检查可运行本轮 Node 解释器和插件入口：`workbench-cli.mjs probe --config <配置路径>`。`embed --input <参数文件> --output <结果文件> --config <配置路径> --output-dir <本轮 outputs>` 接收 texts/inputType，同步返回 model/dimensions/vectors；没有后台任务或轮询步骤。

输入与输出使用本轮准确目录，配置不输出正文。失败保留原错误，不换账号或服务。详细环境见 [README.md](README.md)。
