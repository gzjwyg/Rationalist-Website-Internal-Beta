import hashlib
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace

from server import Handler, Site, Store, ThreadingHTTPServer, SPEED_SIZES


class SpeedPageTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        (root / "library").mkdir()
        (root / "library/index.html").write_text(
            '<html><head><title>Test</title></head><body><header class="site-header"></header>'
            '<main id="main"></main></body></html>', encoding="utf8",
        )
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.origin = f"http://127.0.0.1:{self.srv.server_port}"
        self.store = Store(root, hashlib.sha256(b"fixture-link").hexdigest())
        self.srv.site = Site(SimpleNamespace(groups={}, versions={}), self.store, root, self.origin)
        thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        result, _, headers = self.request("POST", "/review/enter", b'{"token":"fixture-link"}',
                                         {"Origin": self.origin, "Content-Type": "application/json"})
        self.assertEqual(result, 204)
        self.cookie = headers["Set-Cookie"].split(";")[0]
        self.test_headers = {"Cookie": self.cookie, "X-Review-Speed": "1"}

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.srv.server_port, timeout=8)
        try:
            conn.request(method, path, body, headers or {})
            response = conn.getresponse()
            return response.status, response.read(), response.headers
        finally:
            conn.close()

    def test_static_modules_get_browser_mime_types(self):
        for filename, mime in (("reader.js", "application/javascript"), ("index.wasm", "application/wasm")):
            (self.srv.site.web / filename).write_bytes(b"test")
            status, body, headers = self.request("GET", "/" + filename, headers={"Cookie": self.cookie})
            self.assertEqual((status, body, headers.get_content_type()), (200, b"test", mime))

    def test_entry_and_cache(self):
        self.assertIn(b"/review/enter", self.request("GET", "/review/speed/")[1])
        page = self.request("GET", "/review/speed/", headers=self.test_headers)[1]
        self.assertIn(b'id="speed-start"', page)
        self.assertNotIn(b"__SIZES__", page)
        self.assertIn(b'href="/review/speed/"', self.request("GET", "/library/", headers=self.test_headers)[1])
        path = f"/review/speed/download/{SPEED_SIZES[0]}"
        self.assertEqual(self.request("GET", path)[0], 404)
        self.assertEqual(self.request("GET", path, headers={"Cookie": self.cookie})[0], 404)
        self.assertEqual(self.request("GET", "/review/speed/ping", headers=self.test_headers)[:2], (204, b""))
        for size in (SPEED_SIZES[0], SPEED_SIZES[-1]):
            status, data, headers = self.request("GET", f"/review/speed/download/{size}", headers=self.test_headers)
            self.assertEqual((status, len(data), headers["Content-Encoding"]), (200, size, "identity"))
            self.assertIn("no-transform", headers["Cache-Control"])
        self.assertEqual(self.request("GET", "/review/speed/download/9999999", headers=self.test_headers)[0], 413)

    def test_upload_acknowledgement_and_limits(self):
        path = "/review/speed/upload"
        headers = self.test_headers | {"Content-Type": "application/octet-stream", "Origin": self.origin}
        sample = bytes(SPEED_SIZES[0])
        self.assertEqual(self.request("POST", path, sample, headers | {"Cookie": ""})[0], 403)
        self.assertEqual(self.request("POST", path, sample, headers | {"Origin": "https://example.org"})[0], 403)
        self.assertEqual(self.request("POST", path, sample, headers | {"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.request("POST", path, b"x", headers)[0], 413)
        for size in (SPEED_SIZES[0], SPEED_SIZES[-1]):
            status, ack, _ = self.request("POST", path, bytes(size), headers)
            self.assertEqual((status, json.loads(ack)), (200, {"bytes": size}))
        self.assertEqual(self.store.selections(), {})


if __name__ == "__main__":
    unittest.main()
