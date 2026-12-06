# 媒体插件

提供 `wb-media inspect`、`wb-media assemble`、`wb-media mix-bgm` 、`wb-media mix-audio`、`wb-media thumbnail` 与 `wb-media compose-images`，组织启用后所有成员可发现两个配套技能，工具与技能随父插件统一版本。

检查输入：`{"path":"实际获准绝对路径","frameTimes":[0,1.5],"extractAudio":true}`。frameTimes 最多 60 个，必须在实际视频时长内；静态图像或纯音频不指定 frameTimes。extractAudio 需要实际音轨，提取第一条音轨到 PCM WAV。返回来源 SHA-256、实际媒体参数、请求及实际源帧时间、图片/音频路径和各自产物哈希。可选 `audioRange:{"startSeconds":1,"endSeconds":2.5}`，仅与 extractAudio:true 一起使用，按第一条音轨的相对时间裁取 WAV。多音轨选择、字幕、声音语义和全片动态检查未实现。

拼接输入：`{"paths":["第一段绝对路径","第二段绝对路径"],"audioPolicy":"preserve"}`。2 至 100 段，保持相同分辨率、帧率与方向；preserve 要求各段均有一致的音轨布局或均无音轨。mute 仅用于明确要求静音的方案。整文件模式不静默裁切、改变帧率或忽略混合音轨。使用 H.264 / AAC 导出 MP4，检查导出的时长和音轨，返回按输入顺序的来源哈希、段起点、源时长与真实结果。不同规格规范化、字幕压制及复杂转场不在拼接接口范围。

区间拼接（含单段裁剪）：`{"segments":[{"path":"第一段绝对路径","startSeconds":0,"endSeconds":3.5},{"path":"第二段绝对路径","startSeconds":1,"endSeconds":7}],"audioPolicy":"preserve"}`。1–100 段，paths 与 segments 互斥。时间相对于源视频第一帧；仅支持时间戳规则的定帧率视频，按最近帧边界对齐，空区间、超界、混合规格、保留原声时音视频起点不一致则拒绝。源音轨不足超过一帧或 0.05 秒（取较大）时拒绝；微小尾差以静音补至对齐长度。返回 requestedRange（原请求）、sourceRange（帧对齐范围）、startFrame/endFrame（左闭右开）、成片段起点与时长、实际输出参数。实际画面切点不由工具识别。

配乐混音输入：`{"videoPath":"已采用成片或粗剪 MP4 的绝对路径","tracks":[{"path":"音乐绝对路径","startSeconds":5,"durationSeconds":12,"sourceStartSeconds":0,"gain":0.2,"fadeSeconds":0.15}]}`。`startSeconds` 是实际成片时间，`durationSeconds` 是取用长度，`sourceStartSeconds` 默认为 0；`gain` 为 0–1 线性音量（默认 0.2），`fadeSeconds` 为每端淡入淡出时间（默认 0.15 秒，短区间相应缩短，可设 0）。支持 1–100 个音乐区间，可重叠或留白。拒绝超出源音乐或实际视频时长的区间，不自动循环、拉伸或补齐音乐。保留第一条视频原声（无原声时使用静音底轨），混入音乐并限制峰值，画面流直接复制，导出 MP4/AAC 立体声音轨。返回来源、实际采用参数、输出哈希及媒体检查结果。音乐音量和淡入淡出由后期依据配乐意图和已确定方案决定；不提供自动对白识别或自动压低音乐。使用 `wb-media mix-bgm --input <参数 JSON 绝对路径> --output-dir <outputs 绝对路径>`。

每次调用在指定 outputs 中建立独立目录，保留 result.json 或 failure.json。实际内容观察按调用任务需要，由当前可用工具和专业技能完成；工具的 coverage.viewed/listened 始终为 false。抽帧不等于看完整视频，音轨存在或提取成功不等于台词、音乐、声音质量通过。

