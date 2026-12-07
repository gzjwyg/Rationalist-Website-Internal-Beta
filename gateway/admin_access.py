"""Password access to the existing owner dashboard. Only the salted verifier lives on the server."""
import hashlib
import hmac
import ipaddress
import os
import re
import secrets
import time
from html import escape
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import BoundedSemaphore

from panel import cookie_digest


ADMIN_COOKIE = "__Host-rat-admin"
SESSION_SECONDS = 400 * 86400  # Browser lifetime, renewed on dashboard visits.
WINDOW = 15 * 60
VERIFY_SLOTS = BoundedSemaphore(2)
VERIFIER = re.compile(r"scrypt-v1:([0-9a-f]{32}):([0-9a-f]{64})")
# Native POST forms need their same-origin Origin header for the gateway's CSRF check.
POLICY = {"Referrer-Policy":"same-origin",
          "Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}


def derive(password, salt):
    return hashlib.scrypt(password.encode('utf-8'), salt=salt, n=32768, r=8, p=1, dklen=32, maxmem=64*1024*1024)


def generate():
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"
    password = "-".join("".join(secrets.choice(alphabet) for _ in range(5)) for _ in range(4))
    salt = secrets.token_bytes(16)
    return password, f"scrypt-v1:{salt.hex()}:{derive(password, salt).hex()}"


def install_verifier(folder, verifier):
    if not VERIFIER.fullmatch(verifier):
        raise ValueError("无效的管理员密码校验值")
    with NamedTemporaryFile(mode="w", encoding="ascii", dir=folder, delete=False) as tmp:
        tmp.write(verifier)
    os.replace(tmp.name, Path(folder) / "admin-password.scrypt")


class AdminAccess:
    def __init__(self, db, folder):
        self.db = db
        self.path = folder / "admin-password.scrypt"
        with db() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS admin_sessions (
                    digest TEXT PRIMARY KEY, credential TEXT NOT NULL, expires INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS admin_attempts (
                    bucket TEXT PRIMARY KEY, since INTEGER NOT NULL, attempts INTEGER NOT NULL);
            """)

    def verifier(self):
        try:
            value = self.path.read_text("ascii").strip()
        except FileNotFoundError:
            return None
        return value if VERIFIER.fullmatch(value) else None

    def allowed(self, raw):
        token = cookie_digest(raw, ADMIN_COOKIE)
        if not token:
            return False
        verifier = self.verifier()
        if not verifier:
            return False
        with self.db() as db:
            return bool(db.execute("SELECT 1 FROM admin_sessions WHERE digest=? AND credential=? AND (expires=0 OR expires>?)",
                                   (token, hashlib.sha256(verifier.encode()).hexdigest(), int(time.time()))).fetchone())

    def login(self, password, address):
        verifier = self.verifier()
        if not verifier:
            return 503, None
        _, salt, expected = verifier.split(":")
        try:
            client = ipaddress.ip_address(address).packed
        except ValueError:
            client = b"unknown"
        bucket = hmac.digest(bytes.fromhex(salt), client, "sha256").hex()
        now = int(time.time())
        if not VERIFY_SLOTS.acquire(blocking=False):
            return 429, None
        try:
            with self.db() as db:
                db.execute("BEGIN IMMEDIATE")
                db.execute("DELETE FROM admin_attempts WHERE since<=?", (now-WINDOW,))
                hits = dict(db.execute("SELECT bucket,attempts FROM admin_attempts WHERE bucket IN (?, 'all')", (bucket,)))
                if hits.get(bucket, 0) >= 8 or hits.get("all", 0) >= 160:
                    return 429, None
                db.executemany("INSERT INTO admin_attempts VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1",
                               [(bucket, now), ("all", now)])
            if not hmac.compare_digest(derive(password, bytes.fromhex(salt)).hex(), expected):
                return 401, None
            token = secrets.token_urlsafe(32)
            credential = hashlib.sha256(verifier.encode()).hexdigest()
            with self.db() as db:
                db.execute("DELETE FROM admin_attempts WHERE bucket=?", (bucket,))
                db.execute("DELETE FROM admin_sessions WHERE (expires!=0 AND expires<=?) OR credential!=?", (now, credential))
                db.execute("INSERT INTO admin_sessions VALUES(?,?,?)",
                           (hashlib.sha256(token.encode()).hexdigest(), credential, 0))
            return 303, token
        finally:
            VERIFY_SLOTS.release()

    def logout(self, raw, legacy_name):
        with self.db() as db:
            db.execute("DELETE FROM admin_sessions WHERE digest=?", (cookie_digest(raw, ADMIN_COOKIE),))
            db.execute("DELETE FROM sessions WHERE digest=?", (cookie_digest(raw, legacy_name),))


def admin_cookie(token):
    return f"{ADMIN_COOKIE}={token}; Path=/; Max-Age={SESSION_SECONDS if token else 0}; HttpOnly; Secure; SameSite=Lax"


def login_page(message=""):
    notice = f'<p class="login-error" role="alert">{escape(message)}</p>' if message else ""
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>管理员登录 · 理性文库</title><link rel="stylesheet" href="/review/assets/dashboard.css">
<script defer src="/review/assets/admin-entry.js"></script></head><body><header class="mast"><div><a href="/">理性文库</a></div></header>
<main class="login"><h1>管理员登录</h1><p>输入密码查看站务后台。</p>{notice}
<form method="post" action="/review/dashboard/login"><label for="admin-password">管理员密码</label>
<input type="password" id="admin-password" name="password" maxlength="256" autocomplete="current-password" required autocapitalize="none" spellcheck="false">
<button type="submit">进入后台</button></form></main></body></html>"""
