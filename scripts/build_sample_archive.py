"""Rebuild the five small review copies from the project's own CC0 examples."""
import base64
import hashlib
from html import escape
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

from bs4 import BeautifulSoup
import yaml

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "site" / "dist"
ARCHIVE = ROOT / "samples" / "archive"
SLUGS = ("noticing-confusion", "look-for-the-disconfirming-case",
         "rich-content-sample", "ai-alignment-in-five-minutes")
STYLES = """body{font:1rem/1.75 system-ui,sans-serif;max-width:48rem;margin:1rem auto;padding:0 .8rem}
img,svg{max-width:100%;height:auto}table{border-collapse:collapse}td,th{border:1px solid;padding:.25rem .5rem}
.en,.note{color:#494949}.en{border-inline-start:2px solid #bbb;padding-inline-start:.8rem}
pre{overflow:auto}figure{margin:1rem 0}.katex-display{display:block;overflow:auto}"""


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def reader(slug, meta, alternate):
    source = BeautifulSoup((WEB / "library" / slug / "index.html").read_bytes(), "html.parser")
    blocks = source.select("[data-reader] .blocks")
    if not blocks:
        raise ValueError(f"缺少文章正文 {slug}")
    if alternate:
        blocks[0].select_one(".blk > .zh p").string = (ROOT / "samples/early-paragraph.txt").read_text("utf8").strip()
    for block in blocks:
        for element in block.select(".blk-act, .blk-menu-key, .katex-html, [data-comment-block]"):
            element.decompose()
        for button in block.select("button"):
            button.unwrap()
        for image in block.select("img[src]"):
            origin = urlsplit(urljoin(f"/library/{slug}/", image["src"]))
            if origin.scheme:
                continue
            path = (WEB / unquote(origin.path.lstrip("/"))).resolve()
            if not path.is_relative_to(WEB.resolve()):
                raise ValueError(f"图片路径超出静态目录 {slug}")
            mime = mimetypes.guess_type(path.name)[0]
            image["src"] = "data:" + mime + ";base64," + base64.b64encode(path.read_bytes()).decode("ascii")
            image.attrs.pop("srcset", None)
        for link in block.select("a[href]"):
            if not link["href"].startswith("#"):
                link["href"] = urljoin(f"/library/{slug}/", link["href"])
                link["target"], link["rel"] = "_blank", "noopener noreferrer"
    title = escape(meta["title"])
    flavor = "早期试译示例" if alternate else "主译稿示例"
    return (f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{title}</title><style>{STYLES}</style></head><body><article class="body">'
            f'<h1>{title}</h1><p>{flavor} · {escape(meta["author"])} · CC0</p>'
            f'<p><a href="/library/{slug}/" target="_blank" rel="noopener">打开双语阅读器</a></p>'
            + "".join(str(b) for b in blocks) + "</article></body></html>\n").encode()


def main():
    articles = []
    for slug in SLUGS:
        meta = yaml.safe_load((ROOT / "content" / "articles" / slug / "meta.yaml").read_bytes())
        if meta["rights"] != "example-original":
            raise ValueError(f"此脚本只重建项目原创样稿 {slug}")
        pid = "sample-" + slug
        for coll in (("completed_lw", "trial_001") if slug == "noticing-confusion" else ("completed_lw",)):
            alternate = coll == "trial_001"
            relative = f"trials/{coll}/{pid}/reader.html" if alternate else f"posts/{pid}/reader.html"
            data = reader(slug, meta, alternate)
            out = ARCHIVE / relative
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(data)
            review = {"polished": "polished", "reviewed": "reviewed",
                      "machine_draft": "ai_draft_awaiting_human_review"}[meta["status"]]
            articles.append({"post_id": pid, "slug": pid, "source": "sample", "source_type": "body",
                             "collection": coll, "title_zh": meta["title"], "title_en": meta["title_en"],
                             "author": meta["author"], "page_url": meta["source_url"], "tags_en": [],
                             "booklist_selection": {"topic_tags": meta["topics"]},
                             "review_status": "unreviewed" if alternate else review, "rights": meta["rights"],
                             "files": {"reader": {"path": relative, "sha256": digest(data), "bytes": len(data)}}})
    # Keep the curated excerpts separate from the generated CC0 versions.
    for item in json.loads((ROOT / "samples" / "excerpts.json").read_bytes()):
        file = item["files"]["reader"]
        path = (ARCHIVE / file["path"]).resolve()
        if not path.is_relative_to(ARCHIVE.resolve()) or digest(path.read_bytes()) != file["sha256"]:
            raise ValueError("节选文件校验失败")
        articles.append(item)
    total = len({(item["source"], item["post_id"]) for item in articles})
    manifest = {"schema": "lw-trans.completed-bodies-export/1", "scope": "结构样本和真实译稿短节选。仅项目自写的示例适用 example-original 权利登记。",
                "counts": {"unique_articles": total, "versions": len(articles)}, "articles": articles}
    data = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()
    (ARCHIVE / "manifest.json").write_bytes(data)
    (ARCHIVE / "manifest.sha256").write_bytes((digest(data) + "\n").encode("ascii"))
    print(f"已生成 {total} 篇文章的 {len(articles)} 份译稿阅读页")


if __name__ == "__main__":
    main()
