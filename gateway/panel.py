"""Nickname-based participants, invitation-scoped sessions, ballots and cohort statistics."""
import base64
import hashlib
import hmac
import re
import secrets
import time
import unicodedata
from http.cookies import CookieError, SimpleCookie
from urllib.parse import quote, unquote
from dashboard import Traffic


ROLES = {"inside": "圈内人", "outside": "圈外人"}
DIMENSIONS = {"article": ("popularity", "recommendation"), "term": ("foundation",)}
LABELS = {"popularity":"大众度", "recommendation":"推荐度", "foundation":"基础性"}
EMPTY = {"state":"pending", "note":"", "popularity":None, "recommendation":None, "updated":0}


def cookie_digest(raw, name):
    jar = SimpleCookie()
    try:
        jar.load(raw or "")
        val = jar[name].value
    except (CookieError, KeyError, ValueError):
        return None
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", val):
        return None
    return hashlib.sha256(val.encode()).hexdigest()


class Panel:
    def __init__(self, db, invite_hash, secret):
        if not re.fullmatch("[0-9a-f]{64}", invite_hash) or len(secret) != 32:
            raise ValueError("Invalid panel configuration")
        self.db, self.invite_hash, self.secret = db, invite_hash, secret
        with db() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS panel_people (
                    voter TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('inside','outside')));
                CREATE TABLE IF NOT EXISTS panel_sessions (
                    digest TEXT PRIMARY KEY, voter TEXT NOT NULL, gate TEXT NOT NULL, expires INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS panel_codes (
                    voter TEXT PRIMARY KEY, label TEXT NOT NULL, label_key TEXT NOT NULL UNIQUE,
                    code_hash TEXT NOT NULL UNIQUE);
                CREATE TABLE IF NOT EXISTS panel_votes (
                    voter TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL, dimension TEXT NOT NULL,
                    score INTEGER NOT NULL CHECK(typeof(score)='integer'), updated INTEGER NOT NULL,
                    PRIMARY KEY(voter,kind,item,dimension),
                    CHECK((kind='article' AND dimension IN ('popularity','recommendation') AND score BETWEEN 1 AND 5)
                       OR (kind='term' AND dimension='foundation' AND score BETWEEN 0 AND 5)));
                CREATE TABLE IF NOT EXISTS panel_decisions (
                    voter TEXT NOT NULL, item TEXT NOT NULL, state TEXT NOT NULL, note TEXT NOT NULL,
                    updated INTEGER NOT NULL, PRIMARY KEY(voter,item));
                CREATE INDEX IF NOT EXISTS panel_votes_item ON panel_votes(kind,item,dimension);
                CREATE TABLE IF NOT EXISTS site_feedback (
                    id INTEGER PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, author TEXT NOT NULL,
                    page TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL,
                    created INTEGER NOT NULL, handled INTEGER NOT NULL DEFAULT 0 CHECK(handled IN (0,1)));
            """)
        self.traffic = Traffic(db, secret)

    def feedback_invite(self, token):
        if self.group_invite(token):
            return True
        code = self.code_digest(token)
        if not code:
            return False
        with self.db() as db:
            return db.execute("SELECT 1 FROM panel_codes WHERE code_hash=?", (code,)).fetchone() is not None

    def add_feedback(self, author, obj):
        key, message = obj.get("request_id"), obj.get("message")
        path, title = obj.get("page"), obj.get("title", "")
        if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{32}", key):
            raise ValueError("Invalid submission")
        if not isinstance(message, str) or not (0 < len(message.strip()) <= 2000):
            raise ValueError("Invalid message")
        if not isinstance(path, str) or len(path) > 1000 or not isinstance(title, str) or len(title) > 200:
            raise ValueError("Invalid page")
        # Keep a local, clickable path. Query strings and invitation fragments are discarded.
        path = unquote(path.partition("#")[0].partition("?")[0], errors="strict")
        if not re.fullmatch(r"/[\w./~-]*", path) or "//" in path or any(s in (".", "..") for s in path.split("/")):
            raise ValueError("Invalid page path")
        fields = (author, quote(path, safe="/"), " ".join(title.split()), message.strip())
        for value in fields:
            value.encode("utf8")
            if "\0" in value:
                raise ValueError("Invalid character")
        with self.db() as db:
            inserted = db.execute("INSERT INTO site_feedback(request_id,author,page,title,message,created) "
                                  "VALUES(?,?,?,?,?,?) ON CONFLICT(request_id) DO NOTHING",
                                  (key, *fields, int(time.time())))
            if inserted.rowcount:
                return True
            previous = db.execute("SELECT author,page,title,message FROM site_feedback WHERE request_id=?", (key,)).fetchone()
            return previous == fields

    def feedback_list(self, before=None, status="", query=""):
        # The monotonically increasing id keeps older pages stable while new reports arrive.
        handled = {"open":0, "done":1}.get(status)
        with self.db() as db:
            return db.execute("SELECT f.id,f.page,f.title,f.message,f.created,f.handled,f.author,c.label "
                              "FROM site_feedback f LEFT JOIN panel_codes c ON c.voter=f.author "
                              "WHERE (? IS NULL OR f.id < ?) AND (? IS NULL OR f.handled=?) "
                              "AND (instr(lower(f.message),lower(?)) OR instr(lower(f.title),lower(?)) "
                              "OR instr(lower(f.page),lower(?)) OR instr(lower(coalesce(c.label,'')),lower(?))) "
                              "ORDER BY f.id DESC LIMIT 51",
                              (before, before, handled, handled, query, query, query, query)).fetchall()

    def mark_feedback(self, item, handled):
        if type(item) is not int or not 0 < item < 2**63 or type(handled) is not bool:
            raise ValueError("Invalid feedback status")
        with self.db() as db:
            return bool(db.execute("UPDATE site_feedback SET handled=? WHERE id=?", (int(handled), item)).rowcount)

    def personal_code(self, voter):
        signature = hmac.digest(self.secret, b"rat-webs/participant/v1/" + voter.encode("ascii"), "sha256")
        text = base64.b32encode(signature[:15]).decode("ascii")
        return "P-" + "-".join(text[i:i + 4] for i in range(0, len(text), 4))

    @staticmethod
    def code_digest(code):
        if not isinstance(code, str) or len(code) > 100:
            return None
        normalized = re.sub(r"[-\s]", "", code.upper())
        if re.fullmatch(r"P[A-Z2-7]{24}", normalized):
            return hashlib.sha256(normalized.encode("ascii")).hexdigest()
        return None

    @staticmethod
    def normalize_label(label):
        if not isinstance(label, str):
            raise ValueError("Invalid member label")
        label = " ".join(unicodedata.normalize("NFKC", label).split())
        if not 1 <= len(label) <= 64 or any(unicodedata.category(c).startswith("C") for c in label):
            raise ValueError("Invalid member label")
        return label

    def add_participant(self, db, label):
        voter = secrets.token_hex(16)
        db.execute("INSERT INTO panel_codes VALUES(?,?,?,?)",
                   (voter, label, label.casefold(), self.code_digest(self.personal_code(voter))))
        return voter

    def issue(self, label):
        label = self.normalize_label(label)
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT voter,label FROM panel_codes WHERE label_key=?", (label.casefold(),)).fetchone()
            if row:
                return row[1], self.personal_code(row[0])
            return label, self.personal_code(self.add_participant(db, label))

    def roster(self):
        with self.db() as db:
            return db.execute("SELECT label,role FROM panel_codes LEFT JOIN panel_people USING(voter) "
                              "ORDER BY label_key").fetchall()

    def session(self, raw, cookie_name):
        token = cookie_digest(raw, cookie_name)
        if not token:
            return None
        with self.db() as db:
            row = db.execute("SELECT s.voter,p.role,c.voter,c.label FROM panel_sessions s "
                             "LEFT JOIN panel_people p ON p.voter=s.voter LEFT JOIN panel_codes c ON c.voter=s.voter "
                             "WHERE digest=? AND gate=? AND expires>?",
                             (token, self.invite_hash, int(time.time()))).fetchone()
        if row:
            stored, role, participant, nickname = row
            if stored == "guest:reader":
                return None, None, None
            if stored in ("guest:inside", "guest:outside"):
                return None, stored.split(":")[1], None
            if role in ROLES:
                # An unidentified legacy IP session can still read.
                return participant, role, nickname
        return None

    def group_invite(self, token):
        return isinstance(token, str) and bool(token) and token.isascii() and hmac.compare_digest(
            hashlib.sha256(token.encode()).hexdigest(), self.invite_hash)

    def new_session(self, db, voter):
        raw = secrets.token_urlsafe(32)
        now = int(time.time())
        db.execute("DELETE FROM panel_sessions WHERE expires<=? OR gate!=?", (now,self.invite_hash))
        db.execute("INSERT INTO panel_sessions VALUES(?,?,?,?)",
                   (hashlib.sha256(raw.encode()).hexdigest(), voter, self.invite_hash, now+30*86400))
        return raw

    def browse(self, token, invited):
        if not (invited or self.group_invite(token)):
            return None
        with self.db() as db:
            return self.new_session(db, "guest:reader")

    def leave(self, raw_cookie, cookie_name):
        digest = cookie_digest(raw_cookie, cookie_name)
        with self.db() as db:
            db.execute("DELETE FROM panel_sessions WHERE digest=? AND gate=?", (digest, self.invite_hash))

    def nickname_login(self, nickname, role, token, invited=False):
        # Old personal links and nicknames resolve to the same voter and the same saved ballots.
        code_hash = self.code_digest(token)
        if not code_hash and not (invited or self.group_invite(token)):
            return None
        if role is not None and (not isinstance(role, str) or role not in ROLES):
            raise ValueError("Invalid role")
        lookup = ("SELECT c.voter,c.label,p.role FROM panel_codes c "
                  "LEFT JOIN panel_people p ON c.voter=p.voter ")
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            if code_hash:
                row = db.execute(lookup + "WHERE c.code_hash=?", (code_hash,)).fetchone()
                if not row:
                    return None
            else:
                nickname = self.normalize_label(nickname)
                row = db.execute(lookup + "WHERE c.label_key=?", (nickname.casefold(),)).fetchone()
            voter, label, saved_role = row or (None, nickname, None)
            if not (saved_role or role):
                return None, label, None
            if voter is None:
                voter = self.add_participant(db, label)
            if saved_role is None:
                db.execute("INSERT INTO panel_people VALUES(?,?)", (voter, role))
                saved_role = role
            return self.new_session(db, voter), label, saved_role

    def join(self, role, token, code="", current=None, invited=False):
        if role not in ROLES or not isinstance(code, str) or not isinstance(token, str):
            return None
        with self.db() as db:
            db.execute("BEGIN IMMEDIATE")
            if code:
                result = db.execute("SELECT voter FROM panel_codes WHERE code_hash=?", (self.code_digest(code),)).fetchone()
                if not result:
                    return None
                voter = result[0]
                db.execute("INSERT INTO panel_people VALUES(?,?) ON CONFLICT(voter) DO NOTHING", (voter, role))
                role = db.execute("SELECT role FROM panel_people WHERE voter=?", (voter,)).fetchone()[0]
            elif current and current[0]:
                voter, role = current[:2]
            elif current or invited or self.group_invite(token):
                voter = "guest:" + role
            else:
                return None
            raw = self.new_session(db,voter)
        return raw, role, not voter.startswith("guest:")

    def save(self, voter, kind, item, scores, state=None, note=None):
        if kind not in DIMENSIONS or any(d not in DIMENSIONS[kind] or (s is not None and
                (type(s) is not int or not (0 if kind == "term" else 1) <= s <= 5)) for d, s in scores.items()):
            raise ValueError("Invalid score")
        now = int(time.time())
        with self.db() as db:
            if state is not None or note is not None:
                db.execute("""INSERT INTO panel_decisions VALUES(:v,:i,coalesce(:s,'pending'),coalesce(:n,''),:t)
                    ON CONFLICT(voter,item) DO UPDATE SET state=coalesce(:s,state),note=coalesce(:n,note),updated=:t""",
                    {"v":voter,"i":item,"s":state,"n":note,"t":now})
                db.execute("DELETE FROM panel_decisions WHERE voter=? AND item=? AND state='pending' AND note=''",(voter,item))
            for dimension, score in scores.items():
                params = (voter,kind,item,dimension)
                if score is None:
                    db.execute("DELETE FROM panel_votes WHERE voter=? AND kind=? AND item=? AND dimension=?", params)
                else:
                    db.execute("INSERT INTO panel_votes VALUES(?,?,?,?,?,?) ON CONFLICT(voter,kind,item,dimension) "
                               "DO UPDATE SET score=excluded.score,updated=excluded.updated", (*params,score,now))

    def articles(self, voter):
        with self.db() as db:
            db.execute("BEGIN")
            rows = {i:dict(EMPTY,state=s,note=n,updated=t) for i,s,n,t in db.execute(
                "SELECT item,state,note,updated FROM panel_decisions WHERE voter=?", (voter,))}
            for i,d,s,t in db.execute("SELECT item,dimension,score,updated FROM panel_votes WHERE voter=? AND kind='article'",(voter,)):
                if i not in rows:
                    rows[i] = EMPTY.copy()
                rows[i][d] = s
                rows[i]["updated"] = max(t,rows[i]["updated"])
            return rows

    def terms(self, voter):
        with self.db() as db:
            return dict(db.execute("SELECT item,score FROM panel_votes WHERE voter=? AND kind='term'",(voter,)))

    def stats(self, kind=None, item=None):
        query = ("SELECT v.kind,v.item,v.dimension,p.role,count(*),sum(score),sum(score=0) "
                 "FROM panel_votes v JOIN panel_people p USING(voter) JOIN panel_codes c USING(voter)")
        params = []
        if kind:
            query += " WHERE v.kind=?"
            params.append(kind)
            if item is not None:
                query += " AND v.item=?"
                params.append(item)
        with self.db() as db:
            return {(k,i,d,r):(n,total,zeros) for k,i,d,r,n,total,zeros in db.execute(
                query+" GROUP BY v.kind,v.item,v.dimension,p.role",params)}
