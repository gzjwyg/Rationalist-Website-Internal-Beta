import hashlib
import http.client
import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta
from unittest.mock import patch
from urllib.parse import quote

from bs4 import BeautifulSoup
from dashboard import TZ, Traffic
from panel import Panel
from server import COOKIE, Site
from team_pages import Pages
from test_ratings import ALTERNATE, PRIMARY, rating_fixture


class DashboardTests(unittest.TestCase):
    def setUp(self):
        fixture = rating_fixture()
        self.srv, self.store = fixture.__enter__()
        self.addCleanup(fixture.__exit__, None, None, None)
        self.site = self.srv.site
        self.panel = self.site.panel = Panel(self.store.db, hashlib.sha256(b"group").hexdigest(), b"k"*32)
        self.site.pages = Pages(self.site, self.panel, {"terms": []})
        self.owner = f"{COOKIE}=" + self.store.enter("fixture-link")
        self.guest = f"{COOKIE}=" + self.panel.browse("group", False)

    def call(self, path, cookie="", data=None, method=None, origin=None):
        with closing(http.client.HTTPConnection("127.0.0.1", self.srv.server_port)) as conn:
            headers = {"Cookie": cookie, "Content-Type": "application/json", "Origin": origin or self.site.origin}
            conn.request(method or ("GET" if data is None else "POST"), quote(path, safe="/?=&%"),
                         None if data is None else json.dumps(data).encode(), headers)
            response = conn.getresponse()
            return response.status, response.read()

    def token(self, path, cookie=""):
        status, raw = self.call(path, cookie)
        self.assertEqual(status, 200)
        node = BeautifulSoup(raw, "html.parser").select_one("script[data-view]")
        return node.get("data-view") if node else None

    def test_real_documents_and_retries(self):
        home = self.token("/")
        a = self.token(f"/review/read/{PRIMARY}/", self.guest)
        b = self.token(f"/review/read/{ALTERNATE}/", self.guest)
        self.assertFalse(self.token(f"/review/text/{PRIMARY}/", self.guest))
        self.assertFalse(self.token(f"/review/read/{PRIMARY}/", self.owner))
        self.assertFalse(self.token("/review/dashboard/", self.guest))
        self.assertEqual(self.call("/library/one/", self.guest)[0], 302)
        self.assertEqual(self.call("/review/read/not-a-version/", self.guest)[0], 404)
        self.call("/", method="HEAD")
        self.assertEqual(self.panel.traffic.snapshot("today")[3], (0, 0, 0, 0))
        visitor = "ab"*16
        send = lambda t: self.call("/review/visit", data={"receipt": t, "visitor": visitor})[0]
        with ThreadPoolExecutor(max_workers=3) as pool:
            self.assertEqual(list(pool.map(send, [a, a, a])), [204]*3)
        self.assertEqual(send(home), 204)
        self.assertEqual(send(b), 204)
        self.assertEqual(self.call("/review/visit", data={"receipt": self.token("/"), "visitor": None})[0], 204)
        self.assertEqual(self.call("/review/visit", data={"receipt": b, "visitor": visitor}, origin="https://example.org")[0],403)
        self.assertEqual(self.call("/review/visit", data={"receipt": a+"a", "visitor": visitor})[0], 400)
        self.assertEqual(self.call("/review/visit", data={"receipt": b, "visitor": "bad"})[0], 400)
        with patch("dashboard.time.time", return_value=0):
            expired = self.panel.traffic.issue("page", None)
        self.assertEqual(send(expired), 400)
        fresh = Traffic(self.store.db, self.panel.secret)
        stats = fresh.snapshot("today")
        self.assertEqual(stats[3], (1, 4, 2, 0))
        self.assertEqual(stats[5], {"lesswrong:one": (2, 1)})
        with self.store.db() as db:
            browser = db.execute("SELECT visitor FROM traffic_views WHERE visitor IS NOT NULL LIMIT 1").fetchone()[0]
            self.assertIsInstance(browser, bytes)
            self.assertNotEqual(browser.hex(), visitor)

    def test_owner_access_historical_records_and_search(self):
        self.panel.nickname_login("已有成员", "inside", "group")
        self.panel.add_feedback("guest", {"request_id": "ab"*16, "message": "原有的 <建议>", "page": "/", "title": "入口"})
        for cookie in ["", self.guest]:
            raw = self.call("/review/dashboard/?range=all", cookie)[1].decode()
            self.assertNotIn("原有的", raw)
            self.assertNotIn("已注册昵称", raw)
        status, body = self.call("/review/dashboard/?range=today&q=乙文", self.owner)
        self.assertEqual(status, 200)
        doc = BeautifulSoup(body, "html.parser")
        self.assertIn("原有的 <建议>", doc.get_text())
        self.assertEqual(doc.select_one("#articles tbody th").get_text(), "乙文")
        self.assertEqual(doc.select_one(".large").get_text(), "1")
        self.assertNotIn(b"<script", body)
        self.assertEqual(self.call("/review/dashboard/?range=bogus", self.owner)[0], 400)
        self.assertEqual(self.call("/review/dashboard/?page=-2", self.owner)[0], 400)
        self.assertIn("没有找到", self.call("/review/dashboard/?q=不存在", self.owner)[1].decode())

    def test_daily_outbound_traffic(self):
        today = datetime.now(TZ).date()
        self.assertEqual(self.call("/")[0], 200)
        traffic = self.panel.traffic.bytes_snapshot(today, today)
        requests, total = traffic[today.isoformat()]
        self.assertGreater(requests, 0)
        self.assertGreater(total, 0)
        doc = BeautifulSoup(self.call("/review/dashboard/?range=today", self.owner)[1], "html.parser")
        self.assertIn("出站流量", doc.get_text())
        headers = [th.get_text(strip=True) for th in doc.select("details .trend-table thead th")]
        self.assertIn("流量", headers)

    def test_utc8_ranges_and_period_unique(self):
        now = self.panel.traffic.snapshot("all")[2]
        with self.store.db() as db:
            db.execute("UPDATE traffic_config SET started=started-40*86400")
            for n in (0, 1, 6, 7, 29, 30):
                db.execute("INSERT INTO traffic_views VALUES(?,?,?,?,?)",
                           (str(n), (now-timedelta(days=n)).isoformat(), b"one-browser", "podcast", None))
        for period, hits in [("today",1),("week",3),("month",5),("all",6)]:
            self.assertEqual(self.panel.traffic.snapshot(period)[3], (1, hits, 0, hits))

    def test_media_catalogue_detail_counts_and_old_receipts(self):
        web = self.site.web
        def make_page(path, title, links=""):
            dest = web / path.strip("/") / "index.html"
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(f'<html><head><title>{title}</title></head><body><main><h1>{title}</h1>{links}</main></body></html>', encoding="utf8")
        for path, title in [("/fiction", "小说"), ("/podcasts", "播客"), ("/fiction/b", "第二本"),
                            ("/fiction/a/001", "开篇"), ("/fiction/a/002", "后续"), ("/fiction/b/001", "另一章"),
                            ("/podcasts/s", "访谈"), ("/podcasts/s/e1", "甲集"), ("/podcasts/s/e2", "乙集"),
                            ("/podcasts/s/e3", "未浏览的单集")]:
            make_page(path, title)
        make_page("/fiction/a", "第一本", '<a class="list-row" href="/fiction/a/001/" data-ch="1"><span class="t">开篇<small>Opening</small></span></a>')
        self.srv.site = self.site = Site(self.site.archive, self.store, web, self.site.origin, self.panel, {"terms":[]})
        first, second = "12"*16, "34"*16
        def send(token, visitor):
            self.assertEqual(self.call("/review/visit", data={"receipt":token, "visitor":visitor})[0], 204)
        # Older packets may arrive after a deployment, with no series or chapter identity.
        send(self.panel.traffic.issue("page", None), first)
        send(self.panel.traffic.issue("podcast", None), second)
        for path, visitor in [("/fiction/",first), ("/fiction/a/",second), ("/fiction/a/001/",first),
                              ("/fiction/a/002/",first), ("/fiction/a/001/index.html",second), ("/fiction/a/001/",None),
                              ("/fiction/b/001/",first), ("/podcasts/",first), ("/podcasts/s/",second),
                              ("/podcasts/s/e1/",first), ("/podcasts/s/e2/index.html",first)]:
            receipt = self.token(path,self.guest)
            self.assertTrue(receipt, path)
            send(receipt,visitor)
            send(receipt,visitor)
        self.assertFalse(self.token("/fiction/a/001/",self.owner))
        self.assertEqual(self.call("/fiction/a/001/")[0],404)
        self.assertEqual(self.call("/podcasts/s/missing/",self.guest)[0],404)
        self.panel.traffic.register_media(self.site.media_catalog)
        stats = self.panel.traffic.snapshot("week")
        media = stats[-1]
        self.assertEqual(stats[3], (2,13,0,3))
        self.assertEqual(stats[4][stats[2].isoformat()], [2,13,0,5,3])
        self.assertEqual(media.categories, {"fiction":(5,2),"podcasts":(3,2)})
        self.assertEqual(media.series, {"/fiction/a":(4,2),"/fiction/b":(1,1),"/podcasts/s":(2,1)})
        self.assertEqual(media.pages["/fiction/a/001"], (3,2))
        self.assertEqual(media.pages["/fiction"], (1,1))
        self.assertEqual(media.pages["/podcasts/s"], (1,1))
        self.assertEqual(media.unassigned_podcasts,1)
        doc = BeautifulSoup(self.call("/review/dashboard/?range=week",self.owner)[1],"html.parser")
        self.assertIn("第 1 章 · 开篇", doc.select_one("#fiction-stats").get_text())
        self.assertIn("早期播客访问", doc.select_one("#podcasts-stats").get_text())
        row = doc.select_one('#podcasts-stats a[href="/podcasts/s/e3/"]').find_parent("tr")
        self.assertEqual([v.get_text(strip=True) for v in row.select("td")], ["0","0"])
        self.site.media_catalog.pop("/fiction/b")
        self.site.media_catalog.pop("/fiction/b/001")
        archived = BeautifulSoup(self.call("/review/dashboard/", self.owner)[1], "html.parser").select_one("#fiction-stats")
        self.assertIn("另一章（已下架）", archived.get_text())
        self.assertIsNone(archived.select_one('a[href="/fiction/b/001/"]'))
