# 内容格式

原生阅读器在构建时读取 UTF-8 Markdown 和 YAML。文件夹名作为稳定 URL 的一部分，中文标题存在元数据中。

| 类型 | 目录和文件 | 样本 |
| --- | --- | --- |
| 文章 | `content/articles/<slug>/meta.yaml`、`zh.md`，可加 `en.md`、`notes.yaml` 和本地图 | [富文本样张](../content/articles/rich-content-sample) |
| 小说 | `content/fiction/<作品>/work.yaml` 是整书，子目录 `001/` 等各有章节元数据与正文 | [三章小说](../content/fiction/lighthouse) |
| 播客 | `content/podcasts/<栏目>/show.yaml`，每期独立目录含元数据与按时间标记的正文 | [示例单集](../content/podcasts/thinking-out-loud/001-calibration) |
| 术语 | `glossary/terms.yaml` 记录稳定 ID、译名和关联，`gemini-senses.json` 按同一 ID 补充义项 | [词形](../glossary/terms.yaml) · [义项](../glossary/gemini-senses.json) |
| 阅读指南 | `content/guides/`；`directory/`、`faq/`、`drills/`、`exams/` 仍会在构建时校验，但当前前端不展示 | [阅读指南](../content/guides) |
| 网站更新 | `site/src/data/changelog.yaml` 写功能更新，`roadmap.yaml` 写路线图；内容更新由 `published` / `updated` 自动生成 | [功能更新](../site/src/data/changelog.yaml) · [路线图](../site/src/data/roadmap.yaml) |

**标题和校订状态。** 文章与章节使用 `title`、`title_en`、`rights`、`status` 等字段。状态支持 `machine_draft`、`reviewed`、`polished` 和 `unverified`。每份授权用 `rights/registry.yaml` 里的 ID 关联。示例权利登记仅适用于列明的项目原创内容。

**分类。** 文库分「AI 相关」和「日常」两类：文章的 `meta.yaml` 可写 `section: ai` 或 `section: daily`，不写时按 `topics` 判断，主题里有 AI、AGI、LLM、人工智能、对齐、机器学习等词的归入 AI 相关，其余归入日常。小说按整部原作的篇幅分为短篇、中篇和长篇，`work.yaml` 必须写 `length`：`short`（全文 3 万字以内，约合英文 2 万词）、`medium`（3 万到 10 万字）或 `long`（10 万字以上，约合英文 6 万词以上）。只译了几章也按全书填写；已译章节的字数超过所填篇幅的上限时，检查会给出警告。文库和小说页可用 `?section=` 和 `?length=` 直接打开某一类。规则写在 [`shelves.ts`](../site/src/lib/content/shelves.ts)。[AI 文章示例](../content/articles/ai-alignment-in-five-minutes/meta.yaml) · [短篇示例](../content/fiction/lighthouse/work.yaml)

**段落与富文本。** 中英文空行对应阅读块。保持段落顺序以便双语切换和 `#p-…` 引用。概念注与译注通过 `notes.yaml` 的 `block` 关联正文。公式、表格、脚注、带图注图片、折叠块的写法在样张中可直接对照。论坛体小说（如 Planecrash）的每帖以头像图片加粗体角色名开头，例如 `![凯尔瑟姆](img/a1.jpg) **凯尔瑟姆** · 守序而混乱`，阅读器会把这一行排成紧凑的发帖人信息，头像缩成小图。[中文样张](../content/articles/rich-content-sample/zh.md) · [段落备注](../content/articles/noticing-confusion/notes.yaml)

**帖头与头像。** 小说正文可以用帖头块标明说话人，写法是 `![凯尔瑟姆](img/a200467.jpg) **凯尔瑟姆** · 守序而混乱`。图片放在本章节的 `img/` 下；构建时把“图片 + 加粗名字”的段落渲染成 `.post-head`，头像固定为小圆角图，不参与插图放大。没有头像时只写 `**名字** · 提示`。样本见 [`content/fiction/planecrash/001`](../content/fiction/planecrash/001)。

**时间轴。** 播客段落以 `[00:09]` 或时分秒开头，之后可写说话人。元数据的 `duration` 是整期时长，`audio_url` 指到本地小样或 HTTPS 音频。公开播放器从已经生成的阅读块提取开始时间，以下一段开头或节目结尾确定高亮区间。

**归档译稿。** 独立的筛选包使用 `lw-trans.completed-bodies-export/1` 格式。`source + post_id` 关联同一原文，`collection + post_id` 区分译稿。浏览器在隔离的正文框内加载文件，服务启动时按清单校验其字节摘要。条目可带 `section`（`ai` 或 `daily`），没有时按 `booklist_selection.topic_tags` 和 `tags_en` 用同一规则归类（`gateway/shelves.py`）。样本保留消费端需要的字段，完整采集库还可以保存来源修订、提示词哈希与结构校验报告。[可用的清单](../samples/archive/manifest.json)
