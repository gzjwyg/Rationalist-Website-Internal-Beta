import hashlib
import json
import unittest
from urllib.parse import parse_qs, urlsplit

from bs4 import BeautifulSoup

from server import Archive
from team_pages import Pages
from test_ratings import rating_fixture
from transcript import fold_transcript


class ListTests(unittest.TestCase):
    def setUp(self):
        fixture = rating_fixture()
        srv, self.store = fixture.__enter__()
        self.addCleanup(fixture.__exit__,None,None,None)
        self.site = srv.site
        root = self.site.web / "large"
        root.mkdir()
        raw = b"<html><body><p>Fixture</p></body></html>"
        (root/"reader.html").write_bytes(raw)
        items = []
        for i in range(61):
            items.append(dict(source="lesswrong",collection="completed_lw",source_type="body",post_id=f"work{i}",
                              title_zh=f"标题 {i}",title_en=f"Title {i}",author="作者",page_url=f"https://example.org/{i}",
                              files={"reader":{"path":"reader.html","sha256":hashlib.sha256(raw).hexdigest()}}))
        items.append(dict(items[-1],collection="trial_001",title_zh="另译标题"))
        manifest = json.dumps({"schema":"lw-trans.completed-bodies-export/1","counts":{"unique_articles":61},"articles":items}).encode()
        (root/"manifest.json").write_bytes(manifest)
        self.site.archive = Archive(root,hashlib.sha256(manifest).hexdigest())

    def test_catalog_limits_html_and_filters_versions_before_paging(self):
        choices = {"trial_001-work60":{"popularity":4,"recommendation":5,"state":"keep","note":""}}
        def get(params):
            return BeautifulSoup(self.site.catalog(choices,params),"html.parser")
        first, second, last = (get({"page":n}) for n in ("1","2","9999"))
        self.assertEqual([len(d.select("[data-work]")) for d in (first,second,last)],[25,25,11])
        self.assertNotIn("另译标题",str(first))
        self.assertFalse(set(a["href"] for a in first.select(".rw-version")) & set(a["href"] for a in second.select(".rw-version")))
        context = parse_qs(urlsplit(second.select_one("li h2 a")["href"]).query)["list"][0]
        reader = BeautifulSoup(self.site.reader("completed_lw-work25",context=context),"html.parser")
        self.assertEqual(reader.select_one("[data-return]")["href"],"/library/?page=2")
        matches = get({"q":"作 者 另译","source":"lesswrong","state":"keep","popularity":"min3","recommendation":"5","page":"3"})
        self.assertEqual([urlsplit(a["href"]).path for a in matches.select("li h2 a")],["/review/read/trial_001-work60/"])
        self.assertEqual(matches.select_one("li h2 a").string,"另译标题")
        self.assertEqual(matches.select_one('[name=popularity] [selected]')["value"],"min3")
        self.assertNotIn("page",parse_qs(urlsplit(matches.select_one("#list-results")["data-url"]).query))
        self.assertEqual(len(get({"source":"ssc"}).select("[data-work]")),0)
        filtered = get({"q":"作者","page":"2"})
        self.assertEqual(parse_qs(urlsplit(filtered.select_one('a[rel=next]')["href"]).query),{"q":["作者"],"page":["3"]})

    def test_catalog_splits_ai_and_daily(self):
        root = self.site.web / "shelves"
        root.mkdir()
        raw = b"<html><body><p>Fixture</p></body></html>"
        (root/"reader.html").write_bytes(raw)
        def item(pid, tags=(), topics=(), **extra):
            return dict(source="lesswrong",collection="completed_lw",source_type="body",post_id=pid,title_zh="标题 "+pid,
                        title_en="Title "+pid,page_url="https://example.org/"+pid,tags_en=list(tags),
                        booklist_selection={"topic_tags":list(topics)},
                        files={"reader":{"path":"reader.html","sha256":hashlib.sha256(raw).hexdigest()}},**extra)
        items = [item("risk",tags=["AI Risk"]), item("llm",tags=["Language Models (LLMs)"]), item("safety",topics=["AI 安全"]),
                 item("declared",section="ai"), item("training",tags=["Rationality","Training","Fairness"]),
                 item("plain",topics=["思维工具"]), item("override",tags=["AI"],section="daily")]
        manifest = json.dumps({"schema":"lw-trans.completed-bodies-export/1","counts":{"unique_articles":len(items)},"articles":items}).encode()
        (root/"manifest.json").write_bytes(manifest)
        self.site.archive = Archive(root,hashlib.sha256(manifest).hexdigest())
        self.assertEqual({g["pid"]:g["section"] for g in self.site.archive.groups.values()},
                         {"risk":"ai","llm":"ai","safety":"ai","declared":"ai","training":"daily","plain":"daily","override":"daily"})
        def get(params):
            return BeautifulSoup(self.site.catalog({},params),"html.parser")
        def titles(page):
            return sorted(h.get_text() for h in page.select("[data-work] h2"))
        ai = get({"section":"ai"})
        self.assertEqual(titles(ai),["标题 declared","标题 llm","标题 risk","标题 safety"])
        self.assertEqual(ai.select_one(".rw-shelves input:checked")["value"],"ai")
        self.assertEqual({s["data-shelf-count"]:s.get_text() for s in ai.select("[data-shelf-count]")},{"":"7","ai":"4","daily":"3"})
        self.assertTrue(ai.select_one("[data-work] .rw-meta").get_text().startswith("AI 相关"))
        # The tab counts follow the other filters; the list follows the tab too.
        searched = get({"section":"daily","q":"plain"})
        self.assertEqual(titles(searched),["标题 plain"])
        self.assertEqual(json.loads(searched.select_one("#list-results")["data-shelves"]),{"":1,"ai":0,"daily":1})
        self.assertEqual(parse_qs(urlsplit(searched.select_one("#list-results")["data-url"]).query),{"q":["plain"],"section":["daily"]})
        self.assertEqual(len(get({"section":"other"}).select("[data-work]")),7)
        # The page marks 文库 as the current section of the site, and only that.
        self.assertEqual([a["href"] for a in ai.select(".site-nav a[aria-current]")],["/library/"])
        glossary = BeautifulSoup(Pages(self.site,None,{"terms":[]}).glossary({}),"html.parser")
        self.assertEqual([a["href"] for a in glossary.select(".site-nav a[aria-current]")],["/glossary/"])

    def test_glossary_search_and_zero_score_include_later_pages(self):
        terms = [{"id":f"word-{i}","en":f"term {i}","zh":f"词条{i}","kind":"term","zh_variants":[f"替代{i}"]} for i in range(51)]
        pages = Pages(self.site,None,{"terms":terms})
        first = BeautifulSoup(pages.glossary({}),"html.parser")
        self.assertEqual(len(first.select("[data-term]")),25)
        self.assertNotIn("word-50",str(first))
        subset = BeautifulSoup(pages.glossary({"word-50":0},{"q":"替代50","score":"0"},True),"html.parser")
        self.assertEqual([e["id"] for e in subset.select("[data-term]")],["word-50"])
        self.assertIsNone(subset.find("html"))
        self.assertIn("0 分",subset.get_text())


