# H3模式、接口与执行边界

输入是本次技术生成片段对应的导演 Shot 范围、完整实际 Prompt、真实素材、时长、依赖及本轮连接。画面、表演、参考和声音的通用方法见[画面与时序](../../../core/visual-prompt.md)、[生成策略](../../../core/generation-strategy.md)及[对白与声音](../../../core/dialogue-and-sound.md)。本页提供 H3 的模型适配知识。

## 模式与实际格式

按当前真实输入模式读取 [基础模式](base-modes.md)（T2VA、I2VA、FL2VA、L2VA）或 [全参考模式](full-reference.md)（Ref2VA）；Ref2VA 涉及对白、声源、切镜时也参考基础指南。ComfyUI 的多参考模式仅在实际工作流支持时按 Ref2VA 规则编译；首尾帧等其他模式使用对应完整指南与当前工作流的输入契约，不能只套某一模式的提示词结构。MiniMax CLI 的可用模式按实际插件预检判断。

Ref2VA完整提交subject_definitions、summary、retention_analysis、detailed_description、overall_soundscape、non_diegetic_music六章节，作为一个prompt字符串。画面描述使用英文，原文对白、歌词和可见文字保留原语言；本项目原文台词按正文保留。关于去BGM策略：根据组织规范，生成阶段不请求独立背景音乐，在non_diegetic_music章节中填入 N/A；对于没有音乐章节的模型模式，则不添加该字段。其他模式采用对应完整结构，不套用全参考模式的章节，也不只截取画面正文。

## 参考与当前工作流

采用结果的素材文件、上传顺序和引用用途随对应 Clip 的 prompt.md 保存，输入使用实际文件路径。`referenceImages` 的选择见 [生成策略](../../../core/generation-strategy.md)。图片／视频／音频分别匹配对应标签，角色与说话人对应按通用 Prompt 方法及官方指南核对；编号和引用不代替真实素材。多模态音频与画外音（`(S1)` 绑定、`says in an off-screen voiceover`、`while the character's lips remain completely closed`、跨镜头 `<scenetrans>`）遵循下文标签语法及[对白与声音](../../../core/dialogue-and-sound.md)的声源原则。

ComfyUI 的多参考与首尾帧工作流可能有不同的输入限制；按当前已安装的 `comfyui-operations` 或相应插件说明选择，不能假定某一入口支持全部参考类型。参考视频音轨与独立音频同时输入时，服务端合并和Audio编号顺序尚未验证；该缺口仅影响相关输入组合，使用前核对真实工作流，不构造含糊声音引用。

多视图设定板、服饰状态和参考冲突按通用 Prompt 方法与生成策略判断；前片实际状态由制作人在本技能生成前按需查阅，不因切换机位默认更换角色身份或声音。

## 参数编译与交接

