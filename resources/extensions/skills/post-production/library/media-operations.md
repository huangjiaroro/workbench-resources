# 媒体操作

按实际安装插件的 `media-assembly`、`media-inspection` 说明调用。常规剧集组装使用 `wb-media assemble`：整文件输入 `paths`（2–100 段）或已有明确区间输入 `segments`（1–100 段，path、startSeconds、endSeconds），两者互斥。单段整片可复用。保留原声；区间模式按真实帧边界对齐，记录实际 sourceRange、成片段起点、时长与哈希。工具拒绝不兼容媒体时如实报告，不靠静音或自行裁剪绕过。

按已确定的音频安排使用 `mix-bgm`，保留原声；明确交付的其他音频按准确位置使用 `mix-audio` 的 mix 模式。使用明确提供的参数或工具默认值。只读取必要的媒体参数与技术回执，不调用音轨提取或声音分析方法。音频缺口交主创协调。

需要观察相邻视频画面时，优先复用已有真实关键帧或聚合图。缺少合适画面可用 `wb-media inspect` 指定 `frameTimes` 与 `contactSheet:true`，或只传 `path` 与 `contactSheet:true` 自动取样；按实际采用区间选择接合附近的画面，不把源文件末帧误当作取用区间末帧。多个现有图片可用 `wb-media compose-images` 按需聚合。查看实际返回图片，不以抽帧成功代替观察，也不据此声称连续播放或声音已检查。

插件的其他能力保留供独立授权专项使用，不是常规组装的默认步骤。
