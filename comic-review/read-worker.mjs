let index;
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
    if (!/^\/media\/[a-z]{2}\/[1-5]\/\d{1,2}-[a-f0-9]{24}\.webp$/.test(path)) return new Response(null,{status:404});
    if (!index) {
      const map = await env.COMICS.get('pages-v1.json');
      if (!map) return new Response(null,{status:503});
      index = await map.json();
    }
    const item = index[path];
    if (!Array.isArray(item)) return new Response(null,{status:404});
    const [pack,offset,length] = item;
    const headers = {
      'Cache-Control':'public,max-age=31536000,immutable',
      'Content-Type':'image/webp',
      'Content-Length':String(length),
      'ETag':'"'+path.slice(-29,-5)+'"',
      'X-Content-Type-Options':'nosniff',
      'X-Robots-Tag':'noindex, noarchive'
    };
    if (request.method==='HEAD') return new Response(null,{headers});
    const data=await env.COMICS.get(pack,{range:{offset,length}});
    if(!data || !data.body) return new Response(null,{status:502,headers:{'Cache-Control':'no-store'}});
    return new Response(data.body,{headers});
  }
};