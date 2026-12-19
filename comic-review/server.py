"""Local preview and WSGI app. For public hosting run behind HTTPS with a production WSGI server."""
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from wsgiref.simple_server import make_server, WSGIServer, WSGIRequestHandler
from socketserver import ThreadingMixIn
from contextlib import closing
from collections import OrderedDict
from threading import Lock
import hashlib,json,sqlite3,time,os,sys,re,uuid,mimetypes

ROOT=Path(__file__).resolve().parent
PUBLIC=ROOT/'public'
STATE=Path(os.environ.get('COMIC_STATE',ROOT/'state'))
CODES='de es fr id it ja ko nb pt uk'.split()
ZH_ONLY=os.environ.get('COMIC_ZH_ONLY')=='1'
if ZH_ONLY:CODES=['zh']
KINDS='text layout image other'.split()
MANIFEST=Path(os.environ.get('COMIC_MANIFEST',ROOT/'manifest.json'))
DB=STATE/'feedback.sqlite3'
ORIGIN=os.environ.get('COMIC_ORIGIN','').rstrip('/')
BASE=os.environ.get('COMIC_CDN','').rstrip('/')
if BASE and (not BASE.startswith('https://') or not re.fullmatch(r'https://[a-zA-Z0-9.-]+(?:/[\w/-]+)?',BASE)):
    raise ValueError('COMIC_CDN must be an HTTPS base URL')
sample_mode=os.environ.get('COMIC_SAMPLE')=='1'
demo=sample_mode or not MANIFEST.exists()
if demo and not sample_mode and os.environ.get('COMIC_MANIFEST'):raise FileNotFoundError(MANIFEST)
if demo:
    catalog={lang:[dict(id=str(i),pages=[dict(id=str(p),version='sample') for p in range(1,4)]) for i in range(1,6)] for lang in CODES}
else:
    catalog=json.loads(MANIFEST.read_text('utf8'))['languages']
if not catalog and not ZH_ONLY:raise ValueError('No languages')
if ZH_ONLY and demo and not sample_mode:raise ValueError('Chinese edition requires an explicit manifest')
pages=set()
assets=set()
def valid_id(value):
    if not isinstance(value,str) or not re.fullmatch('[a-zA-Z0-9_-]{1,64}',value):
        raise ValueError('Invalid ID')
    return value
for lang,chapters in catalog.items():
    if lang not in CODES or not chapters:raise ValueError(lang)
    if len({ch['id'] for ch in chapters})!=len(chapters):raise ValueError('Repeated chapter')
    for chapter in chapters:
        items=chapter['pages']
        if not items or len({p['id'] for p in items})!=len(items):raise ValueError('Check pages')
        for page in items:
            key=':'.join(map(valid_id,[lang,chapter['id'],page['id'],page['version']]))
            pages.add(key)
            if not demo:
                path=page['src']
                if not re.fullmatch(r'media/[a-z]{2}/[\w-]+/[\w-]+\.(webp|png|jpg|avif)',path) or not path.startswith('media/'+lang+'/'):
                    raise ValueError(path)
                english=page['en']
                if not re.fullmatch(r'media/en/[0-9]+/[0-9]+-[a-f0-9]+\.(webp|png|jpg|avif)',english):raise ValueError(english)
                if BASE:page['en']=BASE+'/'+english
                elif not (PUBLIC/english).is_file():raise FileNotFoundError(english)
                else:assets.add(english)
                if BASE:page['src']=BASE+'/'+path
                elif not (PUBLIC/path).is_file():raise FileNotFoundError(path)
                else:assets.add(path)

def encode(obj):return json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode()
TARGET=max(1,int(os.environ.get('COMIC_TARGET','3')))
manifest=encode(dict(languages=catalog,demo=demo,target=TARGET,zhOnly=ZH_ONLY))
def connect():
    return sqlite3.connect(DB,timeout=5)
def init():
    STATE.mkdir(exist_ok=True,parents=True,mode=0o700)
    with closing(connect()) as db:
        db.executescript("""PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS approvals(page TEXT NOT NULL,reader TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(page,reader));
        CREATE TABLE IF NOT EXISTS reviews(
          id INTEGER PRIMARY KEY, page TEXT NOT NULL, token TEXT UNIQUE NOT NULL,
          created INTEGER NOT NULL, body TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS page_visits(
          day INTEGER NOT NULL,page TEXT NOT NULL,reader TEXT NOT NULL,hits INTEGER NOT NULL,last INTEGER NOT NULL,
          PRIMARY KEY(day,page,reader)) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS review_readers(id INTEGER PRIMARY KEY,reader TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS metrics_start(start INTEGER PRIMARY KEY);
        INSERT INTO metrics_start SELECT CAST(strftime('%s','now') AS INTEGER) WHERE NOT EXISTS(SELECT 1 FROM metrics_start);
        CREATE INDEX IF NOT EXISTS page_feed ON reviews(page,id);""")
