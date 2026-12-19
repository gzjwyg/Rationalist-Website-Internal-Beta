# 内容格式

原生阅读器在构建时读取 UTF-8 Markdown 和 YAML。文件夹名作为稳定 URL 的一部分，中文标题存在元数据中。

| 类型 | 目录和文件 | 样本 |
| --- | --- | --- |
| 文章 | `content/articles/<slug>/meta.yaml`、`zh.md`，可加 `en.md`、`notes.yaml` 和本地图 | [富文本样张](../content/articles/rich-content-sample) |
| 小说 | `content/fiction/<作品>/work.yaml` 是整书，子目录 `001/` 等各有章节元数据与正文 | [三章小说](../content/fiction/lighthouse) |
| 播客 | `content/podcasts/<栏目>/show.yaml`，每期独立目录含元数据与按时间标记的正文 | [示例单集](../content/podcasts/thinking-out-loud/001-calibration) |
| 术语 | `glossary/terms.yaml` 记录稳定 ID、译名和关联，`gemini-senses.json` 按同一 ID 补充义项 | [词形](../glossary/terms.yaml) · [义项](../glossary/gemini-senses.json) |
| 阅读指南 | `content/guides/`；`directory/`、`faq/`、`drills/`、`exams/` 仍会在构建时校验，但当前前端不展示 | [阅读指南](../content/guides) |
| 网站更新 | `site/src/data/changelog.yaml` 写更新日志（网站功能的变化），`roadmap.yaml` 写路线图；最新发布（译文）由 `published` / `updated` 自动生成 | [更新日志](../site/src/data/changelog.yaml) · [路线图](../site/src/data/roadmap.yaml) |

**标题和校订状态。** 文章与章节使用 `title`、`title_en`、`rights`、`status` 等字段。状态支持 `machine_draft`、`reviewed`、`polished` 和 `unverified`。每份授权用 `rights/registry.yaml` 里的 ID 关联。示例权利登记仅适用于列明的项目原创内容。

**分类。** 文库分「AI 相关」和「日常」两类：文章的 `meta.yaml` 可写 `section: ai` 或 `section: daily`，不写时按 `topics` 判断，主题里有 AI、AGI、LLM、人工智能、对齐、机器学习等词的归入 AI 相关，其余归入日常。小说按整部原作的篇幅分为短篇、中篇和长篇，`work.yaml` 必须写 `length`：`short`（全文 3 万字以内，约合英文 2 万词）、`medium`（3 万到 10 万字）或 `long`（10 万字以上，约合英文 6 万词以上）。只译了几章也按全书填写；已译章节的字数超过所填篇幅的上限时，检查会给出警告。文库和小说页可用 `?section=` 和 `?length=` 直接打开某一类。规则写在 [`shelves.ts`](../site/src/lib/content/shelves.ts)。[AI 文章示例](../content/articles/ai-alignment-in-five-minutes/meta.yaml) · [短篇示例](../content/fiction/lighthouse/work.yaml)

**段落与富文本。** 中英文空行对应阅读块。保持段落顺序以便双语切换和 `#p-…` 引用。概念注与译注通过 `notes.yaml` 的 `block` 关联正文。公式、表格、脚注、带图注图片、折叠块的写法在样张中可直接对照。中文和英文字母、数字之间不必手打空格：构建时会自动留出约八分之一字宽的间距（`site/src/lib/content/autospace.ts`），已经打了空格的也照常显示。中文里的 `*强调*` 显示为字下的着重点，设备装有楷体时改用楷体，不会显示成倾斜的假斜体。论坛体小说的帖头见下一节。[中文样张](../content/articles/rich-content-sample/zh.md) · [段落备注](../content/articles/noticing-confusion/notes.yaml)

**双链和段落引用。** 链到本站页面时可以写双链，不必查网址。正文、英文版和 `notes.yaml` 都能用。

| 写法 | 显示 |
| --- | --- |
| `[[library/noticing-confusion]]`、`[[noticing-confusion]]` 或 `[[察觉你的困惑]]` | 页面标题，链到那一篇 |
| `[[noticing-confusion\|换一种说法]]` | 竖线后的文字 |
| `[[noticing-confusion#p-2]]` | 「察觉你的困惑 · 第 2 段」，链到那一段；在电脑上把鼠标停在上面，会先看到那一段 |
| `[[noticing-confusion#小节标题]]` | 链到那一节 |
| `[[#p-3]]` | 本篇第 3 段 |
| `[[贝叶斯定理]]` | 术语表里的词条 |
| `![[noticing-confusion#p-2]]`，单独成段 | 把那一段整段引进来，下面注明出处 |

- 按这个顺序查找：页面路径或网址；目录名、中文标题、英文标题；术语的译名或英文。小说章节标题只是数字时，写作品名加编号（`[[坠机 1.2]]`），或者写路径（`[[fiction/planecrash/1-2]]`）。英文版的双链显示英文标题。
- 找不到、有几页同名、段落号超出范围，都是错误，构建会停下，并写明怎么改。
- 页面最下面的「链接到本篇」自动列出哪些页面链到这里，带上链接所在的那句话。[关系图](../site/src/pages/graph.astro)（`/graph/`）用同一份数据。术语表的每个词条列出它出现在哪些译文中。

