# 典型切片提示词编译范例库 (prompt-examples.md)

本文件汇集 AI 视频制作人将**已经审定的导演 Shot Plan**转为模型输入时的**编译范例**，以 MiniMax H3 为演示。具体镜头、动作、节奏、发声关系都假定已由导演决定；范例示范语法、共享状态及输入适配；实际由制作人自主设计技术实现，不照搬范例中的导演创作决策。遵循 [H3 适配](../references/models/minimax-h3/overview.md)及[画面与时序](../references/visual-prompt.md)。

---

## 范例一：完整六章节 · 多人长对白与听者反应

假设采用导演教学案例“多人长对白与观看路径”的乙案：三人在桌边，甲在西端、乙在东端、丙在北侧，南侧为共同摄影侧。完整表演 14 秒，切点为 6s 与 9.25s。甲在第一处切点前后连续说同一句，画外仍在原位；乙与丙的反应跟随原有表演。本例用四张假设已提供的参考图（甲、乙、丙角色图及含合同的空场景图）演示完整 Ref2VA 请求正文；不是实测视频或实际素材绑定记录。仅在当前接口支持该时长、参考数量和多镜表达时采用相应写法，实际请求须绑定真实素材。秒数、镜头数和参考数量不是模板要求。

```text
[subject_definitions]
<Subject 1> is A, the negotiator shown in <Picture 1>.
<Subject 2> is B, the opposing negotiator shown in <Picture 2>.
<Subject 3> is C, the witness shown in <Picture 3>.
<Picture 4> shows the empty meeting room, the table, three seats and the contract resting near the west end of the table. It provides the spatial layout and lighting, not additional people.

[summary]
[reference generation] A continuous negotiation performance presented through three distinct camera shots. A addresses B across the table; B's response to the contract condition and C's attention toward B become the focus while A's dialogue continues off screen.

[retention_analysis]
<Subject 1>: retain A's identity, face and costume from <Picture 1>; A stays seated at the west end facing B throughout.
<Subject 2>: retain B's identity, face and costume from <Picture 2>; B stays seated at the east end facing A throughout.
<Subject 3>: retain C's identity, face and costume from <Picture 3>; C stays seated at the north side throughout.
<Picture 4>: retain the table, seats, contract location and lighting. Camera viewpoints remain on the south side. Exactly these three people are present in the room; a person outside the framing remains in the same seat. The contract does not move.

[detailed_description]
Cinematic live-action negotiation. A is the speaker (S1); B is the speaker (S2) only in the final response. C does not speak.
[Shot 1] A medium three-shot from the south, looking north. <Subject 1> sits at the west end, <Subject 2> at the east end and <Subject 3> at the north side. The contract rests near A. From 0.0 to 2.0 seconds, A opens his right hand toward B and (S1) says: <d>[Chinese]我不需要你的道歉。</d> B shrugs at the word 道歉; C watches A. From 2.0 to 2.5 seconds A maintains eye contact. From 2.5 to 5.0 seconds A gestures toward C and (S1) says: <d>[Chinese]我要你当着所有人的面，</d> After a brief breath from 5.0 to 5.25 seconds, A points toward the contract and begins the next clause from 5.25 to 6.0 seconds: (S1) says <d>[Chinese]把那份</d> The sentence continues through the next cut.
[Shot 2] At 00:06.000, the shot cuts to a medium-close shot of <Subject 2> from the south, looking toward the east end. B's right hand and the table edge remain visible. A and C remain seated outside the frame. From 6.0 to 7.0 seconds, the same A (S1) continues the clause from his off-screen seat, without restarting it: <d>[Chinese]合同撕掉。</d> B looks toward the contract at 合同 and tightens his right-hand grip on the table edge. C turns toward B off screen at 撕掉. B stays silent through 7.5 seconds. From 7.5 to 9.0 seconds A (S1) continues off screen: <d>[Chinese]如果你做不到，</d> B keeps his grip and his lips closed. The existing breath lasts until 9.25 seconds.
[Shot 3] At 00:09.250, the shot cuts to a medium two-shot of <Subject 2> and <Subject 3> from the south looking northeast, with the contract visible on the table. A remains in his west seat outside the framing. From 9.25 to 11.75 seconds A (S1) continues off screen: <d>[Chinese]我们就没什么好谈的了。</d> A withdraws his right hand off screen; B holds the table edge and C watches B. From 11.75 to 12.5 seconds both wait. From 12.5 to 13.5 seconds B releases his grip, looks toward A and (S2) says: <d>[Chinese]让我想想。</d> C stays silent and watches B through 14.0 seconds. Nobody changes seats; the contract stays in place.

[overall_soundscape]
Quiet meeting-room ambience, subtle clothing and hand contact with the table. A's dialogue continues across the camera cuts from the same seat; B's brief reply comes from the east end. No additional speech or repeated clause.

[non_diegetic_music]
N/A
```

