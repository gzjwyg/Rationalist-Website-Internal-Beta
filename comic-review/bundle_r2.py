"""Build small, immutable per-language R2 packs and a read-only image Worker."""
from pathlib import Path
import json,hashlib,sys

WORKER = r"""
export default {
 async fetch(request, env) {
   const path = new URL(request.url).pathname;
   if (request.method !== "GET" && request.method !== "HEAD")
     return new Response(null,{status:405,headers:{Allow:"GET, HEAD"}});
   const item = index[path];
   if (!Array.isArray(item)) return new Response(null,{status:404});
   const [pack,offset,length] = item;
   const headers = {
     "Cache-Control":"public,max-age=31536000,immutable",
     "Content-Type":"image/webp",
     "Content-Length":String(length),
     "ETag":'"'+path.slice(-29,-5)+'"',
     "X-Content-Type-Options":"nosniff",
     "X-Robots-Tag":"noindex, noarchive"
   };
   if (request.method==="HEAD")
     return new Response(null,{headers});
   const data=await env.COMICS.get(pack,{range:{offset,length}});
   if(!data || !data.body || data.range?.length!==length)
     return new Response(null,{status:502,headers:{"Cache-Control":"no-store"}});
   return new Response(data.body,{headers});
 }
};
"""
def bundle(app,directory):
    catalog=json.loads((app/'manifest.json').read_bytes())['languages']
    images={page[k] for ch in catalog.values() for part in ch for page in part['pages'] for k in ['src','en']}
    out=directory/'objects'
    out.mkdir(exist_ok=True,parents=True)
    index={}; sizes={}
    for lang in sorted({name.split('/')[1] for name in images}):
        entries={}
        buf=bytearray()
        for name in sorted(path for path in images if path.startswith(f'media/{lang}/')):
            raw=(app/'public'/name).read_bytes()
            if hashlib.sha256(raw).hexdigest()[:24]!=Path(name).stem.split('-')[1]:raise ValueError(name)
            entries['/'+name]=(len(buf),len(raw))
            buf.extend(raw)
        digest=hashlib.sha256(buf).hexdigest()[:24]
        obj=f'hpmor-{lang}-{digest}.bin'
        (out/obj).write_bytes(buf)
        sizes[lang]=len(buf)
        for name,span in entries.items():index[name]=[obj,*span]
    if len(index)!=1034 or len(sizes)!=11:raise ValueError('Expected 11 x 94 pages')
    compact=json.dumps(index,separators=(',',':'))
    (directory/'worker.mjs').write_text("const index="+compact+";\n"+WORKER,encoding='utf8')
    (out/'pages-v1.json').write_text(compact,encoding='utf8')
    (directory/'traffic.json').write_text(json.dumps(sizes,indent=2),encoding='utf8')
    print(sizes)
if __name__=='__main__':bundle(Path(sys.argv[1]),Path(sys.argv[2]))
