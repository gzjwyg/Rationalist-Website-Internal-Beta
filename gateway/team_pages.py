import csv
import html
import io
import json
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from bs4 import BeautifulSoup
from listings import Listing, detail_url, filters, option
from panel import DIMENSIONS, LABELS, ROLES
from shelves import SECTIONS


def e(value):
    return html.escape(str(value), quote=True)


def tsv_cell(value):
    return str(value or "").replace("\t"," ").replace("\r"," ").replace("\n"," ")


def safe_cell(value):
    return "'" + value if isinstance(value,str) and value.lstrip().startswith(("=","+","-","@")) else value


def counts(stats, kind, item):
    result = {}
    for dim in DIMENSIONS[kind]:
        result[dim] = {}
        for role in ROLES:
            n, total, zeros = stats.get((kind,item,dim,role),(0,0,0))
            result[dim][role] = {"n":n,"mean":total/n if n else None,"zero":zeros}
    return result


def count_text(value, term=False):
    if not value["n"]:
        return "暂无评分"
    label = f'{value["mean"]:.2f} 分 · {value["n"]} 票'
    return label + (f' · 非术语 {value["zero"]} 票' if term else "")


def summary_table(data):
    rows = []
    for d, groups in data.items():
        cells = "".join(f'<td data-tally="{d}-{r}">{count_text(groups[r], d=="foundation")}</td>' for r in ROLES)
        rows.append(f'<tr><th scope="row">{LABELS[d]}</th>{cells}</tr>')
    return ('<section class="panel-tally"><h2>分组评分</h2><table><thead><tr><th>评分项</th><th>圈内人</th>'
            '<th>圈外人</th></tr></thead><tbody>'+"".join(rows)+'</tbody></table></section>')