本例重点在切换真正的观看对象：从三人关系切向承受条件的乙，再呈现丙等待乙决定的关系。甲的画外存在及发言意图不因摄影切换改变。这里不使用未经当前接口验证的特殊跨镜标签；分段原文与时序表达是生成意图，不保证模型实际实现。需要保护的是已采用的导演设计，而非复用本例的三个镜头或秒数。

---

## 范例二：连续摄影专项对照 (Single Continuous Take)

> [!NOTE]
> **适用条件**：本例展示已由导演选择的连续摄影，通过工作动作、视线与态度变化表现人物。不是长对白的默认实现，也不因发言持续而取消已设计的切镜。
> 本例秒数仅示范模型时间戳格式，不作为当前导演语速规则或时长计算依据；实际制作须遵从导演已审定的时间安排。

```text
[subject_definitions]
<Subject 1> is the young convenience store clerk in <Picture 1>, with short dark hair, wearing a green work vest over a charcoal long-sleeve polo shirt.
<Subject 2> is the brightly lit modern convenience store interior in <Picture 2>, featuring neatly stocked shelves, beverage refrigerators, and a stainless steel checkout counter.
<Audio 1> is the vocal timbre reference for <Subject 1> (S1), containing a gentle, calm young adult male speaking voice.

[summary]
[reference generation + audio reference] A medium-close single continuous take of <Subject 1> working the night shift inside <Subject 2>. He wipes the counter, lifts his head to make friendly conversation using <Audio 1> voice timbre, and settles into calm eye contact with a warm, subtle smile.

[retention_analysis]
<Subject 1> (appears in [Shot 1]): fully_preserved - the clerk's green uniform vest, dark hair, facial features, and gentle expression from <Picture 1> are retained.
<Subject 2> (appears in [Shot 1]): fully_preserved - the convenience store checkout counter, illuminated shelves, and store interior from <Picture 2> are retained.
<Audio 1>: reference - voice timbre guides the dialogue delivery of <Subject 1> without copying signal noise.

[detailed_description]
[Shot 1] Live-action, cinematic. Single continuous take throughout the entire 9.5 seconds with no camera cuts. The camera slowly pushes in on <Subject 1> from <Picture 1> in a medium-close shot against the illuminated interior of <Picture 2>.
From 0.0 to 4.2 seconds, <Subject 1> wipes water stains off the stainless steel counter with a cloth in a relaxed, rhythmic motion. He raises his head slightly and speaks with a calm, gentle tone using <Audio 1> timbre: (S1) speaks: <d>[Chinese]开店太累，我就喜欢上夜班。</d>
From 4.2 to 7.8 seconds, his wiping hand naturally comes to rest upon the counter surface. <Subject 1> makes direct, warm eye contact forward with a faint relaxed smile, speaking: (S1) speaks: <d>[Chinese]安静，没人管，挺好。</d>
From 7.8 to 9.5 seconds, <Subject 1> maintains attentive, calm eye contact, giving a slow, natural half-nod as ambient breath settles the moment naturally through the final 1.7 seconds.

[overall_soundscape]
Soft rain tapping rhythmically against the glass windows, low electrical hum of convenience store refrigeration, subtle wet friction of the cloth wiping across the stainless steel counter.

[non_diegetic_music]
N/A
```

---

> [!TIP]
> 以下范例三至五仅展示局部 Prompt。使用 Ref2VA 时仍按完整六章节结构编译，并绑定实际主体及参考素材；不要直接提交未定义主体的片段。连续摄影与多镜表达均依据导演已经采用的设计选择。

---

## 范例三：双人对白正反打编译示范 (Multi-Shot Dialogue Cross-Cut)

对应分镜：在模型实际支持多镜且自然时序可容纳时，将有刺激与反应关系的双人正反打放在同一次生成，利用共享主体、场景和状态，明确各镜时间戳、声源和动作变化。这样有机会减少跨请求重建风险，不保证切镜或身份一定准确。
这里的秒数仅为多镜头 Prompt 编译语法示例，不可代替导演的台词估时脚本和自然时长。

