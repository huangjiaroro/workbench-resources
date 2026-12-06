# 对白、声音与声画关系

声学转译应以导演给出的发声者、声线、情绪节拍和声音位置为依据；必要时补充适当的语速、气息、重音等模型可执行描述。抽象情绪词可用于辅助理解，但不能替代导演指定的声学特征。明确区分**画内对白、画外发声（Off-screen Dialogue）与非剧情旁白（Narration / Voice-over）**，不能仅凭画面是否出现人物而改变对白性质。

## 声源位置、可见口型与人物唯一性

按 Shot 的局部时序及关联的完整表演定位原文对白，并结合 Shot Plan 的人物可见性/空间方向与实际技术生成范围区分，不以“有没有正面口型”判断是否属于旁白：

- **画内现场对白（口型可见）**：发声者出现在画面且嘴部可见，按导演要求绑定人物、台词和自然口型；正常正反打可在相应 Shot 切换可见的发声者。
- **画内现场对白（全程背影或口型不可见）**：人物仍在场景、仍是唯一声源，画面只呈现其背部、遮挡或其他既定视角；不得为了发声生成该角色的正面副本、强行转身或增添镜头。**没有可见口型不等于没有对白，也不等于旁白。**
- **同场画外对白（Off-screen Dialogue）**：发声者在场景中但不在当前画幅内，声音可与可见人物的反应同在；不应把声音绑定给听者或凭空生成一个说话人。
- **非剧情旁白（Narration / Voice-over）**：按导演已确定的叙述性声音处理，不自动套用于前两种现场对白。

对于全程背影或画外发声者，利用模型支持的声源表达和参考绑定实现原定对白，保持角色身份与画面人数。模型能力不足时交主创协调实现方案；不自行省略原定对白或安排未经确认的后期补声。

模型支持发声者编号或音色输入时，逐一核对角色 ID、音色素材与音频槽位；**不能从画面人物顺序推断声源**。具体编号及标签按实际接口使用；画面中可见的非发声者不承担该句口型。具体语法按模型适配资料，不将示例强制用于所有工作流。

## 七类常见情绪具象声学词库
声学描述遵循公式：
$$\text{有效语气描述} = \text{声线物理特征} + \text{语速节奏} + \text{呼吸与气息} + \text{具象情绪微线索}$$

不要**仅**使用空洞情绪词（如“愤怒地吼道”“悲伤地哭诉”）来替代声学信息。下表是按导演意图可选择的辅助声学措辞，不要求每句话机械套用，也不允许擅自改变导演指定的声音表现：

| 情绪类型 | 英文声学描述模板 | 物理声学特征与听觉线索 |
| :--- | :--- | :--- |
| **1. 委屈 / 压抑** | `in a fragile, slightly trembling voice with a subtle nasal tone and audible caught breath` | 声线发紧微颤、轻带鼻音、尾音发虚、吸气声明显 |
| **2. 愤怒 / 暴烈** | `in a harsh, gravelly voice with heavy, aggressive emphasis and rapid, tense cadence` | 声线粗粝低沉、重音前置、语速骤快、咬字发力 |
| **3. 冷淡 / 决绝** | `in a flat, detached, and steady tone with crisp, resolute enunciation and no trailing inflection` | 语调平直无起伏、吐字清晰决断、音量中等偏轻、无多余拖音 |
| **4. 温柔 / 抚慰** | `in a warm, soft-spoken voice with gentle breathiness and a relaxed, melodious cadence` | 气声偏重、语速舒缓轻柔、尾音自然下落 |
| **5. 紧张 / 慌乱** | `in a hurried, breathless tone with sharp, uneven pauses and a tense, rising inflection` | 语速断续、频繁短促换气、句间停顿不自然、尾音上扬 |
| **6. 嘲讽 / 讥笑** | `in a mocking, condescending voice with a slight sneering nasal exhale and deliberately drawn-out vowels` | 尾音轻蔑上挑、带轻微鼻息冷笑、字句间故意拉长重音 |
| **7. 虚弱 / 垂危** | `in a faint, raspy whisper with shallow, strained breathing and intermittent pauses between syllables` | 气若游丝、中途换气断裂、声音沙哑无力 |

## 视频音频范围
* 按组织及工单确定视频阶段是否包含独立非剧情音乐。不为无需独立配乐的生成任务添加非剧情音乐；模型音乐字段按适配资料处理。
* **剧情声音**：结合导演意图编译以下声音：
  1. **现场角色对白**（按实际模型对白字段）；
  2. **现场环境声 (Ambience)**（如 `howling blizzard wind, crackling torch embers, distant wolf growls`）；
  3. **核心动作音效 (Foley)**（如 `metallic slice of dagger against flesh, staff striking the stone floor`）；
* 导演可说明整集配乐意图；实际配乐由音乐制作人按需制作，后期在授权和工具支持时剪入及混音；独立配乐在后期统一剪入有助于减少音乐重置；环境声、口型和音轨接缝按导演意图编译，不将预期效果写为实际观察事实。剧情内音乐（角色弹奏、场内音响等）按导演明确要求单独处理，不自动视为非剧情配乐。

## 原文、音色与声音时序

对白原文、标点、语言、发声者与既定发声窗口忠实保留；执行指令与实际台词分开。跨镜头或跨 Clip 的发声连续性需根据实际模型能力、时间容量和后期可用手段处理，不凭标签承诺连续，不让听者承担发声。模型特定语法见适配资料。

跨技术 Clip 连续发声时，优先在相容范围内保留同次生成的原声；需分开时依据原文与时序安排各段 Prompt，不让两个请求重复完整发言。声音内容由视频模型生成，不额外提取、分析或替换原声。已明确交付的独立音频按已确定的接入安排交后期。
