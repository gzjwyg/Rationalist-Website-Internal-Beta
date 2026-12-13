"""Private, version-bound suggestions. Source text always comes from the installed reader.

Two kinds of contribution, both tied to one revision of one paragraph:
- an edit (proof_edits): a rewritten sentence that other members judge;
- a flag (proof_flags): one click saying "something is wrong here", for a whole paragraph
  (sentence -1) or for one sentence, optionally with a reason. Flags need no fix; they tell
  proofreaders where to look, and the board lists the ones nobody has rewritten yet first.
"""
from collections import Counter
from functools import lru_cache
from hashlib import sha256
from html import escape
import json
import re
import time

from bs4 import BeautifulSoup


BLOCKS = "p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,td,th,dd,dt"
SKIP = "header,nav,footer,pre,script,style,svg,math,.export-notice,.trial-note,.translation-meta"
VOTES = ("better", "original", "equal")
# Optional reasons a reader can add to a flag, in the order the dialog offers them.
REASONS = {"meaning": "意思不对", "fluency": "读不通", "term": "术语", "typo": "错别字", "other": "其他"}
WHOLE = -1  # a flag on the whole paragraph rather than one sentence
ANCHOR = re.compile(r"[a-f0-9]{64}-[1-9][0-9]{0,5}")
# Keep closing punctuation with the sentence. Midword periods and decimal points stay intact.
END = re.compile(r"""(?:[。！？!?]+|…{2,}|\.(?=\s|$))["'”’」』】）》)\]]*""")
SPACE = re.compile(r"[\s\ufeff]+")
ABBR = re.compile(r"\b(?:Mr|Mrs|Ms|Dr|Prof|e\.g|i\.e|vs|[A-Z])\.$", re.I)


class ProofError(ValueError):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def clean(text):
    return SPACE.sub(" ", text).strip()


def sentences(text):
    result = []
    start = 0
    for end in END.finditer(text):
        part = text[start:end.end()].strip()
        if end[0] == "." and ABBR.search(part) and end.end() < len(text):
            continue
        if part:
            result.append(part)
        start = end.end()
    tail = text[start:].strip()
    if tail:
        result.append(tail)
    return result


def elements(doc, kind):
    if kind == "native":
        return doc.select(".blocks > .blk > .zh")
    if kind == "podcast":
        return doc.select("p.cue[data-ms] .cue-text")
    root = doc.select_one("article.body") or doc.select_one("main") or doc.body
    if root is None:
        return []
    # Only body blocks, without wrapper duplicates. Early exports wrap their text in a plain div.
    for node in root.select(SKIP):
        node.decompose()
    blocks = root.select(BLOCKS + ",div")
    names = BLOCKS.split(",")
    return [node for node in blocks if not node.find(names) and
            (node.name != "div" or not node.find("div") and not node.find_parent(names))]


@lru_cache(maxsize=6)
def load_document(path, kind, mtime, size):
    raw = path.read_bytes()
    doc = BeautifulSoup(raw.decode("utf-8"), "html.parser")
    title = doc.find("h1") or doc.title
    label = clean(title.get_text()) if title else "正文"
    paragraphs, repeated = {}, Counter()
    source_blocks = []
    for node in elements(doc, kind):
        text = clean(node.get_text())
        if not text:
            continue
        digest = sha256(text.encode()).hexdigest()
        repeated[digest] += 1
        paragraphs[f"{digest}-{repeated[digest]}"] = text
        if kind == "native":
            en = node.parent.select_one(":scope > .en")
            source_blocks.append((text, clean(en.get_text()) if en else ""))
        elif kind == "podcast":
            source_blocks.append((text, node.parent.get("data-ms")))
    # Template assets and styles can change while the same translation remains in print.
    # Archive files already have immutable export hashes. Built readers use their actual content.
    version = raw if kind == "archive" else json.dumps(source_blocks, ensure_ascii=False, separators=(",", ":")).encode()
    return sha256(version).hexdigest(), label, paragraphs


