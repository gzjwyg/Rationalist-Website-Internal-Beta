"""Process-local request budgets for the single, private HTTP origin."""
import base64
import hashlib
import ipaddress
import math
import re
import sys
import time
from collections import Counter, OrderedDict
from http.server import ThreadingHTTPServer
from threading import BoundedSemaphore, Lock


# (burst per network, refill/minute, shared burst, shared refill/minute).
# A new cookie must not reset a network's budget. Keep bursts for NAT and prefetch.
LIMITS = {
    "requests": (480, 600, 1500, 3600),
    "page": (60, 60, 240, 600),
    "reader": (22, 10, 100, 180),
    "sustained": (90, 1, 500, 30),
    "fragment": (80, 45, 280, 360),
    "export": (5, 1, 25, 12),
    "session": (15, 3, 60, 30),
    "login": (10, 2, 24, 12),
    "write": (36, 30, 120, 180),
    "message": (6, 2, 36, 30),
    "visit": (40, 30, 150, 300),
    "speed": (16, 2, 32, 12),
}
CRAWLER = re.compile(r"\b(?:Googlebot|bingbot|Baiduspider|YandexBot|Bytespider|GPTBot|"
                     r"ClaudeBot|CCBot|Amazonbot|AhrefsBot|SemrushBot|PetalBot|"
                     r"meta-externalagent|OAI-SearchBot|DotBot)\b", re.I)


def network(peer, forwarded=None):
    """Only use forwarded headers behind our private Caddy upstream."""
    try:
        address = ipaddress.ip_address(forwarded.rsplit(",", 1)[-1].strip() if forwarded else peer)
    except ValueError:
        address = ipaddress.ip_address(peer)
    if address.version == 6:
        if address.ipv4_mapped:
            return str(address.ipv4_mapped)
        return str(ipaddress.IPv6Network((address, 64), strict=False).network_address)
    return str(address)


def budgets(method, route):
    path = route.removesuffix("/index.html").rstrip("/")
    if path.startswith("/review/speed/download/") or path == "/review/speed/upload":
        return ("speed",)
    if method == "POST":
        if path == "/review/visit":
            return ("visit",)
        if path in ("/review/enter", "/review/join", "/review/nickname", "/review/dashboard/login"):
            return ("login",)
        if path == "/review/browse":
            return ("session",)
        if path in ("/review/feedback", "/review/proofreading/comments", "/review/proofreading/propose"):
            return ("message",)
        return ("write",)
    if path in ("/glossary.json", "/glossary.tsv") or path.endswith(".csv"):
        return ("export",)
    if path.startswith(("/review/text/", "/fiction/", "/library/", "/data/preview/")):
        return ("reader", "sustained")
    if path.endswith(".pf_fragment"):
        return ("fragment",)
    if path.startswith(("/_astro/", "/media/", "/pagefind/", "/vendor/", "/review/assets/",
                        "/podcasts/assets/")) or path in ("/review/translation-links.json",
                                                          "/review/speed/ping", "/favicon.svg"):
        return ()
    return ("page",)


class Guard:
    """Atomic token buckets, fixed cardinality, no client identifiers in logs."""
    def __init__(self, clock=time.monotonic, capacity=8192):
        self.clock, self.capacity = clock, capacity
        self.clients, self.shared = OrderedDict(), {}
        self.lock = Lock()
        self.rejections, self.last = Counter(), clock()

    def allow(self, key, *groups):
        with self.lock:
            now = self.clock()
            updates = []
            for group in groups:
                burst, rate, total, refill = LIMITS[group]
                for buckets, slot, size, speed in ((self.clients, (key, group), burst, rate),
                                                    (self.shared, group, total, refill)):
                    tokens, then = buckets.get(slot, (size, now))
                    tokens = min(size, tokens + (now - then) * speed / 60)
                    if tokens < 1:
                        self.rejections[group] += 1
                        if now - self.last >= 60:
                            print("throttled", dict(self.rejections), file=sys.stderr, flush=True)
                            self.rejections.clear()
                            self.last = now
                        return math.ceil((1 - tokens) * 60 / speed)
                    updates.append((buckets, slot, tokens - 1))
            for buckets, slot, balance in updates:
                buckets[slot] = (balance, now)
                if buckets is self.clients:
                    buckets.move_to_end(slot)
            while len(self.clients) > self.capacity:
                self.clients.popitem(last=False)
            return 0


class GatewayServer(ThreadingHTTPServer):
    """Reserve a slot before creating a thread. Slow clients cannot grow the pool."""
    request_queue_size = 64

    def __init__(self, *args, **kwargs):
        self.guard = Guard()
        self.slots = BoundedSemaphore(32)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        request.settimeout(15)
        if not self.slots.acquire(False):
            try:
                request.settimeout(0.2)
                request.sendall(b"HTTP/1.0 503 Busy\r\nRetry-After: 3\r\nConnection: close\r\n"
                                b"Content-Length: 0\r\n\r\n")
            except OSError:
                pass
            finally:
                self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


def site_policy(web, gate):
    # Only the built application shell and static page modules supply script hashes.
    # Never extract script permissions from rendered user data or archived articles.
    scripts = set()

    def collect(markup):
        for body in re.findall(r'<script(?: type="(?:module|speculationrules)")?>(.*?)</script>', markup, re.S):
            code = body.replace("\r\n", "\n").replace("\r", "\n").encode()
            digest = base64.b64encode(hashlib.sha256(code).digest()).decode()
            scripts.add(f"'sha256-{digest}'")

    collect(gate)
    # Keep this list explicit. Chapters and imported article bodies are not templates.
    for name in ("404.html", "index.html", "library/index.html", "glossary/index.html",
                 "graph/index.html", "updates/index.html", "updates/roadmap/index.html"):
        source = web / name
        if source.is_file():
            collect(source.read_text("utf8"))
    return ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval' "
            + " ".join(sorted(scripts)) +
            "; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; "
            "font-src 'self' data:; media-src 'self' https:; connect-src 'self' https://*.cloudfront.net; "
            "worker-src 'self' blob:; frame-src 'self'; frame-ancestors 'self'; "
            "base-uri 'none'; object-src 'none'; form-action 'self'")