JOIN = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>理性文库 · 内部测试</title><link rel="stylesheet" href="/review/assets/team.css">
<script src="/review/assets/team.js" defer></script></head><body class="panel-entrance"><main class="panel-join">
<p class="panel-brand">理性文库</p><p><a href="/podcasts/">收听公开播客</a></p><h1>昵称登录</h1><p id="link-hint" hidden>请从组内分享的完整主站链接进入。</p>
<form id="panel-join" data-invited="__INVITED__" hidden>
<label id="nickname-label">你的昵称<input name="nickname" type="text" maxlength="64" autocomplete="nickname" autocapitalize="none" spellcheck="false" required></label>
<p id="entry-hint">第一次使用的昵称会自动注册。换设备时，填回原昵称就能继续评分。</p>
<fieldset id="first-role" disabled hidden><legend>第一次使用，请选身份</legend><label><input type="radio" name="role" value="inside" required>圈内人 <small>熟悉社群或经常参与</small></label>
<label><input type="radio" name="role" value="outside">圈外人 <small>以普通读者的视角体验</small></label></fieldset>
<p class="panel-muted">请选组内不重名的昵称。使用相同昵称的人可以查看和修改同一份评分与筛查备注。</p>
<button type="submit" disabled>进入主站</button> <button type="button" class="panel-secondary" id="browse-only" disabled>先浏览</button>
<output aria-live="polite"></output></form><noscript>请启用 JavaScript 后进入。</noscript></main></body></html>"""


class Pages:
    def __init__(self, site, panel, glossary):
        self.site, self.panel = site, panel
        self.terms = {t["id"]:t for t in glossary["terms"]}
        if len(self.terms) != len(glossary["terms"]):
            raise ValueError("Duplicate glossary ID")
        self.order = list(self.terms)
        self.json = json.dumps(glossary, ensure_ascii=False).encode()
        columns = ["id","en","zh","zh_variants","zh_avoid","en_variants","kind","domain","status","note","Gemini义项"]
        lines = ["\t".join(columns)]
        for t in self.terms.values():
            fields = [t.get(k,"") for k in columns[:-1]] + [json.dumps(t.get("gemini",{}).get("senses",[]),ensure_ascii=False)]
            lines.append("\t".join(safe_cell(tsv_cell("; ".join(v) if isinstance(v,list) else v)) for v in fields))
        self.tsv = ("\ufeff"+"\n".join(lines)+"\n").encode()
        source = site.web / "index.html"
        self.home_template = None
        if source.is_file():
            home = BeautifulSoup(source.read_bytes(),"html.parser")
            sections = Counter(g["section"] for g in site.archive.groups.values())
            for path, text in [("/library/",f"{len(site.archive.groups)} 篇文章"),("/glossary/",f"{len(self.terms)} 个词条"),
                               *((f"/library/?section={k}",str(sections[k])) for k in SECTIONS)]:
                for node in home.select(f'.home-sections a[href="{path}"] [data-count]'):
                    node.string = text
            home.select_one("main").insert(0, "__PANEL_ENTRY__")
            self.home_template = str(home)

    def decorate(self, page, member):
        if "/review/assets/team.js" not in page:
            page = page.replace("</head>",'<link rel="stylesheet" href="/review/assets/team.css"><script src="/review/assets/team.js" defer></script></head>',1)
        if not member:
            return page
        voter,role,nickname = member
        identity = f'{e(nickname)} · {ROLES[role]}' if voter else '浏览访客'
        action = '切换昵称' if voter else '昵称登录'
        leave = '<button type="button" data-panel-leave>退出</button>' if voter or not self.site.open_entry else ''
        updates = '<a href="/updates/">最新发布</a>' if 'class="site-head"' in page else ''
        nav = (f'<nav class="panel-bar" aria-label="内部评审" data-guest="{int(not voter)}"><div><a href="/">主站首页</a>{updates}<a href="/library/">文章筛选</a>'
               f'<a href="/glossary/">术语筛选</a><a href="/review/results/">分组统计</a><a href="/review/proofreading/">校对广场</a>'
               f'<a href="/review/speed/">网络测速</a><span>{identity}</span><a href="/review/identify/">{action}</a>'
               f'{leave}</div></nav>')
        return re.sub(r"(<main\b[^>]*>)", lambda m:m[0]+nav, page, count=1, flags=re.I)

    def home(self, member=None):
        identity_link = ''
        if member is None:
            identity_link = '<a href="/review/dashboard/">站务后台</a>'
        elif not member[0]:
            identity_link = '<a href="/review/identify/">用昵称参与评分</a>'
        enter = (f'<section class="panel-home"><h2>内部协作筛选</h2><p>{identity_link}<a href="/library/">评文章 · {len(self.site.archive.groups)} 篇</a>'
                 f'<a href="/glossary/">评术语 · {len(self.terms)} 条</a><a href="/review/results/">查看两组结果</a><a href="/review/proofreading/">校对广场</a></p></section>')
        if self.home_template:
            return self.home_template.replace("__PANEL_ENTRY__",enter,1)
        return self.site.wrap("内部测试",enter)

    def participants(self):
        roster = self.panel.roster()
        members = "".join(f'<li>{e(label)} · {e(ROLES.get(role,"尚未选择身份"))}</li>' for label,role in roster)
        return self.site.wrap("参与成员", f'''<section class="wrap rw-screen"><header class="page-head">
        <h1>参与成员</h1><p>成员从小组主站链接自行填写昵称。当前有 {len(roster)} 个昵称。</p></header>
        <ul id="member-list">{members}</ul>
        <p><a href="/review/dashboard/">站务后台</a> · <a href="/review/feedback/">查看改进建议</a> · <a href="/library/">返回译稿目录</a></p></section>''')

    def feedback(self, before, status="", query=""):
        entries = self.panel.feedback_list(before, status, query)
        params = {k:v for k,v in (("status",status),("q",query)) if v}
        def url(**extra):
            target = urlencode({**params, **extra})
            return "/review/feedback/" + ("?" + e(target) if target else "")
        choices = "".join(option(k,v,status) for k,v in (("","全部"),("open","待处理"),("done","已处理")))
        form = (f'<form method="get" action="/review/feedback/" class="panel-search"><label>处理状态 <select name="status">{choices}</select></label> '
                f'<label>搜索建议 <input type="search" name="q" maxlength="120" value="{e(query)}" placeholder="建议内容、页面或昵称"></label> '
                '<button class="btn" type="submit">筛选</button></form>')
        items = []
        for item, path, title, message, created, handled, author, nickname in entries[:50]:
            name = nickname or ("管理员" if author == "owner" else "访客")
            when = datetime.fromtimestamp(created, timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M")
            items.append(f'''<li><h2><a href="{e(path)}">{e(title or path)}</a></h2>
                <p class="feedback-meta">{e(name)} · {when}（UTC+8） · <span data-status>{"已处理" if handled else "待处理"}</span></p>
                <p class="feedback-text">{e(message)}</p>
                <button type="button" class="btn" data-feedback-id="{item}" aria-pressed="{str(bool(handled)).lower()}" disabled>
                {"重新标为待处理" if handled else "标为已处理"}</button></li>''')
        links = ['<a href="/review/dashboard/">站务后台</a>', '<a href="/review/participants/">参与成员</a>', '<a href="/library/">文章目录</a>']
        if before is not None:
            links.append(f'<a href="{url()}">返回最新建议</a>')
        if len(entries) > 50:
            links.append(f'<a href="{url(before=entries[49][0])}">更早的建议</a>')
        listing = '<ol class="feedback-list">'+"".join(items)+'</ol>' if items else '<p>没有符合条件的建议。</p>'
        return self.site.wrap("改进建议", '<section class="wrap rw-screen" id="feedback-inbox"><header class="page-head">'
                              '<h1>改进建议</h1><p>按提交时间从新到旧排列。</p></header>'+form+listing+
                              '<output aria-live="polite"></output><nav aria-label="管理导航">'+" · ".join(links)+'</nav></section>')

    def glossary(self, votes, params=None, fragment=False):
        params = params or {}
        kinds = {"":"全部类别","term":"概念术语","name":"名称","title":"作品名"}
        marks = {"":"不限","unrated":"未评",**{str(n):f"{n} 分" + (" · 非术语" if n==0 else "") for n in range(6)}}
        query = filters(params, {"q":None,"kind":kinds,"score":marks})
        words = query.get("q","").casefold().split()
        matches = []
        for term in self.terms.values():
            score = votes.get(term["id"])
            if query.get("kind",term["kind"]) != term["kind"]:
                continue
            if "score" in query and query["score"] != ("unrated" if score is None else str(score)):
                continue
            if words:
                extra = term.get("gemini",{})
                names = [term["id"],term["en"],term["zh"],extra.get("term",""),*term.get("en_variants",[]),
                         *term.get("zh_variants",[]),*term.get("zh_avoid",[]),*extra.get("aliases",[])]
                for sense in extra.get("senses",[]):
                    names.extend([sense["zh"],*sense["allowed_variants"]])
                searchable = " ".join(names).casefold()
                if not all(w in searchable for w in words):
                    continue
            matches.append((term,score))
        listing = Listing("/glossary/",query,params.get("page","1"),matches)
        rows = []
        for t,score in listing.items:
            tid = e(t["id"])
            href = e(listing.detail("/glossary/"+t["id"]+"/"))
            rows.append(f'<li id="{tid}" data-term><a href="{href}"><strong>{e(t["zh"])}</strong> '
                        f'<span lang="en">{e(t["en"])}</span></a><small>{"未评" if score is None else str(score)+" 分"}</small></li>')
        tools = '<nav aria-label="导出术语"><a href="/glossary.json" download>JSON</a><a href="/glossary.tsv" download>TSV</a></nav>'
        results = listing.results(rows,total=len(self.terms),unit="条",css="panel-terms",count_id="term-count",empty="没有匹配的词条。",tools=tools)
        if fragment:
            return results
        categories = "".join(option(k,v,query.get("kind","")) for k,v in kinds.items())
        scores = "".join(option(k,v,query.get("score","")) for k,v in marks.items())
        main = f'''<section class="wrap rw-screen"><header class="page-head"><h1>术语筛选</h1><p>共 {len(self.terms)} 个词条。0 分表示非术语，1–5 分表示从进阶到基础。</p></header>
        <form class="panel-search" action="/glossary/" method="get" data-list-form="panel-term-list" id="term-filter"><label>查找词条<input name="q" type="search" maxlength="180" value="{e(query.get("q",""))}" placeholder="中文、英文或其他译名"></label>
        <label>类别<select name="kind">{categories}</select></label><label>我的基础性评分<select name="score">{scores}</select></label>
        <button type="submit" class="btn">筛选</button></form>{results}</section>'''
        return self.site.wrap("术语筛选",main,"/glossary/")

    def term(self, tid, voter, context=""):
        t=self.terms[tid]; g=t.get("gemini",{}); mine=self.panel.terms(voter).get(tid) if voter else None
        parts=[]
        triggers = t.get("highlight_zh")
        if triggers:
            parts.append('<p>中文正文仅提示 · '+e("、".join(triggers))+'</p>')
        elif triggers == [] or not t.get("highlight", t.get("kind") == "term"):
            parts.append('<p>中文正文默认不自动标注，可在术语表中查阅。</p>')
        if tid in {"rationality", "epistemic-rationality", "instrumental-rationality"}:
            parts.append('<p>延伸阅读 · <a href="https://www.lesswrong.com/s/5g5TkQTe9rmPS5vvM/p/RcZCwxFiZzE6X7nsv" rel="noopener noreferrer">LessWrong 如何区分认知理性和工具理性</a></p>')
        elif tid == "calibration":
            parts.append('<p>延伸阅读 · <a href="https://www.lesswrong.com/w/calibration" rel="noopener noreferrer">LessWrong 的概率校准专题</a></p>')
        for title, key in [("英文别名","en_variants"),("中文别名","zh_variants"),("主站不采用的译名","zh_avoid")]:
            if t.get(key):
                parts.append(f'<p>{title} · {e("、".join(t[key]))}</p>')
        if g:
            senses=[]
            for sense in g["senses"]:
                extras=[e(sense[k]) for k in ("when_to_use","example_en","example_zh") if sense[k]]
                if sense["allowed_variants"]: extras.append("该义项的其他译法 · "+e("、".join(sense["allowed_variants"])))
                senses.append(f'<li><strong>{e(sense["zh"])}</strong> · {e(sense["domain"])}'+''.join(f'<p>{x}</p>' for x in extras)+'</li>')
            parts.append('<h2>Gemini 翻译词库的义项</h2><ul>'+''.join(senses)+'</ul>')
            if g.get("aliases"): parts.append('<p>来源英文别名 · '+e("、".join(g["aliases"]))+'</p>')
            if g.get("notes"): parts.append('<p>'+e(g["notes"])+'</p>')
        related = [self.terms[x] for x in t.get("see_also",[]) if x in self.terms]
        if related:
            parts.append('<p>参见 '+ '、'.join(f'<a href="/glossary/{e(x["id"])}/">{e(x["zh"])}</a>' for x in related)+'</p>')
        pos=self.order.index(tid)
        back = e("/glossary/" + ("?" + context if context else ""))
        nav=f'<a href="{back}" data-glossary-return>返回术语表</a>'
        for offset,label in [(-1,"上一词"),(1,"下一词")]:
            if 0 <= pos+offset < len(self.order):
                href = e(detail_url("/glossary/"+self.order[pos+offset]+"/",context))
                nav+=f'<a href="{href}">{label}</a>'
        control=""
        if voter:
            opts=[]
            for val in [None,0,1,2,3,4,5]:
                text="未评" if val is None else str(val)
                opts.append(f'<label><input type="radio" name="foundation" value="{"" if val is None else val}"'
                            f'{" checked" if val==mine else ""}><span>{text}</span></label>')
            control=(f'<form class="panel-vote" data-term-id="{e(tid)}" data-reviewer="{e(voter)}"><fieldset class="rw-score"><legend>我的基础性评分</legend>'
                     '<p>0 非术语 · 1 进阶或专门 · 3 有一定基础性 · 5 入门必备</p><div class="rw-score-options">'+''.join(opts)
                     +'</div></fieldset><button class="btn primary" disabled>保存评分</button> <output aria-live="polite"></output></form>')
        else: control='<p><a href="/review/identify/">用昵称登录后评分</a></p>'
        control += summary_table(counts(self.panel.stats("term",tid),"term",tid))
        return self.site.wrap(t["zh"], f'<section class="wrap rw-screen rw-reading"><nav class="rw-reader-nav">{nav}</nav>'
                              f'<header class="page-head"><h1>{e(t["zh"])}</h1><p lang="en">{e(t["en"])}</p></header>'
                              f'<p>{e(t.get("note",""))}</p>{"".join(parts)}{control}<nav class="rw-reader-nav">{nav}</nav></section>', "/glossary/")

    def entries(self, kind):
        if kind=="term":
            return [(i,t["zh"]+" · "+t["en"],"/glossary/"+i+"/") for i,t in self.terms.items()]
        return [(i,t["title"]+" · "+t["kind"],"/review/read/"+i+"/") for i,t in self.site.archive.versions.items()]

    def results(self, params):
        kind="term" if params.get("kind")=="term" else "article"
        show="all" if params.get("show")=="all" else "rated"
        q=params.get("q","")[:180]; stats=self.panel.stats(kind)
        rated={k[1] for k in stats}
        items=[row for row in self.entries(kind) if (show=="all" or row[0] in rated) and q.casefold() in (row[0]+" "+row[1]).casefold()]
        try: page=int(params.get("page","1"))
        except ValueError: page=1
        pages=max(1,(len(items)+29)//30); page=max(1,min(page,pages)); rows=[]
        for item,title,url in items[(page-1)*30:page*30]:
            data=counts(stats,kind,item)
            for dim in DIMENSIONS[kind]:
                cells="".join(f'<td>{count_text(data[dim][r],kind=="term")}</td>' for r in ROLES)
                rows.append(f'<tr><th scope="row"><a href="{url}">{e(title)}</a></th><td>{LABELS[dim]}</td>{cells}</tr>')
        nav=[]
        for p,label in [(page-1,"上一页"),(page+1,"下一页")]:
            if 1<=p<=pages: nav.append(f'<a href="?{e(urlencode(dict(kind=kind,show=show,q=q,page=p)))}">{label}</a>')
        def option(value,label,selected):
            return f'<option value="{value}"{" selected" if value==selected else ""}>{label}</option>'
        return self.site.wrap("分组统计",f'''<section class="wrap rw-screen"><header class="page-head"><h1>分组统计</h1><p>每组显示平均分和有效票数。术语的 0 分计入平均值，并单列为「非术语」票。</p></header>
        <form class="panel-search" method="get"><label>对象<select name="kind">{option("article","文章",kind)}{option("term","术语",kind)}</select></label>
        <label>范围<select name="show">{option("rated","已有评分",show)}{option("all","全部",show)}</select></label><label>查找<input name="q" value="{e(q)}"></label><button class="btn">查看</button></form>
        <div class="rw-actions"><span>{len(items)} 项 · 第 {page}/{pages} 页</span><a href="/review/results.csv" download>导出两组统计 CSV</a></div>
        <div class="panel-scroll"><table class="panel-results"><thead><tr><th>条目</th><th>评分项</th><th>圈内人</th><th>圈外人</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div>
        {"" if rows else "<p>当前范围还没有评分结果。</p>"}<nav class="rw-reader-nav">{" ".join(nav)}</nav></section>''')

    def export(self):
        out=io.StringIO(newline=""); w=csv.writer(out); stats=self.panel.stats()
        w.writerow(["对象","ID","名称","评分项","身份","有效票数","平均分","非术语票数"])
        for kind in DIMENSIONS:
            for item,title,_ in self.entries(kind):
                for dim,groups in counts(stats,kind,item).items():
                    for role,v in groups.items():
                        w.writerow(["术语" if kind=="term" else "文章",item,safe_cell(title),LABELS[dim],ROLES[role],v["n"],
                                    "" if v["mean"] is None else f'{v["mean"]:.2f}',v["zero"] if kind=="term" else ""])
        return out.getvalue().encode("utf-8-sig")
