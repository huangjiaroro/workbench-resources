# 正式素材登记契约与示例

实际数据只写组织的 `asset-registry`，本文件用于说明结构与示例。根对象为 `assets` 数组，每条代表当前正式资产。文件路径相对 artifacts 根目录，不能引用 archive 中的文件作为当前成果。资产路径由组织产物契约定位；对应类型目录为 characters、costumes、scenes、props。

| 字段 | 含义 |
|---|---|
| `asset_id` | 全剧稳定唯一编号 |
| `kind` | character / costume / scene / prop |
| `name` | 资产名称或形态名称 |
| `source_refs` | 实际故事、蓝图、剧本场次或明确设计需求依据 |
| `base_asset_id` | 有关联时记录基础人物、所属角色或父空间的资产 ID |
| `design_path` | 当前 design.md，保存稳定视觉设计及必要声音说明 |
| `image_board_path` | 当前真实 16:9 制作设定板 |
| `prompt_path` | 该图片实际完整生成提示词 |
| `voice_spec` | 需要稳定声音身份的人物可记录真实声音样本引用；声音配置保存在 design.md |

登记例（仅结构示意，正式路径必须真实存在）：

```json
{"assets":[{"asset_id":"CHAR-01","kind":"character","name":"主角","source_refs":["story/blueprint/blueprint.md"],"design_path":"assets/characters/CHAR-01/design.md","image_board_path":"assets/characters/CHAR-01/board.png","prompt_path":"assets/characters/CHAR-01/prompt.md"}]}
```

正式设计说明写在各资产自己的 design.md，而不是复制进索引。按类型使用[人物](../references/character-design.md)、[服装](../references/costume-design.md)、[场景](../references/scene-design.md)、[道具](../references/prop-design.md)的适用设计维度；说明提取依据、适用范围、必要的视觉特征与实际设计结果。全剧风格基准可引用已采用的主角标杆及实际图片。声音配置、样本文本、实际音频及适用范围按[角色声音设计](../references/voice-design.md)保存。无发声需求的人物不要求音频，服装、场景和道具不登记音色。

仅登记当前正式设计及实际媒体；设计稿和未生成的需求不充当已完成资产。实际图片和 Prompt 同目录，替换时保持两者对应；历史与备选归档按组织契约自主管理。已有资产使用范围、缺口与实际状态如实交接，不另设全剧登记簿。

## 预览资料

`image_board_path` 指向正式原图，也是模型参考依据。预览按需从有效原图取得，不要求维护类别总览、缩略图字段或相应派生文件；已有的实际有效派生引用可保留，源图改变时不得继续引用失效预览。不迁移或删除已有作品资料。
