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
  // Optional reasons for a flag; the server sends the same list with each paragraph.
  let reasons = {meaning:'意思不对', fluency:'读不通', term:'术语', typo:'错别字', other:'其他'};
  const WHOLE = -1;
  let blocks = [], opener, serial = 0, active, model, selected = 0;
  const WS = /[\s\u0085\u001c-\u001f﻿]+/gu;
  const clean = text => text.replace(WS, ' ').trim();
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
  function login(text = '用昵称登录后提交或评判') {
    const link = node('a', text);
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

  // ---- flags: one click says "something is wrong here", without writing a fix --------------
  // Anchors are the same as for edits: the paragraph's SHA-256 and which repeat of it this is.
  let revision = null, anchorMap = null;
  const mine = new Set(); // "anchor|sentence" for this reader's own flags on the current text
  function anchors() {
    anchorMap ||= Promise.all(blocks.map(b => digest(plain(b)))).then(hashes => {
      const seen = new Map(), map = new Map();
      blocks.forEach((b, i) => { const n = (seen.get(hashes[i]) || 0) + 1; seen.set(hashes[i], n); map.set(b, hashes[i] + '-' + n); });
      return map;
    });
    return anchorMap;
  }
  const markTarget = block => kind === 'native' ? block.parentElement : block;
  async function paint() {
    if (!mine.size && !anchorMap) return;
    const map = await anchors();
    const marked = new Set([...mine].map(key => key.split('|')[0]));
    for (const [block, anchor] of map) {
      markTarget(block).classList.toggle('proof-mine', marked.has(anchor));
    }
  }
  function remember(anchor, paragraph) {
    for (const key of [...mine]) if (key.startsWith(anchor + '|')) mine.delete(key);
    for (const f of paragraph.flags || []) if (f.mine) mine.add(anchor + '|' + f.sentence);
    if (paragraph.reasons) reasons = paragraph.reasons;
    revision = paragraph.revision;
    void paint();
  }
  let loadingMine;
  async function refreshMine() {
    if (!blocks.length) return;
    try {
      const result = await request('flags?' + new URLSearchParams({page}));
      revision = result.revision;
      mine.clear();
      for (const f of result.flags) mine.add(f.anchor + '|' + f.sentence);
      await paint();
    } catch { /* marks are a convenience; flagging still works */ }
  }
  function loadMine() {
    return loadingMine ??= refreshMine().finally(() => { loadingMine = null; });
  }
  async function flag(block, picks, on = true, reason) {
    const anchor = (await anchors()).get(block);
    if (!anchor) throw Error('段落尚未载入，请刷新页面。');
    if (!revision) await loadMine();
    const result = await request('flag', {page, anchor, revision, sentences: picks, on, ...(reason ? {reason} : {})});
    remember(anchor, result);
    return result;
  }
  const where = picks => picks[0] === WHOLE ? '这段' : '第 ' + picks.map(i => i + 1).join('、') + ' 句';

  // A small status bar at the bottom: what was flagged, an optional reason, and undo.
  const toast = node('div', undefined, 'proof-toast');
  toast.setAttribute('role', 'status');
  toast.hidden = true;
  document.body.append(toast);
  let toastTimer;
  function notify(message, extras = [], ms = 5000) {
    toast.replaceChildren(node('span', message), ...extras);
    toast.hidden = false;
    clearTimeout(toastTimer);
    const later = () => { toastTimer = setTimeout(() => toast.matches(':hover, :focus-within') ? later() : (toast.hidden = true), ms); };
    later();
  }
  function confirmFlag(block, picks) {
    const label = '已标记' + where(picks) + '有问题';
    const undo = button('撤销', async () => {
      try { await flag(block, picks, false); notify('已撤销标记。'); } catch (err) { notify(err.message); }
    });
    undo.className = 'proof-undo';
    const why = node('span', undefined, 'proof-reasons');
    why.append(node('small', '原因（可选）'));
    for (const [key, name] of Object.entries(reasons)) {
      why.append(button(name, async () => {
        try { await flag(block, picks, true, key); notify(label + '：' + name + '。谢谢！', [undo]); } catch (err) { notify(err.message); }
      }));
    }
    notify(label + '，谢谢！不用自己改，校对的人会看到。', [why, undo], 8000);
  }
  // The sentences a selection touches, found in the paragraph as the server splits it.
  async function flagSelection(block, range) {
    if (!actor) { notify('用昵称登录后可以标记问题。', [login('去登录')]); return; }
    let picks = [WHOLE];
    try {
      if (range && block.contains(range.startContainer) && block.contains(range.endContainer)) {
        const before = block.ownerDocument.createRange();
        before.selectNodeContents(block);
        before.setEnd(range.startContainer, range.startOffset);
        const head = before.toString().replace(WS, ' ').replace(/^ /, '');
        const chosen = range.toString().replace(WS, ' ');
        const start = head.length + (chosen.startsWith(' ') && head && !head.endsWith(' ') ? 1 : 0);
        const end = start + chosen.trim().length;
        const anchor = (await anchors()).get(block);
        const paragraph = await request('paragraph?' + new URLSearchParams({page, anchor}));
        const text = plain(block);
        const hit = [];
        let cursor = 0;
        paragraph.sentences.forEach((line, i) => {
          const at = text.indexOf(line, cursor);
          if (at < 0) return;
          cursor = at + line.length;
          if (at < end && start < cursor) hit.push(i);
        });
        if (hit.length) picks = hit;
      }
      await flag(block, picks);
      confirmFlag(block, picks);
    } catch (err) { notify(err.message || '标记失败，请重试。'); }
  }

  async function pick(block) {
    open('段落校对', block);
    const seq = serial;
    status.textContent = '正在读取原句…';
    try {
      const anchor = (await anchors()).get(block);
      if (!anchor) throw Error('段落尚未载入，请重新打开。');
      if (seq === serial) await loadParagraph(anchor, 0);
    } catch (err) { if (seq === serial) error(err); }
  }
  async function loadParagraph(anchor, index, expectedRevision) {
    const seq = serial;
    const next = await request('paragraph?' + new URLSearchParams({page, anchor}));
    if (seq !== serial) return;
    if (expectedRevision && next.revision !== expectedRevision) throw Error('这条改稿属于旧版正文，请从当前段落重新校对。');
    active = anchor; model = next; selected = index;
    if (next.reasons) reasons = next.reasons;
    if (!model.sentences[selected]) throw Error('找不到这条改稿对应的原句。');
    status.textContent = '';
    render();
  }
  // The server returns the committed paragraph, vote totals and flags in the write response.
  async function submit(action, payload, message) {
    const seq = serial;
    const enabled = [...body.querySelectorAll('textarea,select,button')].filter(el => !el.disabled);
    enabled.forEach(el => el.disabled = true);
    status.textContent = '正在保存…';
    try {
      const next = await request(action, payload);
      if (seq !== serial) return;
      model = next;
      remember(active, next);
      render();
      status.textContent = message;
    } catch (err) { if (seq === serial) { enabled.forEach(el => el.disabled = false); error(err); } }
  }
  const tally = f => Object.entries(f.reasons || {}).map(([key, n]) => (reasons[key] || key) + ' ' + n).join('、');
  function flagRow(f, picks, what) {
    const row = node('div', undefined, 'proof-flag-row');
    const toggle = button(f?.mine ? '已标记' + what + '（点此取消）' : '标记' + what + '有问题', () =>
      submit('flag', {page, anchor:active, revision:model.revision, sentences:picks, on:!f?.mine},
        f?.mine ? '已取消标记。' : '已标记，谢谢！不用自己改。'));
    toggle.setAttribute('aria-pressed', String(!!f?.mine));
    toggle.disabled = !actor;
    row.append(toggle);
    if (f?.count) row.append(node('small', f.count + ' 人标记' + what + '有问题' + (tally(f) ? '（' + tally(f) + '）' : '')));
    if (f?.mine) {
      const why = node('div', undefined, 'proof-reasons');
      why.append(node('small', '原因（可选）'));
      for (const [key, name] of Object.entries(reasons)) {
        const chip = button(name, () => submit('flag', {page, anchor:active, revision:model.revision, sentences:picks, on:true, reason:key}, '已记下原因。'));
        chip.setAttribute('aria-pressed', String(f.reason === key));
        why.append(chip);
      }
      row.append(why);
    }
    return row;
  }
  function render() {
    body.replaceChildren();
    const flags = model.flags || [];
    const whole = flags.find(f => f.sentence === WHOLE);
    if (whole?.count || actor) body.append(flagRow(whole, [WHOLE], '这段'));
    const select = node('select'); select.id = 'proof-sentence';
    const label = node('label', '选择要校对的原句'); label.htmlFor = select.id;
    model.sentences.forEach((line, i) => {
      const proposals = model.edits.filter(e => e.sentence === i).length;
      const marks = flags.find(f => f.sentence === i)?.count || 0;
      const notes = [proposals && proposals + ' 条改稿', marks && marks + ' 人标记'].filter(Boolean).join('，');
      const opt = node('option', (i + 1) + '. ' + (notes ? '〔' + notes + '〕' : '') + line);
      opt.value = String(i); select.append(opt);
    });
    select.value = String(selected);
    select.onchange = () => { selected = Number(select.value); status.textContent = ''; render(); body.querySelector('select').focus(); };
    body.append(label, select, node('h3','原句'), node('p',model.sentences[selected],'proof-text proof-original'));
    body.append(flagRow(flags.find(f => f.sentence === selected), [selected], '这句'));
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
    const title = node('label', edits.length ? '提出另一种改法' : '你的修改（可选）');
    const input = node('textarea'); input.id = 'proof-new'; input.rows = 3; input.maxLength = 4000;
    title.htmlFor = input.id;
    input.value = model.sentences[selected];
    const save = button('提交改稿', () => submit('propose',{page, anchor:active, revision:model.revision, sentence:selected,
      original:model.sentences[selected], revised:input.value},'改稿已保存，其他人可以评判。'));
    save.disabled = true;
    input.oninput = () => { save.disabled = !clean(input.value) || clean(input.value) === model.sentences[selected] || input.value.length > 4000; };
    body.append(title,input,save);
  }

  // Selecting words in a transcript or an archived translation shows one button: 标记问题.
  // (Built readers have their own selection bar; the button is added to it in bind().)
  const selButton = button('标记问题', () => {
    const picked = selPicked;
    hideSel();
    picked?.doc.getSelection()?.removeAllRanges();
    if (picked) void flagSelection(picked.block, picked.range);
  });
  selButton.className = 'proof-sel';
  selButton.hidden = true;
  selButton.addEventListener('pointerdown', e => e.preventDefault());
  document.body.append(selButton);
  let selPicked = null;
  function hideSel() { selButton.hidden = true; selPicked = null; }
  function attachSelect(doc, find) {
    const show = () => {
      const s = doc.getSelection();
      if (!s || s.isCollapsed || !s.rangeCount || dialog.open) return hideSel();
      const range = s.getRangeAt(0);
      const block = find(range.startContainer);
      if (!block || block !== find(range.endContainer) || clean(s.toString()).length < 2) return hideSel();
      selPicked = {doc, block, range: range.cloneRange()};
      const r = range.getBoundingClientRect();
      const off = frame ? frame.getBoundingClientRect() : {left: 0, top: 0};
      selButton.hidden = false;
      const w = selButton.offsetWidth, h = selButton.offsetHeight, vw = document.documentElement.clientWidth;
      const above = off.top + r.top - h - 10;
      selButton.style.left = Math.round(Math.max(8, Math.min(off.left + r.left + r.width / 2 - w / 2, vw - w - 8))) + 'px';
      selButton.style.top = Math.round(above > 8 ? above : Math.min(off.top + r.bottom + 12, innerHeight - h - 8)) + 'px';
    };
    doc.addEventListener('pointerup', () => setTimeout(show, 10));
    doc.addEventListener('keyup', e => e.shiftKey && show());
    doc.addEventListener('selectionchange', () => { if (!selButton.hidden && doc.getSelection()?.isCollapsed) hideSel(); });
    doc.addEventListener('scroll', hideSel, {capture:true, passive:true});
    window.addEventListener('scroll', hideSel, {passive:true});
  }

  function attachPress(doc, nodes) {
    const allowed = new Set(nodes);
    let pending, consumed = false;
    function cancel() {
      if (pending) { clearTimeout(pending.timer); pending.block.classList.remove('proof-tracking'); pending = null; }
    }
    const owner = target => {
      for (let el=target; el; el=el.parentElement) if (allowed.has(el)) return el;
      return null;
    };
    // A press on a link or control inside a paragraph is left to it; a selection may cross them.
    const find = target => !target?.closest || target.closest(controls) ? null : owner(target);
    function trigger(block) { cancel(); consumed = true; hideSel(); pick(block); }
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
        e.preventDefault(); pick(block);
      }
    });
    nodes.forEach(b => { if (!b.hasAttribute('tabindex')) b.tabIndex = 0; });
    const style = doc.createElement('style');
    style.textContent = '.proof-tracking{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}';
    doc.head.append(style);
    attachSelect(doc, target => owner(target?.nodeType === 1 ? target : target?.parentElement));
  }
  async function follow() {
    const match = /^#proof-([a-f0-9]{64}-[1-9]\d*)-(\d+)-([a-f0-9]{64})$/.exec(location.hash);
    if (!match || !blocks.length) return;
    open('段落校对');
    status.textContent = '正在定位原句…';
    const seq = serial;
    try {
      const map = await anchors();
      if (seq !== serial) return;
      const block = [...map].find(([, anchor]) => anchor === match[1])?.[0];
      if (!block) throw Error('当前正文已找不到这条改稿的原段。');
      opener = block;
      const part = block.closest('details[data-transcript-part]');
      if (part) part.open = true;
      block.scrollIntoView({block:'center'});
      await loadParagraph(match[1], Number(match[2]), match[3]);
    } catch (err) { if (seq === serial) error(err); }
  }
  // Keep feedback outside the text nodes: text plus occurrence is the review anchor.
  const hand = button('', () => togglePicking(false));
  hand.className = 'proof-hand';
  hand.setAttribute('aria-label', '标记段落翻译问题');
  hand.title = '标记段落翻译问题';
  hand.setAttribute('aria-pressed', 'false');
  hand.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 13V6a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6.5a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7.2c0 3.6-2.2 6-5.8 6h-1.3c-2.2 0-3.7-.9-5-2.7l-4-5.7a1.6 1.6 0 0 1 2.4-2.1l2.7 2.8"/></svg>';
  const supportsComments = kind === 'native' && page.startsWith('/fiction/planecrash/');
  let commenting = false;
  const commentButton = button('', () => togglePicking(true));
  commentButton.className = 'proof-hand proof-comment';
  commentButton.title = '段落评论';
  commentButton.setAttribute('aria-label', '段落评论');
  commentButton.setAttribute('aria-pressed', 'false');
  commentButton.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M21 12a9 8 0 0 1-9 8 10 10 0 0 1-4-.8L3 21l1.5-4.5A8 8 0 0 1 3 12a9 8 0 0 1 18 0Z"/><path d="M7 12h2m2 0h2m2 0h2"/></svg>';
  function showCount(block, count) {
    if (!count) return;
    const parent = markTarget(block);
    let badge = parent.querySelector('.comment-count');
    if (!badge) {
      badge = button('', () => openComments(block));
      badge.className = 'comment-count';
      parent.append(badge);
    }
    badge.textContent = count + ' 条评论';
  }
  async function loadCounts() {
    try {
      const {counts} = await request('comments?' + new URLSearchParams({page}));
      if (!Object.keys(counts).length) return;
      for (const [block, anchor] of await anchors()) showCount(block, counts[anchor]);
    } catch { /* The individual discussion can still be opened. */ }
  }
  async function openComments(block) {
    open('段落评论', commentButton);
    const seq = serial;
    status.textContent = '正在读取评论…';
    try {
      const anchor = (await anchors()).get(block);
      const thread = await request('comments?' + new URLSearchParams({page, anchor}));
      if (seq !== serial) return;
      status.textContent = '';
      const list = node('div');
      function display(items) {
        list.replaceChildren();
        if (!items.length) list.append(node('p','还没有评论。','proof-note'));
        for (const item of items) {
          const entry = node('article', undefined, 'comment-entry');
          entry.append(node('strong', item.name), node('small', new Date(item.time * 1000).toLocaleString('zh-CN')),
            node('p', item.body, 'proof-text'));
          list.append(entry);
        }
      }
      body.append(node('blockquote', plain(block), 'comment-quote'));
      if (actor) {
        const input = node('textarea');
        input.rows = 3;
        input.maxLength = 1000;
        input.placeholder = '写下你对这段的看法';
        input.setAttribute('aria-label', '评论内容');
        let token = crypto.randomUUID();
        const send = button('发表评论', async () => {
          if (!input.value.trim() || send.disabled) return;
          input.disabled = send.disabled = true;
          status.textContent = '正在发表…';
          try {
            const updated = await request('comments', {page, anchor, revision:thread.revision, token, body:input.value});
            showCount(block, updated.comments.length);
            if (seq !== serial) return;
            display(updated.comments);
            input.value = '';
            token = crypto.randomUUID();
            status.textContent = '已发表';
          } catch (err) { if (seq === serial) error(err); }
          finally { input.disabled = false; send.disabled = !input.value.trim(); }
        });
        send.disabled = true;
        input.oninput = () => { send.disabled = !input.value.trim(); };
        body.append(input, send);
      } else body.append(login('用昵称登录后发表评论'));
      body.append(list);
      display(thread.comments);
    } catch (err) { if (seq === serial) error(err); }
  }
  let picking = false, saving = false, candidates = new Map(), observer, teardown;
  const bubble = node('div', undefined, 'proof-bubble');
  bubble.setAttribute('role','status');
  bubble.hidden = true;
  document.body.append(bubble);
  let timer;
  function dismissBubble() { clearTimeout(timer); bubble.hidden = true; }
  function beside(block, message, extras = []) {
    dismissBubble();
    bubble.replaceChildren(node('span', message), ...extras);
    bubble.hidden = false;
    const rect = markTarget(block).getBoundingClientRect();
    const offset = frame?.getBoundingClientRect();
    const gap = 6, bottom = rect.bottom + (offset?.top || 0);
    const top = (bottom + bubble.offsetHeight + gap < innerHeight) ? bottom + gap : rect.top + (offset?.top || 0) - bubble.offsetHeight - gap;
    bubble.style.top = Math.max(gap, Math.min(top, innerHeight - bubble.offsetHeight - gap)) + 'px';
    bubble.style.left = Math.max(gap, Math.min(rect.left + (offset?.left || 0), innerWidth - bubble.offsetWidth - gap)) + 'px';
    timer = setTimeout(dismissBubble, 6500);
  }
  function setPicking(on) {
    picking = on;
    hand.setAttribute('aria-pressed', String(on && !commenting));
    commentButton.setAttribute('aria-pressed', String(on && commenting));
    hand.title = on && !commenting ? '取消选择段落' : '标记段落翻译问题';
    observer?.disconnect();
    for (const target of candidates.keys()) {
      if (on) observer.observe(target);
      else clearChoice(target);
    }
  }
  function clearChoice(target) {
    target.classList.remove('proof-choice');
    if (target.hasAttribute('data-proof-tab')) {
      target.removeAttribute('tabindex');
      target.removeAttribute('data-proof-tab');
    }
  }
  function togglePicking(forComment) {
    if (saving) return;
    dismissBubble();
    const enable = !picking || commenting !== forComment;
    commenting = forComment;
    setPicking(enable);
    if (picking) notify(commenting ? '点选高亮段落，查看或发表评论。' : '点选高亮段落，标记翻译疑似有误。', [], 2500);
    else toast.hidden = true;
  }
  async function chooseBlock(block) {
    if (saving) return;
    setPicking(false);
    if (commenting) { toast.hidden = true; return openComments(block); }
    saving = true;
    toast.hidden = true;
    if (!actor) {
      beside(block, '用昵称登录后可以保存标记。', [login('昵称登录')]);
      saving = false;
      return;
    }
    try {
      if (!revision) await loadMine();
      const anchor = (await anchors()).get(block);
      const undo = button('撤销', async () => {
        try { await flag(block, [WHOLE], false); beside(block, '已撤销段落标记。'); }
        catch (err) { notify(err.message); }
      });
      if (!mine.has(anchor + '|' + WHOLE)) await flag(block, [WHOLE]);
      beside(block, '该段落翻译疑似有误', [undo]);
    } catch (err) { beside(block, err.message || '标记失败，请重试。'); }
    finally { saving = false; }
  }
  function bindPicker(doc) {
    teardown?.();
    candidates = new Map(blocks.map(b => [markTarget(b), b]));
    const style = doc.createElement('style');
    style.textContent = '.proof-choice{outline:2px dashed var(--accent,#28678b);outline-offset:-2px;border-radius:5px;background:rgb(62 135 174 / .12);cursor:pointer}' +
      '.proof-mine::after{content:"✓";display:inline-block;color:var(--accent,#256483);font:bold .9rem/1.4 system-ui;margin-inline-start:.25em}';
    doc.head.append(style);
    observer = new IntersectionObserver(entries => {
      for (const e of entries) {
        if (!picking || !e.isIntersecting || !e.intersectionRect.height) { clearChoice(e.target); continue; }
        e.target.classList.add('proof-choice');
        if (!e.target.hasAttribute('tabindex')) {
          e.target.tabIndex = 0;
          e.target.setAttribute('data-proof-tab','');
        }
      }
    });
    const inner = document.querySelector('.reader-bar .inner');
    const tools = supportsComments ? [hand, commentButton] : [hand];
    if (supportsComments) void loadCounts();
    if (inner) inner.prepend(...tools);
    else { hand.classList.add('proof-float'); document.body.append(...tools); }
    const bar = inner && new IntersectionObserver(([e]) => {
      // The bar slides away with the header while the reader scrolls down (site/src/scripts/header.ts).
      // The hand stays in it then: moving it would change the bar's height, the page would shift under
      // the reader, and that shift would read as a scroll that hides or shows the bars again.
      if (!e.isIntersecting && document.documentElement.classList.contains('hdr-hidden')) return;
      for (const tool of tools) tool.classList.toggle('proof-float', !e.isIntersecting);
      if (e.isIntersecting && hand.parentNode !== inner) inner.prepend(...tools);
      if (!e.isIntersecting && hand.parentNode !== document.body) document.body.append(...tools);
    });
    if (inner) bar.observe(inner.parentElement);
    const ctl = new AbortController();
    function intercept(e) {
      if (!picking) return;
      if (e.key === 'Escape') { setPicking(false); hand.focus({preventScroll:true}); toast.hidden=true; return; }
      const hit = e.target.closest?.('.proof-choice');
      if (!hit || !candidates.has(hit) || (e.type === 'keydown' && !['Enter',' '].includes(e.key))) return;
      if (e.type === 'click' || e.type === 'keydown') {
        e.preventDefault(); e.stopImmediatePropagation(); void chooseBlock(candidates.get(hit));
      } else {
        if (e.type === 'contextmenu') e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
    const capture = {capture:true, signal:ctl.signal};
    for (const event of ['click','keydown','pointerdown','contextmenu']) doc.defaultView.addEventListener(event,intercept,capture);
    if (frame) window.addEventListener('keydown',intercept,capture);
    for (const win of new Set([window, doc.defaultView])) win.addEventListener('scroll',dismissBubble,{capture:true, passive:true, signal:ctl.signal});
    window.addEventListener('resize',dismissBubble,{signal:ctl.signal});
    teardown = () => { setPicking(false); bar?.disconnect(); ctl.abort(); dismissBubble(); };
  }
  let previous;
  function bind() {
    const doc = frame ? frame.contentDocument : document;
    if (!doc?.body || doc.URL === 'about:blank' || doc === previous) return;
    if (doc.readyState === 'loading') { doc.addEventListener('DOMContentLoaded',bind,{once:true}); return; }
    previous = doc;
    anchorMap = null;
    hideSel();
    if (kind === 'native') {
      blocks = [...doc.querySelectorAll('.blocks > .blk > .zh')].filter(b=>plain(b));
      const menu = doc.getElementById('blk-menu');
      if (!menu) return;
      const action = node('button','校对这段'); action.type='button'; action.dataset.act='proof'; action.setAttribute('role','menuitem');
      menu.append(action);
      const zh = blk => blk.querySelector(':scope > .zh');
      doc.addEventListener('reader:proofread', e => { const block = zh(e.target); if (block && plain(block)) pick(block); });
      // The reader's own selection bar gets 标记问题 next to 复制引用. The reader's module script
      // makes the bar and runs after this deferred script, so wait for it to appear.
      const addFlag = () => {
        const bar = doc.querySelector('.sel-bar');
        if (bar && !bar.querySelector('[data-sel="flag"]')) bar.insertAdjacentHTML('beforeend', '<button type="button" data-sel="flag">标记问题</button>');
        return !!bar;
      };
      if (!addFlag()) {
        const watch = new MutationObserver(() => { if (addFlag()) watch.disconnect(); });
        watch.observe(doc.body, {childList:true, subtree:true});
      }
      doc.addEventListener('reader:selection', e => {
        if (e.detail?.act !== 'flag') return;
        const block = zh(e.target);
        if (!block || !plain(block)) return;
        // A selection in the English original flags the whole paragraph of translation.
        void flagSelection(block, e.detail.lang === 'zh' ? e.detail.range : null);
      });
    } else {
      if (kind === 'archive') {
        const root = doc.querySelector('article.body') || doc.querySelector('main') || doc.body;
        blocks = [...root.querySelectorAll(blockTags+',div')].filter(b => !b.closest(ignore) && !b.querySelector(blockTags) &&
          (b.localName !== 'div' || !b.querySelector('div') && !b.parentElement?.closest(blockTags)) && plain(b));
      } else blocks = [...doc.querySelectorAll('p.cue[data-ms] .cue-text')].filter(b=>plain(b));
      attachPress(doc,blocks);
    }
    if (blocks.length) {
      bindPicker(doc);
      const hint = node('p', '点手形按钮，再点一段即可标记译文问题。', 'proof-hint');
      const link = node('a','校对广场'); link.href=base; hint.append(' ',link);
      const near = frame || document.querySelector(kind==='native' ? '[data-transcript-part], .blocks' : 'details[data-transcript-part], .cue');
      near?.before(hint);
      if (actor) void loadMine();
    }
    void follow();
  }
  frame?.addEventListener('load',bind);
  bind();
  window.addEventListener('hashchange',follow);
})();
