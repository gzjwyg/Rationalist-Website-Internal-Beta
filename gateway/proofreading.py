"""Private, version-bound suggestions. Source text always comes from the installed reader."""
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
        return {"revision": revision, "sentences": lines, "edits": edits}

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
        return '<section class="wrap rw-screen proof-board"><h1>校对广场</h1><p>点标题回到原段，比较原句和改稿。</p>' + body + more + '</section>'