```text
[detailed_description]
[Shot 1] The camera frames <Subject 1> from <Picture 1> and <Subject 2> from <Picture 2> in a dynamic medium two-shot within the ruined stone hall of <Picture 3>, the flickering campfire casting amber light across their faces. From 0.0 to 2.5 seconds, <Subject 1> clutches the torn parchment firmly with a sinister sneer, while <Subject 2> stands motionless, fresh blood seeping from her left wrist.
[Shot 2] At 00:02.500, the shot cuts to a medium-close shot of <Subject 1> from <Picture 1>. From 2.5 to 5.7 seconds, <Subject 1> gestures aggressively toward the stone floor with a dark, furious snarl: (S1) speaks with a harsh, heavy voice: <d>[Chinese]想走？先把十万银币吐出来！</d> <Subject 2> is out of frame, not participating in lip sync.
[Shot 3] At 00:05.700, the shot cuts to an extreme close-up of <Subject 2> from <Picture 2>. From 5.7 to 8.8 seconds, her grey-purple eyes narrow, her jaw tenses, and she lifts her chin slightly. She speaks in the steady, restrained tone specified by the director: (S2) speaks: <d>[Chinese]我希拉，接受你的拒绝！</d> Her lips remain firmly closed after speaking, her stare unwavering and cold through the final 0.7 seconds.

[overall_soundscape]
Distant howling wind outside the stone hall, crackling of damp firewood, subtle clothing movement as <Subject 1> shifts weight.

[non_diegetic_music]
N/A
```

---

## 范例四：动作快切蒙太奇编译示范 (Multi-Shot Action Cuts)

对应分镜：生死绝境瞬间反弹，以高频分镜头切换制造强烈的视觉压迫感与受力传递。

```text
[detailed_description]
[Shot 1] The camera frames <Subject 1> from <Picture 1> in a dynamic low-angle medium shot. From 0.0 to 1.5 seconds, <Subject 1> rises sharply from her crouching posture and snatches the burning bronze torch <Picture 3> from the stone pillar, the orange flames roaring fiercely against the gale.
[Shot 2] At 00:01.500, the shot cuts to an extreme close-up of <Subject 2> from <Picture 2>. The flaming torch hurtles directly toward his face, fire reflection expanding rapidly in his shrinking pupils as pure shock and terror distort his features.
[Shot 3] At 00:02.800, the shot cuts to a medium-wide shot. The torch slams violently into <Subject 2>'s heavy fur collar, bursting into scattered embers and sudden flames. He shrieks in panic, tumbling sideways onto the wet stone floor to smother the fire.
[Shot 4] At 00:04.500, the shot cuts to a rapid low-angle tracking shot. <Subject 1> turns without hesitation and leaps onto the ruined stone balustrade of <Picture 4>, her platinum hair streaming wild in the blizzard, balancing steadfast against the vast abyss through the final 1.5 seconds.

[overall_soundscape]
Howling mountain blizzard, sudden loud whoosh of the torch sweeping through the air, muffled explosion of fire striking thick fabric, wet tumbling thud on cold slate stone.

[non_diegetic_music]
N/A
```

---

## 范例五：纯风景空镜承载画外音示范 (Scenic Shot with Off-Screen Voiceover)

对应分镜：画面无可见人物，呈现辽阔的环境空镜，台词由画外音从容叙述。
这里的时间段仅展示声画时序写法，实际时长由导演估时与表演规划确定。

```text
[detailed_description]
[Shot 1] Live-action, cinematic. A wide, static scenic shot of snow-covered jagged mountain peaks under a dark twilight sky. Dense fog drifts slowly through the pines in the valley below. No human figures are present in the frame.
From 0.0 to 5.4 seconds, a deep, weary male voiceover (S1) speaks in a slow, gravelly tone: <d>[Chinese]极北之地的风，从来不会同情弱者。</d>
From 5.4 to 7.5 seconds, the camera maintains a slow, solemn tilt upward toward the cold crescent moon breaking through heavy storm clouds, leaving a desolate visual aftermath.

[overall_soundscape]
Vast mountain wind whistling through rocky crevices, distant deep rumbling of ice groaning under winter frost.

[non_diegetic_music]
N/A
```
