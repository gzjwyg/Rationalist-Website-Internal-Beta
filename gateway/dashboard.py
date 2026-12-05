"""First-party, foreground page-view counts and the owner-only site dashboard."""
import base64
import hmac
import json
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from html import escape
from typing import NamedTuple
from urllib.parse import quote, unquote, urlencode, urlsplit

from bs4 import BeautifulSoup, SoupStrainer


TZ = timezone(timedelta(hours=8))
PERIODS = {"today": ("今天", 1), "week": ("近 7 天", 7), "month": ("近 30 天", 30), "all": ("全部", None)}
DASHBOARD = "/review/dashboard/"

class MediaPage(NamedTuple):
    category: str
    series: str
    level: str
    title: str


Counts = dict[str, tuple[int, int]]


class MediaReport(NamedTuple):
    started: datetime | None
    pages: Counts
    series: Counts
    categories: Counts
    unassigned_podcasts: int
    observed_catalog: dict[str, MediaPage]


def media_catalog(web):
    """Use the published directories and their contents lists, including zero-view titles."""
    pages = {}
    for category, label in (("fiction", "小说"), ("podcasts", "播客")):
        root = web / category
        if not (root / "index.html").is_file():
            continue
        pages["/" + category] = MediaPage(category, "", "index", label)
        for landing in sorted(root.glob("*/index.html")):
            series = "/" + landing.parent.relative_to(web).as_posix()
            soup = BeautifulSoup(landing.read_bytes(), "html.parser")
            heading = soup.find("h1")
            pages[series] = MediaPage(category, series, "series", heading.get_text(" ", strip=True) if heading else landing.parent.name)
            labels = {}
            for link in soup.select("a.list-row[href]"):
                title = link.select_one(".t")
                if title:
                    for note in title.select("small"):
                        note.decompose()
                    path = unquote(urlsplit(link["href"]).path).rstrip("/")
                    labels[path] = (title.get_text(" ", strip=True), link.get("data-ch"))
            for detail in sorted(landing.parent.glob("*/index.html")):
                path = "/" + detail.parent.relative_to(web).as_posix()
                title, number = labels.get(path, ("", None))
                if not title:
                    heading = BeautifulSoup(detail.read_bytes(), "html.parser", parse_only=SoupStrainer("h1")).find("h1")
                    title = heading.get_text(" ", strip=True) if heading else detail.parent.name
                if category == "fiction" and number:
                    title = f"第 {number} 章 · {title}"
                pages[path] = MediaPage(category, series, "detail", title)
    return pages


