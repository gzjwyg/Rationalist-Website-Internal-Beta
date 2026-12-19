"""Archive and internal group review workspace for a built Rat-webs site."""
import csv
import gzip
import hashlib
import hmac
import html
import io
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import time
from contextlib import closing, contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import BoundedSemaphore
from urllib.parse import parse_qsl, quote, unquote, urlsplit

from bs4 import BeautifulSoup
from admin_access import ADMIN_COOKIE, AdminAccess, POLICY, WINDOW, admin_cookie, login_page
from dashboard import DASHBOARD, PERIODS, dashboard_page, media_catalog
from shelves import SECTIONS, section_of
from listings import Listing, detail_url, filters, option, return_context
from panel import Panel, ROLES, cookie_digest
from proofreading import Proofreading, ProofError
from protection import CRAWLER, GatewayServer, budgets, network, site_policy
from transcript import fold_transcript
from team_pages import Pages, JOIN, counts, summary_table
from import_terms import read_canonical


ASSETS = Path(__file__).resolve().parent
STATIC_MIME = {
    ".js": "application/javascript", ".mjs": "application/javascript", ".css": "text/css",
    ".json": "application/json", ".wasm": "application/wasm", ".woff2": "font/woff2",
    ".svg": "image/svg+xml",
}
# Text responses are gzipped when the browser accepts it: a long chapter page shrinks about fourfold.
COMPRESSIBLE = ("text/", "application/javascript", "application/json", "image/svg+xml", "application/xml", "application/rss+xml")


def accepts_gzip(header):
    """Whether an Accept-Encoding header allows gzip (by name or *, without q=0)."""
    for part in (header or "").split(","):
        name, _, params = part.partition(";")
        if name.strip().lower() in ("gzip", "*"):
            return not re.fullmatch(r"\s*q\s*=\s*0(\.0{0,3})?\s*", params)
    return False


def static_cache(route):
    """Cache-Control for a built file. Fingerprinted bundles never change; media rarely does; the rest
    (search index, preview data, feeds) is revalidated with its ETag on every use."""
    if route.startswith("/_astro/"):
        return "private, max-age=31536000, immutable"
    if route.startswith("/media/"):
        return "private, max-age=86400"
    return "private, no-cache"


PUBLIC_PODCAST = Path(os.environ.get("REVIEW_PUBLIC_PODCAST", ASSETS / "public_podcast"))
PODCAST_SHOW = os.environ.get("REVIEW_PODCAST_SHOW", "thinking-out-loud")
PODCAST_EPISODE = os.environ.get("REVIEW_PODCAST_EPISODE", "001-calibration")
PODCAST_PAGES = {
    "/podcasts": "catalog.html",
    f"/podcasts/{PODCAST_SHOW}": "show.html",
    f"/podcasts/{PODCAST_SHOW}/{PODCAST_EPISODE}": "episode.html",
}
PODCAST_ASSETS = {
    "/podcasts/assets/sample.mp3": ("sample.mp3", "audio/mpeg"),
    "/podcasts/assets/player-v1.css": ("player-v1.css", "text/css; charset=utf-8"),
    "/podcasts/assets/player-v1.js": ("player-v1.js", "text/javascript; charset=utf-8"),
}
COOKIE = "__Host-rat-review"
STATES = {"pending": "待筛", "keep": "入选", "later": "暂缓"}
RATINGS = {
    "popularity": ("大众度", "1 分面向小众读者，5 分适合广泛读者。"),
    "recommendation": ("推荐度", "1 分推荐意愿低，5 分强烈推荐。"),
}
EMPTY_DECISION = {"state": "pending", "note": "", "updated": 0, "popularity": None, "recommendation": None}
SOURCES = {"sample": "本站演示稿", "lesswrong": "LessWrong", "putanumonit": "Putanumonit", "ssc": "Slate Star Codex", "acx": "Astral Codex Ten"}
REVIEW = {"polished": "已精修", "reviewed": "已校对", "unreviewed": "待审校", "needs_review": "需复核", "ai_draft_awaiting_human_review": "待人工审校"}
COLLECTIONS = {"completed_lw": "主译稿", "trial_001": "早期试译", "blog_trial_001": "试译"}
DAYS = 30 * 86400
SPEED_SIZES = (64 * 1024, 256 * 1024, 1024 * 1024, 4 * 1024 * 1024)
SPEED_BYTES = memoryview(os.urandom(SPEED_SIZES[-1]))
SPEED_SLOTS = BoundedSemaphore(2)


def esc(text):
    return html.escape(str(text or ""), quote=True)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_url(version):
    return "/review/read/" + version + "/"


def rating_controls(name, current):
    title, hint = RATINGS[name]
    choices = []
    for score in (None, 1, 2, 3, 4, 5):
        value = "" if score is None else str(score)
        label = value or "未评"
        accessible = f"{score} 分" if score is not None else "未评分"
        checked = " checked" if score == current else ""
        choices.append(f'<label><input type="radio" name="{name}" value="{value}" aria-label="{accessible}"{checked}>'
                       f'<span>{label}</span></label>')
    return (f'<fieldset class="rw-score" aria-describedby="{name}-hint"><legend>{title}</legend>'
            f'<p id="{name}-hint">{hint}</p><div class="rw-score-options">{"".join(choices)}</div></fieldset>')


SCORE_FILTERS = {"unrated", "rated", "1", "2", "3", "4", "5", "min2", "min3", "min4"}


def score_matches(score, criterion):
    if not criterion:
        return True
    if criterion == "unrated":
        return score is None
    if score is None:
        return False
    if criterion == "rated":
        return True
    return score >= int(criterion[3:]) if criterion.startswith("min") else str(score) == criterion


def rating_filter(name, current):
    exact = "".join(option(str(n), f"{n} 分", current) for n in range(1, 6))
    minimum = "".join(option(f"min{n}", f"至少 {n} 分", current) for n in range(2, 5))
    return (f'<label>{RATINGS[name][0]}<select name="{name}">' + option("", "不限", current)
            + option("unrated", "未评分", current) + option("rated", "已评分", current)
            + f'<optgroup label="指定分数">{exact}</optgroup><optgroup label="最低分数">{minimum}</optgroup></select></label>')