class Proofreading:
    def __init__(self, db, archive, web, podcast_url, podcast_file):
        self.db = db
        self.sources = {"/review/read/" + key + "/": (file, "archive")
                        for key, (file, _) in archive.files.items()}
        for area, pattern in (("fiction", "*/*/index.html"), ("library", "*/index.html"),
                              ("podcasts", "*/*/index.html")):
            for file in (web / area).glob(pattern):
                route = "/" + file.parent.relative_to(web).as_posix() + "/"
                # A catalogue alias may route to a different rendering of the same work.
                if area == "library" and file.parent.name in archive.aliases:
                    route += "index.html"
                self.sources[route] = (file, "native")
        if podcast_file.is_file():
            if podcast_url in self.sources:
                self.sources[podcast_url + "index.html"] = self.sources[podcast_url]
            self.sources[podcast_url] = (podcast_file, "podcast")
        with db() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS proof_edits (
                    id INTEGER PRIMARY KEY, page TEXT NOT NULL, revision TEXT NOT NULL, anchor TEXT NOT NULL,
                    sentence INTEGER NOT NULL, original TEXT NOT NULL, revised TEXT NOT NULL,
                    author TEXT NOT NULL, title TEXT NOT NULL, created INTEGER NOT NULL,
                    UNIQUE(page,revision,anchor,sentence,author,revised));
                CREATE INDEX IF NOT EXISTS proof_paragraph ON proof_edits(page,revision,anchor);
                CREATE TABLE IF NOT EXISTS proof_votes (
                    edit INTEGER NOT NULL REFERENCES proof_edits(id), voter TEXT NOT NULL,
                    choice TEXT NOT NULL CHECK(choice IN ('better','original','equal')),
                    PRIMARY KEY(edit,voter));
                CREATE TABLE IF NOT EXISTS paragraph_comments (
                    id INTEGER PRIMARY KEY, page TEXT NOT NULL, revision TEXT NOT NULL,
                    anchor TEXT NOT NULL, author TEXT NOT NULL, nickname TEXT NOT NULL,
                    body TEXT NOT NULL, created INTEGER NOT NULL, token TEXT NOT NULL,
                    UNIQUE(author, token));
                CREATE INDEX IF NOT EXISTS comment_thread ON paragraph_comments(page,revision,anchor,id);
                CREATE TABLE IF NOT EXISTS proof_flags (
                    id INTEGER PRIMARY KEY, page TEXT NOT NULL, revision TEXT NOT NULL, anchor TEXT NOT NULL,
                    sentence INTEGER NOT NULL, original TEXT NOT NULL, reason TEXT,
                    author TEXT NOT NULL, title TEXT NOT NULL, created INTEGER NOT NULL,
                    UNIQUE(page,revision,anchor,sentence,author));
                CREATE INDEX IF NOT EXISTS proof_flag_paragraph ON proof_flags(page,revision,anchor);
            """)

    def route(self, path):
        if path in self.sources:
            return path
        path = path.removesuffix("index.html").rstrip("/") + "/"
        return path if path in self.sources else None

    def document(self, page):
        if not isinstance(page, str) or page not in self.sources:
            raise ProofError(404, "这份正文没有校对入口。")
        path, kind = self.sources[page]
        stat = path.stat()
        return load_document(path, kind, stat.st_mtime_ns, stat.st_size)

    def locate(self, page, anchor):
        if not isinstance(anchor, str) or not ANCHOR.fullmatch(anchor):
            raise ProofError(400, "段落位置无效。")
        revision, title, paragraphs = self.document(page)
        if anchor not in paragraphs:
            raise ProofError(409, "这个段落已改变，请刷新阅读页后重新选择。")
        return revision, title, sentences(paragraphs[anchor])

    def comments(self, page, anchor=None, *, post=None, actor=None, nickname=None):
        if not isinstance(page, str) or not page.startswith("/fiction/planecrash/"):
            raise ProofError(404, "此处不开放段落评论。")
        revision, _, paragraphs = self.document(page)
        with self.db() as conn:
            if anchor is None and post is None:
                rows = conn.execute("SELECT anchor,count(*) FROM paragraph_comments "
                                    "WHERE page=? AND revision=? GROUP BY anchor", (page, revision))
                return {"counts": dict(rows), "revision": revision}
            if not isinstance(anchor, str) or anchor not in paragraphs:
                raise ProofError(409, "段落已变化，请刷新页面。")
            if post is not None:
                if post.get("revision") != revision:
                    raise ProofError(409, "译文已更新，请刷新页面后再评论。")
                body, token = post.get("body"), post.get("token")
                if not isinstance(body, str) or not 1 <= len(body.strip()) <= 1000:
                    raise ProofError(400, "请输入 1 至 1000 字的评论。")
                if not isinstance(token, str) or not re.fullmatch("[a-f0-9-]{36}", token):
                    raise ProofError(400, "评论编号无效。")
                conn.execute("""INSERT INTO paragraph_comments
                    (page,revision,anchor,author,nickname,body,created,token) VALUES(?,?,?,?,?,?,?,?)
                    ON CONFLICT(author,token) DO NOTHING""",
                    (page, revision, anchor, actor, nickname, body.strip(), int(time.time()), token))
            rows = conn.execute("SELECT nickname,body,created FROM paragraph_comments "
                                "WHERE page=? AND revision=? AND anchor=? ORDER BY id DESC",
                                (page, revision, anchor))
            return {"revision": revision, "comments": [
                {"name": name, "body": text, "time": stamp} for name, text, stamp in rows]}

    def paragraph(self, page, anchor, actor):
        revision, _, lines = self.locate(page, anchor)
        with self.db() as conn:
            rows = conn.execute("""
                SELECT e.id,e.sentence,e.revised,e.author=?,
                       COALESCE(SUM(v.choice='better'),0),COALESCE(SUM(v.choice='original'),0),
                       COALESCE(SUM(v.choice='equal'),0),MAX(CASE WHEN v.voter=? THEN v.choice END)
                FROM proof_edits e LEFT JOIN proof_votes v ON v.edit=e.id
                WHERE e.page=? AND e.revision=? AND e.anchor=? GROUP BY e.id ORDER BY e.id
            """, (actor, actor, page, revision, anchor))
            edits = [dict(zip(("id","sentence","revised","mine","better","original","equal","choice"), row)) for row in rows]
            flags = {}
            for index, reason, author in conn.execute(
                    "SELECT sentence,reason,author FROM proof_flags WHERE page=? AND revision=? AND anchor=? ORDER BY id",
                    (page, revision, anchor)):
                item = flags.setdefault(index, {"sentence": index, "count": 0, "mine": False, "reason": None, "reasons": {}})
                item["count"] += 1
                if reason:
                    item["reasons"][reason] = item["reasons"].get(reason, 0) + 1
                if author == actor:
                    item["mine"], item["reason"] = True, reason
        return {"revision": revision, "sentences": lines, "edits": edits,
                "flags": sorted(flags.values(), key=lambda f: f["sentence"]), "reasons": REASONS}

    def propose(self, actor, obj):
        page, anchor = obj.get("page"), obj.get("anchor")
        revision, title, lines = self.locate(page, anchor)
        if revision != obj.get("revision"):
            raise ProofError(409, "正文版本已更新，请重新打开段落。")
        index, revised = obj.get("sentence"), obj.get("revised")
        if type(index) is not int or not 0 <= index < len(lines) or lines[index] != obj.get("original"):
            raise ProofError(409, "原句已改变，请重新选择。")
        if not isinstance(revised, str) or not 1 <= len(revised.strip()) <= 4000 or clean(revised) == lines[index]:
            raise ProofError(400, "请填写与原句不同的修改，最多 4000 字。")
        with self.db() as conn:
            conn.execute("""INSERT INTO proof_edits(page,revision,anchor,sentence,original,revised,author,title,created)
                            VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING""",
                         (page, revision, anchor, index, lines[index], revised.strip(), actor, title, int(time.time())))
        return page, anchor

    def flag(self, actor, obj):
        """Set or clear the actor's flags on one paragraph: [-1] for the whole of it, or sentence indexes."""
        page, anchor = obj.get("page"), obj.get("anchor")
        revision, title, lines = self.locate(page, anchor)
        if revision != obj.get("revision"):
            raise ProofError(409, "正文版本已更新，请刷新页面后重新标记。")
        picks, on, reason = obj.get("sentences"), obj.get("on", True), obj.get("reason")
        if (not isinstance(picks, list) or not 1 <= len(picks) <= 50
                or any(type(i) is not int or not WHOLE <= i < len(lines) for i in picks)
                or WHOLE in picks and len(set(picks)) > 1):
            raise ProofError(400, "请选择要标记的整段或句子。")
        if type(on) is not bool or reason is not None and reason not in REASONS:
            raise ProofError(400, "标记的内容无效。")
        text = self.document(page)[2][anchor]
        with self.db() as conn:
            for index in sorted(set(picks)):
                if on:
                    conn.execute("""INSERT INTO proof_flags(page,revision,anchor,sentence,original,reason,author,title,created)
                                    VALUES(?,?,?,?,?,?,?,?,?)
                                    ON CONFLICT(page,revision,anchor,sentence,author)
                                    DO UPDATE SET reason=COALESCE(excluded.reason,proof_flags.reason)""",
                                 (page, revision, anchor, index, text if index == WHOLE else lines[index],
                                  reason, actor, title, int(time.time())))
                else:
                    conn.execute("DELETE FROM proof_flags WHERE page=? AND revision=? AND anchor=? AND sentence=? AND author=?",
                                 (page, revision, anchor, index, actor))
        return page, anchor

    def mine(self, page, actor):
        """The actor's own flags on the current revision of a page, so the reader can mark them."""
        revision = self.document(page)[0]
        with self.db() as conn:
            rows = conn.execute("SELECT anchor,sentence FROM proof_flags WHERE page=? AND revision=? AND author=? ORDER BY id",
                                (page, revision, actor)).fetchall()
        return {"revision": revision, "flags": [{"anchor": a, "sentence": i} for a, i in rows]}

    def flagged(self, limit=30):
        """Flagged places in the current text, unrewritten ones first, then by how many readers flagged them."""
        with self.db() as conn:
            rows = conn.execute("""
                SELECT f.page,f.revision,f.anchor,f.sentence,MAX(f.title),MAX(f.original),COUNT(*),MAX(f.created),
                       GROUP_CONCAT(f.reason),
                       (SELECT COUNT(*) FROM proof_edits e WHERE e.page=f.page AND e.revision=f.revision
                          AND e.anchor=f.anchor AND (f.sentence<0 OR e.sentence=f.sentence))
                FROM proof_flags f GROUP BY f.page,f.revision,f.anchor,f.sentence
                ORDER BY MAX(f.created) DESC LIMIT 500""").fetchall()
        current, items = {}, []
        for page, revision, anchor, index, title, text, count, last, reasons, edits in rows:
            if page not in current:
                try:
                    current[page] = self.document(page)[0]
                except (ProofError, OSError):
                    current[page] = None
            if current[page] == revision:
                tally = Counter(r for r in (reasons or "").split(",") if r in REASONS)
                items.append({"page": page, "revision": revision, "anchor": anchor, "sentence": index, "title": title,
                              "original": text, "count": count, "last": last, "edits": edits, "reasons": tally})
        items.sort(key=lambda f: (f["edits"] > 0, -f["count"], -f["last"]))
        return items[:limit]

    def vote(self, actor, obj):
        key, choice = obj.get("id"), obj.get("choice")
        if type(key) is not int or not 0 < key < 2**63 or choice not in VOTES:
            raise ProofError(400, "请选择有效的评判。")
        with self.db() as conn:
            row = conn.execute("SELECT author,page,revision,anchor FROM proof_edits WHERE id=?", (key,)).fetchone()
            if not row:
                raise ProofError(404, "找不到这条改稿。")
            if row[0] == actor:
                raise ProofError(403, "自己的改稿由其他人评判。")
            if self.document(row[1])[0] != row[2]:
                raise ProofError(409, "这条改稿属于旧版正文。")
            conn.execute("""INSERT INTO proof_votes(edit,voter,choice) VALUES(?,?,?)
                            ON CONFLICT(edit,voter) DO UPDATE SET choice=excluded.choice""", (key, actor, choice))
        return row[1], row[3]

    def board(self, before=None):
        with self.db() as conn:
            rows = conn.execute("""SELECT e.id,e.page,e.revision,e.anchor,e.sentence,e.title,e.original,e.revised,COUNT(v.edit)
                                FROM proof_edits e LEFT JOIN proof_votes v ON v.edit=e.id
                                WHERE e.id<? GROUP BY e.id ORDER BY e.id DESC LIMIT 31""",
                                (before or 2**63-1,)).fetchall()
        items = []
        for key, page, rev, anchor, index, title, old, new, votes in rows[:30]:
            link = escape(f"{page}#proof-{anchor}-{index}-{rev}", quote=True)
            items.append(f'<li><a href="{link}">{escape(title)} · 第 {index+1} 句</a>'
                         f'<p>原句　{escape(old[:180])}</p><p>改稿　{escape(new[:180])}</p>'
                         f'<small>{votes} 人已评判</small></li>')
        more = f'<a href="?before={rows[29][0]}">更早的改稿</a>' if len(rows) > 30 else ""
        body = "<ol>" + "".join(items) + "</ol>" if items else "<p>还没有改稿。阅读时长按段落，选择「校对这段」即可提交第一条。</p>"
        flags = "" if before else self.flag_list()
        return ('<section class="wrap rw-screen proof-board"><h1>校对广场</h1><p>点标题回到原段，比较原句和改稿。</p>'
                + flags + '<h2>改稿</h2>' + body + more + '</section>')

    def flag_list(self):
        flagged = self.flagged()
        if not flagged:
            return ('<h2>读者标记</h2><p>还没有标记。读到有问题的地方，选中句子点「标记问题」，'
                    '或在段落菜单里选「标记这段有问题」，不用自己改。</p>')
        items = []
        for f in flagged:
            where = "整段" if f["sentence"] == WHOLE else f"第 {f['sentence']+1} 句"
            link = escape(f"{f['page']}#proof-{f['anchor']}-{max(f['sentence'], 0)}-{f['revision']}", quote=True)
            why = "".join(f" · {REASONS[r]} {n}" for r, n in f["reasons"].most_common())
            state = f"已有 {f['edits']} 条改稿" if f["edits"] else "还没有改稿"
            items.append(f'<li><a href="{link}">{escape(f["title"])} · {where}</a>'
                         f'<p>{escape(f["original"][:180])}</p>'
                         f'<small>{f["count"]} 人标记{why} · {state}</small></li>')
        return ('<h2>读者标记</h2><p>读者认为有问题、但没有给出改法的地方。还没有改稿的排在前面。</p>'
                '<ol class="proof-flags">' + "".join(items) + '</ol>')