class Traffic:
    def __init__(self, db, secret):
        self.db = db
        self.key = hmac.digest(secret, b"rat-webs/site-analytics/v1", "sha256")
        with db() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS traffic_config (
                    id INTEGER PRIMARY KEY CHECK(id=1), started INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS traffic_views (
                    receipt TEXT PRIMARY KEY, day TEXT NOT NULL, visitor BLOB,
                    kind TEXT NOT NULL CHECK(kind IN ('page','article','podcast')), article TEXT);
                CREATE INDEX IF NOT EXISTS traffic_views_day ON traffic_views(day);
                CREATE TABLE IF NOT EXISTS traffic_media_pages (
                    path TEXT PRIMARY KEY, category TEXT NOT NULL, series TEXT NOT NULL,
                    level TEXT NOT NULL, title TEXT NOT NULL, added INTEGER NOT NULL);
            """)
            conn.execute("INSERT OR IGNORE INTO traffic_config VALUES(1,?)", (int(time.time()),))

    def register_media(self, pages):
        now = int(time.time())
        with self.db() as db:
            db.executemany("INSERT INTO traffic_media_pages(path,category,series,level,title,added) VALUES(?,?,?,?,?,?) "
                           "ON CONFLICT(path) DO UPDATE SET title=excluded.title WHERE title<>excluded.title",
                           ((path, *p, now) for path, p in pages.items()))

    def issue(self, kind, item):
        payload = json.dumps([int(time.time()), secrets.token_hex(16), kind, item],
                             ensure_ascii=True, separators=(",", ":")).encode()
        encoded = base64.urlsafe_b64encode(payload).rstrip(b"=")
        signature = hmac.digest(self.key, b"view/" + encoded, "sha256").hex()
        return encoded.decode("ascii") + "." + signature

    def record(self, obj):
        token, visitor = obj.get("receipt"), obj.get("visitor")
        if visitor is not None and (not isinstance(visitor, str) or not re.fullmatch("[0-9a-f]{32}", visitor)):
            raise ValueError("Invalid browser ID")
        if not isinstance(token, str) or len(token) > 1200 or not re.fullmatch(r"[A-Za-z0-9_-]+\.[0-9a-f]{64}", token):
            raise ValueError("Invalid receipt")
        encoded, given = token.split(".")
        signature = hmac.digest(self.key, b"view/" + encoded.encode("ascii"), "sha256").hex()
        if not hmac.compare_digest(signature, given):
            raise ValueError("Invalid signature")
        issued, receipt, kind, item = json.loads(base64.urlsafe_b64decode(encoded + "==="))
        now = int(time.time())
        if not 0 <= now - issued <= 2 * 86400:
            raise ValueError("Expired receipt")
        visitor_hash = hmac.digest(self.key, b"browser/" + visitor.encode("ascii"), "sha256") if visitor else None
        day = datetime.fromtimestamp(now, TZ).date().isoformat()
        with self.db() as db:
            # The legacy 'article' column is the signed content key. Media keys are
            # canonical paths, disjoint from article IDs and compatible with old receipts.
            db.execute("INSERT INTO traffic_views(receipt,day,visitor,kind,article) VALUES(?,?,?,?,?) "
                       "ON CONFLICT(receipt) DO NOTHING", (receipt, day, visitor_hash, kind, item))

    def snapshot(self, period):
        today = datetime.now(TZ).date()
        with self.db() as db:
            db.execute("BEGIN")
            started = datetime.fromtimestamp(db.execute("SELECT started FROM traffic_config WHERE id=1").fetchone()[0], TZ)
            days = PERIODS[period][1]
            since = max(started.date(), today - timedelta(days=days-1)) if days else started.date()
            args = (since.isoformat(), today.isoformat())
            span = " FROM traffic_views WHERE day BETWEEN ? AND ? "
            totals = db.execute("SELECT count(DISTINCT visitor),count(*),count(CASE WHEN kind='article' THEN 1 END),"
                                "count(CASE WHEN kind='podcast' THEN 1 END)" + span, args).fetchone()
            articles = {item: (pv, uv) for item, pv, uv in db.execute(
                "SELECT article,count(*),count(DISTINCT visitor)" + span + "AND kind='article' GROUP BY article", args)}
            joined = (" FROM traffic_views v LEFT JOIN traffic_media_pages m ON v.article=m.path "
                      "WHERE v.day BETWEEN ? AND ? ")
            daily = {day: counts for day, *counts in db.execute(
                "SELECT day,count(DISTINCT visitor),count(*),count(CASE WHEN kind='article' THEN 1 END),"
                "count(CASE WHEN m.category='fiction' AND m.level='detail' THEN 1 END),"
                "count(CASE WHEN kind='podcast' THEN 1 END)" + joined + "GROUP BY day", args)}
            def media_counts(group, condition):
                rows = db.execute(f"SELECT {group},count(*),count(DISTINCT v.visitor)" +
                                  joined + f"AND {condition} GROUP BY {group}", args)
                return {key: (pv, uv) for key, pv, uv in rows}

            pages = media_counts("m.path", "m.path IS NOT NULL")
            series = media_counts("m.series", "m.level='detail'")
            categories = media_counts("coalesce(m.category,'podcasts')", "(m.level='detail' OR v.kind='podcast')")
            unassigned = totals[3] - sum(count[0] for path, count in series.items() if path.startswith("/podcasts/"))
            first = db.execute("SELECT min(added) FROM traffic_media_pages").fetchone()[0]
            observed = pages.keys() | series.keys()
            known = {path: MediaPage(*info) for path, *info in db.execute(
                "SELECT path,category,series,level,title FROM traffic_media_pages") if path in observed}
            media = MediaReport(datetime.fromtimestamp(first, TZ) if first is not None else None,
                                pages, series, categories, unassigned, known)
            roles = dict(db.execute("SELECT role,count(*) FROM panel_people JOIN panel_codes USING(voter) GROUP BY role"))
            feedback = db.execute("SELECT count(*),count(CASE WHEN handled=0 THEN 1 END) FROM site_feedback").fetchone()
        return started, since, today, totals, daily, articles, roles, feedback, media


def media_section(category, catalog, report):
    is_fiction = category == "fiction"
    label, unit, index_label = ("小说", "章节", "作品页") if is_fiction else ("播客", "单集", "节目页")
    pv, uv = report.categories.get(category, (0, 0))
    index_pv = report.pages.get("/" + category, (0, 0))[0]
    visible = {**report.observed_catalog, **catalog}
    def page_link(path, label):
        if path not in catalog:
            return escape(label) + "（已下架）"
        return f'<a href="{quote(path)}/">{escape(label)}</a>'
    parents = [(path, p) for path, p in visible.items() if p.category == category and p.level == "series"]
    parents.sort(key=lambda row: (-report.series.get(row[0], (0, 0))[0], row[1].title))
    children = {path: [] for path, _ in parents}
    for path, page in visible.items():
        if page.category == category and page.level == "detail":
            children[page.series].append((path, page.title))
    groups = []
    for series, parent in parents:
        reads, visitors = report.series.get(series, (0, 0))
        home_pv, home_uv = report.pages.get(series, (0, 0))
        rows = []
        for path, title in sorted(children[series], key=lambda item: -report.pages.get(item[0], (0, 0))[0]):
            views, people = report.pages.get(path, (0, 0))
            rows.append(f'<tr><th scope="row">{page_link(path, title)}</th><td>{views:,}</td><td>{people:,}</td></tr>')
        table = (f'<table><thead><tr><th scope="col">{unit}</th><th scope="col">浏览量</th><th scope="col">独立访客</th></tr></thead>'
                 f'<tbody>{"".join(rows)}</tbody></table>') if rows else f'<p>暂无已发布{unit}。</p>'
        groups.append(f'<details class="media-group"{" open" if len(parents) == 1 else ""}><summary><strong>{escape(parent.title)}</strong>'
                      f' · {reads:,} 次{unit}浏览 · {visitors:,} 位访客</summary>'
                      f'<p class="meta">{page_link(series, index_label)} · {home_pv:,} 次浏览 · {home_uv:,} 位访客</p>{table}</details>')
    historical = (f'<p class="meta">其中 {report.unassigned_podcasts:,} 次为早期播客访问，仅有总数记录。</p>'
                  if not is_fiction and report.unassigned_podcasts else "")
    body = "".join(groups) if groups else f"<p>暂无已发布{label}。</p>"
    return (f'<section id="{category}-stats"><h2>{label}浏览明细</h2><p class="media-total">{unit}浏览 <b>{pv:,}</b> 次'
            f' · 独立访客 <b>{uv:,}</b> 位 · {label}栏目页浏览 <b>{index_pv:,}</b> 次</p>{historical}{body}</section>')


def dashboard_page(site, period, query, page):
    started, since, today, totals, daily, reads, roles, feedback, media = site.panel.traffic.snapshot(period)
    esc = escape
    def link(range_key=period, search=query, number=1):
        params = {"range": range_key}
        if search:
            params["q"] = search
        if number != 1:
            params["page"] = number
        return DASHBOARD + "?" + esc(urlencode(params))

    periods = "".join(f'<a href="{link(key)}" aria-current="{"page" if key == period else "false"}">{label}</a>'
                      for key, (label, _) in PERIODS.items())
    metrics = [("独立访客", totals[0], "按浏览器去重"), ("网页浏览量", totals[1], "全站页面打开次数"),
               ("文章浏览量", totals[2], "文章阅读页打开次数"),
               ('<a href="#fiction-stats">小说章节浏览量</a>', media.categories.get("fiction", (0, 0))[0], "章节阅读页打开次数"),
               ('<a href="#podcasts-stats">播客单集浏览量</a>', totals[3], "单集页面打开次数")]
    cards = "".join(f'<div><dt>{name}</dt><dd>{value:,}<small>{hint}</small></dd></div>' for name, value, hint in metrics)
    # Keep the on-page trend compact even when the selected period spans years.
    trend_start = max(since, today - timedelta(days=29))
    trend = []
    for offset in range((today - trend_start).days + 1):
        day = (today - timedelta(days=offset)).isoformat()
        uv, pv, article_pv, fiction_pv, podcast_pv = daily.get(day, (0, 0, 0, 0, 0))
        fiction_cell = f"{fiction_pv:,}" if media.started and day >= media.started.date().isoformat() else "—"
        trend.append(f'<tr><th scope="row">{day}</th><td>{uv:,}</td><td>{pv:,}</td><td>{article_pv:,}</td><td>{fiction_cell}</td><td>{podcast_pv:,}</td></tr>')
    catalog = []
    for key, (title, url) in site.article_index.items():
        if query and query.casefold() not in title.casefold() and query.casefold() not in key.casefold():
            continue
        pv, uv = reads.get(key, (0, 0))
        catalog.append((-pv, -uv, title, url))
    catalog.sort()
    per_page = 15
    pages = max(1, (len(catalog) + per_page - 1) // per_page)
    page = min(page, pages)
    listing = "".join(f'<tr><th scope="row"><a href="{esc(url)}">{esc(title)}</a></th><td>{-pv:,}</td><td>{-uv:,}</td></tr>'
                      for pv, uv, title, url in catalog[(page-1)*per_page:page*per_page])
    pagination = []
    if page > 1:
        pagination.append(f'<a href="{link(number=page-1)}#articles">上一页</a>')
    if page < pages:
        pagination.append(f'<a href="{link(number=page+1)}#articles">下一页</a>')
    article_table = (f'<table><thead><tr><th scope="col">文章</th><th scope="col">浏览量</th><th scope="col">访客</th></tr></thead>'
                     f'<tbody>{listing}</tbody></table><nav class="pager" aria-label="文章翻页"><span>共 {len(catalog)} 篇 · {page} / {pages} 页</span>'
                     + ' '.join(pagination) + '</nav>') if listing else '<p>没有找到匹配的文章。</p>'
    reports = []
    for _, path, title, message, created, handled, author, nickname in site.panel.feedback_list()[:5]:
        author_name = nickname or ("管理员" if author == "owner" else "访客")
        when = datetime.fromtimestamp(created, TZ).strftime("%m-%d %H:%M")
        reports.append(f'<li><div class="byline"><b>{"已处理" if handled else "待处理"}</b> · {esc(author_name)} · {when}</div>'
                       f'<p class="message">{esc(message)}</p><a href="{esc(path)}">{esc(title or path)}</a></li>')
    received = '<ol class="reports">' + "".join(reports) + '</ol>' if reports else '<p>还没有收到建议。</p>'
    inside, outside = roles.get("inside", 0), roles.get("outside", 0)
    now = datetime.now(TZ).strftime("%Y-%m-%d %H:%M")
    coverage = (f'<p class="meta">小说和播客的分作品统计始于 {media.started:%Y-%m-%d %H:%M}。'
                '此前的小说访问已计入全站浏览量。</p>') if media.started else ""
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>站务后台 · 理性文库</title><link rel="stylesheet" href="/review/assets/dashboard.css"></head>
<body><header class="mast"><div><a href="/library/">理性文库</a><span>管理后台</span></div></header><main>
<div class="heading"><h1>站务后台</h1><a class="refresh" href="{link(number=page)}">刷新数据</a></div>
<p class="meta">更新于 {now}（北京时间）</p>
<section aria-labelledby="activity"><div class="section-head"><h2 id="activity">网站访问</h2><nav class="periods" aria-label="统计时段">{periods}</nav></div>
<dl class="metrics">{cards}</dl><p class="meta">访问统计始于 {started:%Y-%m-%d %H:%M}。同一浏览器在所选时段算一位访客，刷新页面会增加浏览量。管理员浏览、正文内嵌框和资源加载均已排除。</p>
{coverage}<details><summary>逐日明细（{trend_start:%m-%d} 至 {today:%m-%d}）</summary>
<div class="trend-table"><table><thead><tr><th scope="col">日期</th><th scope="col">访客</th><th scope="col">网页</th><th scope="col">文章</th><th scope="col">小说章节</th><th scope="col">播客单集</th></tr></thead><tbody>{''.join(trend)}</tbody></table></div></details></section>
<div class="paired"><section aria-labelledby="feedback"><div class="section-head"><h2 id="feedback">收到的建议</h2><a href="/review/feedback/">查看和处理全部建议</a></div>
<p class="meta">累计 {feedback[0]} 条 · 待处理 {feedback[1]} 条 · 已处理 {feedback[0]-feedback[1]} 条</p>{received}</section>
<section aria-labelledby="people"><h2 id="people">已注册昵称</h2><p class="large">{inside+outside:,}</p><p>圈内人 {inside:,} 人 · 圈外人 {outside:,} 人</p><a href="/review/participants/">查看成员名单</a></section></div>
{media_section("fiction", site.media_catalog, media)}{media_section("podcasts", site.media_catalog, media)}
<section id="articles"><h2>文章浏览排行</h2><p class="meta">同一篇文章的不同译稿合并统计。</p>
<form action="{DASHBOARD}#articles" method="get"><input type="hidden" name="range" value="{period}"><label for="article-query">查找文章</label>
<input id="article-query" type="search" name="q" value="{esc(query)}" placeholder="输入标题或文章 ID" maxlength="120"><button type="submit">查询</button></form>{article_table}</section>
</main></body></html>"""
