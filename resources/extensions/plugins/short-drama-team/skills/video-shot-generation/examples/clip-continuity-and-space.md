# 跨 Clip 接合与多人空间｜教学示例

以下是两种假设的实际制作情况，用于说明如何从已采用的导演设计、已生成画面和参考素材决定下一段的技术实现。没有实际生成文件，所述帧状态均为教学假设，不是实测结论。时间与参考选择不构成固定生产流程。方法见 [连续性](../references/continuity.md)、[生成策略](../references/generation-strategy.md)及[画面与时序](../references/visual-prompt.md)。

## 共享场景

谈判室内，甲坐在桌子西端、乙在东端、丙在北侧中间，南侧为摄影通道。合同最初在甲面前，乙右手将接过合同，丙一直留在座位上。以下两种情况是分别假设采用了不同的导演摄影安排，并非要求在同一实际任务中同时使用。

```text
                         北
                         丙
             ┌──────────────────┐
       甲    │   合同 →          │    乙
             └──────────────────┘
             摄影通道（南侧）
```

## 情况一：同一连续 Shot 因技术请求长度拆成两个 Clip

导演意图：从南侧三人中景连续拍摄合同交接；摄影机保持同一机位，甲将合同推向乙，乙伸右手接住并拿到面前。丙的视线跟着合同移动。

假设前段实际取用末端附近的聚合图显示：甲右手还搭在合同西边，合同已经滑到桌面中央并继续向东移动，乙右手刚接触合同东边，丙坐在北侧看向合同。前段较早的帧显示合同由西向东滑动，三人都没有起身。

后段应从这个实际动作状态继续，而不是重复“甲从自己面前拿起合同”。可根据当前模式，使用实际采用边界的高清帧作为首帧参考，或使用模型确实支持的连续视频参考表达运动趋势。若只能使用多图参考，按该模式能力说明出幅构图与人物关系，并绑定需要的真实身份素材。此处不假设任何模式允许同时接收首帧和多图或视频。

示意性画面指令（仅局部，须按实际模式编译）：

```text
Continue the same south-side medium three-shot from the provided boundary frame. A remains seated at the west end with his right hand on the west edge of the contract. B is seated at the east end, his right hand already touching the east edge. Continue the contract's eastward movement: A releases it as B takes control and draws it toward his own seat. C remains seated at the north side, following the contract with her gaze. Preserve the camera position, framing, room layout, clothing and light; no new camera cut or reset of the handover.
```

假设后段实际入幅出现乙已经把合同举到脸前，或者合同重新回到甲面前，那么即使单段画面美观，拼接也会出现状态跳跃。可以调整续接参考、技术范围或修订相关片段。若边界状态相容，保留成果。判断依据是两段实际采用边界及其附近画面，不是源文件机械首尾；聚合图和单帧不能证明完整运动连续。

## 情况二：导演已设计正常切镜

另一个导演方案在乙已经接住合同后切向乙与丙的双人中景，观察乙的反应。假设前段实际末端已经清楚呈现：合同位于乙面前，乙右手按住合同，甲已收手，丙仍坐在北侧看乙。

后段应继承这一世界状态，但不要求复制前一段三人构图。可以使用正式角色与场景参考、实际边界高清帧所提供的持物和空间事实；若需要，为新的摄影角度制作局部构图参考。前一镜的完整画面不一定适合作为后一镜的强制首帧，因为这次本来就要切机位。

示意性画面指令（仅局部，须按实际模式编译）：

```text
Cut to a medium two-shot of B and C from the south side, looking northeast. B remains seated at the east end, his right hand resting on the contract now in front of him. C remains seated on the north side, watching B. A is still seated at the west end, outside the framing; he does not move into C's seat or leave the room. Preserve the shared table layout, identities, costumes and lighting. B looks down at the contract and then toward A outside the frame. C stays silent.
```

假设后段画面只出现乙和丙，这是有意构图，不表示甲离场；若生成结果将甲的外观套到丙身上、把乙移到北侧或让合同重新出现在甲的手里，则是世界状态失配，而非正常的机位变化。依据当前实际采用状态修订受影响的片段，不因换机位就重建所有人物或重生无关视频。

## 比较

连续 Shot 的技术接合保护原有摄影与动作趋势；正常切镜保护人物身份、真实空间和事件状态，同时允许观看对象与构图变化。实际制作自主选择适合当前模式的参考方式，不固定使用尾帧，不新增专门的检查报告。上述示例仅说明画面生成与衔接，不涉及实际声音内容检查。