依赖由 [固定清单](dependencies.lock.json) 锁定，来源为 [Descript 的 FFmpeg/FFprobe 静态发布](https://github.com/descriptinc/ffmpeg-ffprobe-static/releases/tag/b6.1.2-rc.1)，源代码与构建说明见 [上游项目](https://github.com/descriptinc/ffmpeg-ffprobe-static)。第三方构建说明和许可保存在 [notices](notices)。安装准备只下载已锁定文件、验证大小与 SHA-256、检查程序版本，写入插件独立环境；不读取连接或密钥、不修改系统环境。macOS arm64 与 Windows 10 22H2 / Windows 11 x64 使用相同接口；各平台实际验证范围由项目验证文档记录。

`wb-media assemble`、`wb-media mix-bgm` 与 `wb-media mix-audio` 的 FFmpeg 导出进程不设固定执行期限，适合长集数或高质量编码；任务暂停或取消仍会传递给子进程。检查和抽帧的单个外部命令保留 5 分钟保护期限。拼接由插件构建滤镜，不需要在 PowerShell 中手写 `[0:v]` 等输入标签。

## 指定音轨接入

`wb-media mix-audio` 复用 mix-bgm 的时间、来源及混音参数，每条 track 额外明确 `mode`：`mix` 保留原声并叠加，`replace` 将目标区间全部原声静音再接入源音轨（不是对白分离）。支持视频或音频作为音轨来源，取第一条音轨；默认 gain=1、fadeSeconds=0。replace 区间不得重叠，mix 可重叠；指定 gain=0 的 replace 可局部静音。replace 的淡入淡出只作用于新音轨，不恢复被静音的原声；原有环境声需由明确方案提供。时间量化到毫秒，超界拒绝。画面包直接复制，音轨统一为 AAC 立体声。返回 replacedRanges、输出时长、来源与哈希。不自动合成对白、识别说话人、验证口型或分析声音质量。

```json
{"videoPath":"采用视频绝对路径","tracks":[{"path":"来源音频或视频绝对路径","startSeconds":2,"durationSeconds":1.5,"sourceStartSeconds":0,"mode":"replace","gain":1,"fadeSeconds":0}]}
```

## 图片缩略及聚合

- `wb-media thumbnail` 输入 `{"paths":["原图绝对路径"],"maxEdge":768}`：1–200 张 PNG/JPEG/WebP/BMP/TIFF/GIF，maxEdge 为 64–2048（默认 768），保持比例、无裁剪、不放大原图，输出独立 JPEG（动态图片只取首帧）。透明内容不保留 alpha。每项返回 source 与 thumbnail（实际文件、尺寸、哈希）。
- `wb-media compose-images` 输入 `{"images":[{"path":"原图绝对路径","label":"CHAR-01"}],"maxEdge":3072}`：1–1000 张，支持直接路径字符串或 path/label 对象。默认 `pageSize:16`，可设 1–25，每页最多 5×5，按比例自适应布局，可选 `columns:1–5`；总览最大边 256–4096（默认 3072），较小画布自动降低密度。`pages` 包含每页实际输出和全局编号范围，单页保留 `output` / `layout`。默认 `thumbnails:true` 生成 768px 缩略图，可关闭或通过 `thumbnailMaxEdge` 调整。缩略图在同一 outputs 下按源 SHA-256 与尺寸缓存复用。保持比例、留边不裁剪。JPEG 总览的标签使用内置 ASCII 位图字体，支持编号、英文、数字和常用分隔符；中文等完整标签保留在回执中，图上使用序号及可显示部分，避免依赖宿主字体。回执包含每项 source、label、displayLabel、cell 与实际 output、布局及哈希。
- `inspect` 的 `frameTimes` 可选；仅传 path 时只读取媒体信息，传 `contactSheet:true` 且省略 frameTimes 时按实际视频时长约每秒一帧均匀取样（含首尾附近，最多60帧）；显式 frameTimes 仍按请求抽帧。`thumbnailMaxEdge:768` 可选，与非空抽帧时间一起使用。`frames[].path` 保留独立原始 PNG；缩略图附在 `frames[].thumbnail`；`contactSheet.pages` 指向分页 JPEG（单页也保留 `contactSheet.output`），标签为实际抽帧时间而非计划时间。所有派生文件位于该次调用 outputs，工作岗位根据回执保存或引用需要的文件，不覆盖原图。
- 抽帧优先返回不早于请求的第一帧；如果合法请求落在真实末帧之后，回退到最后一个可解码帧，`selection: "last-frame-fallback"` 标记该情况，保留实际时间与请求时间。超出媒体时长的请求仍拒绝。
- 原始抽帧成功后，缩略图或总览的单独失败记入 `derivativeWarnings`，包含类型、错误及相关源帧（如有）。原始帧及其他成功派生仍随正常 result 返回；只登记存在且对应的成功输出，缺失派生可通过独立命令补齐，无需重抽原始帧。取消操作、核心抽帧或来源校验失败仍作为失败返回。

以上是确定性媒体操作，不涉及生成模型、图片内容分析或强制自检；总览不是单帧参考图。
