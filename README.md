# 理性文库内部测试站

这是主站内测版的可运行源码和一套独立样本。它把阅读器、译稿筛选、术语投票、公开播客和站务后台放在同一个站点。首次启动会为本机生成组内入口和管理员入口。

**接手开发请先读 [CLAUDE.md](CLAUDE.md)**，再看 [线上规模与本地差异](docs/LIVE_SNAPSHOT.md)。本仓库含真实节选、合成示例和本机漫画校对演示。

## 用 Docker 启动

在仓库根目录运行。第一次构建会下载基础镜像和依赖。

```sh
docker compose up -d --build
docker compose exec beta python beta.py links
```

复制输出的**组内入口**，在浏览器中填写昵称、选择圈内人或圈外人，也可以先浏览。用**站务后台**入口查看改进建议和访问统计。两个入口分别在不同浏览器会话中打开，方便同时体验两个身份。公开播客可以直接打开。[本地播客](http://localhost:18961/podcasts/)

Docker 默认只把端口映射到本机，命名卷 `beta-state` 保存该实例的评分和建议。下次运行 `docker compose up -d` 会接着使用已有状态。

主站已启用开放测试入口。直接打开首页即可浏览，点「用昵称参与评分」可登录，首次使用该昵称时选择圈内人或圈外人。部署同样的入口时设置 `REVIEW_OPEN_ENTRY=1`。独立部署默认使用组内邀请链接。

要用密码从手机访问后台，在实例的终端运行 `docker compose exec beta python beta.py admin-password`。在手机上打开该网站的 `/review/dashboard/` 并输入命令显示的密码。新密码会话在服务端持续有效，访问后台会续期浏览器 Cookie。退出、换发密码或清除浏览器数据后需要重新登录。再次运行命令会换发密码，并使旧密码登录的会话失效。直接运行项目时用 `python beta.py admin-password`。部署在单一受信任的 Caddy 反向代理后、且网关只接受该代理的流量时，可设置 `REVIEW_PROXY_CLIENT_IP=1`，按客户端地址限制密码尝试。

## 在本机直接运行

需要 Python 3.10 或更新版本，以及符合前端锁文件要求的 Node.js，推荐使用 Node 24 和随附的 npm。以下命令均在仓库根目录执行。

```sh
npm --prefix site ci
npm --prefix site run build
python -m pip install -r requirements.txt
python beta.py
```

保持服务运行，在第二个终端执行 `python beta.py links`。首次访问请用它输出的完整链接。默认服务地址为 `http://localhost:18961`，本机方式的运行数据在 `.beta-state/review/`。

## 样本里可以看什么

| 样本 | 适合检查的结构 |
| --- | --- |
| 《察觉你的困惑》 | 中英段落对照、概念注与译注。筛选目录可切换主译稿与另一份措辞不同的早期样稿 |
| 《富文本格式样张》 | 数学公式、两种图片、表格、脚注、站内链接和折叠内容 |
| 《寻找能证明你错了的例子》《五分钟了解 AI 对齐》 | 校订状态、主题、阅读指南与筛选维度 |
| 《守塔人的假设》 | 一部作品、三章、章节导航、阅读进度和段落长按菜单 |
| 《坠机》第一章 [1.1](content/fiction/planecrash/1-1/) 和 [1.2](content/fiction/planecrash/1-2/) | 测试九节中的前两节、头像、前后节导航及段落标记。阅读路径为 `/fiction/planecrash/1-1/` 和 `/fiction/planecrash/1-2/` |
| 《出声思考》第一期 | 一段 55 秒的提示音和七段时间轴台词，可测试拖动、点台词跳转和跟随高亮 |
| [五篇真实文章、六版节选](samples/excerpts.json) | LessWrong、Putanumonit、SSC、ACX 的来源字段、书单、不同批次译文和富文本 |
| [《狂澜既起》](content/fiction/the-waves-arisen/1/) | 第一卷开头、相邻脚注和移动端返回定位 |
| [《2029年前会出现超级智能吗？》](content/podcasts/dwarkesh/superintelligence-2029/) | 57 秒中文音频，四段同步台词 |
| 143 条术语 | 中英文词形、关联词和多个义项，圈内外分别给基础性打 0–5 分 |
| 漫画校对 | 十语入口及中文直达、英文对照、图标与留言、独立后台，使用模拟图片 |

四篇原生演示文章、《守塔人的假设》和《出声思考》为原有 CC0 样例。真实节选各自保留原有权利归属，不能套用示例许可。详见[授权登记](rights/registry.yaml)和[节选来源](samples/excerpts.json)。线上完整资料库和参与记录独立保存。

## 接手开发

- 从架构说明定位页面、服务和数据库，了解哪些路径公开、哪些需要组内入口。[网站架构](docs/ARCHITECTURE.md)
- 从一个真实可运行的样本出发，了解如何添加原生内容、归档译稿和术语。[内容格式](docs/CONTENT_FORMAT.md) · [内容接入](docs/IMPORT.md)
- 原文里遇到格式没写到的情况时，先对照原文，原文定不了就告诉负责人；模型维护内容时也按这条做。[特殊情况](AGENTS.md)
- 运行前端内容和接口检查，再运行阅读前端与网关测试。

```sh
npm --prefix site run check:content
npm --prefix site run typecheck
npm --prefix site run check:boundaries
npm --prefix site test
python -m unittest discover -s gateway -v
```