class TranscriptTests(unittest.TestCase):
    def test_editorial_and_flat_transcripts_keep_cues(self):
        def cue(i):
            return f'<p class="cue" id="cue-{i+1}" data-ms="{i*30000}" data-end-ms="{(i+1)*30000}"><button data-jump="{i}">时间</button><span class="cue-text">话语 {i}</span></p>'
        cues=[cue(i) for i in range(22)]
        for structure, counts in [("".join(cues),[10,10,2]),
                                  ('<section class="chapter"><h3>第一节</h3>'+"".join(cues[:2])+'</section><section class="chapter"><h3>第二节</h3>'+"".join(cues[2:])+'</section>',[2,20])]:
            html='<html><body><audio src="/sample.mp3"></audio><h2 id="transcript">台词</h2>'+structure+'</body></html>'
            folded=fold_transcript(html)
            self.assertEqual(fold_transcript(folded),folded)
            doc=BeautifulSoup(folded,"html.parser")
            self.assertEqual([len(d.select('.cue')) for d in doc.select('details[data-transcript-part]')],counts)
            self.assertFalse(doc.select('details[open]'))
            self.assertEqual([n.get_text() for n in doc.select('.cue-text')],[f"话语 {i}" for i in range(22)])
            self.assertEqual([n["id"] for n in doc.select('.cue')],[f"cue-{i+1}" for i in range(22)])
