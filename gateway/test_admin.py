import hashlib
import http.client
import time
import unittest
from contextlib import closing
from urllib.parse import urlencode

from bs4 import BeautifulSoup
from admin_access import ADMIN_COOKIE, AdminAccess, SESSION_SECONDS, generate, install_verifier
from panel import Panel
from server import COOKIE, Site
from test_ratings import PRIMARY, rating_fixture


class AdminTests(unittest.TestCase):
    def setUp(self):
        fixture = rating_fixture()
        self.srv, self.store = fixture.__enter__()
        self.addCleanup(fixture.__exit__, None, None, None)
        site = self.srv.site
        self.panel = Panel(self.store.db, hashlib.sha256(b"group").hexdigest(), b"k"*32)
        self.srv.site = self.site = Site(site.archive, self.store, site.web, site.origin, self.panel, {"terms":[]})
        self.password, verifier = generate()
        install_verifier(site.web, verifier)

    def request(self, path, cookie="", form=None, origin=None):
        headers = {"Cookie":cookie,"Origin": origin or self.site.origin}
        if form is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        with closing(http.client.HTTPConnection("127.0.0.1", self.srv.server_port)) as conn:
            conn.request("GET" if form is None else "POST", path, None if form is None else urlencode(form), headers)
            r = conn.getresponse()
            return r.status, dict(r.getheaders()), BeautifulSoup(r.read(), "html.parser", from_encoding="utf-8")

    def login(self):
        status, headers, _ = self.request("/review/dashboard/login", form={"password":self.password})
        self.assertEqual(status,303)
        self.assertEqual(headers["Location"],"/review/dashboard/")
        cookie = headers["Set-Cookie"]
        for prop in ("Secure","HttpOnly","Path=/","SameSite=Lax",f"Max-Age={SESSION_SECONDS}"):
            self.assertIn(prop,cookie)
        self.assertTrue(cookie.startswith(ADMIN_COOKIE+"="))
        return cookie.split(";")[0]

    def test_comic_dashboard_is_private_and_manual(self):
        path = "/review/dashboard/comics/"
        _, _, form = self.request(path)
        self.assertIsNotNone(form.select_one('input[name="section"][value="comics"]'))
        self.assertIsNone(form.select_one("#feedback"))
        status, headers, _ = self.request("/review/dashboard/login",
                                         form={"password":self.password, "section":"comics"})
        self.assertEqual((status, headers["Location"]), (303, path))
        cookie = headers["Set-Cookie"].split(";")[0]
        status, headers, page = self.request(path, cookie)
        self.assertEqual(status, 200)
        self.assertIn("no-store", headers["Cache-Control"])
        self.assertIsNotNone(page.select_one("#feedback"))
        self.assertIsNone(page.select_one("img, script, meta[http-equiv=refresh]"))
        self.assertEqual(self.request(path+"?lang=xx", cookie)[0], 400)

    def test_password_session_gate_logout_and_rotation(self):
        guest = f"{COOKIE}=" + self.panel.browse("group", False)
        legacy = f"{COOKIE}=" + self.store.enter("fixture-link")
        for identity in ("",guest):
            _, headers, page = self.request("/review/dashboard/?range=all", identity)
            self.assertTrue(page.select_one("form[method=post] input[type=password]"))
            self.assertIsNone(page.select_one("#coverage"))
            self.assertIn("no-store",headers["Cache-Control"])
            self.assertEqual(headers["Referrer-Policy"],"same-origin")
        self.assertEqual(self.request("/review/dashboard/login",form={"password":"wrong"})[0],401)
        self.assertEqual(self.request("/review/dashboard/login",form={"password":self.password},origin="https://other.invalid")[0],403)
        admin = self.login()
        combined = guest + "; " + admin
        self.assertTrue(self.request("/review/dashboard/",combined)[2].select_one("#coverage"))
        self.assertIsNone(self.request("/",combined)[2].select_one("[data-view]"))
        self.assertEqual(self.request("/review/dashboard/logout",combined,form={})[0],303)
        self.assertFalse(self.store.allowed(admin))
        self.assertTrue(self.panel.session(guest, COOKIE))
        admin = self.login()
        install_verifier(self.site.web,generate()[1])
        self.assertFalse(self.store.allowed(admin))
        self.assertTrue(self.store.allowed(legacy))
        self.assertEqual(self.request("/review/dashboard/login",form={"password":self.password})[0],401)

    def test_repeated_failures_survive_restart_and_do_not_block_other_clients(self):
        for _ in range(8):
            self.assertEqual(self.store.admin.login("incorrect","192.0.2.1")[0],401)
        fresh = AdminAccess(self.store.db,self.site.web)
        self.assertEqual(fresh.login(self.password,"192.0.2.1")[0],429)
        self.assertEqual(fresh.login(self.password,"192.0.2.2")[0],303)

    def test_period_role_zero_votes_feedback_filter_and_unjudged_queue(self):
        for name,role,score in (("内","inside",0),("外","outside",4)):
            raw,_,_ = self.panel.nickname_login(name,role,"group")
            voter = self.panel.session(f"{COOKIE}="+raw,COOKIE)[0]
            self.panel.save(voter,"term","demo",{"foundation":score})
            if role=="inside":
                self.panel.save(voter,"article",PRIMARY,{"recommendation":5})
        for i,body in enumerate(("首页意见","旧意见","播客意见")):
            self.panel.add_feedback("guest",{"request_id":f"{i:032x}","message":body,"page":"/","title":"主页"})
        self.panel.mark_feedback(2,True)
        with self.store.db() as db:
            db.execute("UPDATE site_feedback SET created=1 WHERE id=2")
            db.execute("UPDATE panel_votes SET updated=1 WHERE score=4")
            for index in (1,2):
                db.execute("INSERT INTO proof_edits VALUES(?,?,?,?,?,?,?,?,?,?)",
                           (index,"/review/read/"+PRIMARY+"/","a"*64,"b"*64+"-1",index-1,"原句","新句","writer","校对样本",int(time.time())))
            db.execute("INSERT INTO proof_votes VALUES(2,'reader','better')")
            # Two readers flag one sentence today; an older flag falls outside the period. The text
            # they flagged is not the installed revision, so none of them counts as still open.
            for author,sentence,created in (("r1",0,int(time.time())),("r2",0,int(time.time())),("r3",1,1)):
                db.execute("INSERT INTO proof_flags(page,revision,anchor,sentence,original,author,title,created) VALUES(?,?,?,?,?,?,?,?)",
                           ("/review/read/"+PRIMARY+"/","a"*64,"b"*64+"-1",sentence,"原句",author,"校对样本",created))
        admin = self.login()
        doc = self.request("/review/dashboard/?range=today",admin)[2]
        self.assertEqual([[c.get_text() for c in r.select("td")] for r in doc.select("#collaboration tbody tr")],
                         [["1","0","1","1","1"],["0","0","0","0","0"]])
        self.assertEqual([b.get_text() for b in doc.select("#proof-queue b")],["2","1","1","2","1","0"])
        self.assertEqual(len(doc.select("#proof-queue li a")),1)
        self.assertEqual(doc.find("section", attrs={"aria-labelledby":"feedback"}).select_one("p > b").get_text(),"2")
        url = "/review/feedback/?" + urlencode({"status":"open","q":"意见"})
        self.assertEqual(len(self.request(url,admin)[2].select(".feedback-list li")),2)
        self.assertTrue(self.request("/review/feedback/?status=done",admin)[2].select_one("button[data-feedback-id='2']"))
        self.assertFalse(self.request(url)[2].select_one(".feedback-list"))
