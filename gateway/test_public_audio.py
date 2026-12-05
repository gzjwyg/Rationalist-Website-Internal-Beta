import http.client
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from server import Handler, ThreadingHTTPServer


class PublicAudioTests(unittest.TestCase):
    def test_public_sample_supports_browser_seeking(self):
        with tempfile.TemporaryDirectory() as tmp, patch("server.PUBLIC_PODCAST", Path(tmp)):
            (Path(tmp) / "sample.mp3").write_bytes(b"0123456789")
            with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                try:
                    for method, requested, status, interval, body in [
                        ("GET", None, 200, None, b"0123456789"),
                        ("GET", "bytes=2-4", 206, "bytes 2-4/10", b"234"),
                        ("GET", "bytes=8-", 206, "bytes 8-9/10", b"89"),
                        ("GET", "bytes=-3", 206, "bytes 7-9/10", b"789"),
                        ("HEAD", "bytes=8-", 206, "bytes 8-9/10", b""),
                        ("GET", "bytes=11-", 416, "bytes */10", b""),
                    ]:
                        with self.subTest(method=method, requested=requested):
                            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=3)
                            try:
                                conn.request(method, "/podcasts/assets/sample.mp3",
                                             headers={"Range": requested} if requested else {})
                                response = conn.getresponse()
                                self.assertEqual((response.status, response.getheader("Content-Range"), response.read()),
                                                 (status, interval, body))
                                if method == "HEAD":
                                    self.assertEqual(response.getheader("Content-Length"), "2")
                            finally:
                                conn.close()
                finally:
                    server.shutdown()
                    thread.join()
