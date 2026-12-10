import gzip
import hashlib
import http.client
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace

from server import Handler, Site, Store, ThreadingHTTPServer, accepts_gzip


class DeliveryTests(unittest.TestCase):
    """Compression and browser caching of what the gateway serves."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        (root / "library").mkdir()
        (root / "library/index.html").write_text(
            '<html><head><title>Test</title></head><body><header class="site-header"></header>'
            '<main id="main">' + "正文" * 2000 + "</main></body></html>", encoding="utf8",
        )
        (root / "about").mkdir()
        (root / "about/index.html").write_text(
            '<html><head><title>About</title></head><body><main>' + "正文" * 2000 + "</main></body></html>", encoding="utf8")
        (root / "_astro").mkdir()
        (root / "_astro/app.1a2b.js").write_text("console.log(1);\n" * 200, encoding="utf8")
        (root / "pagefind").mkdir()
        (root / "pagefind/pagefind.js").write_text("export {};\n" * 200, encoding="utf8")
        (root / "pagefind/chunk.pf_fragment").write_bytes(gzip.compress(b"x" * 4000))
        (root / "media").mkdir()
        (root / "media/a.png").write_bytes(b"\x89PNG" + b"\0" * 4000)
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.origin = f"http://127.0.0.1:{self.srv.server_port}"
        self.srv.site = Site(SimpleNamespace(groups={}, versions={}),
                             Store(root, hashlib.sha256(b"fixture-link").hexdigest()), root, self.origin)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        status, _, headers = self.request("POST", "/review/enter", b'{"token":"fixture-link"}',
                                          {"Origin": self.origin, "Content-Type": "application/json"})
        self.assertEqual(status, 204)
        self.cookie = headers["Set-Cookie"].split(";")[0]

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.srv.server_port, timeout=8)
        try:
            conn.request(method, path, body, headers or {})
            response = conn.getresponse()
            return response.status, response.read(), response.headers
        finally:
            conn.close()

    def get(self, path, **headers):
        return self.request("GET", path, headers={"Cookie": self.cookie, **headers})

    def test_accept_encoding(self):
        self.assertTrue(accepts_gzip("gzip, deflate, br"))
        self.assertTrue(accepts_gzip("br;q=1.0, gzip;q=0.8"))
        self.assertTrue(accepts_gzip("*"))
        self.assertFalse(accepts_gzip("gzip;q=0"))
        self.assertFalse(accepts_gzip("identity"))
        self.assertFalse(accepts_gzip(None))

    def test_pages_and_text_are_gzipped_when_accepted(self):
        plain = self.get("/about/")
        self.assertIsNone(plain[2]["Content-Encoding"])
        packed = self.get("/about/", **{"Accept-Encoding": "gzip"})
        self.assertEqual(packed[2]["Content-Encoding"], "gzip")
        self.assertIn("Accept-Encoding", packed[2]["Vary"])
        self.assertEqual(int(packed[2]["Content-Length"]), len(packed[1]))
        self.assertLess(len(packed[1]), len(plain[1]) / 4)
        self.assertIn("正文正文".encode(), gzip.decompress(packed[1]))
        # Pages carry a per-visit receipt, so they are never stored.
        self.assertEqual(packed[2]["Cache-Control"], "private, no-store")

    def test_binary_and_precompressed_files_are_sent_as_they_are(self):
        for path in ("/media/a.png", "/pagefind/chunk.pf_fragment"):
            with self.subTest(path=path):
                self.assertIsNone(self.get(path, **{"Accept-Encoding": "gzip"})[2]["Content-Encoding"])

    def test_static_files_cache_by_kind_and_revalidate(self):
        status, body, headers = self.get("/_astro/app.1a2b.js", **{"Accept-Encoding": "gzip"})
        self.assertEqual((status, headers["Content-Encoding"]), (200, "gzip"))
        self.assertEqual(headers["Cache-Control"], "private, max-age=31536000, immutable")
        self.assertEqual(self.get("/media/a.png")[2]["Cache-Control"], "private, max-age=86400")
        status, _, headers = self.get("/pagefind/pagefind.js")
        self.assertEqual((status, headers["Cache-Control"]), (200, "private, no-cache"))
        again = self.get("/pagefind/pagefind.js", **{"If-None-Match": headers["ETag"]})
        self.assertEqual((again[0], again[1]), (304, b""))
        (self.srv.site.web / "pagefind/pagefind.js").write_text("export const changed = 1;\n" * 300, encoding="utf8")
        self.assertEqual(self.get("/pagefind/pagefind.js", **{"If-None-Match": headers["ETag"]})[0], 200)

    def test_files_stay_behind_the_member_gate(self):
        self.assertEqual(self.request("GET", "/_astro/app.1a2b.js")[0], 404)


if __name__ == "__main__":
    unittest.main()
