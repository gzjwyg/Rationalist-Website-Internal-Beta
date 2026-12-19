"""Authenticated, on-demand comic review statistics. Only read the mounted SQLite databases."""
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime, timedelta, timezone
from html import escape as esc
from pathlib import Path
from urllib.parse import urlencode
import json
import re
import os
import sqlite3

ROOT = Path(os.environ.get('COMIC_DASH_ROOT','/comic-data'))
URL = '/review/dashboard/comics/'
CDN = 'https://d2bk9c2chp5323.cloudfront.net/'
TZ = timezone(timedelta(hours=8))
LANG = dict(zh='中文', de='德语', es='西班牙语', fr='法语', id='印尼语', it='意大利语',
            ja='日语', ko='韩语', nb='挪威语', pt='葡萄牙语', uk='乌克兰语')
KINDS = dict(text='文本', layout='排版', image='画面', other='其他')
FILTER = {'all':'所有页面','issues':'有反馈','mixed':'达标且有反馈','missing':'未达标',
          'zero':'零确认','done':'已达标','unread':'尚无打开记录', **KINDS}
RANGES = {'all':('全部',0),'today':('今天',1),'week':('近 7 天',7),'month':('近 30 天',30)}


def clock(ts):
    return datetime.fromtimestamp(ts,TZ).strftime('%m-%d %H:%M') if ts else '—'


def table(head, rows):
    return ('<div class="trend-table"><table><thead><tr>' +
            ''.join('<th>'+x+'</th>' for x in head.split()) + '</tr></thead><tbody>' +
            ''.join('<tr>'+''.join(f'<td>{v}</td>' for v in row)+'</tr>' for row in rows) +
            '</tbody></table></div>')


