# 接入内容

## 增加原生文章、章节或单集

1. 从 `content/` 选择同类型样本，复制到新 slug 目录，填写来源、作者、审核状态和授权 ID。
2. 将中文版写到 `zh.md`。有英文对照时加入 `en.md` 并对齐阅读块。新增章节沿用作品目录，新增单集沿用节目目录。
3. 运行 `npm --prefix site run check:content` 和 `npm --prefix site run build`，重启网关即可查看。搜索索引和章节目录在这次构建中更新。

## 接入带多个版本的归档

样本清单包含九个作品组和十一份阅读页。《察觉你的困惑》的两版在开头措辞上有差异，可以验证版本切换、版本级评分与文章级浏览量汇总。[示例目录](../samples/archive)

要使用自己的译稿包，将 `REVIEW_ARCHIVE` 设为含 `manifest.json` 的目录，将 `REVIEW_MANIFEST` 设为独立核对过的清单 SHA-256，再启动 `python beta.py`。清单里的正文路径相对该目录，每份 HTML 也有摘要。`source_type` 在该网关中为 `body`。评论和评论引用留在上游采集库中。

如需重新生成仓库内的演示阅读页，先构建前端并安装根目录 Python 依赖，再运行 `python scripts/build_sample_archive.py`。请保留 samples/excerpts.json 及其引用的六份节选 HTML。脚本读取四篇 CC0 示例和真实节选，重建 `samples/archive/` 下的演示文件和校验清单。

## 更换公开播客

本机 beta.py 默认选中 `dwarkesh/superintelligence-2029`。用 `REVIEW_PODCAST_SHOW`、`REVIEW_PODCAST_EPISODE` 指定其他已构建的栏目和单集。网关单独生成这期的三个公开页面，其余内容遵循组内访问设置。若已有整理好的公开 HTML 与播放器文件，可用 `REVIEW_PUBLIC_PODCAST` 指向该目录。大音频填外部 HTTPS 地址，生产站通过 CDN 提供音频字节。

## 迁移与状态

`REVIEW_WEB` 指向 Astro 的静态产物，`REVIEW_GLOSSARY` 指向词表目录，`REVIEW_STATE` 指向当前实例的 SQLite 与本地入口材料。保留同一状态目录可以在更新代码时延续评分、建议和历史统计。新实例会自动生成自己的入口。
