(() => {
  const {page, kind, actor} = document.currentScript.dataset;
  const base = '/review/proofreading/';
  const blockTags = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,td,th,dd,dt';
  const ignore = 'header,nav,footer,pre,script,style,svg,math,.export-notice,.trial-note,.translation-meta';
  const controls = 'a,button,input,textarea,select,label,audio,video,summary,[contenteditable=true]';
  const frame = kind === 'archive' ? document.getElementById('rw-body') : null;
  const dialog = document.createElement('dialog');
  dialog.className = 'proof-dialog';
  dialog.setAttribute('aria-labelledby', 'proof-title');
  dialog.innerHTML = '<div class="proof-head"><h2 id="proof-title">段落校对</h2><button type="button" data-close aria-label="关闭">关闭</button></div><div data-body></div><p role="status" aria-live="polite" data-status></p>';
  document.body.append(dialog);
  const body = dialog.querySelector('[data-body]');
  const status = dialog.querySelector('[data-status]');
  const labels = {better:'修改版更好', original:'原版更好', equal:'同样好'};
  let blocks = [], opener, serial = 0, active, model, selected = 0;
  const clean = text => text.replace(/[\s\u0085\u001c-\u001f\ufeff]+/gu, ' ').trim();
  const plain = block => clean(block.textContent);
  const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    b => b.toString(16).padStart(2, '0')).join('');
  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function button(text, run) {
    const el = node('button', text);
    el.type = 'button';
    el.addEventListener('click', run);
    return el;
  }
  function open(title, target) {
    ++serial;
    dialog.querySelector('h2').textContent = title;
    status.textContent = '';
    body.replaceChildren();
    if (target) opener = target;
    if (!dialog.open) dialog.showModal();
  }
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    ++serial;
    if (opener?.isConnected) opener.focus({preventScroll:true});
  });
  function login() {
    const link = node('a','用昵称登录后提交或评判');
    link.href = '/review/identify/';
    return link;
  }
  async function request(path, payload) {
    const res = await fetch(base + path, payload ? {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...payload, actor})} : {cache:'no-store'});
    if (!res.ok) {
      const text = await res.text();
      throw Error(text && !text.includes('<') && text.length < 180 ? text : '请求失败，请刷新页面或重新登录。');
    }
    return res.status === 204 ? null : res.json();
  }
  function error(err) { status.textContent = err.message || '连接失败，请重试。'; }
  function showMenu(block) {
    open('段落操作', block);
    const item = button('校对这段', () => pick(block));
    body.append(item);
    item.focus();
  }
  async function pick(block) {
    open('段落校对', block);
    const seq = serial;
    status.textContent = '正在读取原句…';
    try {
      const text = plain(block), hash = await digest(text);
      const index = blocks.indexOf(block);
      if (index < 0) throw Error('段落尚未载入，请重新打开。');
      const occurrence = 1 + blocks.slice(0,index).filter(other => plain(other) === text).length;
      if (seq === serial) await loadParagraph(hash + '-' + occurrence, 0);
    } catch (err) { if (seq === serial) error(err); }
  }
  async function loadParagraph(anchor, index, expectedRevision) {
    const seq = serial;
    const next = await request('paragraph?' + new URLSearchParams({page, anchor}));
    if (seq !== serial) return;
    if (expectedRevision && next.revision !== expectedRevision) throw Error('这条改稿属于旧版正文，请从当前段落重新校对。');
    active = anchor; model = next; selected = index;
    if (!model.sentences[selected]) throw Error('找不到这条改稿对应的原句。');
    status.textContent = '';
    render();
  }
  // The server returns the committed paragraph and current vote totals in the write response.
  async function submit(action, payload, message) {
    const seq = serial;
    const enabled = [...body.querySelectorAll('textarea,select,button')].filter(el => !el.disabled);
    enabled.forEach(el => el.disabled = true);
    status.textContent = '正在保存…';
    try {
      const next = await request(action, payload);
      if (seq !== serial) return;
      model = next;
      render();
      status.textContent = message;
    } catch (err) { if (seq === serial) { enabled.forEach(el => el.disabled = false); error(err); } }
  }
  function render() {
    body.replaceChildren();
    const select = node('select'); select.id = 'proof-sentence';
    const label = node('label', '选择要校对的原句'); label.htmlFor = select.id;
    model.sentences.forEach((line, i) => {
      const proposals = model.edits.filter(e => e.sentence === i).length;
      const opt = node('option', (i + 1) + '. ' + (proposals ? '〔' + proposals + ' 条改稿〕' : '') + line);
      opt.value = String(i); select.append(opt);
    });
    select.value = String(selected);
    select.onchange = () => { selected = Number(select.value); status.textContent = ''; render(); body.querySelector('select').focus(); };
    body.append(label, select, node('h3','原句'), node('p',model.sentences[selected],'proof-text proof-original'));
    const edits = model.edits.filter(e => e.sentence === selected);
    if (edits.length) body.append(node('h3','现有改稿'));
    for (const edit of edits) {
      const card = node('section',undefined,'proof-variant');
      card.append(node('p',edit.revised,'proof-text'));
      const row = node('div',undefined,'proof-votes');
      for (const [choice, text] of Object.entries(labels)) {
        const vote = button(text + ' ' + edit[choice], () => submit('vote',{id:edit.id,choice},'已保存你的评判。'));
        vote.setAttribute('aria-pressed',String(choice === edit.choice));
        vote.disabled = !actor || !!edit.mine;
        row.append(vote);
      }
      card.append(row);
      if (edit.mine) card.append(node('small','你的改稿，等待其他人评判。'));
      body.append(card);
    }
    if (!actor) { body.append(login()); return; }
    const title = node('label', edits.length ? '提出另一种改法' : '你的修改');
    const input = node('textarea'); input.id = 'proof-new'; input.rows = 3; input.maxLength = 4000;
    title.htmlFor = input.id;
    input.value = model.sentences[selected];
    const save = button('提交改稿', () => submit('propose',{page, anchor:active, revision:model.revision, sentence:selected,
      original:model.sentences[selected], revised:input.value},'改稿已保存，其他人可以评判。'));
    save.disabled = true;
    input.oninput = () => { save.disabled = !clean(input.value) || clean(input.value) === model.sentences[selected] || input.value.length > 4000; };
    body.append(title,input,save);
  }
  function attachPress(doc, nodes) {
    const allowed = new Set(nodes);
    let pending, consumed = false;
    function cancel() {
      if (pending) { clearTimeout(pending.timer); pending.block.classList.remove('proof-tracking'); pending = null; }
    }
    const find = target => {
      if (!target?.closest || target.closest(controls)) return null;
      for (let el=target; el; el=el.parentElement) if (allowed.has(el)) return el;
      return null;
    };
    function trigger(block) { cancel(); consumed = true; showMenu(block); }
    doc.addEventListener('pointerdown', e => {
      cancel(); consumed = false;
      const block = find(e.target);
      if (!block || !e.isPrimary || e.button !== 0 || dialog.open) return;
      pending = {block, id:e.pointerId, x:e.clientX, y:e.clientY, timer:setTimeout(() => trigger(block), 500)};
      if (e.pointerType !== 'mouse') block.classList.add('proof-tracking');
    },{passive:true});
    doc.addEventListener('pointermove', e => {
      if (pending?.id === e.pointerId && Math.hypot(e.clientX-pending.x,e.clientY-pending.y)>9) cancel();
    },{passive:true});
    for (const name of ['pointerup','pointercancel']) doc.addEventListener(name,cancel,{passive:true});
    doc.addEventListener('scroll',cancel,{capture:true,passive:true});
    window.addEventListener('scroll',cancel,{passive:true});
    doc.defaultView.addEventListener('blur',cancel);
    doc.addEventListener('contextmenu', e => {
      const block = find(e.target);
      if (block) { e.preventDefault(); if (!dialog.open) trigger(block); }
    });
    doc.addEventListener('click', e => {
      if (consumed && e.detail && find(e.target)) { consumed=false; e.preventDefault(); e.stopImmediatePropagation(); }
    },true);
    doc.addEventListener('keydown', e => {
      const block = find(e.target);
      if (block && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10') || e.key === 'Enter')) {
        e.preventDefault(); showMenu(block);
      }
    });
    nodes.forEach(b => { if (!b.hasAttribute('tabindex')) b.tabIndex = 0; });
    const style = doc.createElement('style');
    style.textContent = '.proof-tracking{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}';
    doc.head.append(style);
  }
  async function follow() {
    const match = /^#proof-([a-f0-9]{64}-[1-9]\d*)-(\d+)-([a-f0-9]{64})$/.exec(location.hash);
    if (!match || !blocks.length) return;
    open('段落校对');
    status.textContent = '正在定位原句…';
    const seq = serial;
    try {
      const [hash, nth] = match[1].split('-');
      const hashes = await Promise.all(blocks.map(b => digest(plain(b))));
      if (seq !== serial) return;
      const block = blocks.filter((_,i) => hashes[i] === hash)[Number(nth)-1];
      if (!block) throw Error('当前正文已找不到这条改稿的原段。');
      opener = block;
      const part = block.closest('details[data-transcript-part]');
      if (part) part.open = true;
      block.scrollIntoView({block:'center'});
      await loadParagraph(match[1], Number(match[2]), match[3]);
    } catch (err) { if (seq === serial) error(err); }
  }
  let previous;
  function bind() {
    const doc = frame ? frame.contentDocument : document;
    if (!doc?.body || doc.URL === 'about:blank' || doc === previous) return;
    if (doc.readyState === 'loading') { doc.addEventListener('DOMContentLoaded',bind,{once:true}); return; }
    previous = doc;
    if (kind === 'native') {
      blocks = [...doc.querySelectorAll('.blocks > .blk > .zh')].filter(b=>plain(b));
      const menu = doc.getElementById('blk-menu');
      if (!menu) return;
      const action = node('button','校对这段'); action.type='button'; action.dataset.act='proof'; action.setAttribute('role','menuitem');
      menu.append(action);
      doc.addEventListener('reader:proofread', e => { const block = e.target.querySelector(':scope > .zh'); if (block && plain(block)) pick(block); });
    } else {
      if (kind === 'archive') {
        const root = doc.querySelector('article.body') || doc.querySelector('main') || doc.body;
        blocks = [...root.querySelectorAll(blockTags+',div')].filter(b => !b.closest(ignore) && !b.querySelector(blockTags) &&
          (b.localName !== 'div' || !b.querySelector('div') && !b.parentElement?.closest(blockTags)) && plain(b));
      } else blocks = [...doc.querySelectorAll('p.cue[data-ms] .cue-text')].filter(b=>plain(b));
      attachPress(doc,blocks);
    }
    if (blocks.length) {
      const hint = node('p', '长按或右键点段落可校对。','proof-hint');
      const link = node('a','校对广场'); link.href=base; hint.append(' ',link);
      const near = frame || document.querySelector(kind==='native' ? '[data-transcript-part], .blocks' : 'details[data-transcript-part], .cue');
      near?.before(hint);
    }
    void follow();
  }
  frame?.addEventListener('load',bind);
  bind();
  window.addEventListener('hashchange',follow);
})();