class Archive:
    def __init__(self, root, expected_manifest):
        self.root = root.resolve()
        raw = (root / "manifest.json").read_bytes()
        if digest(raw) != expected_manifest:
            raise ValueError("Archive manifest digest mismatch")
        manifest = json.loads(raw)
        if manifest["schema"] != "lw-trans.completed-bodies-export/1":
            raise ValueError("Unsupported archive")
        self.groups, self.versions, self.aliases, self.files = {}, {}, {}, {}
        for item in manifest["articles"]:
            self.add(item)
        if len(self.groups) != manifest["counts"]["unique_articles"]:
            raise ValueError("Archive article count mismatch")
        self.ordered = list(self.versions)
        self.positions = {key: i for i, key in enumerate(self.ordered)}
        for group in self.groups.values():
            versions = [self.versions[k] for k in group["versions"]]
            group["search"] = " ".join(filter(None, [group["en"], group["book_title"], group["pid"], group["source"],
                                                      *group["topics"], *(v["title"] for v in versions),
                                                      *(v["author"] for v in versions)])).casefold()
        # Several translations can refer to one original. Use the catalogue's primary version.
        targets = {}
        for row in self.versions.values():
            primary = self.groups[row["group"]]["versions"][0]
            path = read_url(primary)
            if targets.setdefault(row["url"], path) != path:
                targets[row["url"]] = None
        self.link_index = json.dumps(targets, separators=(",", ":")).encode()
        self.link_index_etag = '"' + digest(self.link_index) + '"'

    def add(self, item):
        pid, source, collection = item["post_id"], item["source"], item["collection"]
        if source not in SOURCES or collection not in COLLECTIONS or item["source_type"] != "body":
            raise ValueError("Unexpected archive source")
        key = collection + "-" + pid.replace(":", "-")
        if not re.fullmatch(r"[A-Za-z0-9_-]+", key) or key in self.versions:
            raise ValueError("Duplicate or invalid version ID")
        url = urlsplit(item["page_url"])
        if url.scheme not in {"http", "https"} or not url.hostname:
            raise ValueError("Invalid source URL")
        file = item["files"]["reader"]
        path = (self.root / file["path"]).resolve()
        if not path.is_relative_to(self.root) or digest(path.read_bytes()) != file["sha256"]:
            raise ValueError("Reader is missing or differs from the archive: " + key)
        self.files[key] = (path, file["sha256"])
        group = source + ":" + pid
        book = item.get("booklist_selection") or {}
        terms = dict.fromkeys((book.get("topic_tags") or []) + (item.get("tags_en") or []))
        if group not in self.groups:
            section = section_of(item.get("section"), terms)
            self.groups[group] = {"title":item["title_zh"], "en":item["title_en"], "author":item.get("author"),
                                  "source":SOURCES[source], "source_key":source, "pid":pid, "topics":list(terms), "section":section,
                                  "rank":book.get("booklist_order"), "book_title":book.get("booklist_title_zh"), "versions":[]}
        row = {"id":key, "group":group, "title":item["title_zh"], "en":item["title_en"], "author":item.get("author"),
               "source":SOURCES[source], "url":item["page_url"], "posted_at":item.get("posted_at"), "kind":COLLECTIONS[collection],
               "review":REVIEW.get(item.get("review_status"), "待审校")}
        self.groups[group]["versions"].append(key)
        self.versions[key] = row
        for alias in (pid.replace(":", "-"), item.get("slug"), url.path.strip("/").split("/")[-1]):
            if alias and re.fullmatch(r"[A-Za-z0-9_-]+", alias):
                self.aliases.setdefault(alias, key)