init()
# Keep WAL metadata present for the read-only admin mount.
wal_keeper=connect()
wal_keeper.execute("SELECT count(*) FROM metrics_start").fetchone()
def clean(value,n):
    if type(value)!=str or len(value)>n or '\0' in value:raise ValueError()
    value.encode()
    return value.strip()
def parse(body):
    obj=json.loads(body.decode('utf8'))
    if not isinstance(obj,dict):raise ValueError()
    page=clean(obj['page'],220)
    if page not in pages:raise ValueError()
    token=str(uuid.UUID(clean(obj['token'],36)))
    name=clean(obj['name'],40)
    text=clean(obj['text'],1500)
    marks=obj['marks']
    if type(marks)!=list or len(marks)>40 or not (text or marks):raise ValueError()
    safe=[]
    for m in marks:
        if not isinstance(m,dict) or m['kind'] not in KINDS:raise ValueError()
        if any(type(m[k]) not in (float,int) or not 0<=m[k]<=1 for k in ['x','y']):raise ValueError()
        safe.append(dict(kind=m['kind'],x=round(m['x'],5),y=round(m['y'],5),note=''))
    return page,token,encode(dict(name=name,text=text,marks=safe)).decode()
lock=Lock()
buckets=OrderedDict()
def limited(ip):
    with lock:
        now=time.monotonic()
        balance,last=buckets.pop(ip,(40,now))
        balance=min(40,balance+(now-last)/3)
        buckets[ip]=(max(0,balance-1) if balance>=1 else balance,now)
        if len(buckets)>4096:buckets.popitem(last=False)
        return balance<1
def reader_key(env):
    return hashlib.sha256(uuid.UUID(env['HTTP_X_READER']).bytes).hexdigest()
