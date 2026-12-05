import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlencode
import unittest

from proofreading import Proofreading, clean, sentences
import test_panel
from test_ratings import PRIMARY


class ProofTests(unittest.TestCase):
    call = test_panel.PanelTests.call

    def setUp(self):
        test_panel.PanelTests.setUp(self)
        self.page = "/review/read/" + PRIMARY + "/"
        self.site.proof = Proofreading(self.store.db, self.site.archive, self.site.web,
                                      "/podcasts/demo/1/", self.site.web / "absent.html")
        self.file = self.site.archive.files[PRIMARY][0]
        self.file.write_text('<html><body><header><p>署名。</p></header><div><p>第一句。第二句！</p>'
                             '<p>第一句。第二句！</p></div></body></html>', encoding="utf-8")
        self.anchor = hashlib.sha256("第一句。第二句！".encode()).hexdigest() + "-2"
        self.reader = "/review/proofreading/paragraph?" + urlencode({"page": self.page, "anchor": self.anchor})
        self.propose = "/review/proofreading/propose"
        self.vote = "/review/proofreading/vote"

    def account(self, name):
        status, _, headers = self.call("/review/nickname", data={"token":"internal-invite","role":"inside","nickname":name})
        self.assertEqual(status, 200)
        cookie = headers["Set-Cookie"].split(";")[0]
        return cookie, self.site.panel.session(cookie, "__Host-rat-review")[0]

    def test_proposals_and_peer_judgment(self):
        a, author = self.account("甲")
        b, other = self.account("乙")
        _, _, headers = self.call("/review/browse", data={"token":"internal-invite"})
        guest = headers["Set-Cookie"].split(";")[0]
        model = json.loads(self.call(self.reader,a)[1])
        self.assertEqual(model["sentences"],["第一句。","第二句！"])
        data = dict(page=self.page,anchor=self.anchor,sentence=1,original="第二句！",revised="<改句>。",
                    revision=model["revision"],actor=author)
        self.assertEqual(self.call(self.propose, guest, data)[0],403)
        self.assertEqual(self.call(self.propose, "", data)[0],403)
        self.assertEqual(self.call(self.propose, b, data)[0],409)
        self.assertEqual(self.call(self.propose, a, {**data,"original":"别处的句子"})[0],409)
        self.assertEqual(self.call(self.propose, a, {**data,"revision":"0"*64})[0],409)
        self.assertEqual(self.call(self.propose, a, data,origin="https://elsewhere.test")[0],403)
        for _ in range(2):
            self.assertEqual(self.call(self.propose,a,data)[0],200)
        edits = json.loads(self.call(self.reader,b)[1])["edits"]
        self.assertEqual(len(edits),1)
        i = edits[0]["id"]
        self.assertEqual(self.call(self.vote,a,dict(id=i,choice="better",actor=author))[0],403)
        def vote(choice):
            return self.call(self.vote,b,dict(id=i,choice=choice,actor=other))[0]
        with ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(list(pool.map(vote,["better"]*4)),[200]*4)
        self.assertEqual(vote("original"),200)
        result = json.loads(self.call(self.reader,b)[1])["edits"][0]
        self.assertEqual((result["better"],result["original"],result["choice"]),(0,1,"original"))
        self.assertEqual(self.call("/review/proofreading/")[0],302)
        self.assertIn("&lt;改句&gt;。",self.call("/review/proofreading/",guest)[1].decode())
        self.file.write_text(self.file.read_text("utf-8").replace("第二句！","有变化。"),encoding="utf-8")
        self.assertEqual(vote("equal"),409)
        self.assertEqual(self.call(self.reader,b)[0],409)

    def test_native_layout_rebuild_keeps_review_binding(self):
        path = self.site.web / "chapter.html"
        self.site.proof.sources["/fiction/test/001/"] = (path,"native")
        def version(style, original):
            path.write_text(f'<html><head><style>{style}</style></head><body><div class="blocks">'
                            f'<section class="blk"><div class="zh">译文。</div><div class="en">{original}</div>'
                            '</section></div></body></html>',encoding="utf-8")
            return self.site.proof.document("/fiction/test/001/")[0]
        first = version("", "Original.")
        self.assertEqual(first, version("p{color:blue}", "Original."))
        self.assertNotEqual(first, version("p{color:blue}", "Changed source."))

    def test_sentences(self):
        self.assertEqual(sentences(clean('他说：“试试看！”  结果是 3.14。最后一句')), ['他说：“试试看！”','结果是 3.14。','最后一句'])
        self.assertEqual(sentences('Dr. Smith wrote it. Another line.'),['Dr. Smith wrote it.','Another line.'])