class Store:
    def __init__(self, folder, link_hash):
        self.path = folder / "screening.sqlite3"
        self.link_hash = link_hash
        self.admin = AdminAccess(self.db, folder)
        with self.db() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS decisions(version TEXT PRIMARY KEY, state TEXT NOT NULL, note TEXT NOT NULL, updated INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, gate TEXT NOT NULL, expires INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS ratings (
                    version TEXT NOT NULL,
                    dimension TEXT NOT NULL CHECK (dimension IN ('popularity','recommendation')),
                    score INTEGER NOT NULL CHECK (typeof(score) = 'integer' AND score BETWEEN 1 AND 5),
                    updated INTEGER NOT NULL,
                    PRIMARY KEY (version, dimension)
                );
            """)

    @contextmanager
    def db(self):
        with closing(sqlite3.connect(self.path, timeout=10)) as conn, conn:
            yield conn

    def enter(self, token):
        if not isinstance(token, str) or not hmac.compare_digest(digest(token.encode()), self.link_hash):
            return None
        session = secrets.token_urlsafe(32)
        now = int(time.time())
        with self.db() as db:
            db.execute("DELETE FROM sessions WHERE expires <= ? OR gate != ?", (now, self.link_hash))
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(session.encode()), self.link_hash, now + DAYS))
        return session

    def allowed(self, raw):
        if self.admin.allowed(raw):
            return True
        token = cookie_digest(raw, COOKIE)
        if not token:
            return False
        with self.db() as db:
            return bool(db.execute("SELECT 1 FROM sessions WHERE digest=? AND gate=? AND expires>?",
                                   (token, self.link_hash, int(time.time()))).fetchone())

    def selections(self):
        with self.db() as db:
            db.execute("BEGIN")
            choices = {key: dict(EMPTY_DECISION, state=state, note=note, updated=updated)
                       for key, state, note, updated in db.execute("SELECT version,state,note,updated FROM decisions")}
            for key, dimension, score, updated in db.execute("SELECT version,dimension,score,updated FROM ratings"):
                if key not in choices:
                    choices[key] = EMPTY_DECISION.copy()
                choices[key][dimension] = score
                choices[key]["updated"] = max(choices[key]["updated"], updated)
            return choices

    def save(self, key, state=None, note=None, ratings=None):
        updated = int(time.time())
        with self.db() as db:
            if state is not None or note is not None:
                db.execute("""
                    INSERT INTO decisions(version,state,note,updated)
                    VALUES(:key, coalesce(:state,'pending'), coalesce(:note,''), :updated)
                    ON CONFLICT(version) DO UPDATE SET
                        state=coalesce(:state, decisions.state),
                        note=coalesce(:note, decisions.note),
                        updated=excluded.updated
                """, {"key": key, "state": state, "note": note, "updated": updated})
                db.execute("DELETE FROM decisions WHERE version=? AND state='pending' AND note=''", (key,))
            for dimension, score in (ratings or {}).items():
                if score is None:
                    db.execute("DELETE FROM ratings WHERE version=? AND dimension=?", (key, dimension))
                else:
                    db.execute("INSERT INTO ratings(version,dimension,score,updated) VALUES(?,?,?,?) "
                               "ON CONFLICT(version,dimension) DO UPDATE SET score=excluded.score,updated=excluded.updated",
                               (key, dimension, score, updated))


class Site:
    def __init__(self, archive, store, web, origin, panel=None, glossary=None, *, open_entry=False):
        self.archive, self.store, self.web, self.origin = archive, store, web.resolve(), origin
        self.open_entry = open_entry
        self.panel = panel
        self.proof = Proofreading(store.db, archive, self.web, f"/podcasts/{PODCAST_SHOW}/{PODCAST_EPISODE}/",
                                  PUBLIC_PODCAST / "episode.html") if panel else None
        episode = PUBLIC_PODCAST / "episode.html"
        self.episode_html = fold_transcript(episode.read_text("utf-8")) if episode.is_file() else None
        self.media_catalog = media_catalog(self.web)
        if panel:
            panel.traffic.register_media(self.media_catalog)
        self.article_index = {key: (group["title"], read_url(group["versions"][0]))
                              for key, group in archive.groups.items()}
        for source in (self.web / "library").glob("*/index.html"):
            slug = source.parent.name
            if slug in archive.aliases:
                continue
            title = BeautifulSoup(source.read_bytes(), "html.parser").find("h1")
            if title:
                self.article_index["native:" + slug] = (title.get_text(" ", strip=True), "/library/" + quote(slug) + "/")
        page = BeautifulSoup((web / "library/index.html").read_text("utf8"), "html.parser")
        main = page.select_one("main#main")
        if not main or not page.select_one("header.site-header"):
            raise ValueError("Expected a Rat-webs guest site")
        main.clear()
        main.append("__SCREENING_MAIN__")
        page.title.string = "__SCREENING_TITLE__"
        for t in page.select('script[src*="/api/companion/"], companion-dock, script[type="speculationrules"], script[type="module"]:not([src]), link[rel=alternate]'):
            t.decompose()
        for group in page.select('#settings [data-pref="mode"], #settings [data-pref="terms"]'):
            heading = group.find_previous_sibling("h2")
            if heading:
                heading.decompose()
            group.decompose()
        for note in page.select("#settings .panel-note:not([data-no-serif])"):
            note.decompose()
        # The shell comes from the library page: each wrapped page marks its own place in the nav.
        for link in page.select(".site-nav a[href]"):
            del link["aria-current"]
            link["data-nav"] = link["href"]
        page.head.append(page.new_tag("meta", attrs={"name":"robots","content":"noindex,nofollow,noarchive"}))
        page.head.append(page.new_tag("link", attrs={"rel":"stylesheet","href":"/review/assets/review.css"}))
        page.body.append(page.new_tag("script", attrs={"src":"/review/assets/review.js","defer":""}))
        if panel:
            page.head.append(page.new_tag("link", attrs={"rel":"stylesheet","href":"/review/assets/team.css"}))
            page.body.append(page.new_tag("script", attrs={"src":"/review/assets/team.js","defer":""}))
        self.shell = str(page)
        self.pages = Pages(self,panel,glossary) if panel else None

    def wrap(self, title, main, nav=None):
        shell = self.shell.replace(f'data-nav="{nav}"', f'data-nav="{nav}" aria-current="page"', 1) if nav else self.shell
        return shell.replace("__SCREENING_TITLE__", esc(title)+" · 理性文库").replace("__SCREENING_MAIN__", main)

    def visit_kind(self, route):
        path = route.rstrip("/").removesuffix("/index.html").rstrip("/")
        if match := re.fullmatch(r"/review/read/([A-Za-z0-9_-]+)", path):
            version = self.archive.versions.get(match[1])
            return ("article", version["group"]) if version else None
        if path == "/review" or path.startswith(("/review/", "/admin", "/staff/", "/internal/", "/api/")):
            return None
        if match := re.fullmatch(r"/library/([^/]+)", path):
            alias = self.archive.aliases.get(match[1])
            if alias:
                return "article", self.archive.versions[alias]["group"]
            key = "native:" + match[1]
            if key in self.article_index:
                return "article", key
        media = self.media_catalog.get(path)
        if media:
            kind = "podcast" if media.category == "podcasts" and media.level == "detail" else "page"
            return kind, path
        return "page", None

    def catalog(self, choices=None, params=None, fragment=False):
        params = params or {}
        query = filters(params, {"q":None, "section":SECTIONS, "source":SOURCES, "state":STATES,
                                 "popularity":SCORE_FILTERS, "recommendation":SCORE_FILTERS})
        admin = choices is None and self.panel
        if choices is None:
            choices = self.store.selections()
        words = query.get("q","").casefold().split()
        matches = []
        for group in self.archive.groups.values():
            if query.get("source",group["source_key"]) != group["source_key"] or not all(w in group["search"] for w in words):
                continue
            versions = []
            for key in group["versions"]:
                pick = choices.get(key, EMPTY_DECISION)
                if query.get("state",pick["state"]) == pick["state"] and all(
                        score_matches(pick[n],query.get(n)) for n in RATINGS):
                    versions.append((self.archive.versions[key],pick))
            if versions:
                matches.append((group,versions))
        # The section tabs count what the other filters leave, so they are applied last.
        shelves = {"": len(matches), **{k: sum(g["section"] == k for g, _ in matches) for k in SECTIONS}}
        matches = [m for m in matches if query.get("section", m[0]["section"]) == m[0]["section"]]
        listing = Listing("/library/", query, params.get("page","1"), matches)
        rows = []
        for group, versions in listing.items:
            primary = versions[0][0]
            links = []
            for v, pick in versions:
                attrs = [f'data-state="{esc(pick["state"])}"']
                scores = []
                for name, (label, _) in RATINGS.items():
                    if pick[name] is not None:
                        attrs.append(f'data-{name}="{pick[name]}"')
                        scores.append(f'{label} {pick[name]}')
                summary = f'<small class="rw-version-scores">{" · ".join(scores)}</small>' if scores else ""
                links.append(f'<a href="{esc(listing.detail(read_url(v["id"])))}" class="rw-version" {" ".join(attrs)}>'
                             f'{esc(v["kind"])} · {STATES[pick["state"]]}{summary}</a>')
            author = group["author"] if group["author"] not in ("Unknown",None) else ""
            tags = " · ".join(filter(None,[SECTIONS[group["section"]],group["source"],author,"、".join(group["topics"])]))
            rows.append(f'<li data-work data-section="{group["section"]}" data-source="{esc(group["source_key"])}"><div><h2><a href="{esc(listing.detail(read_url(primary["id"])))}">'
                        f'{esc(primary["title"])}</a></h2><p lang="en">{esc(group["en"])}</p><p class="rw-meta">{esc(tags)}</p>'
                        f'</div><div class="rw-versions">{"".join(links)}</div></li>')
        total = len(self.archive.groups)
        admin_link = '<a href="/review/dashboard/">站务后台</a><a href="/review/participants/">参与成员</a><a href="/review/feedback/">改进建议</a>' if admin else ''
        tools = f'<nav aria-label="文库工具">{admin_link}<a href="/review/speed/" data-no-prefetch>网络测速</a><a href="/review/selections.csv" download>导出筛选结果</a></nav>'
        results = listing.results(rows,total=total,unit="篇",css="rw-list",count_id="rw-count",empty="没有符合条件的文章。",tools=tools,
                                  data={"shelves":json.dumps(shelves,separators=(",",":"))})
        if fragment:
            return results
        current = query.get("section","")
        tabs = "".join(f'<label><input type="radio" name="section" value="{k}"{" checked" if k == current else ""}>{v}'
                       f'<small data-shelf-count="{k}">{shelves[k]}</small></label>' for k,v in {"":"全部",**SECTIONS}.items())
        sources = "".join(option(k,v,query.get("source","")) for k,v in {"":"全部来源",**SOURCES}.items())
        states = "".join(option(k,v,query.get("state","")) for k,v in {"":"全部状态",**STATES}.items())
        picks = [v for k,v in choices.items() if k in self.archive.versions]
        reviewed = sum(c["state"] != "pending" for c in picks)
        rated = sum(all(c[n] is not None for n in RATINGS) for c in picks)
        scores = "".join(rating_filter(n,query.get(n,"")) for n in RATINGS)
        main = f'''<section class="wrap rw-screen"><header class="page-head"><h1>译稿筛查</h1><p>{total} 篇文章，{len(self.archive.versions)} 份完整译稿。已标记入选或暂缓 {reviewed} 份，完成两项评分 {rated} 份。</p></header>
        <form class="rw-search" action="/library/" method="get" data-list-form="rat-screening-catalog">
        <fieldset class="shelf-tabs rw-shelves"><legend class="sr-only">分类</legend>{tabs}</fieldset><label>查找文章<input name="q" type="search" maxlength="180" value="{esc(query.get("q",""))}" placeholder="标题、作者、主题或文章 ID"></label>
        <label>来源<select name="source">{sources}</select></label><label>筛查状态<select name="state">{states}</select></label>{scores}
        <button class="btn" type="submit">筛选</button></form>{results}</section>'''
        return self.wrap("译稿筛查",main,"/library/")

    def reader(self, key, choices=None, group_stats="", reviewer="owner", context=""):
        v = self.archive.versions[key]
        pick = (self.store.selections() if choices is None else choices).get(key, EMPTY_DECISION)
        group = self.archive.groups[v["group"]]
        pos = self.archive.positions[key]
        order = self.archive.ordered
        back = esc("/library/" + ("?" + context if context else ""))
        prev = f'<a href="{esc(detail_url(read_url(order[pos-1]),context))}">上一份</a>' if pos else ""
        nxt = f'<a href="{esc(detail_url(read_url(order[pos+1]),context))}">下一份</a>' if pos+1 < len(order) else ""
        alternates = " · ".join(f'<a href="{esc(detail_url(read_url(other),context))}">切换到{esc(self.archive.versions[other]["kind"])}</a>' for other in group["versions"] if other != key)
        options = "".join(f'<option value="{k}"{" selected" if pick["state"]==k else ""}>{s}</option>' for k,s in STATES.items())
        scores = "".join(rating_controls(name, pick[name]) for name in RATINGS)
        control = f'''<form class="rw-pick" data-version="{esc(key)}" data-reviewer="{esc(reviewer)}" method="post" action="/review/decision">
        <div class="rw-ratings">{scores}</div><label>我的筛选<select name="state">{options}</select></label>
        <label class="rw-note">筛查备注<textarea name="note" maxlength="2000" rows="1" placeholder="记下选择理由或待核对的段落">{esc(pick["note"])}</textarea></label>
        <button type="submit" class="btn primary" disabled>保存</button><output aria-live="polite"></output></form>''' if reviewer else '<p><a href="/review/identify/">用昵称登录后评分</a></p>'
        author = v["author"] if v["author"] and v["author"].strip().lower() not in ("unknown", "n/a") else "作者待核实"
        published = ("原文发布于 " + esc(v["posted_at"][:10])) if v["posted_at"] else "原文发布日期待补"
        main = f'''<section class="wrap rw-screen rw-reading rw-article"><nav class="rw-reader-nav" aria-label="译稿导航"><a href="{back}" data-return>返回目录</a>{prev}{nxt}{alternates}<a href="/review/speed/" data-no-prefetch>网络测速</a></nav>
        <header class="page-head"><h1>{esc(v["title"])}</h1><p>{esc(v["en"])}</p><p class="rw-meta">{esc(author)} · {esc(v["source"])} · {published} · {esc(v["kind"])} · {esc(v["review"])} · <a href="{esc(v["url"])}" target="_blank" rel="noopener noreferrer">原文 ↗</a></p></header>{control}{group_stats}
        <iframe id="rw-body" title="中文正文" src="/review/text/{quote(key)}/" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe>
        <nav class="rw-reader-nav"><a href="{back}" data-return>返回目录</a>{prev}{nxt}</nav></section>'''
        return self.wrap(v["title"], main, "/library/")

    def export(self, choices=None):
        if choices is None:
            choices = self.store.selections()
        out = io.StringIO(newline="")
        w = csv.writer(out)
        w.writerow(["版本 ID","文章 ID","中文标题","译稿","筛查状态","筛查备注","原文链接",*[label for label, _ in RATINGS.values()]])
        def safe(value):
            return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value
        for k,v in self.archive.versions.items():
            s = choices.get(k, EMPTY_DECISION)
            row = [k,self.archive.groups[v["group"]]["pid"],v["title"],v["kind"],STATES[s["state"]],s["note"],v["url"]]
            w.writerow([safe(x) for x in row] + [s[name] for name in RATINGS])
        return out.getvalue().encode("utf-8-sig")

    def speed(self):
        template = (ASSETS / "speed.html").read_text("utf8")
        return self.wrap("网络测速", template.replace("__SIZES__", ",".join(map(str, SPEED_SIZES))))


GATE = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>译稿筛查 · 理性文库</title>
<style>body{max-width:34rem;margin:20vh auto;padding:1rem;font:17px/1.7 system-ui,sans-serif;color:#26352a;background:#faf9f5}</style><h1>理性文库</h1><p id="msg">正在打开译稿筛查。</p>
<script>(async () => {
  const token = location.hash.slice(1);
  const path = location.pathname.endsWith("/") ? location.pathname.slice(0,-1) : location.pathname;
  const dashboard = path === "/review/dashboard" || path === "/review/dashboard/open";
  const destination = dashboard ? "/review/dashboard/" : ["/review/speed", "/review/participants", "/review/feedback"].includes(path) ? path + "/" : "/library/";
  history.replaceState(null, "", location.pathname);
  const msg = document.querySelector("#msg");
  if (!token && dashboard) { location.replace("/review/dashboard/"); return; }
  if (!token) { msg.textContent = "请使用你的专属测试链接打开文库。"; return; }
  try {
    const r = await fetch("/review/enter", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({token})});
    if (r.ok) location.replace(destination);
    else msg.textContent = "测试链接无效，请打开原来的完整链接。";
  } catch { msg.textContent = "连接暂时失败，请重新打开完整测试链接。"; }
})();</script></html>"""


class Handler(BaseHTTPRequestHandler):
    server_version = "RatReview"

    def version_string(self):
        return self.server_version

    def client_network(self):
        forwarded = self.headers.get("X-Forwarded-For") if os.environ.get("REVIEW_PROXY_CLIENT_IP") == "1" else None
        return network(self.client_address[0], forwarded)

    def throttled(self, *groups):
        guard = getattr(self.server, "guard", None)
        wait = guard and guard.allow(self.client_network(), *groups)
        if not wait:
            return False
        self.reply(429, f"请求较频繁，请在 {wait} 秒后重试。", "text/plain; charset=utf-8",
                   {"Retry-After":str(wait)})
        return True

    def checked_route(self):
        if len(self.path) > 8192 or self.path.count("&") > 100:
            self.reply(414)
            return None
        try:
            route = unquote(urlsplit(self.path).path, errors="strict")
            if (not route.startswith("/") or "//" in route or "\\" in route or
                    any(part.startswith(".") for part in route.split("/")) or
                    re.search(r"[\x00-\x1f\x7f]", route)):
                raise ValueError
        except ValueError:
            self.reply(400)
            return None
        if route == "/review/health" and self.command != "POST" and self.client_address[0] in ("127.0.0.1", "::1"):
            return route
        if self.throttled("requests"):
            return None
        if route == "/robots.txt" and self.command != "POST":
            self.reply(200, "User-agent: *\nDisallow: /\n", "text/plain; charset=utf-8")
            return None
        if route == "/review/health":
            self.reply(404)
            return None
        if CRAWLER.search(self.headers.get("User-Agent", "")):
            self.reply(403)
            return None
        groups = budgets(self.command, route)
        if groups and self.throttled(*groups):
            return None
        return route

    def log_message(self, *_):
        pass

    def reply(self, status, content=b"", mime="text/html; charset=utf-8", headers=None):
        if isinstance(content,str):
            if (self.command == "GET" and status == 200 and mime.startswith("text/html") and
                    getattr(self, "visit", None) and "</head>" in content):
                receipt = self.site.panel.traffic.issue(*self.visit)
                script = f'<script defer src="/review/assets/visits.js" data-view="{receipt}"></script>'
                content = content.replace("</head>", script + "</head>", 1)
            content = content.encode()
        headers = dict(headers or {})
        if mime.startswith("text/html") and hasattr(self.server, "policy"):
            headers.setdefault("Content-Security-Policy", self.server.policy)
        if mime.startswith("image/svg+xml"):
            headers.setdefault("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
        if (status == 200 and len(content) >= 1024 and "Content-Encoding" not in headers
                and mime.startswith(COMPRESSIBLE) and accepts_gzip(self.headers.get("Accept-Encoding"))):
            content = gzip.compress(content, 5, mtime=0)
            headers["Content-Encoding"] = "gzip"
            headers["Vary"] = f'{headers["Vary"]}, Accept-Encoding' if "Vary" in headers else "Accept-Encoding"
        self.send_response(status)
        self.send_header("Content-Type",mime)
        if status not in (204, 304):
            self.send_header("Content-Length",str(len(content)))
        for k,v in {"Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer",
                    "X-Frame-Options":"SAMEORIGIN", "Cross-Origin-Resource-Policy":"same-origin",
                    "X-Robots-Tag":"noindex, nofollow, noarchive", "X-Content-Type-Options":"nosniff",
                    **headers}.items():
            self.send_header(k,v)
        self.end_headers()
        if self.command != "HEAD" and len(content):
            try:
                self.wfile.write(content)
            except (ConnectionError, TimeoutError):
                self.close_connection = True
        # Daily outbound traffic for the owner dashboard: the response bodies this gateway writes.
        # Health probes and the owner's speed test are infrastructure, not reading traffic.
        if self.command != "HEAD" and status == 200 and len(content) and getattr(self.site, "panel", None):
            path = urlsplit(self.path).path
            if path != "/review/health" and not path.startswith("/review/speed"):
                self.site.panel.traffic.add_bytes(len(content))

    def file(self, path, route, mime):
        """A file that is the same for every member: cached by kind, revalidated by its ETag."""
        stat = path.stat()
        cache = {"Cache-Control": static_cache(route), "ETag": f'W/"{stat.st_size:x}-{stat.st_mtime_ns:x}"'}
        if cache["ETag"] in (t.strip() for t in (self.headers.get("If-None-Match") or "").split(",")):
            return self.reply(304,b"",mime,cache)
        return self.reply(200,path.read_bytes(),mime,cache)

    @property
    def site(self):
        return self.server.site

    def member(self):
        if not self.site.panel or self.site.store.admin.allowed(self.headers.get("Cookie")):
            return None
        return self.site.panel.session(self.headers.get("Cookie"),COOKIE)

    def page(self, markup, member, headers=None):
        if self.site.pages:
            markup = self.site.pages.decorate(markup, member)
            page = self.site.proof.route(unquote(urlsplit(self.path).path)) if self.site.proof else None
            if page:
                kind = self.site.proof.sources[page][1]
                actor = (member[0] or "") if member else "owner"
                assets = (f'<link rel="stylesheet" href="/review/assets/proofreading.css">'
                          f'<script defer src="/review/assets/proofreading.js" data-page="{esc(page)}" '
                          f'data-kind="{kind}" data-actor="{esc(actor)}"></script>')
                markup = markup.replace("</head>", assets + "</head>", 1)
        return self.reply(200, markup, headers=headers)

    def session_cookie(self, session):
        return {"Set-Cookie":f"{COOKIE}={session}; Max-Age={DAYS if session else 0}; Path=/; HttpOnly; Secure; SameSite=Lax"}

    def do_HEAD(self):
        self.do_GET()

    def public_audio(self, path):
        with path.open("rb") as audio:
            size = os.fstat(audio.fileno()).st_size
            first, last = 0, size - 1
            requested = self.headers.get("Range")
            if requested:
                match = re.fullmatch(r"bytes=(\d{0,20})-(\d{0,20})", requested.strip())
                if match and any(match.groups()):
                    start, end = match.groups()
                    first = int(start) if start else max(0, size - int(end))
                    last = min(int(end), size - 1) if start and end else size - 1
                else:
                    first = size
                if first > last:
                    return self.reply(416, b"", "audio/mpeg", {"Content-Range": f"bytes */{size}"})
            count = last - first + 1
            self.send_response(206 if requested else 200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(count))
            self.send_header("Cache-Control", "public, max-age=300")
            if requested:
                self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
            self.end_headers()
            if self.command == "HEAD":
                return
            audio.seek(first)
            try:
                while count:
                    chunk = audio.read(min(count, 65536))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    count -= len(chunk)
            except (ConnectionError, TimeoutError):
                self.close_connection = True

    def do_GET(self):
        self.visit = None
        route = self.checked_route()
        if route is None:
            return
        if route in ("/library/index.html","/glossary/index.html"):
            route = route.removesuffix("index.html")
        if route == "/review/health":
            return self.reply(200,b"ok","text/plain")
        if route in PODCAST_ASSETS:
            name, mime = PODCAST_ASSETS[route]
            asset = PUBLIC_PODCAST / name
            if asset.is_file():
                if mime == "audio/mpeg":
                    return self.public_audio(asset)
                return self.reply(200, asset.read_bytes(), mime, {"Cache-Control": "public, max-age=300"})
        if self.site.panel and route in ("/review/assets/team.js","/review/assets/team.css","/review/assets/visits.js","/review/assets/dashboard.css","/review/assets/admin-entry.js","/review/assets/proofreading.js","/review/assets/proofreading.css"):
            asset = ASSETS / route.rsplit("/",1)[1]
            return self.file(asset,route,"text/css; charset=utf-8" if asset.suffix==".css" else "application/javascript; charset=utf-8")
        raw_cookie = self.headers.get("Cookie")
        member = self.member()
        owner = not member and self.site.store.allowed(raw_cookie)
        if self.site.panel and route.rstrip("/") == "/review/dashboard/open":
            return self.reply(200, GATE)
        if self.site.panel and route.rstrip("/") == "/review/dashboard/comics":
            if not self.site.store.admin.allowed(raw_cookie):
                return self.reply(200, login_page().replace('</form>', '<input type="hidden" name="section" value="comics"></form>'), headers=POLICY)
            from comic_dashboard import render
            from http.cookies import SimpleCookie
            try:
                result = render(dict(parse_qsl(urlsplit(self.path).query, max_num_fields=16)))
            except ValueError:
                return self.reply(400, "漫画筛选条件无效。")
            return self.reply(200, result, headers={**POLICY,
                "Set-Cookie": admin_cookie(SimpleCookie(raw_cookie)[ADMIN_COOKIE].value),
                "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src https://d2bk9c2chp5323.cloudfront.net; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"})
        if self.site.panel and route.rstrip("/") == DASHBOARD.rstrip("/"):
            if not owner:
                return self.reply(200, login_page(), headers=POLICY)
            params = dict(parse_qsl(urlsplit(self.path).query))
            period, query, number = params.get("range", "week"), params.get("q", "").strip(), params.get("page", "1")
            if period not in PERIODS or len(query) > 120 or not re.fullmatch("[1-9][0-9]{0,6}", number):
                return self.reply(400, "统计筛选条件无效。")
            renewal = {}
            if self.site.store.admin.allowed(raw_cookie):
                from http.cookies import SimpleCookie
                renewal = {"Set-Cookie":admin_cookie(SimpleCookie(raw_cookie)[ADMIN_COOKIE].value)}
            return self.reply(200, dashboard_page(self.site, period, query, int(number)),
                              headers={**POLICY, **renewal, "Content-Security-Policy":"default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"})
        if self.site.panel and not owner and self.command == "GET":
            self.visit = self.site.visit_kind(route)
        podcast_page = PODCAST_PAGES.get(route.rstrip("/"))
        if podcast_page and (podcast_page == "episode.html" or not (member or owner)):
            path = PUBLIC_PODCAST / podcast_page
            if path.is_file():
                markup = self.site.episode_html if podcast_page == "episode.html" else path.read_text("utf-8")
                return self.page(markup, member) if member or owner else self.reply(200, markup)
        if self.site.panel and route.rstrip("/") == "/review/feedback":
            if not owner:
                return self.reply(200,GATE)
            params = dict(parse_qsl(urlsplit(self.path).query))
            before, status, query = params.get("before"), params.get("status",""), params.get("q","").strip()
            if ((before is not None and not re.fullmatch("[1-9][0-9]{0,17}", before))
                    or status not in ("","open","done") or len(query)>120):
                return self.reply(400)
            return self.page(self.site.pages.feedback(int(before) if before else None,status,query),None)
        if self.site.panel and route.rstrip("/")=="/review/participants":
            return self.page(self.site.pages.participants(),None) if owner else self.reply(200,GATE)
        # Existing public novel pages may be a visitor's first link. Reuse the
        # read-only home session, with the same rate limit and no session on HEAD.
        if (self.site.panel and self.site.open_entry and not (member or owner)
                and re.fullmatch(r"/fiction/[a-z0-9][a-z0-9-]*(?:/[a-z0-9][a-z0-9-]*)?/", route)):
            novel = (self.site.web / route.lstrip("/") / "index.html").resolve()
            if novel.is_relative_to(self.site.web / "fiction") and novel.is_file():
                headers = None
                if self.command == "GET":
                    if self.throttled("session"):
                        return
                    headers = self.session_cookie(self.site.panel.browse("", invited=True))
                return self.page(novel.read_text("utf8"), (None, None, None), headers)
        if self.site.panel and (route=="/" or route.rstrip("/")=="/review/identify"):
            headers = None
            if self.site.open_entry and not (member or owner):
                # Issue the same read-only session as the existing “先浏览” button.
                # HEAD describes the landing page without creating a session.
                if self.command == "GET":
                    if self.throttled("session"):
                        return
                    session = self.site.panel.browse("", invited=True)
                    headers = self.session_cookie(session)
                member = (None, None, None)
            if route=="/" and (member or (owner and self.site.open_entry)):
                return self.page(self.site.pages.home(member), member, headers)
            invited = owner or member
            return self.reply(200,JOIN.replace("__INVITED__","yes" if invited else "no"),headers=headers)
        if member and route.rstrip("/")=="/review":
            return self.reply(200,GATE)
        if not member and not owner:
            if route in ("/review","/review/","/review/speed","/review/speed/"):
                return self.reply(200,GATE)
            if self.site.panel and route.rstrip("/") in {"/library","/glossary","/review/results","/review/proofreading","/fiction","/podcasts","/guides","/updates","/updates/features","/updates/roadmap","/graph"}:
                return self.reply(302,headers={"Location":"/"})
            return self.reply(404,"页面不存在。")
        if self.site.proof and route.rstrip("/") == "/review/proofreading":
            params = dict(parse_qsl(urlsplit(self.path).query))
            before = params.get("before")
            if before is not None and not re.fullmatch("[1-9][0-9]{0,17}", before):
                return self.reply(400)
            return self.page(self.site.wrap("校对广场", self.site.proof.board(int(before) if before else None)), member)
        if self.site.proof and route == "/review/proofreading/comments":
            params = dict(parse_qsl(urlsplit(self.path).query))
            try:
                result = self.site.proof.comments(params.get("page"), params.get("anchor"))
                return self.reply(200, json.dumps(result, ensure_ascii=False), "application/json; charset=utf-8")
            except ProofError as err:
                return self.reply(err.status, str(err), "text/plain; charset=utf-8")
        if self.site.proof and route == "/review/proofreading/paragraph":
            params = dict(parse_qsl(urlsplit(self.path).query))
            actor = (member[0] or "") if member else "owner"
            try:
                result = self.site.proof.paragraph(params.get("page"), params.get("anchor"), actor)
                return self.reply(200, json.dumps(result, ensure_ascii=False), "application/json; charset=utf-8")
            except ProofError as err:
                return self.reply(err.status, str(err), "text/plain; charset=utf-8")
        if self.site.proof and route == "/review/proofreading/flags":
            params = dict(parse_qsl(urlsplit(self.path).query))
            actor = (member[0] or "") if member else "owner"
            try:
                page = params.get("page")
                result = self.site.proof.mine(page, actor) if actor else {"revision": self.site.proof.document(page)[0], "flags": []}
                return self.reply(200, json.dumps(result, ensure_ascii=False), "application/json; charset=utf-8",
                                  {"Cache-Control": "private, no-store"})
            except ProofError as err:
                return self.reply(err.status, str(err), "text/plain; charset=utf-8")
        if route == "/review/translation-links.json":
            archive = self.site.archive
            headers = {"Cache-Control": "private, no-cache", "Vary": "Cookie", "ETag": archive.link_index_etag}
            if self.headers.get("If-None-Match") == archive.link_index_etag:
                return self.reply(304, headers=headers)
            return self.reply(200, archive.link_index, "application/json", headers)
        if self.site.pages and route.rstrip("/") == "/glossary":
            params = dict(parse_qsl(urlsplit(self.path).query))
            if params.get("term") in self.site.pages.terms:
                return self.reply(302,headers={"Location":"/glossary/"+quote(params["term"],safe="")+"/"})
            partial = self.headers.get("X-List-Results") == "1"
            markup = self.site.pages.glossary(self.site.panel.terms(member[0]) if member else {},params,partial)
            return self.reply(200,markup) if partial else self.page(markup,member)
        if self.site.pages and route in ("/glossary.json","/glossary.tsv"):
            return self.reply(200,self.site.pages.json if route.endswith(".json") else self.site.pages.tsv,
                              "application/json; charset=utf-8" if route.endswith(".json") else "text/tab-separated-values; charset=utf-8")
        if self.site.pages and (term_match:=re.fullmatch(r"/glossary/([a-z0-9-]+)/?",route)):
            if term_match[1] not in self.site.pages.terms:
                return self.reply(404)
            params = dict(parse_qsl(urlsplit(self.path).query))
            context = return_context(params.get("list",""),{"q","kind","score","page"})
            return self.page(self.site.pages.term(term_match[1], member[0] if member else None,context),member)
        if self.site.pages and route.rstrip("/") == "/review/results":
            return self.page(self.site.pages.results(dict(parse_qsl(urlsplit(self.path).query))),member)
        if self.site.pages and route == "/review/results.csv":
            return self.reply(200,self.site.pages.export(),"text/csv; charset=utf-8",{"Content-Disposition":'attachment; filename="cohort-results.csv"'})
        if (route.rstrip("/") in {"","/library","/catalog","/directory","/review","/guides/archive-catalog"}
                or (route.rstrip("/") == "/search" and not (self.site.web / "search/index.html").is_file())
                or (not member and route.rstrip("/")=="/feed")):
            params = dict(parse_qsl(urlsplit(self.path).query))
            partial = self.headers.get("X-List-Results") == "1"
            markup = self.site.catalog(self.site.panel.articles(member[0]) if member else None,params,partial)
            return self.reply(200,markup) if partial else self.page(markup,member)
        if route == "/review/selections.csv":
            return self.reply(200,self.site.export(self.site.panel.articles(member[0]) if member else None),"text/csv; charset=utf-8",{"Content-Disposition":'attachment; filename="screening.csv"'})
        if route in ("/review/speed", "/review/speed/"):
            return self.page(self.site.speed(),member)
        if route.startswith("/review/speed/") and self.headers.get("X-Review-Speed") == "1":
            if route == "/review/speed/ping":
                return self.reply(204)
            if route.startswith("/review/speed/download/"):
                return self.speed_transfer(route.removeprefix("/review/speed/download/"), upload=False)
        if route in ("/review/assets/review.css","/review/assets/review.js","/review/assets/speed.js"):
            path = ASSETS / route.split("/")[-1]
            return self.reply(200,path.read_bytes(),"text/css; charset=utf-8" if path.suffix==".css" else "application/javascript; charset=utf-8")
        match = re.fullmatch(r"/review/(text|read)/([A-Za-z0-9_-]+)/?",route)
        if match and match[2] in self.site.archive.versions:
            kind,key = match.groups()
            if kind == "read":
                personal = self.site.panel.articles(member[0]) if member else None
                block = summary_table(counts(self.site.panel.stats("article",key),"article",key)) if member else ""
                params = dict(parse_qsl(urlsplit(self.path).query))
                context = return_context(params.get("list",""),{"q","section","source","state","popularity","recommendation","page"})
                return self.page(self.site.reader(key,personal,block,member[0] if member else "owner",context),member)
            path,sha = self.site.archive.files[key]
            return self.reply(200,path.read_bytes(),headers={"X-Reader-SHA256":sha,"Content-Security-Policy":
                "default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; font-src data:; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; sandbox allow-same-origin allow-popups allow-popups-to-escape-sandbox"})
        match = re.fullmatch(r"/library/([A-Za-z0-9_-]+)/?",route)
        if match and match[1] in self.site.archive.aliases:
            return self.reply(302,headers={"Location":read_url(self.site.archive.aliases[match[1]])})
        if route.startswith(("/review/","/api/","/internal/","/admin","/staff/")) or ".." in route.split("/") or "\\" in route:
            return self.reply(404,"页面不存在。")
        target = (self.site.web / route.lstrip("/")).resolve()
        if not target.is_relative_to(self.site.web):
            return self.reply(404,"页面不存在。")
        if target.is_dir():
            target = target/"index.html"
        if not target.is_file():
            return self.reply(404,"页面不存在。")
        if self.site.pages and target.suffix==".html":
            return self.page(target.read_text("utf8"),member)
        # Some Windows registries label JavaScript as text/plain. ES modules require a JS MIME type.
        mime = STATIC_MIME.get(target.suffix.lower()) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        mime += "; charset=utf-8" if mime.startswith("text/") else ""
        if mime.startswith("text/html"):
            return self.reply(200,target.read_bytes(),mime)
        return self.file(target,route,mime)

    def do_POST(self):
        route = self.checked_route()
        if route is None:
            return
        if (self.headers.get_all("Origin") != [self.site.origin] or
                self.headers.get("Sec-Fetch-Site") == "cross-site"):
            return self.reply(403)
        if ("Transfer-Encoding" in self.headers or len(self.headers.get_all("Content-Length", [])) > 1
                or not re.fullmatch("[0-9]{1,10}", self.headers.get("Content-Length", "0"))):
            return self.reply(400)
        if self.site.panel and route in (DASHBOARD + "login", DASHBOARD + "logout"):
            return self.admin_form(route)
        if route == "/review/speed/upload":
            if self.headers.get("X-Review-Speed") != "1" or not (self.member() or self.site.store.allowed(self.headers.get("Cookie"))):
                return self.reply(403)
            if self.headers.get_content_type() != "application/octet-stream" or self.headers.get("Content-Encoding","identity") != "identity":
                return self.reply(415)
            return self.speed_transfer(self.headers.get("Content-Length"), upload=True)
        if route not in ("/review/enter","/review/decision","/review/join","/review/term-vote","/review/participants",
                         "/review/nickname","/review/browse","/review/leave","/review/feedback","/review/feedback/status","/review/visit",
                         "/review/proofreading/propose","/review/proofreading/vote","/review/proofreading/flag", "/review/proofreading/comments"):
            return self.reply(403)
        try:
            size = int(self.headers.get("Content-Length","0"))
            limit = 98304 if route == "/review/proofreading/propose" else 16384
            if not 0 < size <= limit or self.headers.get_content_type() != "application/json":
                return self.reply(400)
            obj = json.loads(self.rfile.read(size))
            if not isinstance(obj,dict):
                return self.reply(400)
        except (ValueError,UnicodeError,RecursionError):
            return self.reply(400)
        if route in ("/review/proofreading/propose", "/review/proofreading/vote", "/review/proofreading/flag", "/review/proofreading/comments"):
            if not self.site.proof:
                return self.reply(404)
            member = self.member()
            actor = member[0] if member else ("owner" if self.site.store.allowed(self.headers.get("Cookie")) else None)
            if not actor:
                return self.reply(403, "请先用昵称登录。", "text/plain; charset=utf-8")
            if obj.get("actor") != actor:
                return self.reply(409, "登录身份已更换，请刷新页面。", "text/plain; charset=utf-8")
            try:
                if route.endswith("/comments"):
                    name = (member[2] or "读者") if member else "管理员"
                    result = self.site.proof.comments(obj.get("page"), obj.get("anchor"),
                                                      post=obj, actor=actor, nickname=name)
                    return self.reply(200, json.dumps(result, ensure_ascii=False), "application/json; charset=utf-8")
                if route.endswith("/propose"):
                    page, anchor = self.site.proof.propose(actor, obj)
                elif route.endswith("/flag"):
                    page, anchor = self.site.proof.flag(actor, obj)
                else:
                    page, anchor = self.site.proof.vote(actor, obj)
                result = self.site.proof.paragraph(page, anchor, actor)
                return self.reply(200, json.dumps(result, ensure_ascii=False), "application/json; charset=utf-8")
            except ProofError as err:
                return self.reply(err.status, str(err), "text/plain; charset=utf-8")
            except sqlite3.OperationalError:
                return self.reply(503, "保存暂时失败，请重试。", "text/plain; charset=utf-8", {"Retry-After":"2"})
        if route == "/review/visit":
            if not self.site.panel:
                return self.reply(404)
            try:
                self.site.panel.traffic.record(obj)
            except ValueError:
                return self.reply(400)
            except sqlite3.OperationalError:
                return self.reply(503, headers={"Retry-After":"2"})
            return self.reply(204)
        if route in ("/review/feedback", "/review/feedback/status"):
            if not self.site.panel:
                return self.reply(404)
            member = self.member()
            owner = not member and self.site.store.allowed(self.headers.get("Cookie"))
            try:
                if route.endswith("/status"):
                    if not owner:
                        return self.reply(403)
                    exists = self.site.panel.mark_feedback(obj.get("id"), obj.get("handled"))
                    return self.reply(204 if exists else 404)
                if not (member or owner or self.site.panel.feedback_invite(obj.get("invite"))):
                    return self.reply(403)
                author = "owner" if owner else (member[0] if member and member[0] else "guest")
                saved = self.site.panel.add_feedback(author, obj)
                return self.reply(204 if saved else 409)
            except ValueError:
                return self.reply(400)
        if route in ("/review/nickname","/review/browse","/review/leave"):
            if not self.site.panel:
                return self.reply(404)
            member = self.member()
            raw_cookie = self.headers.get("Cookie")
            if route == "/review/leave":
                if not member:
                    return self.reply(403)
                self.site.panel.leave(raw_cookie, COOKIE)
                return self.reply(204,headers=self.session_cookie(""))
            invited = bool(member) or self.site.store.allowed(raw_cookie)
            token = obj.get("token","")
            if route == "/review/browse":
                if member and member[0]:
                    return self.reply(204)
                session = self.site.panel.browse(token, invited)
                return self.reply(204,headers=self.session_cookie(session)) if session else self.reply(403)
            try:
                result = self.site.panel.nickname_login(obj.get("nickname"),obj.get("role"),token,invited)
            except ValueError:
                return self.reply(400)
            if not result:
                return self.reply(403)
            session, nickname, role = result
            body = json.dumps({"nickname":nickname,"role":role,"needs_role":session is None})
            return self.reply(200,body,"application/json",self.session_cookie(session) if session else None)
        if route == "/review/participants":
            if not self.site.panel or not self.site.store.allowed(self.headers.get("Cookie")):
                return self.reply(403)
            try:
                label,code = self.site.panel.issue(obj.get("label"))
            except ValueError:
                return self.reply(400)
            return self.reply(200,json.dumps({"label":label,"code":code}),"application/json")
        if route == "/review/join":
            if not self.site.panel:
                return self.reply(404)
            role=obj.get("role")
            if not isinstance(role,str) or role not in ROLES:
                return self.reply(400)
            raw=self.headers.get("Cookie")
            result=self.site.panel.join(role,obj.get("token",""),obj.get("personal",""),
                                        self.site.panel.session(raw,COOKIE),self.site.store.allowed(raw))
            if not result:
                return self.reply(403)
            return self.reply(200,json.dumps({"role":result[1],"can_vote":result[2]}),"application/json",self.session_cookie(result[0]))
        if route == "/review/enter":
            session = self.site.store.enter(obj.get("token"))
            if not session:
                return self.reply(403)
            return self.reply(204,headers=self.session_cookie(session))
        member=self.member()
        if member and not member[0]:
            return self.reply(403)
        if not member and not self.site.store.allowed(self.headers.get("Cookie")):
            return self.reply(403)
        if (member and obj.get("reviewer") != member[0]) or (not member and obj.get("reviewer","owner") != "owner"):
            return self.reply(409)
        if route=="/review/term-vote":
            if not member:
                return self.reply(403)
            tid=obj.get("id")
            if not isinstance(tid,str) or tid not in self.site.pages.terms or "foundation" not in obj:
                return self.reply(400)
            try:
                self.site.panel.save(member[0],"term",tid,{"foundation":obj["foundation"]})
            except ValueError:
                return self.reply(400)
            return self.reply(200,json.dumps(counts(self.site.panel.stats("term",tid),"term",tid)),"application/json")
        key,state,note = obj.get("version"),obj.get("state"),obj.get("note")
        if not isinstance(key, str) or key not in self.site.archive.versions:
            return self.reply(400)
        if "state" in obj and (not isinstance(state, str) or state not in STATES):
            return self.reply(400)
        if "note" in obj and (not isinstance(note, str) or len(note) > 2000):
            return self.reply(400)
        ratings = {name: obj[name] for name in RATINGS if name in obj}
        if any(score is not None and (type(score) is not int or not 1 <= score <= 5) for score in ratings.values()):
            return self.reply(400)
        if member:
            self.site.panel.save(member[0],"article",key,ratings,state,note)
            return self.reply(200,json.dumps(counts(self.site.panel.stats("article",key),"article",key)),"application/json")
        self.site.store.save(key,state,note,ratings)
        return self.reply(204)

    def admin_form(self, route):
        if route.endswith("/logout"):
            self.site.store.admin.logout(self.headers.get("Cookie"), COOKIE)
            return self.reply(303, headers={"Location":DASHBOARD, "Set-Cookie":admin_cookie("")})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2048 or self.headers.get_content_type() != "application/x-www-form-urlencoded":
                return self.reply(400)
            fields = parse_qsl(self.rfile.read(size).decode(), strict_parsing=True, max_num_fields=2, errors="strict")
            comics = fields[-1:] == [("section","comics")]
            if comics:
                fields.pop()
            if len(fields) != 1 or fields[0][0] != "password" or not 1 <= len(fields[0][1]) <= 256:
                return self.reply(400, login_page("请输入管理员密码。"), headers=POLICY)
        except (ValueError, UnicodeError):
            return self.reply(400)
        status, token = self.site.store.admin.login(fields[0][1], self.client_network())
        if token:
            return self.reply(303, headers={"Location": DASHBOARD + ("comics/" if comics else ""), "Set-Cookie": admin_cookie(token)})
        messages = {401: "密码不正确，请重新输入。", 429: "登录尝试过多，请稍后再试。", 503: "当前尚未配置管理员密码。"}
        headers = {**POLICY, **({"Retry-After":str(WINDOW)} if status == 429 else {})}
        page = login_page(messages[status])
        if comics:
            page = page.replace('</form>', '<input type="hidden" name="section" value="comics"></form>')
        return self.reply(status, page, headers=headers)

    def speed_transfer(self, length, *, upload):
        if length not in {str(size) for size in SPEED_SIZES}:
            return self.reply(413)
        if not SPEED_SLOTS.acquire(blocking=False):
            return self.reply(429, headers={"Retry-After":"2"})
        size = int(length)
        timeout = self.connection.gettimeout()
        try:
            if not upload:
                self.connection.settimeout(30)
                return self.reply(200, SPEED_BYTES[:size], "application/octet-stream", {
                    "Content-Encoding":"identity", "Cache-Control":"private, no-store, no-transform",
                })
            deadline = time.monotonic() + 40
            remaining = size
            while remaining:
                left = deadline - time.monotonic()
                if left <= 0:
                    return self.reply(408)
                self.connection.settimeout(min(15, left))
                chunk = self.rfile.read1(min(65536, remaining))
                if not chunk:
                    return self.reply(400)
                remaining -= len(chunk)
            return self.reply(200, json.dumps({"bytes":size}), "application/json")
        except TimeoutError:
            return self.reply(408)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        finally:
            self.connection.settimeout(timeout)
            SPEED_SLOTS.release()


def main():
    os.umask(0o077)
    state = Path(os.environ["REVIEW_STATE"])
    token_hash = (state/"link.sha256").read_text("ascii").strip()
    if not re.fullmatch("[0-9a-f]{64}",token_hash):
        raise ValueError("Invalid test link digest")
    archive = Archive(Path(os.environ["REVIEW_ARCHIVE"]), os.environ["REVIEW_MANIFEST"])
    store = Store(state,token_hash)
    panel = Panel(store.db, (state/"panel-invite.sha256").read_text("ascii").strip(),
                  (state/"panel-code.key").read_bytes())
    snapshot = ASSETS/"terms.json"
    glossary = json.loads(snapshot.read_bytes()) if snapshot.is_file() else read_canonical(Path(os.environ.get("REVIEW_GLOSSARY","/app/glossary")))
    site = Site(archive, store, Path(os.environ.get("REVIEW_WEB","/app/www")), os.environ["REVIEW_ORIGIN"],panel,glossary,
                open_entry=os.environ.get("REVIEW_OPEN_ENTRY") == "1")
    with GatewayServer((os.environ.get("REVIEW_BIND","127.0.0.1"),int(os.environ.get("REVIEW_PORT","18961"))),Handler) as srv:
        srv.site = site
        srv.policy = site_policy(site.web, GATE)
        print(f"Loaded {len(archive.groups)} articles, {len(archive.versions)} reader versions",flush=True)
        srv.serve_forever()


if __name__ == "__main__":
    main()