def app(env,start):
    method=env['REQUEST_METHOD']
    path=env.get('PATH_INFO','/').removeprefix('/') or 'index.html'
    def reply(code,data=b'',mime='application/json',cache='no-store',extra=()):
        start(code,[('Content-Type',mime),('Content-Length',str(len(data))),('Cache-Control',cache),
          ('Referrer-Policy','no-referrer'),('X-Content-Type-Options','nosniff'),('X-Robots-Tag','noindex, nofollow, noarchive'),
          ('Content-Security-Policy',"default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' "+('https://'+urlsplit(BASE).netloc if BASE else '')),*extra])
        return [data if method!='HEAD' else b'']
    try:
        if method in ('GET','HEAD'):
            if path=='manifest':return reply('200 OK',manifest,cache='no-cache')
            if path=='approval':
                page=parse_qs(env.get('QUERY_STRING',''),max_num_fields=1)['page'][0]
                if page not in pages:raise ValueError()
                reader=reader_key(env)
                with closing(connect()) as db:
                    ok=bool(db.execute('SELECT 1 FROM approvals WHERE page=? AND reader=?',(page,reader)).fetchone())
                    # Reuse the foreground approval lookup. Image prefetches never reach this route.
                    if method=='GET' and env.get('HTTP_SEC_FETCH_SITE','same-origin')=='same-origin':
                        now=int(time.time())
                        try:
                            with db:
                                db.execute('PRAGMA busy_timeout=120')
                                db.execute('''INSERT INTO page_visits VALUES (?,?,?,1,?)
                                    ON CONFLICT(day,page,reader) DO UPDATE SET hits=hits+1,last=excluded.last
                                    WHERE excluded.last-last>=10''',((now+28800)//86400,page,reader,now))
                        except sqlite3.Error:
                            pass  # A busy analytics writer must not prevent reading approval state.
                return reply('200 OK',encode(dict(ok=ok)))
            if path=='feedback':
                params=parse_qs(env.get('QUERY_STRING',''),max_num_fields=4)
                page=params['page'][0]
                if page not in pages:raise ValueError()
                before=int(params.get('before',['9223372036854775807'])[0])
                with closing(connect()) as db:
                    items=[dict(name=name,text=text,created=ts,id=rid) for rid,ts,name,text in db.execute(
                      "SELECT id,created,json_extract(body,'$.name'),json_extract(body,'$.text') FROM reviews WHERE page=? AND hidden=0 AND id<? AND length(trim(json_extract(body,'$.text')))>0 ORDER BY id DESC LIMIT 30",(page,before))]
                return reply('200 OK',encode(items))
            if path in ('index.html','i18n.js','app.js','guide.js','sky.svg','style.css') or path in assets:
                src=PUBLIC/path
                mime={'.webp':'image/webp','.avif':'image/avif','.js':'text/javascript','.svg':'image/svg+xml','.css':'text/css','.html':'text/html; charset=utf-8'}.get(src.suffix) or mimetypes.guess_type(path)[0] or 'application/octet-stream'
                return reply('200 OK',src.read_bytes(),mime,'public,max-age=31536000,immutable' if path in assets else 'no-cache')
            return reply('404 Not Found')
        if method!='POST' or path not in ('feedback','approval'):return reply('405 Method Not Allowed')
        expected=ORIGIN or 'http://'+env.get('HTTP_HOST','')
        if env.get('HTTP_ORIGIN')!=expected or env.get('HTTP_SEC_FETCH_SITE')=='cross-site':return reply('403 Forbidden')
        if not ORIGIN and urlsplit(expected).hostname not in ('127.0.0.1','localhost','::1'):return reply('403 Forbidden')
        if not env.get('CONTENT_TYPE','').split(';')[0]=='application/json':return reply('415 Unsupported Media Type')
        length=int(env.get('CONTENT_LENGTH','0'))
        if not 0<length<=110000:return reply('413 Payload Too Large')
        ip=env.get('REMOTE_ADDR','')
        if os.environ.get('COMIC_PROXY')=='1':ip=env.get('HTTP_X_REAL_IP',ip)
        if limited(ip):return reply('429 Too Many Requests',extra=(('Retry-After','3'),))
        raw=env['wsgi.input'].read(length)
        reader=reader_key(env)
        if path=='approval':
            obj=json.loads(raw.decode('utf8'))
            page=obj['page']
            if page not in pages or type(obj['ok']) is not bool:raise ValueError()
            with closing(connect()) as db,db:
                if obj['ok']:
                    db.execute('INSERT OR IGNORE INTO approvals VALUES(?,?,?)',(page,reader,int(time.time())))
                else:db.execute('DELETE FROM approvals WHERE page=? AND reader=?',(page,reader))
            return reply('200 OK',encode(dict(ok=obj['ok'])))
        page,token,body=parse(raw)
        with closing(connect()) as db,db:
            row=db.execute('INSERT OR IGNORE INTO reviews(page,token,created,body) VALUES(?,?,?,?)',(page,token,int(time.time()),body))
            if not row.rowcount and db.execute('SELECT page,body FROM reviews WHERE token=?',(token,)).fetchone()!=(page,body):
                return reply('409 Conflict')
            if row.rowcount:
                db.execute('INSERT INTO review_readers VALUES(?,?)',(row.lastrowid,reader))
            if row.rowcount and json.loads(body)['marks']:
                db.execute('DELETE FROM approvals WHERE page=? AND reader=?',(page,reader))
        return reply('200 OK',b'{"ok":true}')
    except (ValueError,IndexError,KeyError,OverflowError,TypeError,RecursionError):
        return reply('400 Bad Request')
    except sqlite3.Error:
        return reply('503 Service Unavailable')
class Local(ThreadingMixIn,WSGIServer):
    daemon_threads=True
    request_queue_size=128
class Silent(WSGIRequestHandler):
    def log_message(self,*args):pass
if __name__=='__main__':
    if sys.argv[1:]==['progress']:
        with closing(connect()) as db:
            counts=dict(db.execute('SELECT page,count(*) FROM approvals GROUP BY page'))
        for code in catalog:
            slots=sorted(p for p in pages if p.startswith(code+':'))
            todo={p:counts.get(p,0) for p in slots if counts.get(p,0)<TARGET}
            print(json.dumps(dict(language=code,goal=TARGET,total=len(slots),done=len(slots)-len(todo),complete=not todo,remaining=todo)))
    elif sys.argv[1:]==['export']:
        source_file=MANIFEST.with_name('sources.json')
        sources=json.loads(source_file.read_text('utf8')) if source_file.exists() else {}
        with closing(connect()) as db,(STATE/'reviews.jsonl').open('w',encoding='utf8') as f:
            for rid,page,ts,body,hidden in db.execute('SELECT id,page,created,body,hidden FROM reviews ORDER BY id'):
                lang,ch,p,version=page.split(':')
                print(json.dumps(dict(json.loads(body),id=rid,language=lang,chapter=ch,page=p,source=sources.get(page),version=version,created=ts,hidden=hidden),ensure_ascii=False),file=f)
    elif len(sys.argv)==3 and sys.argv[1] in ('hide','restore'):
        with closing(connect()) as db,db:db.execute('UPDATE reviews SET hidden=? WHERE id=?',(int(sys.argv[1]=='hide'),int(sys.argv[2])))
    else:
        port=int(os.environ.get('COMIC_PORT','19887'))
        print('http://127.0.0.1:'+str(port)+'/',flush=True)
        with make_server('127.0.0.1',port,app,Local,Silent) as server:server.serve_forever()
