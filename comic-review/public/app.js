'use strict';
const $=id=>document.getElementById(id), root=$('root'), modal=$('modal');
const local=location.protocol==='file:'; let zh=new URLSearchParams(location.search).get('ui')==='zh';
const sky=window.embeddedSky||'sky.svg';
const kinds=['text','layout','image','other'];
const icons=['M4 8V4h16v4M12 4v16M8 20h8','M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6m4-7h10v6H7z','M3 3h18v18H3zM3 17l6-6 5 5 3-3 4 4M16 8h.1','M5 12h.1M12 12h.1M19 12h.1M12 2a10 10 0 1 0 .1 0'];
const chatIcon='M4 4h16v13H10l-6 4zM8 9h8M8 13h5';
const svg=path=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
const arrow=svg('M4 12h16m-7-7 7 7-7 7'), back=svg('M20 12H4m7-7-7 7 7 7');
const logo='<span class="logo">✳</span><b>HPMOR</b><span class="brandtail">PROOFROOM</span>';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const btn=(id,label,cls='')=>'<button type="button" class="'+cls+'" id="'+id+'">'+label+'</button>';
const click=(id,fn)=>$(id).onclick=fn;
const store=(key,value)=>{try{if(value==null)localStorage.removeItem(key);else localStorage.setItem(key,JSON.stringify(value));return true}catch{return false}};
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
const uuid=()=>crypto.randomUUID();
const locale=zh?'zh':navigator.languages.map(x=>x.split('-')[0]).map(x=>['nn','no'].includes(x)?'nb':x).find(k=>Object.hasOwn(copy,k))||'en';
const visitor=read('comic-reader',null)||uuid();store('comic-reader',visitor);
let u,english=false,artSeq=0,confirmed=false,approvalBusy=false;
const shown=new Set();
let showPins=read('show-pins',true);
let config,lang,ch,pg,t,chapter,page,key,draft,items=[],active=-1,busy=false,zoom=1,serial=0,timer,preload,loading=false;
function toast(s){$('toast').textContent=s;clearTimeout(timer);timer=setTimeout(()=>$('toast').textContent='',3000)}
function landing(){
 pageSizer?.disconnect();
 if(config.zhOnly){
  if(config.languages.zh){
   const [c,p,v]=read('resume:zh',[]);
   return config.languages.zh[c]?.pages[p]?.version===v && v ? reader('zh',c,p) : reader('zh',0,0)
  }
  document.title='HPMOR · 中文漫画校对';
  root.className='zh-wait';
  root.innerHTML='<header><div class="brand">'+logo+'</div><b>中文校对</b></header>'+
   '<section><span class="tag">等待上传</span><h1>中文校对稿准备中</h1><p>图片上传后，打开这个网址就能直接校对。</p><p>点图标标记问题，写留言提出改法。<br>每条反馈我们都会看。</p>'+btn('refresh','刷新页面','solid')+'</section>';
  click('refresh',()=>location.reload());
  return
 }
 const h=copy[locale];serial++;key=null;document.documentElement.lang=zh?'zh-Hans':locale;document.title='HPMOR · Comic Proofroom';
 root.className=config.demo?'landing':'landing published';
 root.innerHTML='<header><div class="brand">'+logo+'</div><span class="tag">'+(config.demo?h[local?22:21]:'COMIC REVIEW')+'</span></header>'+
 '<section class="hero"><div><small>HARRY POTTER AND THE METHODS OF RATIONALITY</small><h1>'+(locale==='en'?'Choose your<br><em>language.</em>':h[0])+'</h1><p>'+h[1]+'</p></div><img alt="" src="'+(config.demo?sky:Object.values(config.languages)[0][0].pages[0].en)+'"></section>'+
 '<div class="caption"><b>'+h[2]+'</b><span>'+Object.keys(config.languages).length+'</span></div><section class="cards"></section>'+
 '<footer><span>HPMOR &nbsp; / &nbsp; COMIC TRANSLATION</span><a href="'+(zh?'?':'?ui=zh')+'">'+(zh?'Native UI':'中文界面')+'</a></footer>';
 for(const [code,list] of Object.entries(config.languages).sort(([a],[b])=>Number(b===locale)-Number(a===locale))){
  let [name,en]=languages[code], pos=read('resume:'+code,[]);
  let card=document.createElement('button');card.lang=code;if(code===locale)card.className='suggest';
  let resume=list[pos[0]]?.pages[pos[1]]?.version===pos[2]&&!!pos[2];
  card.innerHTML='<span class="code">'+code.toUpperCase()+'</span>'+arrow+'<strong>'+name+'</strong><span>'+en+(resume?' · '+(pos[0]+1)+' / '+(pos[1]+1):'')+'</span>';
  card.onclick=()=>go(code,...(resume?pos.slice(0,2):[0,0]));root.querySelector('.cards').append(card)
 }
 window.scrollTo(0,0)
 if(!config.demo){
  const cover=root.querySelector('.hero img');
  cover.onerror=()=>{cover.onerror=null;cover.src=sky};

 }
}
function path(l,c,p){return l?'#'+[l,c+1,p+1].join('/') : ''}
function go(l,c,p,replace=false){
 if(busy||approvalBusy)return;
 let change=()=>{
  const url=location.pathname+location.search+path(l,c,p);
  history[replace?'replaceState':'pushState'](null,'',url);
  if(l)reader(l,c,p);else landing()
 };
 if(key&&dirty())confirmLeave(change);else change()
}
function route(){
 const [l,c,p]=location.hash.slice(1).split('/');
 if(Object.hasOwn(config.languages,l)&&/^\d+$/.test(c)&&/^\d+$/.test(p)&&config.languages[l][+c-1]?.pages[+p-1])return [l,+c-1,+p-1];
 return []
}
window.onpopstate=()=>{
 if(!config)return;
 const target=route();
 if(modal.open)modal.close();
 if(key&&(dirty()||busy)){
  history.pushState(null,'',location.pathname+location.search+path(lang,ch,pg));
  if(!busy)go(...target);
 }else if(target.length)reader(...target);else landing()
};
function offset(n){
 let c=ch,p=pg+n,L=config.languages[lang];
 if(p<0){c--;p=(L[c]?.pages.length||0)-1}
 else if(p>=chapter.pages.length){c++;p=0}
 return L[c]?.pages[p]?[c,p]:null
}
function move(n){let pos=offset(n);if(pos)go(lang,...pos)}
const pinNames={de:'Markierungen anzeigen',es:'Mostrar marcas',fr:'Afficher les repères',id:'Tampilkan penanda',it:'Mostra segni',ja:'送信済みのマークを表示',ko:'제출된 표시 보기',nb:'Vis merker',pt:'Mostrar marcas',uk:'Показати позначки',zh:'显示已提交标记'};
function ordinal(label,n){
 if(zh)return '第 '+n+(label===t[1]?' 话':' 页');
 if(lang==='ja')return label===t[1]?'第'+n+'話':n+'ページ';
 if(lang==='ko')return n+(label===t[1]?'화':'페이지');
 return label+' '+n
}
const options=(list,index,label)=>list.map((v,i)=>'<option value="'+i+'" '+(i===index?'selected':'')+'>'+ordinal(label,i+1)+'</option>').join('');
let pageSizer;
function positionComic(){
 pageSizer?.disconnect();
 const mobile=matchMedia('(max-width:760px)');
 if(!mobile.matches){window.scrollTo(0,0);return}
 const tools=root.querySelector('.tools'), bar=root.querySelector('nav');
 const progress=root.querySelector('.progress'), compare=root.querySelector('.compare');
 const paper=$('paper');
 // Use the normal-flow progress line as the anchor. The sticky toolbar can
 // already be pinned when a reader turns the page from the comment thread.
 const fit=()=>{
  const h=tools.offsetHeight+progress.offsetHeight+compare.offsetHeight+bar.offsetHeight+12;
  paper.style.setProperty('--controls',h+'px')
 };
 fit();
 if(window.ResizeObserver){
  pageSizer=new ResizeObserver(fit);
  for(const el of [tools,bar,compare])pageSizer.observe(el)
 }
 window.scrollTo({top:window.scrollY+progress.getBoundingClientRect().top-tools.offsetHeight,behavior:'instant'})
}
function reader(l,c,p){
 lang=l;ch=c;pg=p;chapter=config.languages[l][c];page=chapter.pages[p];
 key=[l,chapter.id,page.id,page.version].join(':');active=-1;zoom=1;items=[];hasMore=false;loading=true;preload=null;
 const seq=++serial;
 u=copy[zh?'zh':lang];t=[...strings[zh?'zh':lang]];t.splice(7,4,...u.slice(5,9));english=false;confirmed=false;approvalBusy=false;document.documentElement.lang=zh?'zh-Hans':lang;
 document.title='HPMOR · '+languages[l][0]+' · '+(c+1)+' / '+(p+1);
 draft=read('draft:'+key,{marks:[],text:'',token:uuid()});draft.marks=draft.marks.filter(m=>m.kind).map(m=>({...m,kind:kinds.includes(m.kind)?m.kind:'text'}));store('resume:'+l,[c,p,page.version]);
 root.className='review';
 root.innerHTML='<header>'+btn('home',logo,'brand')+'<div class="row">'+(config.demo?'<span class="tag">'+(local?t[47]:t[0])+'</span>':'')+btn('help','?')+btn('language',svg('M2 12h20M12 2a10 10 0 1 0 .01 0M12 2q-8 10 0 20 8-10 0-20')+languages[l][0])+'</div></header>'+
 '<div class="workspace"><section class="viewer"><div class="nav row"><select id="ch" aria-label="'+t[1]+'">'+options(config.languages[l],c,t[1])+'</select><select id="pg" aria-label="'+t[2]+'">'+options(chapter.pages,p,t[2])+'</select><span>/ '+chapter.pages.length+'</span><div class="row zoom">'+btn('eyes',svg('M2 12Q12-3 22 12 12 27 2 12M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'))+btn('minus','−')+btn('fit','100%')+btn('plus','+')+'</div></div>'+
 '<div class="progress"><i style="width:'+((pg+1)*100/chapter.pages.length)+'%"></i></div>'+
 '<div class="compare">'+btn('original',u[14])+btn('pageTop','⌃ '+(ch+1)+' · '+(pg+1)+'/'+chapter.pages.length)+btn('approve','✓ '+u[16])+'</div>'+
 '<div id="canvas"><div id="paper"><div id="art" lang="'+lang+'"></div><div id="pins"></div></div></div>'+
 '<nav>'+btn('prev',back+'<span>'+t[offset(-1)?.[0]===c?3:38]+'</span>')+btn('jump',svg(chatIcon)+'<span id="count"></span>')+btn('next','<span>'+t[offset(1)?.[0]===c?4:37]+'</span>'+arrow,'solid')+'</nav></section>'+
 '<aside><section class="tools"><h2>'+u[19]+'</h2><div class="palette">'+icons.map((d,i)=>btn('tool'+i,svg(d)+'<span>'+t[7+i]+'</span>','tool k'+i)).join('')+'</div><p id="hint">'+t[6]+'</p></section>'+
 '<section class="form" id="form"><div id="drafts"></div><h2>'+u[18]+'</h2><input id="nick" maxlength="40" autocomplete="nickname" placeholder="'+t[14]+'"><textarea id="message" rows="3" maxlength="1500" placeholder="'+t[15]+'"></textarea><div class="row"><small id="save"></small>'+btn('send',t[16]+arrow,'solid')+'</div></section>'+
 '<section class="thread"><h3>'+t[13]+'</h3><div id="feed"></div></section></aside></div>';
 $('help').ariaLabel=u[3];click('help',illustratedGuide);
 click('original',()=>{english=!english;select(-1);loadArt(serial,true)});
 $('pageTop').ariaLabel=ordinal(t[1],ch+1)+' · '+ordinal(t[2],pg+1);
 click('pageTop',()=>window.scrollTo({top:0,behavior:'instant'}));
 click('approve',approve);
 if(config.zhOnly){
  $('language').remove();
  $('home').ariaLabel='回到第一页';
  click('home',()=>go('zh',0,0))
 }else{click('home',()=>go());click('language',()=>go())}
 for(const [id,num] of [['prev',-1],['next',1]]){$(id).disabled=!offset(num);click(id,()=>move(num))}
 $('ch').onchange=e=>{let n=+e.target.value;e.target.value=ch;if(n!==ch)go(lang,n,0)};
 $('pg').onchange=e=>{let n=+e.target.value;e.target.value=pg;if(n!==pg)go(lang,ch,n)};
 for(const [id,n,label] of [['plus',.25,31],['minus',-.25,32],['fit',0,33]]){
  $(id).ariaLabel=t[label];click(id,()=>{zoom=n?Math.min(3,Math.max(1,zoom+n)):1;$('paper').classList.toggle('magnified',zoom>1);$('paper').style.width=zoom*100+'%';$('fit').textContent=Math.round(zoom*100)+'%'})
 }
 const togglePins=()=>{
  $('eyes').ariaLabel=$('eyes').title=u[showPins?26:27];
  $('eyes').setAttribute('aria-pressed',String(showPins));
  $('pins').hidden=!showPins||english
 };
 togglePins();click('eyes',()=>{showPins=!showPins;store('show-pins',showPins);togglePins()});
 $('nick').value=read('nickname','');$('nick').oninput=e=>store('nickname',e.target.value);
 $('message').value=draft.text;$('message').oninput=e=>{draft.text=e.target.value;save()};
 click('send',()=>submit());click('jump',()=>$('form').scrollIntoView({behavior:'smooth'}));
 icons.forEach((_,i)=>click('tool'+i,()=>select(active===i?-1:i)));
 click('art',e=>{
  if(english||active<0||busy||!$('art').dataset.ready)return;
  if(draft.marks.length>=40){toast('40 / 40 · '+t[16]);return}
  const r=$('art').getBoundingClientRect();
  const unit=x=>Math.max(0,Math.min(1,+x.toFixed(5)));
  draft.marks.push({kind:kinds[active],x:unit((e.clientX-r.left)/r.width),y:unit((e.clientY-r.top)/r.height),note:''});
  if(!showPins)$('eyes').click();
  select(-1);save();draw()
 });
 select(-1);loadArt(seq);draw();refresh(seq);getApproval(seq);positionComic();
 if(!config.zhOnly&&!shown.has(lang)){shown.add(lang);illustratedGuide()}
}
function loadArt(seq,compare=false){
 const load=++artSeq;
 const art=$('art');art.lang=english?'en':lang;
 const canvas=$('canvas');
 const y=canvas.scrollTop/Math.max(1,art.offsetHeight),x=canvas.scrollLeft;
 if(compare&&art.dataset.ready)art.style.aspectRatio=art.offsetWidth+'/'+art.offsetHeight;
 $('original').disabled=!config.demo&&!page.en;

 $('original').textContent=english?u[15]:u[14];
 $('original').setAttribute('aria-pressed',String(english));
 $('pins').hidden=english||!showPins;
 $('eyes').disabled=english;
 icons.forEach((_,i)=>$('tool'+i).disabled=english);
 $('hint').textContent=english?u[20]:t[6];
 $('approve').disabled=true;
 art.innerHTML='';art.removeAttribute('data-ready');
 if(config.demo){
  let lines=english?['Look at that light!','A star?','Look again.']:strings[lang].slice(43,46);
  art.innerHTML='<div class="sample v'+(pg%3)+'"><div class="folio">HPMOR &nbsp; / &nbsp; '+(english?'English':strings[lang][0])+' <b>0'+(ch+1)+' — 0'+(pg+1)+'</b></div>'+
  [0,1,2].map((_,i)=>'<div class="scene s'+i+'"><div style="background-image:url('+sky+')"></div><b>'+lines[(i+pg)%3]+'</b></div>').join('')+'</div>';
  art.dataset.ready='1';status();return
 }
 const img=new Image();img.alt=t[2]+' '+(pg+1);img.draggable=false;img.referrerPolicy='no-referrer';
 img.onload=()=>{
  if(seq!==serial||load!==artSeq)return;$('paper').style.setProperty('--ratio',img.naturalWidth/img.naturalHeight);art.style.aspectRatio='';art.dataset.ready='1';status();
  if(compare){canvas.scrollLeft=x;canvas.scrollTop=y*art.offsetHeight}
  const pos=offset(1);
  if(!english&&pos&&!navigator.connection?.saveData){
   preload=new Image();preload.fetchPriority='low';preload.referrerPolicy='no-referrer';
   preload.src=config.languages[lang][pos[0]].pages[pos[1]].src
  }
 };
 img.onerror=()=>{if(seq!==serial||load!==artSeq)return;art.innerHTML=btn('retry',t[39]+' · '+t[36]);click('retry',()=>loadArt(seq))};
 art.append(img);img.src=english?page.en:page.src
}
function select(i){
 active=i;icons.forEach((_,j)=>$('tool'+j).setAttribute('aria-pressed',i===j?'true':'false'));
 $('paper').classList.toggle('aim',i>=0);$('hint').textContent=i<0?t[6]:t[i+7]+' · '+t[6]
}
function dirty(){return !!(draft.marks.length||draft.text.trim())}
function status(){
 $('approve').disabled=busy||approvalBusy||english||!$('art').dataset.ready||(!confirmed&&!!draft.marks.length);
 $('approve').textContent='✓ '+u[confirmed?17:16];
 $('approve').setAttribute('aria-pressed',String(confirmed));

 $('send').disabled=busy||approvalBusy||!dirty();$('save').textContent=busy?'…':dirty()?t[40]+' · '+draft.marks.length:'';
}
function save(){
 draft.token=uuid();
 if(!store('draft:'+key,dirty()?draft:null))toast('⚠ '+t[40]);
 status()
}
function dialog(html){
 modal.innerHTML=html;
 modal.classList.toggle('instructions',!!modal.querySelector('.guide'));if(!modal.open)modal.showModal()
}
function removePin(i){if(busy)return;draft.marks.splice(i,1);save();draw()}
async function getApproval(seq){
 try{
  const value=local?read('ok:'+key,false):(await api('approval?page='+encodeURIComponent(key))).ok;
  if(serial===seq&&!approvalBusy){confirmed=value;status()}
 }catch{if(seq===serial)toast(t[39])}
}
async function approve(){
 if(approvalBusy||busy||english)return;
 const seq=serial,wanted=!confirmed;
 approvalBusy=true;status();
 try{
  if(local){if(!store('ok:'+key,wanted))throw Error()}
  else await api('approval',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({page:key,ok:wanted})});
  if(seq===serial){confirmed=wanted;toast(wanted?u[16]:t[17])}
 }catch{if(seq===serial)toast(t[39]+' · '+t[36])}
 finally{if(seq===serial){approvalBusy=false;status()}}
}
function confirmLeave(next){
 dialog('<h2>'+t[18]+'</h2><p>'+t[5]+' × '+draft.marks.length+' · '+t[13]+' × '+Number(!!draft.text.trim())+'</p>'+
 btn('sendGo',t[19],'solid')+btn('keep',t[20])+btn('discard',t[21],'danger')+btn('stay',t[22],'quiet'));
 click('stay',()=>modal.close());click('keep',()=>{if(!store('draft:'+key,draft)){$('keep').textContent='⚠ '+t[40];return}modal.close();next();toast(t[30])});
 click('discard',()=>{store('draft:'+key,null);modal.close();next()});click('sendGo',()=>{modal.close();submit(next)})
}
function draw(){
 status();$('pins').replaceChildren();$('drafts').replaceChildren();$('feed').replaceChildren();
 $('count').textContent=items.length+(hasMore?'+':'');
 const badge=$('jump').querySelector('.badge');if(badge)badge.remove();
 if(draft.marks.length)$('jump').insertAdjacentHTML('beforeend','<span class="badge">'+draft.marks.length+'</span>');
 function pin(m,action,submitted){
  let i=kinds.indexOf(m.kind),el=document.createElement('button');
  el.className='pin k'+i+(submitted?' old':'');el.style.left=m.x*100+'%';el.style.top=m.y*100+'%';
  el.ariaLabel=t[7+i];el.innerHTML=svg(icons[i]);el.onclick=e=>{e.stopPropagation();if(!busy)action()};$('pins').append(el)
 }
 if(draft.marks.length)$('drafts').innerHTML='<strong>'+u[19]+' · '+t[40]+'</strong>';
 draft.marks.forEach((m,j)=>{
  const i=kinds.indexOf(m.kind);
  pin(m,()=>removePin(j),false);
  const row=document.createElement('div');row.className='line k'+i;
  row.innerHTML=svg(icons[i])+'<button>'+esc(m.note||t[7+i])+'</button><button aria-label="'+t[17]+'">×</button>';
  row.children[1].onclick=()=>{removePin(j)};
  row.lastChild.onclick=()=>{removePin(j)};
  $('drafts').append(row)
 });
 if(!items.length)$('feed').innerHTML='<p>'+(loading?'…':t[42])+'</p>';
 for(const item of items){
  const row=document.createElement('article');
  row.innerHTML='<strong>'+esc(item.name||t[25])+'</strong> <time>'+new Date(item.created*1000).toLocaleString(lang)+'</time><p>'+esc(item.text)+'</p>';
  $('feed').append(row)
 }
 if(hasMore&&!local){
  $('feed').insertAdjacentHTML('beforeend',btn('older',more[zh?'zh':lang]));
  click('older',()=>refresh(serial,items.at(-1).id))
 }
 $('feed').insertAdjacentHTML('beforeend',btn('again',t[35]+' ↻','quiet'));
 if($('again'))click('again',()=>refresh(serial))
}
async function refresh(seq,before=0){
 const tag=++requestNo;
 loading=true;
 try{
  let data=local?read('feedback:'+key,[]).filter(x=>x.text):await api('feedback?page='+encodeURIComponent(key)+(before?'&before='+before:''));
  if(seq!==serial||tag!==requestNo)return;
  hasMore=!local&&data.length===30;items=before?items.concat(data):data;loading=false;draw()
 }catch{
  if(seq!==serial||tag!==requestNo)return;
  loading=false;$('feed').innerHTML=btn('again',t[39]+' · '+t[36]);click('again',()=>refresh(serial))
 }
}
let requestNo=0,hasMore=false;
const more={de:'Ältere anzeigen',es:'Ver anteriores',fr:'Voir les précédents',id:'Lihat sebelumnya',it:'Mostra precedenti',ja:'以前のコメント',ko:'이전 댓글 보기',nb:'Vis eldre',pt:'Ver anteriores',uk:'Показати попередні',zh:'更早的留言'};
async function api(path,options={}){
 const res=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(14000),...options,headers:{...options.headers,...(path.startsWith('approval')||options.method?{'X-Reader':visitor}:{})}});
 if(!res.ok)throw Error(res.status);
 return res.json()
}
async function submit(next){
 if(busy||approvalBusy||!dirty())return;
 busy=true;status();$('message').disabled=true;$('nick').disabled=true;
 const data={...draft,name:$('nick').value.trim(),text:draft.text.trim(),page:key};
 let ok=false;
 try{
  if(local){
   const id='feedback:'+key,all=read(id,[]);
   if(!all.some(r=>r.token===draft.token)&&!store(id,[{...data,created:Date.now()/1000},...all]))throw Error()
  }else await api('feedback',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(draft.marks.length){confirmed=false;store('ok:'+key,false)}store('draft:'+key,null);draft={token:uuid(),text:'',marks:[]};$('message').value='';ok=true
 }catch{toast(t[24])}
 busy=false;$('message').disabled=false;$('nick').disabled=false;status();
 if(ok){if(next)next();else{draw();refresh(serial)}toast(t[23])}
}
document.addEventListener('keydown',e=>{
 if(!key||modal.open||busy||e.target.matches('input,textarea,select'))return;
 if(e.key==='ArrowRight')move(1);if(e.key==='ArrowLeft')move(-1);if(e.key==='Escape')select(-1)
});
window.addEventListener('beforeunload',e=>{if(key&&dirty()){e.preventDefault();e.returnValue=''}});
async function boot(){
 try{
  config=local?{demo:true,languages:Object.fromEntries(Object.keys(languages).map(l=>[l,Array.from({length:5},(_,i)=>({id:String(i+1),pages:[1,2,3].map(p=>({id:String(p),version:'sample'}))}))]))}:await api('manifest');
  if(config.zhOnly){zh=true;languages.zh=['中文','Chinese'];document.documentElement.lang='zh-Hans'}
  const pos=route();if(pos.length)reader(...pos);else landing()
 }catch(e){console.error(e);root.innerHTML=btn('retry','↻ 重试 / Retry');click('retry',boot)}
}
boot();
