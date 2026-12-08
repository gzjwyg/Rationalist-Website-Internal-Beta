import csv
import hashlib
import http.client
import io
import json
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing, contextmanager
from pathlib import Path

from bs4 import BeautifulSoup

from server import Archive, COOKIE, Handler, Site, Store, ThreadingHTTPServer


PRIMARY = "completed_lw-one"
ALTERNATE = "trial_001-one"
SECOND = "completed_lw-two"


@contextmanager
def rating_fixture():
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        (root / "library").mkdir()
        (root / "library/index.html").write_text(
            '<html><head><meta charset="utf-8"><title>Test</title></head><body>'
            '<header class="site-header"><nav class="site-nav"><a href="/library/" aria-current="page">文库</a>'
            '<a href="/glossary/">术语</a></nav></header><main id="main"></main></body></html>', encoding="utf8")
        items = []
        for collection, pid, title in [("completed_lw", "one", "甲文"), ("trial_001", "one", "甲文试译"),
                                       ("completed_lw", "two", "乙文")]:
            path = root / f"{collection}-{pid}.html"
            raw = '<html><head><meta charset="utf-8"></head><body><article class="body"><p>合成正文</p></article></body></html>'.encode()
            path.write_bytes(raw)
            items.append({"collection": collection, "source": "lesswrong", "source_type": "body", "post_id": pid,
                          "page_url": f"https://example.org/{pid}", "title_zh": title, "title_en": pid, "author": "Fixture",
                          "files": {"reader": {"path": path.name, "sha256": hashlib.sha256(raw).hexdigest()}}})
        manifest = json.dumps({"schema": "lw-trans.completed-bodies-export/1", "articles": items,
                               "counts": {"unique_articles": 2}}).encode()
        (root / "manifest.json").write_bytes(manifest)
        with closing(sqlite3.connect(root / "screening.sqlite3")) as legacy, legacy:
            legacy.execute("CREATE TABLE decisions(version TEXT PRIMARY KEY,state TEXT NOT NULL,note TEXT NOT NULL,updated INTEGER NOT NULL)")
            legacy.execute("INSERT INTO decisions VALUES(?,?,?,?)", (PRIMARY, "keep", "既有备注", 123))
        store = Store(root, hashlib.sha256(b"fixture-link").hexdigest())
        archive = Archive(root, hashlib.sha256(manifest).hexdigest())
        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            origin = f"http://127.0.0.1:{server.server_port}"
            server.site = Site(archive, store, root, origin)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield server, store
            finally:
                server.shutdown()
                thread.join()


class RatingTests(unittest.TestCase):
    def setUp(self):
        context = rating_fixture()
        self.server, self.store = context.__enter__()
        self.addCleanup(context.__exit__, None, None, None)
        self.cookie = f"{COOKIE}={self.store.enter('fixture-link')}"

    def post(self, key=PRIMARY, state="keep", note="既有备注", **ratings):
        return self.post_fields(version=key, state=state, note=note, **ratings)

    def post_fields(self, **fields):
        body = json.dumps(fields).encode()
        with closing(http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=8)) as conn:
            conn.request("POST", "/review/decision", body, {"Origin": self.server.site.origin,
                         "Content-Type": "application/json", "Cookie": self.cookie})
            response = conn.getresponse()
            response.read()
            return response.status

    def test_translation_link_index_is_private_and_uses_primary_versions(self):
        url = "/review/translation-links.json"
        def get(headers):
            with closing(http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)) as conn:
                conn.request("GET", url, headers=headers)
                response = conn.getresponse()
                return response.status, response.read(), response.getheader("ETag")

        status, body, etag = get({"Cookie": self.cookie})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"https://example.org/one": f"/review/read/{PRIMARY}/",
                                          "https://example.org/two": f"/review/read/{SECOND}/"})
        self.assertEqual(get({"Cookie": self.cookie, "If-None-Match": etag})[:2], (304, b""))
        self.assertEqual(get({"If-None-Match": etag})[0], 404)

    def test_legacy_record_optional_scores_and_clear(self):
        old = self.store.selections()[PRIMARY]
        self.assertEqual((old["state"], old["note"], old["updated"], old["popularity"], old["recommendation"]),
                         ("keep", "既有备注", 123, None, None))
        self.assertEqual(self.post(popularity=1, recommendation=5), 204)
        self.assertEqual(self.post(note="旧客户端仍可修改备注"), 204)
        self.assertEqual(self.post(state="pending", note="", popularity=None), 204)
        reloaded = Store(self.store.path.parent, self.store.link_hash).selections()[PRIMARY]
        self.assertEqual((reloaded["state"], reloaded["popularity"], reloaded["recommendation"]), ("pending", None, 5))
        self.assertEqual(self.post(state="pending", note="", recommendation=None), 204)
        self.assertNotIn(PRIMARY, self.store.selections())

    def test_invalid_scores_reject_whole_save(self):
        original = self.store.selections()
        for bad in (0, 6, True, "3", 1.5, []):
            with self.subTest(bad=bad):
                self.assertEqual(self.post(state="later", note="另一条备注", popularity=4, recommendation=bad), 400)
                self.assertEqual(self.store.selections(), original)

    def test_independent_edits_preserve_other_fields(self):
        self.assertEqual(self.post_fields(version=PRIMARY, note="已更新"), 204)
        self.assertEqual(self.post_fields(version=PRIMARY, popularity=5), 204)
        self.assertEqual(self.post_fields(version=PRIMARY, recommendation=3), 204)
        self.assertEqual(self.post_fields(version=PRIMARY, state="later"), 204)
        self.assertEqual(self.post_fields(version=PRIMARY, note=None), 400)
        record = self.store.selections()[PRIMARY]
        self.assertEqual((record["note"], record["state"], record["popularity"], record["recommendation"]),
                         ("已更新", "later", 5, 3))

    def test_versions_controls_and_csv(self):
        self.assertEqual(self.post(popularity=1, recommendation=5), 204)
        self.assertEqual(self.post(ALTERNATE, "pending", "", popularity=5), 204)
        catalog = BeautifulSoup(self.server.site.catalog(), "html.parser")
        versions = catalog.select("[data-work]")[0].select(".rw-version")
        self.assertEqual([(v.get("data-popularity"), v.get("data-recommendation")) for v in versions],
                         [("1", "5"), ("5", None)])
        reader = BeautifulSoup(self.server.site.reader(PRIMARY), "html.parser")
        for name, value in (("popularity", "1"), ("recommendation", "5")):
            radios = reader.select(f'.rw-score input[name="{name}"]')
            self.assertEqual([r["value"] for r in radios], ["", "1", "2", "3", "4", "5"])
            self.assertEqual([r["value"] for r in radios if r.has_attr("checked")], [value])
        export = csv.DictReader(io.StringIO(self.server.site.export().decode("utf-8-sig")))
        self.assertEqual(export.fieldnames[-3:], ["原文链接", "大众度", "推荐度"])
        rows = {r["版本 ID"]: r for r in export}
        self.assertEqual((rows[PRIMARY]["大众度"], rows[PRIMARY]["推荐度"], rows[PRIMARY]["筛查备注"]), ("1", "5", "既有备注"))
        self.assertEqual((rows[ALTERNATE]["大众度"], rows[ALTERNATE]["推荐度"]), ("5", ""))
        self.assertEqual((rows[SECOND]["大众度"], rows[SECOND]["推荐度"]), ("", ""))


if __name__ == "__main__":
    unittest.main()