def load(root, edition, since, today, visible, target):
    folder = root/edition
    manifest = json.loads((folder/'manifest.json').read_bytes())
    catalog = manifest['languages']
    pages = {}
    for lang, chapters in catalog.items():
        for ch in chapters:
            for p in ch['pages']:
                key = ':'.join([lang,ch['id'],p['id'],p['version']])
                pages[key] = dict(lang=lang,ch=int(ch['id']),pg=int(p['id']),src=p.get('src') if not manifest.get('demo') else None,en=p.get('en'),
                                  ok=0, goal=target, stats=Counter(),last=0,edition=edition)
    dbfile = folder/'state/feedback.sqlite3'
    # WAL readers require an existing shared-memory file on a read-only mount.
    # Keep an idle connection in the writer service so SQLite retains it.
    with closing(sqlite3.connect(dbfile.as_uri()+'?mode=ro',uri=True,timeout=1)) as db:
        db.execute('BEGIN')
        started = db.execute('SELECT start FROM metrics_start').fetchone()[0]
        for key, count, stamp in db.execute('SELECT page,count(*),max(created) FROM approvals GROUP BY page'):
            if key in pages:
                pages[key].update(ok=count,last=stamp)
        visitors, voters, authors, daily = defaultdict(set),defaultdict(set),defaultdict(set),defaultdict(Counter)
        def add(group, item, who):
            group['all'].add(who)
            group[item['lang']].add(who)
        for key, reader, stamp in db.execute('SELECT page,reader,created FROM approvals WHERE created>=?',(since,)):
            if key in pages:
                add(voters,pages[key],reader)
                pages[key]['stats']['votes']+=1
                if visible(pages[key]):
                    daily[(stamp+28800)//86400]['votes']+=1
        day_start = (since+28800)//86400
        for key, reader, hits, last in db.execute(
            'SELECT page,reader,sum(hits),max(last) FROM page_visits WHERE day>=? GROUP BY page,reader',(day_start,)):
            if key not in pages: continue
            item = pages[key]
            item['stats'].update(hits=hits,uv=1)
            item['last']=max(last,item['last'])
            add(visitors,item,reader)
        for day,key,hits in db.execute('SELECT day,page,sum(hits) FROM page_visits WHERE day>=? GROUP BY day,page',
                                       (max(today-13,day_start),)):
            if key in pages and visible(pages[key]):daily[day]['hits']+=hits
        past=0
        events=[]
        for rid,key,stamp,body,hidden,who in db.execute(
                'SELECT r.id,r.page,r.created,r.body,r.hidden,a.reader FROM reviews r '
                'LEFT JOIN review_readers a ON a.id=r.id WHERE r.created>=? ORDER BY r.id DESC',(since,)):
            if key not in pages:
                past+=1
                continue
            item=pages[key]
            obj=json.loads(body)
            marks=obj['marks']
            counts=Counter(m['kind'] for m in marks)
            counts.update(posts=1,messages=int(bool(obj['text'])),marks=len(marks),hidden=hidden)
            item['stats'].update(counts)
            item['last']=max(stamp,item['last'])
            if who:add(authors,item,who)
            if visible(item):
                daily[(stamp+28800)//86400].update(counts)
                events.append((stamp,edition,rid,key,hidden,obj))
    return pages,events,daily,(visitors,voters,authors),started,past


def render(q,root=ROOT):
    lang=q.get('lang','all')
    period=q.get('range','all')
    flt=q.get('filter','all')
    def num(k):
        s=q.get(k,'0')
        if not re.fullmatch('[0-9]{1,6}',s):raise ValueError()
        return int(s)
    ch,pg=num('ch'),num('pg')
    if lang not in ['all',*LANG] or period not in RANGES or flt not in FILTER:raise ValueError()
    now=datetime.now(TZ)
    today=(int(now.timestamp())+28800)//86400
    days=RANGES[period][1]
    since=(today-days+1)*86400-28800 if days else 0
    def visible(p):
        return (lang=='all' or p['lang']==lang) and (not ch or p['ch']==ch) and (not pg or p['pg']==pg)
    pages,events,daily,groups,notes={},[],defaultdict(Counter),[defaultdict(set) for _ in range(3)],[]
    starts=[]
    for site,label in [('zh','中文站'),('intl','十语言站')]:
        try:
            target=int((root/site/'target').read_text())
            ps,logs,trend,sets,start,past=load(root,site,since,today,visible,target)
        except (OSError,sqlite3.Error,KeyError,ValueError,IndexError):
            notes.append(label+'数据暂不可读，请稍后手动刷新。')
            continue
        pages.update(ps)
        events.extend(logs)
        for day,c in trend.items():daily[day].update(c)
        for dest,src in zip(groups,sets):
            for code,ids in src.items():dest[code].update(ids)
        starts.append(start)
        if past:notes.append(f'{label}有 {past} 条旧版本反馈，未并入当前版本。')
    def link(**params):
        values=dict(lang=lang,range=period,ch=ch,pg=pg,filter=flt)
        values.update(params)
        return URL+'?'+esc(urlencode({k:v for k,v in values.items() if v and v!='all'}))
    def option(key,title,values,chosen):
        return f'<label>{title} <select name="{key}">'+''.join(
            f'<option value="{k}"{" selected" if k==chosen else ""}>{v}</option>' for k,v in values.items())+'</select></label>'
    def total(items):
        result=Counter()
        for p in items:
            result.update(p['stats'])
            result.update(pages=1,ok=p['ok'],done=int(p['ok']>=p['goal']),gap=max(0,p['goal']-p['ok']),
                          flagged=int(bool(p['stats']['posts'])),seen=int(bool(p['stats']['hits'])),
                          mixed=int(p['ok']>=p['goal'] and bool(p['stats']['posts'])))
        return result
    def match(p):
        c=p['stats']
        ok=p['ok']>=p['goal']
        return {'all':True,'issues':c['posts'],'mixed':ok and c['posts'],'missing':not ok,'done':ok,
                'unread':not c['hits'],'zero':not p['ok']}.get(flt,c[flt])
    scope={k:p for k,p in pages.items() if visible(p)}
    chosen={k:p for k,p in scope.items() if match(p)}
    totals=total(scope.values())
    out=['''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>漫画校对 · 站务后台</title><link rel="stylesheet" href="/review/assets/dashboard.css?v=comic1">
<body><header class="mast"><div><a href="/review/dashboard/">← 站务后台</a><span>漫画校对</span>
<form class="sign-out" method="post" action="/review/dashboard/logout"><button>退出管理</button></form></div></header><main class="comic-admin">''',
         f'<div class="heading"><h1>漫画后台</h1><a class="refresh" href="{link(n=num("n"),f=num("f"),preview=num("preview"))}">刷新数据</a></div>',
         f'<p class="meta">北京时间 {now:%Y-%m-%d %H:%M:%S} · 仅手动刷新 · 图片按需加载</p>',
         ''.join('<p role="alert">'+s+'</p>' for s in notes),
         '<nav class="jump-links"><a href="#langs">语言</a><a href="#chapters">分话</a><a href="#pages">逐页排查</a><a href="#feedback">留言与标记</a><a href="#trend">逐日趋势</a></nav>',
         '<form class="comic-filter">'+option('lang','版本',{'all':'全部语言',**LANG},lang)+
         option('range','活动时间',{k:v[0] for k,v in RANGES.items()},period)+
         option('ch','话数',{0:'全部',**{i:str(i) for i in sorted({p['ch'] for p in pages.values()})}},ch)+
         '<button>查看</button><a href="'+URL+'">重置</a></form>']
    cards=[('达标页',f"{totals['done']}/{len(scope)}"),('尚缺确认',totals['gap']),('收到反馈的页',totals['flagged']),
           ('达标仍有反馈',totals['mixed']),('累计有效确认',totals['ok']),('页面打开',totals['hits']),
           ('打开过的页',totals['seen']),('反馈提交',totals['posts']),('文字留言',totals['messages']),('问题标记',totals['marks'])]
    if not ch and not pg:
        cards.extend((title,len(ids[lang])) for title,ids in zip(['访客','确认者','反馈者'],groups))
    out.append('<dl class="metrics">'+''.join(f'<div><dt>{t}</dt><dd>{v}</dd></div>' for t,v in cards)+'</dl>')
    out.append('<p class="meta">达标与缺口始终按当前有效确认计算，每页目标 '+ ' / '.join(map(str,sorted({p['goal'] for p in pages.values()})))+
               ' 人。其余活动按所选时段统计，含已隐藏反馈。达标页仍需检查留言和标记。</p>')
    out.append('<nav class="periods">'+''.join(f'<a href="{link(filter=k,n=0)}#pages">{v} {totals[k]}</a>' for k,v in KINDS.items())+'</nav>')
    out.append('<section id="langs"><h2>各语言进度</h2><p class="meta">全五话 · 点语言查看详情，横向滑动查看全部列。</p>')
    def group_row(items,title):
        c=total(items)
        return [title,f"{c['done']}/{len(items)}",c['gap'],c['mixed'],c['hits'],c['seen'],c['posts'],c['messages'],
                c['marks'],*[c[k] for k in KINDS],c['ok'],clock(max((p['last'] for p in items),default=0))]
    rows=[]
    for code,title in LANG.items():
        items=[p for p in pages.values() if p['lang']==code]
        if items:
            row=group_row(items,f'<a href="{link(lang=code,ch=0,pg=0,filter="all")}">{title}</a>')
            rows.append(row[:5]+[len(g[code]) for g in groups]+row[5:])
    heading='达标 缺确认 达标有反馈 打开 覆盖页 提交 留言 标记 文本 排版 画面 其他 确认总数 最近活动'
    out.append(table('语言 '+heading.replace('打开 ','打开 访客 确认者 反馈者 '),rows))
    out.append('</section><section id="chapters"><h2>分话进度 · '+LANG.get(lang,'所有语言')+'</h2>')
    chapters=defaultdict(list)
    for p in pages.values():
        if lang=='all' or p['lang']==lang:chapters[p['ch']].append(p)
    out.append(table('话数 '+heading,[group_row(items,f'<a href="{link(ch=i,pg=0,filter="all")}#pages">第 {i} 话</a>') for i,items in sorted(chapters.items())]))
    def pager(key,anchor,count):
        last=max(1,(count+19)//20)
        n=min(last,max(1,num(key)))
        html=f'<nav class="pager"><span>{count} 条 · {n} / {last} 页</span>'
        for j,label in [(n-1,'上一页'),(n+1,'下一页')]:
            if 1<=j<=last:html+=f'<a href="{link(**{key:j})}#{anchor}">{label}</a>'
        return slice((n-1)*20,n*20),html+'</nav>'
    def caption(p):
        return f"{LANG[p['lang']]} · {p['ch']} 话 {p['pg']} 页"
    def detail(p):
        return link(lang=p['lang'],ch=p['ch'],pg=p['pg'],filter='all')+'#detail'
    def reader(p):
        return ('/comic-zh/' if p['lang']=='zh' else '/comic-review/')+f"#{p['lang']}/{p['ch']}/{p['pg']}"
    if pg and len(scope)==1:
        ident,p=next(iter(scope.items()))
        out.append(f'<section id="detail"><h2>{caption(p)}</h2><p>确认 {p["ok"]}/{p["goal"]} · {p["stats"]["uv"]} 位访客 · {p["stats"]["hits"]} 次打开</p>')
        out.append(f'<nav class="periods"><a href="{link(pg=0)}#pages">返回本话</a><a href="{reader(p)}">打开校对页</a><a href="{link(preview=1)}#detail">加载标记图</a><a href="{link(preview=2)}#detail">英文原版</a></nav>')
        if not p['src']:
            out.append('<p class="meta">本地样张由阅读器现场绘制，不请求线上漫画。点“打开校对页”查看。</p>')
        elif num('preview') in (1,2):
            en=num('preview')==2
            src=esc(p['en' if en else 'src'])
            out.append(f'<div class="marked-art"><img src="{CDN}{src}" alt="漫画页面">')
            if not en:
                out.append('<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-label="问题标记位置">')
                for stamp,edition,rid,key,hidden,obj in events:
                    for mark in obj['marks']:
                        x,y=mark['x']*1000,mark['y']*1000
                        title=KINDS[mark['kind']]
                        out.append(f'<g class="pin-{mark["kind"]}"><title>#{rid} {title}</title><ellipse cx="{x}" cy="{y}" rx="17" ry="12"/><text x="{max(25,min(975,x))}" y="{max(20,min(993,y+6))}">{title[0]}</text></g>')
                out.append('</svg>')
            out.append('</div>')
        out.append('</section>')
    out.append('<section id="pages"><h2>逐页排查</h2><nav class="periods">'+''.join(
        f'<a aria-current="{"page" if k==flt else "false"}" href="{link(filter=k)}#pages">{label}</a>' for k,label in FILTER.items())+'</nav>')
    row_slice,nav=pager('n','pages',len(chosen))
    rows=[]
    for p in sorted(chosen.values(),key=lambda p:(-p['stats']['marks'],-p['stats']['messages'],p['ok'],p['ch'],p['pg']))[row_slice]:
        c=p['stats']
        rows.append([f'<a href="{detail(p)}">{caption(p)}</a>',f"{p['ok']}/{p['goal']}",c['messages'],c['marks'],
                     *[c[k] for k in KINDS],c['hits'],c['uv'],clock(p['last'])])
    out.append(table('点页码看详情 确认 留言 标记 文本 排版 画面 其他 打开 访客 最近活动',rows)+nav+'</section>')
    logs=[e for e in events if e[3] in chosen and (flt not in KINDS or any(m['kind']==flt for m in e[5]['marks']))]
    logs.sort(reverse=True)
    out.append('<section id="feedback"><h2>留言与标记</h2><p class="meta">沿用逐页排查筛选，最新提交在前。百分比从左上角起算，依次为横向、纵向。</p>')
    row_slice,nav=pager('f','feedback',len(logs))
    if not logs:out.append('<p>此范围暂无反馈。</p>')
    for stamp,edition,rid,key,hidden,obj in logs[row_slice]:
        p=pages[key]
        out.append(f'<article><b><a href="{detail(p)}">{caption(p)}</a></b> · #{rid} · {clock(stamp)} · {esc(obj["name"] or "匿名")} {"（已隐藏）" if hidden else ""}')
        if obj['text']:out.append('<p>'+esc(obj['text'])+'</p>')
        for mark in obj['marks']:
            out.append(f'<span class="mark pin-{mark["kind"]}">{KINDS[mark["kind"]]} {mark["x"]:.1%} / {mark["y"]:.1%}</span>')
        out.append('</article>')
    out.append(nav+'</section><section id="trend"><h2>逐日趋势</h2><p class="meta">当前语言与章节 · 最多显示最近 14 天</p>')
    rows=[]
    for day in range(today,today-min(14,days or 14),-1):
        c=daily[day]
        rows.append([(now-timedelta(days=today-day)).strftime('%m-%d'),*[c[k] for k in ('hits','votes','posts','messages','marks',*KINDS)]])
    out.append(table('日期 打开 仍有效确认 提交 留言 标记 文本 排版 画面 其他',rows))
    if starts:
        out.append(f'<p class="meta">浏览及反馈者去重自 {datetime.fromtimestamp(min(starts),TZ):%Y-%m-%d %H:%M} 起记录，未追溯历史。每次打开阅读页请求确认状态时计数，同一浏览器同页 10 秒内只计一次。预加载图片不计，打开不代表读完。人数按浏览器标识去重，跨设备可能重复。确认按现存记录统计，撤销后相应日期也会调整。最近活动含全部打开和现存确认，以及所选时段反馈。仅统计当前图稿版本。</p>')
    return ''.join(out)+'</section></main></body></html>'