调用前读取本轮准确插件说明和CLI帮助，并取得当次技术请求的长度限制。单次时长同时满足获准技术请求限制与真实工具／模式上限，相邻 Shot 的组合按[生产原则](../../../core/clip-planning.md#确定-clip-覆盖范围)确定。ComfyUI视频使用当前命令支持的durationSeconds、aspectRatio、referenceImages等输入，其他入口按各自契约。帧率、参考数量、模型、画幅和尺寸以当前工作流及实际接口为准，不将一个工作流的限制套用到所有H3入口。

作品需要精确16:9时核对真实输出的宽高比和尺寸。例如1024×576、1536×864均为精确16:9且宽高为32的倍数，但是否可选取决于当前工作流；出现黑边或重影时检查输出与剪辑设置，不仅凭尺寸承诺没有伪影。

核对完整字段、真实素材和时间安排后，回传实际 Prompt、参数、参考绑定与尚未解决的接口限制。实际提交、任务恢复、输出核对和 Production 记录由本技能后续步骤负责；参数检查只说明请求可编译，不证明模型已实现导演意图。

## ComfyUI 技术长度与输入

ComfyUI 视频请求通常以 12 秒以内为技术安排参考，连续表演确有需要且实际模式支持时可用 12–15 秒；15 秒为本组织该入口的单次制作上限，实际工具或工单限制更低时取更严者。该限制仅用于技术 Clip，不限制导演 Shot 或整集自然时长。h3-flex-fl 必需首帧、可选尾帧，不能同时使用多参考图/音视频；以实际插件说明核实。

## 镜头与时间戳
当一次生成包含多个 Shot 时，制作人按目标模型支持的分镜结构编译。各技术请求只编译其实际负责的 Shot/时间范围。以下为 H3 的适配语法；仅在对应模式支持时使用。连续 Shot 可明确 `Single continuous take throughout the entire Xs with no camera cuts`，并写明摄影机位置与持续运动，不新增切点。多镜头按下列方式表达：
* **时间戳绝对递增语法**：
  * 首个镜头不标注时间戳：`[Shot 1] The camera frames <Subject 1>...`；
  * 后续镜头必须以精确递增时间戳起首：`[Shot 2] At 00:02.500, the shot cuts to...`，保持时间顺序与区间互不重叠；
* **切机位动词标准库**：
  * 普通硬切统一采用：`the shot cuts to...`、`the camera cuts to...`、`the shot switches to...`、`the shot transitions to...`；
* **同号强绑定延续一致性**：
  * 全参考模式中在相关镜头内显式指认实际定义的主体引用，如 `<Subject 1>`、`<Subject 2>`，让模型注意力在镜头切换后依然牢牢锁定同一角色的五官面容与服装道具；
* **动作动量与受力真实传递**：
  * 忠实表达导演给定的发力、受力反馈和方向关系；不擅自添加“利落定势”或延长收尾。若模型输出改变了受力方向，应返修生成或反馈导演，而不是悄悄更改规划。

## 对白标签与跨镜发声
1. **对白标签隔离**：
   * 在使用 `<d>` 的模型模式中，声线、表演、运镜、声音方位等执行指令写在台词标签外，标签内只保存实际要说出的原文；
   * `<d>` 标签内部保留该段实际发声的原文、标点和语种标记（若模型要求），不夹带执行动作；不同模型是否使用 `<d>` 以对应适配资料为准；
2. **标点与停顿保留**：
   * 台词内的逗号、句号、感叹号、省略号必须完整保留，标点可能帮助模型理解自然停顿；不承诺某一模型必然准确还原语调；
3. **镜头切点对白过渡标记 (`<scenetrans>`，仅当模型需要且确实支持时)**：
   当锁定原文对白在技术生成中确实跨越 **不同 Shot 的切点**时，制作人按已采用 Shot Plan 的自然时长、对白估时及实际发声窗口安排，只有在当前模型接口明确支持并有实测依据的情况下，才使用 `<scenetrans>` 等特定过渡写法。若出现音频截断或重复，先检查原对白是否被错误拆分和时间容量是否足够；需要改变台词承载方式或镜头划分时返回分镜导演调整。不得靠重说后半句制造漏词或重复，也不得假定该标签能够实现跨独立 Clip 的音频连续：
   ```text
   [Shot 1] 温柔女声 (S1) says: <d>[Chinese] 当我们停下脚步，<scenetrans>去感受身边微小的美好。</d>
   ```

## 多模态参考绑定与请求映射

在提交模型生成前，制作人应完成**实际输入文件、模型插槽与发声者 ID 的映射检查**，采用结果的实际绑定保存在对应 Clip 的 prompt.md。`referenceImages` 的素材选择按[参考输入约定](../../../core/generation-strategy.md)执行，此处核对实际文件、模型插槽与声源标签的映射。下面仅为数据结构示例，不表示 `(S1)` 必然与 `<Subject 1>` 同号；模型是否允许这种编号及对应数组索引，按实际接口约定核验：

```yaml
request_bindings:
  visual_subjects:
    - slot: 1               # <Subject 1> 是当前请求内的编号，角色长期 ID 不变
      picture_slot: 1
      character_id: char-sienna
      asset_path: assets/characters/sienna_dress.png
    - slot: 2               # <Subject 2> = 卡特
      picture_slot: 2
      character_id: char-carter
      asset_path: assets/characters/carter_coat.png
  audio_speakers:
    - speaker_id: S1        # 本例 (S1) = 卡特，不等于 <Subject 1> 希拉
      character_id: char-carter
      audio_slot: 1
      voice_asset_id: voice-carter
      voice_path: assets/voices/carter_timbre.wav
  auxiliary_reference:
    - picture_slot: 3       # 仅示例：当前 Shot 需要一张可独立提供场景信息的空场景图
      asset_path: assets/scenes/empty_room.png
      usage: "环境参考：房间结构及光线；图内没有人物"
# 图片选择遵循生成策略；此例仅展示输入绑定结构。
```

当实际接口只接受整数秒时，按完整自然播放范围选择不小于所需时长且满足工具限制的最小支持档位（例如 3.5 秒请求 4 秒）。若无法容纳则依 Clip 规划重新选择技术范围。自然时序、对白、镜头边界不随技术档位改变；在 Prompt 中安排必要余量于可承接的起止位置，交接真实媒体时长和计划取用区间，余量不自动变成剧情，也不凭生成时长宣称切点正确。
