"""Exercise the gateway limits with a fake clock and a loopback-only fixture."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from types import SimpleNamespace
import unittest

from protection import GatewayServer, Guard, budgets, network, site_policy
from server import GATE, Handler


class GuardTests(unittest.TestCase):
    def test_bucket_and_recovery(self):
        now = [0.0]
        guard = Guard(lambda: now[0])
        for _ in range(5):
            self.assertEqual(guard.allow("A", "export"), 0)
        self.assertEqual(guard.allow("A", "export"), 60)
        self.assertEqual(guard.allow("B", "export"), 0)
        self.assertEqual(guard.allow("A", "reader"), 0)
        now[0] = 60
        self.assertEqual(guard.allow("A", "export"), 0)

    def test_concurrent_shared_and_memory_limits(self):
        guard = Guard(lambda: 0, capacity=12)
        with ThreadPoolExecutor(8) as pool:
            results = list(pool.map(lambda i: guard.allow(i, "export"), range(100)))
        self.assertEqual(results.count(0), 25)
        self.assertEqual(len(guard.clients), 12)

    def test_network_and_routes(self):
        self.assertEqual(network("127.0.0.1", "192.0.2.20, ::ffff:192.0.2.11"), "192.0.2.11")
        self.assertEqual(network("127.0.0.1", "invalid"), "127.0.0.1")
        self.assertEqual(network("2001:db8::1"), network("2001:db8::2"))
        for path in ["/review/text/one/", "/fiction/book/1/index.html", "/data/preview/book.json"]:
            self.assertEqual(budgets("HEAD", path), ("reader", "sustained"))
        self.assertEqual(budgets("POST", "/review/speed/upload"), ("speed",))
        self.assertEqual(budgets("POST", "/review/proofreading/comments"), ("message",))
        self.assertEqual(budgets("POST", "/review/nickname"), ("login",))
        self.assertEqual(budgets("GET", "/media/avatar.png"), ())

    def test_loopback(self):
        with TemporaryDirectory() as directory, GatewayServer(("127.0.0.1", 0), Handler) as server:
            origin = f"http://127.0.0.1:{server.server_port}"
            server.site = SimpleNamespace(panel=None, origin=origin, store=SimpleNamespace(allowed=lambda _: False))
            server.policy = site_policy(Path(directory), GATE)
            server.guard = Guard(lambda: 0)
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                def call(path, method="GET", **headers):
                    conn = HTTPConnection("127.0.0.1", server.server_port, timeout=3)
                    try:
                        conn.request(method, path, headers=headers)
                        response = conn.getresponse()
                        return response.status, response.headers, response.read()
                    finally:
                        conn.close()
                self.assertIn(b"Disallow: /", call("/robots.txt")[2])
                self.assertEqual(call("/", **{"User-Agent":"Googlebot/2.1"})[0], 403)
                status, headers, _ = call("/review/")
                self.assertEqual(status, 200)
                self.assertIn("sha256-", headers["Content-Security-Policy"])
                self.assertNotIn("Python", headers["Server"])
                self.assertEqual(call("/review/visit", "POST", Origin=origin,
                                      **{"Sec-Fetch-Site":"cross-site"})[0], 403)
                for i in range(5):
                    self.assertEqual(call("/glossary.json", Cookie=f"id={i}")[0], 404)
                status, headers, _ = call("/glossary.tsv?format=tsv", "HEAD")
                self.assertEqual(status, 429)
                self.assertEqual(headers["Retry-After"], "60")
                self.assertEqual(call("/review/health")[2], b"ok")
            finally:
                server.shutdown()
                thread.join()
