"""First-party, foreground page-view counts and the owner-only site dashboard."""
import base64
import hmac
import json
import re
import secrets
import threading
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


def format_bytes(size):
    """Human-readable outbound traffic size, in binary units."""
    if size >= 1024 ** 3:
        return f"{size / 1024 ** 3:.2f} GB"
    if size >= 1024 ** 2:
        return f"{size / 1024 ** 2:.1f} MB"
    if size >= 1024:
        return f"{size / 1024:.0f} KB"
    return f"{size} B"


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
        # Bytes handed to clients are accumulated in memory and flushed to SQLite, so a reader
        # loading one page does not open a write transaction for every style sheet and image.
        self._pending = {}
        self._pending_lock = threading.Lock()
        self._flushed = time.time()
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
                CREATE TABLE IF NOT EXISTS traffic_bytes (
                    day TEXT PRIMARY KEY, requests INTEGER NOT NULL, bytes INTEGER NOT NULL);
            """)
            conn.execute("INSERT OR IGNORE INTO traffic_config VALUES(1,?)", (int(time.time()),))

    def add_bytes(self, size):
        """Count one response body written to a client."""
        if size <= 0:
            return
        day = datetime.now(TZ).date().isoformat()
        with self._pending_lock:
            requests, total = self._pending.get(day, (0, 0))
            self._pending[day] = (requests + 1, total + size)
            due = time.time() - self._flushed >= 30
        if due:
            try:
                self.flush_bytes()
            except Exception:
                # A busy SQLite must not break the response that was already written.
                pass

    def flush_bytes(self):
        with self._pending_lock:
            pending, self._pending = self._pending, {}
            self._flushed = time.time()
        if not pending:
            return
        try:
            with self.db() as db:
                db.executemany("INSERT INTO traffic_bytes(day,requests,bytes) VALUES(?,?,?) "
                               "ON CONFLICT(day) DO UPDATE SET requests=requests+excluded.requests, "
                               "bytes=bytes+excluded.bytes",
                               ((day, requests, total) for day, (requests, total) in pending.items()))
        except Exception:
            # Keep the counts for the next flush instead of losing a burst of page views.
            with self._pending_lock:
                for day, (requests, total) in pending.items():
                    old_requests, old_total = self._pending.get(day, (0, 0))
                    self._pending[day] = (old_requests + requests, old_total + total)
            raise

    def bytes_snapshot(self, since, today):
        """{day: (requests, bytes)} for the selected period, including the not-yet-flushed tail."""
        try:
            self.flush_bytes()
        except Exception:
            pass
        with self.db() as db:
            rows = db.execute("SELECT day,requests,bytes FROM traffic_bytes WHERE day BETWEEN ? AND ?",
                              (since.isoformat(), today.isoformat()))
            out = {day: (requests, total) for day, requests, total in rows}
        with self._pending_lock:
            pending = dict(self._pending)
        for day, (requests, total) in pending.items():
            if since.isoformat() <= day <= today.isoformat():
                old_requests, old_total = out.get(day, (0, 0))
                out[day] = (old_requests + requests, old_total + total)
        return out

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


def operations(site, period, today):
    """Existing ballots are latest values. Proof votes have no timestamp."""
    days = PERIODS[period][1]
    midnight = datetime.combine(today, datetime.min.time(), TZ)
    start = int((midnight-timedelta(days=days-1)).timestamp()) if days else 0
    end = int((midnight+timedelta(days=1)).timestamp())
    span = (start, end)
    with site.store.db() as db:
        db.execute("BEGIN")
        ballots = db.execute("""
            SELECT p.role,count(DISTINCT v.voter),sum(v.dimension='popularity'),
                   sum(v.dimension='recommendation'),sum(v.dimension='foundation'),
                   sum(v.dimension='foundation' AND v.score=0)
            FROM panel_votes v JOIN panel_people p USING(voter)
            WHERE v.updated>=? AND v.updated<? GROUP BY p.role""", span).fetchall()
        feedback = db.execute("SELECT count(*),coalesce(sum(handled=0),0) FROM site_feedback WHERE created>=? AND created<?", span).fetchone()
        if site.proof:
            edits = db.execute("""
                SELECT count(*),coalesce(sum(votes=0),0),coalesce(sum(votes),0) FROM (
                SELECT e.id,count(v.edit) votes FROM proof_edits e LEFT JOIN proof_votes v ON v.edit=e.id
                WHERE e.created>=? AND e.created<? GROUP BY e.id)""", span).fetchone()
            queue = db.execute("""
                SELECT page,anchor,sentence,revision,title,original,revised FROM proof_edits e
                WHERE e.created>=? AND e.created<? AND NOT EXISTS (SELECT 1 FROM proof_votes v WHERE v.edit=e.id)
                ORDER BY e.created,e.id LIMIT 5""", span).fetchall()
            marks = db.execute("""SELECT count(*),count(DISTINCT page||' '||revision||' '||anchor||' '||sentence)
                                  FROM proof_flags WHERE created>=? AND created<?""", span).fetchone()
        else:
            edits, queue, marks = (0,0,0), [], (0,0)
    # Flags still waiting for a rewrite, in the text as it is now (not bound to the period).
    open_flags = sum(1 for f in site.proof.flagged(500) if not f["edits"]) if site.proof else 0
    by_role = {role:values for role,*values in ballots}
    rows = []
    for key, name in (("inside","圈内人"),("outside","圈外人")):
        cells = "".join(f"<td>{n:,}</td>" for n in by_role.get(key,(0,0,0,0,0)))
        rows.append(f'<tr><th scope="row">{name}</th>{cells}</tr>')
    work = []
    for page, anchor, sentence, revision, title, old, new in queue:
        href = escape(f"{page}#proof-{anchor}-{sentence}-{revision}")
        work.append(f'<li><a href="{href}">{escape(title)} · 第 {sentence+1} 句</a>'
                    f'<p><small>原句</small> {escape(old[:120])}</p><p><small>改稿</small> {escape(new[:120])}</p></li>')
    waiting = ('<ol class="reports">' + "".join(work) + '</ol>') if work else '<p>本期改稿均已有评判。</p>' if edits[0] else '<p>这段时间还没有提交改稿。</p>'
    return (f'<section id="collaboration"><div class="section-head"><h2>筛选参与</h2><a href="/review/results/">查看分组评分结果</a></div>'
            '<p class="meta">按所选时段内最后保存的有效评分统计。同一成员对同一稿件、同一维度只计一票。术语的 0 分计入总票数。</p>'
            '<div class="trend-table"><table><thead><tr><th>身份</th><th>评分人数</th><th>大众度票</th><th>推荐度票</th><th>术语票</th><th>其中 0 分</th></tr></thead>'
            f'<tbody>{"".join(rows)}</tbody></table></div></section>'
            f'<section id="proof-queue"><div class="section-head"><h2>校对进度</h2><a href="/review/proofreading/">校对广场</a></div>'
            f'<p>本期提交 <b>{edits[0]:,}</b> 条改稿，其中 <b>{edits[1]:,}</b> 条仍待首票。已收到 <b>{edits[2]:,}</b> 票评判。</p>'
            f'<p>本期读者标记问题 <b>{marks[0]:,}</b> 次，涉及 <b>{marks[1]:,}</b> 处；当前正文中仍有 <b>{open_flags:,}</b> 处标记还没有改稿。</p>'
            '<p class="meta">按改稿提交时间归入本期，评判票数显示当前累计值。优先显示等待最久的五条。</p>'
            f'{waiting}</section>'), feedback


def reading_coverage(site, reads, media):
    inventory = [("文章", len(site.article_index), sum(key in reads for key in site.article_index), "#articles")]
    for key, label in (("fiction","小说作品"), ("podcasts","播客节目")):
        works = [path for path,p in site.media_catalog.items() if p.category==key and p.level=="series"]
        inventory.append((label, len(works), sum(path in media.series for path in works), f"#{key}-stats"))
    rows = []
    for label, count, seen, link in inventory:
        bar = f'<progress max="{count}" value="{seen}" aria-label="{label}访问覆盖"></progress>' if count else ""
        rows.append(f'<li><a href="{link}">{label}</a><span><b>{seen:,}</b> / {count:,}</span>{bar}</li>')
    return ('<section id="coverage"><h2>内容触达</h2><p class="meta">本期有正文浏览的篇目或作品 / 当前在架总数。'
            '小说按打开章节、播客按打开单集计算。</p><ul class="coverage">'+"".join(rows)+'</ul></section>')


def previous_traffic(site, period, today, started, totals):
    days = PERIODS[period][1]
    if not days:
        return ""
    end = today-timedelta(days=days)
    begin = end-timedelta(days=days-1)
    if started > datetime.combine(begin, datetime.min.time(), TZ):
        return '<p class="meta">上一时段的访问记录尚未覆盖完整，暂不计算变化。</p>'
    with site.store.db() as db:
        prev = db.execute("SELECT count(DISTINCT visitor),count(*) FROM traffic_views WHERE day BETWEEN ? AND ?",
                          (begin.isoformat(), end.isoformat())).fetchone()
    def change(delta):
        return "持平" if delta == 0 else f"{delta:+,}"
    return (f'<p class="comparison">相较 {begin:%m-%d} 至 {end:%m-%d}，独立访客 {change(totals[0]-prev[0])}，'
            f'网页浏览量 {change(totals[1]-prev[1])}。本期含今天截至当前的访问。</p>')


def dashboard_page(site, period, query, page):
    started, since, today, totals, daily, reads, roles, feedback, media = site.panel.traffic.snapshot(period)
    traffic = site.panel.traffic.bytes_snapshot(since, today)
    traffic_bytes = sum(total for _, total in traffic.values())
    traffic_requests = sum(requests for requests, _ in traffic.values())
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
               ('<a href="#podcasts-stats">播客单集浏览量</a>', totals[3], "单集页面打开次数"),
               ("出站流量", format_bytes(traffic_bytes), "本期网关写出的响应体，未计压缩节省")]
    cards = "".join(f'<div><dt>{name}</dt><dd>{value if isinstance(value, str) else f"{value:,}"}<small>{hint}</small></dd></div>'
                    for name, value, hint in metrics)
    work, period_feedback = operations(site, period, today)
    inventory = reading_coverage(site, reads, media)
    comparison = previous_traffic(site, period, today, started, totals)
    # Keep the on-page trend compact even when the selected period spans years.
    trend_start = max(since, today - timedelta(days=29))
    trend = []
    for offset in range((today - trend_start).days + 1):
        day = (today - timedelta(days=offset)).isoformat()
        uv, pv, article_pv, fiction_pv, podcast_pv = daily.get(day, (0, 0, 0, 0, 0))
        fiction_cell = f"{fiction_pv:,}" if media.started and day >= media.started.date().isoformat() else "—"
        day_requests, day_bytes = traffic.get(day, (0, 0))
        traffic_cell = format_bytes(day_bytes) if day_requests else "—"
        trend.append(f'<tr><th scope="row">{day}</th><td>{uv:,}</td><td>{pv:,}</td><td>{article_pv:,}</td><td>{fiction_cell}</td><td>{podcast_pv:,}</td><td>{traffic_cell}</td></tr>')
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
<body><header class="mast"><div><a href="/library/">理性文库</a><span>管理后台</span>
<form class="sign-out" method="post" action="{DASHBOARD}logout"><button type="submit">退出管理</button></form></div></header><main>
<div class="heading"><h1>站务后台</h1><a class="refresh" href="/review/dashboard/comics/">漫画后台 ↗</a><a class="refresh" href="{link(number=page)}">刷新数据</a></div>
<p class="meta">更新于 {now}（北京时间） · 手动刷新</p>
<nav class="jump-links" aria-label="后台栏目"><a href="#activity">访问</a><a href="#coverage">内容触达</a><a href="#feedback">建议</a>
<a href="#collaboration">筛选</a><a href="#proof-queue">校对</a><a href="#articles">文章排行</a><a href="#fiction-stats">小说</a><a href="#podcasts-stats">播客</a></nav>
<section aria-labelledby="activity"><div class="section-head"><h2 id="activity">网站访问</h2><nav class="periods" aria-label="统计时段">{periods}</nav></div>
<dl class="metrics">{cards}</dl>{comparison}<p class="meta">访问统计始于 {started:%Y-%m-%d %H:%M}。同一浏览器在所选时段算一位访客，刷新页面会增加浏览量。管理员浏览、正文内嵌框和资源加载均已排除。流量为本期网关写出的响应体字节（含样式、脚本、图片），不含 HEAD/304、测速与健康检查，也未计 Caddy 压缩节省。</p>
{coverage}<details><summary>逐日明细（{trend_start:%m-%d} 至 {today:%m-%d}）</summary>
<div class="trend-table"><table><thead><tr><th scope="col">日期</th><th scope="col">访客</th><th scope="col">网页</th><th scope="col">文章</th><th scope="col">小说章节</th><th scope="col">播客单集</th><th scope="col">流量</th></tr></thead><tbody>{''.join(trend)}</tbody></table></div>
<p class="meta">流量为网关写出的响应体字节，外部 CloudFront 音频不计入；压缩传输的实际网络消耗通常低于此值。</p></details></section>
{inventory}<div class="paired"><section aria-labelledby="feedback"><div class="section-head"><h2 id="feedback">收到的建议</h2><a href="/review/feedback/">查看和处理全部建议</a></div>
<p>本期收到 <b>{period_feedback[0]:,}</b> 条，其中 {period_feedback[1]:,} 条待处理。</p>
<p class="meta">累计 {feedback[0]} 条 · <a href="/review/feedback/?status=open">待处理 {feedback[1]} 条</a> · <a href="/review/feedback/?status=done">已处理 {feedback[0]-feedback[1]} 条</a> · 以下为最近五条</p>{received}</section>
<section aria-labelledby="people"><h2 id="people">已注册昵称</h2><p class="large">{inside+outside:,}</p><p>圈内人 {inside:,} 人 · 圈外人 {outside:,} 人</p><a href="/review/participants/">查看成员名单</a></section></div>
{work}{media_section("fiction", site.media_catalog, media)}{media_section("podcasts", site.media_catalog, media)}
<section id="articles"><h2>文章浏览排行</h2><p class="meta">同一篇文章的不同译稿合并统计。</p>
<form action="{DASHBOARD}#articles" method="get"><input type="hidden" name="range" value="{period}"><label for="article-query">查找文章</label>
<input id="article-query" type="search" name="q" value="{esc(query)}" placeholder="输入标题或文章 ID" maxlength="120"><button type="submit">查询</button></form>{article_table}</section>
</main></body></html>"""
