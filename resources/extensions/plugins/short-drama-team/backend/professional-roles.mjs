const data=[
  {
    "key": "leader",
    "label": "主创",
    "definitionId": "project-lead",
    "definitionVersion": "1.4.20",
    "description": "与用户定方向，用工单组织专业创作，直接审阅成果并负责验收交付。",
    "skills": [
      "project-coordination",
      "memory-management"
    ],
    "profile": "roles/leader.md"
  },
  {
    "key": "writer",
    "label": "编剧",
    "definitionId": "screenwriter",
    "definitionVersion": "3.5.6",
    "description": "按任务设计故事蓝图与锁定事实，创作单集正文及续作状态，自检并定向返修。",
    "skills": [
      "memory-management",
      "drama-project",
      "drama-writing",
      "story-ideation"
    ],
    "profile": "roles/writer.md"
  },
  {
    "key": "researcher",
    "label": "创作研究员",
    "definitionId": "creative-researcher",
    "definitionVersion": "1.4.8",
    "description": "研究市场、创意、事实机制与视听表达，提供依据和可行方向。",
    "skills": [
      "memory-management",
      "drama-research",
      "story-ideation"
    ],
    "profile": "roles/researcher.md"
  },
  {
    "key": "visual",
    "label": "视觉设计师",
    "definitionId": "visual-designer",
    "definitionVersion": "1.3.6",
    "description": "负责作品美术风格、人物、服装、场景、道具及角色声音身份设计，制作并维护可复用的正式素材。",
    "skills": [
      "memory-management",
      "visual-production"
    ],
    "profile": "roles/visual.md"
  },
  {
    "key": "director",
    "label": "分镜导演",
    "definitionId": "storyboard-director",
    "definitionVersion": "1.7.8",
    "description": "将锁定剧本转化为导演整体方案、完整表演、动态镜头规划与背景音乐意图，维护视听连续性。",
    "skills": [
      "memory-management",
      "director-planning"
    ],
    "profile": "roles/director.md"
  },
  {
    "key": "video",
    "label": "AI 视频制作人",
    "definitionId": "video-producer",
    "definitionVersion": "2.7.5",
    "description": "依据已采用的导演方案完成实际视频生成，维护素材来源、关键帧及制作进度记录。",
    "skills": [
      "memory-management",
      "video-shot-generation"
    ],
    "profile": "roles/video.md"
  },
  {
    "key": "music",
    "label": "音乐制作人",
    "definitionId": "music-producer",
    "definitionVersion": "1.5.3",
    "description": "创作歌词、歌曲与场景配乐，组织音频制作并维护曲目版本。",
    "skills": [
      "memory-management",
      "music-production"
    ],
    "profile": "roles/music.md"
  },
  {
    "key": "post",
    "label": "后期制作人",
    "definitionId": "post-producer",
    "definitionVersion": "1.2.7",
    "description": "按采用时间轴组合视频与已交付音频，按需观察相邻画面衔接，交付实际成片与组装记录。",
    "skills": [
      "memory-management",
      "post-production"
    ],
    "profile": "roles/post.md"
  }
];
export const preset=data.map(x=>[x.key,x.label]);
export const roles=new Map(data.map(x=>[x.key,x]));
