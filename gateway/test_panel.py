import csv
import hashlib
import http.client
import io
import json
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing

from bs4 import BeautifulSoup
from panel import Panel
from team_pages import Pages
from test_ratings import PRIMARY, rating_fixture


class PanelTests(unittest.TestCase):
    def setUp(self):
        fixture = rating_fixture()
        self.srv, self.store = fixture.__enter__()
        self.addCleanup(fixture.__exit__, None, None, None)
        self.panel = Panel(self.store.db, hashlib.sha256(b"internal-invite").hexdigest(), b"k" * 32)
        self.site = self.srv.site
        self.site.panel = self.panel
        self.site.pages = Pages(self.site, self.panel, {"terms": [
            {"id":"test", "en":"test", "zh":"样词", "kind":"term"},
            {"id":"other", "en":"other", "zh":"另一词", "kind":"term"}]})
        self.owner = "__Host-rat-review=" + self.store.enter("fixture-link")

    def call(self, path, cookie="", data=None, ip="192.0.2.1", origin=None):
        headers = {"Cookie":cookie, "Origin":origin or self.site.origin, "Content-Type":"application/json",
                   "X-Rat-Client-IP":ip}
        with closing(http.client.HTTPConnection("127.0.0.1", self.srv.server_port, timeout=8)) as conn:
            conn.request("POST" if data is not None else "GET", path, json.dumps(data).encode() if data is not None else None, headers)
            res = conn.getresponse()
            return res.status, res.read(), res.headers

    def join(self, role, code="", ip="192.0.2.1", group="internal-invite"):
        status, body, headers = self.call("/review/join", data={"token":group,"role":role,"personal":code}, ip=ip)
        self.assertEqual(status,200)
        return headers["Set-Cookie"].split(";")[0], json.loads(body)

    def reviewer(self, cookie):
        return BeautifulSoup(self.call("/glossary/test/", cookie)[1], "html.parser").select_one(".panel-vote")["data-reviewer"]

    def ballot(self, cookie, reviewer, score, ip="192.0.2.1"):
        return self.call("/review/term-vote", cookie, {"id":"test","foundation":score,"reviewer":reviewer}, ip)

    def test_open_home_admits_readers_and_keeps_nicknames_and_owner_separate(self):
        self.assertNotIn("Set-Cookie", self.call("/")[2])
        self.site.open_entry = True
        with closing(http.client.HTTPConnection("127.0.0.1", self.srv.server_port)) as conn:
            conn.request("HEAD", "/")
            head = conn.getresponse()
            self.assertEqual(head.status, 200)
            self.assertIsNone(head.getheader("Set-Cookie"))
        status, body, headers = self.call("/")
        self.assertEqual(status, 200)
        self.assertIn("用昵称参与评分".encode(), body)
        self.assertNotIn(b'id="panel-join"', body)
        guest = headers["Set-Cookie"].split(";")[0]
        self.assertEqual(self.panel.session(guest,"__Host-rat-review"), (None,None,None))
        self.assertNotIn("Set-Cookie",self.call("/", guest)[2])
        self.assertIn(b"data-work", self.call("/library/", guest)[1])
        self.assertFalse(self.store.allowed(guest))
        self.assertNotIn(b'id="coverage"', self.call("/review/dashboard/", guest)[1])
        self.assertEqual(self.ballot(guest,"",4)[0], 403)
        self.assertIn(b'data-invited="yes"',self.call("/review/identify/")[1])
        def login(cookie, **extra):
            return self.call("/review/nickname", cookie, {"nickname":"验收人",**extra})
        self.assertTrue(json.loads(login(guest)[1])["needs_role"])
        named = login(guest,role="outside")[2]["Set-Cookie"].split(";")[0]
        voter = self.reviewer(named)
        self.assertEqual(self.ballot(named,voter,3)[0],200)
        returning = login(guest)[2]["Set-Cookie"].split(";")[0]
        self.assertEqual(self.reviewer(returning),voter)
        self.assertEqual(self.panel.terms(voter),{"test":3})
        self.assertFalse(self.store.allowed(named))
        self.assertIn(b'href="/review/dashboard/"',self.call("/",self.owner)[1])

    def test_feedback_access_context_retries_and_moderation(self):
        guest = self.call("/review/browse",data={"token":"internal-invite"})[2]["Set-Cookie"].split(";")[0]
        member,_ = self.nickname("测试成员","outside")
        body = {"request_id":"b"*32, "page":"/glossary/test/?q=private#invite", "title":"测试 <页面>",
                "message":"测试建议<script>alert(1)</script>"}
        self.assertEqual(self.call("/review/feedback", data=body)[0],403)
        self.assertEqual(self.call("/review/feedback", guest, body, origin="https://example.org")[0],403)
        with ThreadPoolExecutor(max_workers=3) as pool:
            self.assertEqual(list(pool.map(lambda _: self.call("/review/feedback",member,body)[0],range(3))),[204]*3)
        self.assertEqual(self.call("/review/feedback",member,{**body,"message":"不同的请求"})[0],409)
        self.assertEqual(self.call("/review/feedback",guest,{**body,"request_id":"c"*32})[0],204)
        self.assertEqual(self.call("/review/feedback",data={**body,"request_id":"d"*32,"invite":"internal-invite"})[0],204)
        self.assertEqual(self.call("/review/feedback",self.owner,{**body,"request_id":"e"*32})[0],204)
        for changes in ({"message":" "}, {"message":"字"*2001}, {"request_id":"x"}, {"page":"//example.org"},
                        {"page":"/%2fexample.org"}, {"page":"/%5cexample.org"}, {"page":"/a/../b"}):
            self.assertEqual(self.call("/review/feedback",member,{**body,**changes})[0],400)
        for viewer in ("",guest,member):
            html=self.call("/review/feedback/",viewer)[1]
            self.assertNotIn(b"feedback-inbox",html)
            self.assertNotIn("测试建议".encode(),html)
            self.assertEqual(self.call("/review/feedback/status",viewer,{"id":1,"handled":True})[0],403)
        saved=self.call("/review/feedback/",self.owner)[1]
        self.assertNotIn(b"?q=private",saved)
        page=BeautifulSoup(saved,"html.parser")
        items=page.select(".feedback-list li")
        self.assertEqual(len(items),4)
        self.assertEqual(items[-1].h2.a["href"],"/glossary/test/")
        self.assertIn("测试成员",items[-1].get_text())
        self.assertEqual(items[-1].select_one(".feedback-text").get_text(),body["message"])
        self.assertFalse(items[-1].find("script"))
        self.assertEqual(self.call("/review/feedback/status",self.owner,{"id":1,"handled":True})[0],204)
        self.assertEqual(self.call("/review/feedback/status",self.owner,{"id":999,"handled":True})[0],404)
        self.assertEqual(self.call("/review/feedback/status",self.owner,{"id":1,"handled":1})[0],400)
        self.assertIn("重新标为待处理".encode(),self.call("/review/feedback/?before=2",self.owner)[1])
        self.assertNotIn("测试建议".encode(),self.call("/review/results.csv",member)[1])

    def test_shared_link_browses_and_only_owner_issues(self):
        self.assertEqual(self.call("/review/results.csv")[0],404)
        guest, identity = self.join("outside")
        self.assertFalse(identity["can_vote"])
        self.assertIn(b"/library/",self.call("/",guest)[1])
        self.assertIn(b"/review/identify/",self.call("/review/read/"+PRIMARY+"/",guest)[1])
        self.assertNotIn("既有备注".encode(),self.call("/review/read/"+PRIMARY+"/",guest)[1])
        self.assertNotIn(b"class=\"panel-vote\"",self.call("/glossary/test/",guest)[1])
        for (url, data) in [
            ("/review/decision",{"version":PRIMARY,"popularity":5}),
            ("/review/term-vote",{"id":"test","foundation":5}),
            ("/review/participants",{"label":"访客自发码"})]:
            self.assertEqual(self.call(url,guest,data)[0],403)
        self.assertEqual(self.call("/review/join",guest,{"role":"inside","personal":"invalid"})[0],403)
        self.assertEqual(self.call("/review/join",data={"role":"inside","token":"wrong"})[0],403)
        self.assertIn(b"member-list",self.call("/review/participants/",self.owner)[1])
        self.assertNotIn(b"member-list",self.call("/review/participants/",guest)[1])
        self.assertEqual(self.call("/review/participants",self.owner,{"label":"bad"},origin="https://other.invalid")[0],403)
        self.assertEqual(self.call("/review/participants",self.owner,{"label":" "})[0],400)
        one = self.call("/review/participants",self.owner,{"label":"Ａlice   01"})
        again = self.call("/review/participants",self.owner,{"label":"alice 01"})
        self.assertEqual(json.loads(one[1]),json.loads(again[1]))
        self.assertEqual(self.panel.roster(),[("Alice 01", None)])

    def test_same_code_across_networks_devices_and_different_codes_on_shared_wifi(self):
        _, a = self.panel.issue("成员甲")
        _, b = self.panel.issue("成员乙")
        other_ip = "2001:db8::3456"
        first, _ = self.join("inside", a, group="")
        second, identity = self.join("outside", a.lower().replace("-",""), other_ip, group="")
        self.assertEqual(identity,{"role":"inside","can_vote":True})
        neighbor, _ = self.join("outside", b)
        ra, rb = self.reviewer(first), self.reviewer(neighbor)
        self.assertEqual(ra, self.reviewer(second))
        self.assertNotEqual(ra, rb)
        for client, reviewer, score, ip in [(first,ra,4,"192.0.2.1"),(first,ra,0,other_ip),(second,ra,0,other_ip),(neighbor,rb,5,"192.0.2.1")]:
            status, raw, _ = self.ballot(client,reviewer,score,ip)
            self.assertEqual(status,200)
        self.assertEqual(json.loads(raw)["foundation"], {
            "inside":{"n":1,"mean":0,"zero":1}, "outside":{"n":1,"mean":5,"zero":0}})
        for client, reviewer, score in [(first,ra,2),(second,ra,5),(neighbor,rb,3)]:
            status,raw,_ = self.call("/review/decision",client,{"version":PRIMARY,"reviewer":reviewer,"recommendation":score})
            self.assertEqual(status,200)
        self.assertEqual(json.loads(raw)["recommendation"]["inside"],{"n":1,"mean":5,"zero":0})
        self.assertEqual(self.ballot(neighbor,ra,0)[0],409)
        self.assertEqual(self.call("/review/decision",self.owner,{"version":PRIMARY,"reviewer":ra,"note":"旧标签页"})[0],409)
        self.assertEqual(self.store.selections()[PRIMARY]["note"],"既有备注")
        self.assertEqual(self.ballot(first,ra,True)[0],400)
        self.assertEqual(self.call("/review/decision",first,{"version":PRIMARY,"reviewer":ra,"recommendation":0})[0],400)
        raw = self.call("/review/results.csv",first)[1].decode("utf-8-sig")
        for secret in (a,b,"成员甲",ra,rb):
            self.assertNotIn(secret,raw)
        rows = list(csv.DictReader(io.StringIO(raw)))
        row = next(r for r in rows if r["ID"]=="test" and r["身份"]=="圈内人")
        self.assertEqual((row["有效票数"],row["平均分"],row["非术语票数"]),("1","0.00","1"))
        self.assertEqual(json.loads(self.ballot(second,ra,None)[1])["foundation"]["inside"]["n"],0)

    def test_concurrent_issuance_join_and_updates(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            codes = {code for _,code in pool.map(self.panel.issue, ["Ｊ","j","J"," J "])}
            self.assertEqual(len(codes),1)
            code = codes.pop()
            clients = list(pool.map(lambda role:self.join(role,code), ["inside","outside","inside","outside"]))
            self.assertEqual(len({res["role"] for _,res in clients}),1)
            person = self.reviewer(clients[0][0])
            statuses = list(pool.map(lambda cfg:self.ballot(cfg[0],person,4)[0], clients))
            self.assertEqual(statuses,[200]*4)
        self.assertEqual(sum(count for count,_,_ in self.panel.stats().values()),1)
        self.assertEqual(len(self.panel.roster()),1)

    def test_legacy_records_preserved_without_assigning_ip_votes_to_a_person(self):
        legacy, session = "d"*64, "a"*43
        with self.store.db() as db:
            db.execute("INSERT INTO panel_people VALUES(?,?)",(legacy,"inside"))
            db.execute("INSERT INTO panel_votes VALUES(?,?,?,?,?,?)",(legacy,"term","test","foundation",4,1))
            db.execute("INSERT INTO panel_sessions VALUES(?,?,?,?)",
                       (hashlib.sha256(session.encode()).hexdigest(),legacy,self.panel.invite_hash,int(time.time())+1000))
        cookie="__Host-rat-review="+session
        self.assertIn(b"/review/identify/",self.call("/",cookie)[1])
        self.assertEqual(self.ballot(cookie,legacy,3)[0],403)
        self.assertEqual(self.panel.stats(),{})
        with self.store.db() as db:
            self.assertEqual(db.execute("SELECT score FROM panel_votes WHERE voter=?",(legacy,)).fetchone(),(4,))

    def nickname(self, name, role=None, group="internal-invite", cookie="", ip="192.0.2.1"):
        status,body,headers = self.call("/review/nickname",cookie,{"nickname":name,"role":role,"token":group},ip)
        self.assertEqual(status,200)
        return headers.get("Set-Cookie","").split(";")[0],json.loads(body)

    def test_nickname_self_registration_reentry_and_separate_people(self):
        pending,step = self.nickname(" Ｒat　Reader ")
        self.assertTrue(step["needs_role"])
        self.assertEqual((pending,self.panel.roster()),("",[]))
        a,saved = self.nickname(" Ｒat　Reader ","inside")
        self.assertEqual(saved,{"nickname":"Rat Reader","role":"inside","needs_role":False})
        va = self.reviewer(a)
        self.assertEqual(self.ballot(a,va,4)[0],200)
        b,again = self.nickname("rat  READER",ip="2001:db8::1")
        self.assertEqual(saved,again)
        self.assertEqual(self.reviewer(b),va)
        self.assertEqual(json.loads(self.ballot(b,va,0)[1])["foundation"]["inside"],{"n":1,"mean":0,"zero":1})
        other,_ = self.nickname("独立读者","outside")
        vo = self.reviewer(other)
        self.assertNotEqual(vo,va)
        self.assertEqual(json.loads(self.ballot(other,vo,5)[1])["foundation"]["outside"]["n"],1)
        self.assertEqual(self.nickname("rAt reader","outside")[1]["role"],"inside")
        raw = self.call("/review/results.csv",b)[1]
        self.assertNotIn(b"Rat Reader",raw)
        self.assertIn(b"Rat Reader",self.call("/",b)[1])
        self.assertNotIn(b"member-list",self.call("/review/participants/",b)[1])
        self.assertEqual(self.call("/review/leave",b,{})[0],204)
        self.assertEqual(self.ballot(b,va,5)[0],403)
        self.assertEqual(self.ballot(a,va,4)[0],200)

    def test_nickname_concurrency_and_existing_personal_link(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            results=list(pool.map(lambda pair:self.nickname(*pair),
                        [("Ａ","inside"),("a","outside"),(" A ","outside"),("ａ","inside")]))
        self.assertEqual(len({r["role"] for _,r in results}),1)
        self.assertEqual(len({self.reviewer(c) for c,_ in results}),1)
        _,code=self.panel.issue("已发码昵称")
        old,_=self.join("outside",code)
        key=self.reviewer(old)
        self.assertEqual(self.ballot(old,key,3)[0],200)
        resumed,state=self.nickname("已发码昵称")
        self.assertEqual((self.reviewer(resumed),state["role"]),(key,"outside"))
        by_old_link,state2=self.nickname(None,group=code)
        self.assertEqual((self.reviewer(by_old_link),state2["nickname"]),(key,"已发码昵称"))
        self.assertEqual(len(self.panel.roster()),2)

    def test_invite_guest_switch_and_invalid_nickname(self):
        for payload in [{"nickname":"未知","role":"inside"},{"nickname":"未知","role":"inside","token":"no"}]:
            self.assertEqual(self.call("/review/nickname",data=payload)[0],403)
        self.assertEqual(self.call("/review/browse",data={"token":"no"})[0],403)
        for name,role in [("   ","inside"),(False,"outside"),("a\u200bb","outside"),("n"*65,"inside"),("甲",["inside"])]:
            self.assertEqual(self.call("/review/nickname",data={"nickname":name,"role":role,"token":"internal-invite"})[0],400)
        status,_,headers=self.call("/review/browse",data={"token":"internal-invite"})
        self.assertEqual(status,204)
        guest=headers["Set-Cookie"].split(";")[0]
        self.assertEqual(self.ballot(guest,"x",3)[0],403)
        self.assertEqual(self.panel.roster(),[])
        a,_=self.nickname("甲","inside",group="",cookie=guest)
        b,_=self.nickname("乙","outside",group="",cookie=a)
        self.assertEqual(self.ballot(b,self.reviewer(a),2)[0],409)
        self.assertEqual(len(self.panel.roster()),2)