**链接跟着原文走。** 原文有链接的地方才写链接：原文链到的文章本站有译文，就写成双链；没有，就保留原文的链接。不要为了「链接到本篇」或关系图，给原文没有链接的词加链接。嵌入只用在原文自己整段引用了那段话的地方。`check:content` 会做两项检查：

- 英文版链到本站某个页面，中文版同一段没有，是**警告**（链接丢了），按提示补成双链。
- 中文正文提到本站某篇的标题却没有链接，是**提示**。原文那里也没有链接，就不用改。

**提示框。** 以 `> [!类型] 标题` 开头、每行都以 `>` 开头的引用块显示为提示框，写法同 Obsidian。类型有：`note`/`info` 说明、`tip`/`hint` 提示、`important` 重要、`warning`/`caution`/`attention` 注意、`danger` 危险、`example` 例子、`question`/`faq` 问题、`quote`/`cite` 引文、`summary`/`tldr`/`abstract` 摘要。类型后加 `-`（`> [!warning]- 标题`）默认收起，加 `+` 可收起、默认展开。不认识的类型按「说明」显示，并给出警告。本站原有的 `[!spoiler]`（剧透）、`[!details]`（展开）和 `>!` 剧透照旧。提示框只用于原文本身就有的框，比如原文的提示、警告、摘要框。译者想补充的说明写进 `notes.yaml`，不要写成正文里的提示框。

**帖头与头像。** 论坛体小说（Glowfic 帖子，如 Planecrash）每一帖以帖头开头。帖头单独成一段、只占一行，图片放在本章节的 `img/` 下，按原文图标编号命名（`a200467.jpg`）。构建时由 `site/src/lib/content/post.ts` 识别，排成“头像 · 名字 · 提示”的发帖人信息。每章照旧各放一份头像；构建时同一张图只发布一次（`/media/avatars/<内容摘要>`），JPG、PNG、WebP 缩成 160 px（空帖 320 px）的 WebP，SVG 和 GIF 原样发布，读者整部作品只下载一次。

| 原文的样子 | 写法 |
| --- | --- |
| 角色帖：头像、角色名、角色签名 | `![凯尔瑟姆](img/a200467.jpg) **凯尔瑟姆** · 守序而混乱` |
| 角色帖，原文没有签名 | `![达斯伊兰](img/a198209.jpg) **达斯伊兰**` |
| 作者旁白：作者不借角色发言，有自己的头像 | `![林塔曼德](img/a8566.jpg) **林塔曼德** · 旁白` |
| 《坠机》作者旁白，省去账号名 | `**旁白**` 单独成段 |
| 空帖：只有头像，没有文字 | 照常写帖头，后面不写正文，直接接下一帖的帖头 |

- 没有头像又没有 ` · ` 的粗体段落（`**靠，什么鬼？**`）是正文，不是帖头。正文里整段加粗照写即可，不要为了排版加 ` · `。
- `旁白` 是保留词，只用于作者旁白。《坠机》1.2 的作者占位行保留段号，阅读器隐藏该行。不要补头像或恢复作者真名。其他人物即使没有头像也保留角色名。真名只出现在 `work.yaml` 的署名里。
- 空帖在原文里靠头像表情表达（惊讶、沉默、举手提问），头像就是全部内容。不能删帖，不能丢头像，也不要补写文字。阅读器把空帖的头像放大，可点开看原图。
- 同一角色连续发帖时，每帖都保留帖头：换头像就是换表情。
- 头像里有文字时，可以像 `planecrash/1-1/img/a200518.svg` 那样保留原图、在上面覆盖译文；原图不动的话照样可用。
- `npm --prefix site run check:content` 会对两种情况给出警告：本章有头像而某个角色帖没有，以及空帖没有头像。处理办法是对照原文补上；原文确实如此就保留，并告诉负责人。

原文里遇到上面没有列出的情况，按 [`AGENTS.md`](../AGENTS.md) 的“特殊情况”原则处理：先对照原文；原文定不了，就保留原文结构，并告诉负责人。

**时间轴。** 播客段落以 `[00:09]` 或时分秒开头，之后可写说话人。元数据的 `duration` 是整期时长，`audio_url` 指到本地小样或 HTTPS 音频。公开播放器从已经生成的阅读块提取开始时间，以下一段开头或节目结尾确定高亮区间。

**归档译稿。** 独立的筛选包使用 `lw-trans.completed-bodies-export/1` 格式。`source + post_id` 关联同一原文，`collection + post_id` 区分译稿。浏览器在隔离的正文框内加载文件，服务启动时按清单校验其字节摘要。条目可带 `section`（`ai` 或 `daily`），没有时按 `booklist_selection.topic_tags` 和 `tags_en` 用同一规则归类（`gateway/shelves.py`）。样本保留消费端需要的字段，完整采集库还可以保存来源修订、提示词哈希与结构校验报告。[可用的清单](../samples/archive/manifest.json)

### 小说脚注

正文引用写作 `词语[^1]`，同一章内另起一行写 `[^1]: 注释内容`。相邻定义不用空行，续行请缩进。正文和脚注支持强调、链接等行内格式。分章时，前言和尾声标题中的引用也要和对应定义放在同一个阅读页。元数据标题用纯文本，需要脚注的标题放在正文中。脚注按阅读页编号，标签用于关联，章末可返回正文。
