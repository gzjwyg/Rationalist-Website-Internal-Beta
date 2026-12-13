(() => {
  const scoreNames = ["popularity", "recommendation"];
  const form = document.querySelector("[data-list-form]");
  if (form) {
    let results = document.getElementById("list-results");
    let timer, controller, generation = 0;
    let composing = false;
    const remember = () => {
      try { sessionStorage.setItem(form.dataset.listForm, results.dataset.url); } catch {}
    };
    function legacyAnchor() {
      const hash = location.hash.slice(1);
      if (form.id === "term-filter" && /^[a-z0-9][a-z0-9-]*$/.test(hash) &&
          hash.length <= 150 && !document.getElementById(hash)) {
        location.replace("/glossary/?term=" + encodeURIComponent(hash));
        return true;
      }
      return false;
    }
    if (!legacyAnchor()) {
      const hash = /^#[A-Za-z0-9_-]{43}$/.test(location.hash) ? "" : location.hash;
      history.replaceState(history.state, "", results.dataset.url + hash);
      remember();
    }
    window.addEventListener("hashchange", legacyAnchor);
    function refresh(delay) {
      clearTimeout(timer);
      controller?.abort();
      const generationNow = ++generation;
      const url = new URL(form.action);
      for (const [key,value] of new FormData(form)) if (value.trim()) url.searchParams.set(key,value.trim());
      timer = setTimeout(async () => {
        controller = new AbortController();
        results.setAttribute("aria-busy","true");
        try {
          const response = await fetch(url, {headers:{"X-List-Results":"1"},signal:controller.signal});
          if (!response.ok || response.redirected) throw Error("unavailable");
          const parsed = new DOMParser().parseFromString(await response.text(),"text/html");
          const next = parsed.getElementById("list-results");
          if (!next) throw Error("unavailable");
          if (generationNow !== generation) return;
          results.replaceWith(next);
          results = next;
          shelfCounts();
          history.replaceState(history.state,"",results.dataset.url);
          remember();
        } catch (error) {
          if (generationNow === generation && error.name !== "AbortError") location.assign(url);
        }
      }, delay);
    }
    form.addEventListener("compositionstart", () => { composing = true; });
    form.addEventListener("compositionend", () => { composing = false; refresh(240); });
    form.addEventListener("input", e => { if (!composing && !e.isComposing && e.target.type === "search") refresh(280); });
    form.addEventListener("change", e => { if (e.target.tagName === "SELECT" || e.target.type === "radio") refresh(0); });
    // The 全部 / AI 相关 / 日常 tabs count what the other filters leave (server.py catalog).
    function shelfCounts() {
      let counts = {};
      try { counts = JSON.parse(results.dataset.shelves || "{}"); } catch {}
      for (const [key, n] of Object.entries(counts)) {
        const out = form.querySelector(`[data-shelf-count="${CSS.escape(key)}"]`);
        if (out) out.textContent = n;
      }
    }
    form.addEventListener("submit", e => { e.preventDefault(); refresh(0); });
    // The form is already usable while the deferred script is downloading.
    const initial = new URL(results.dataset.url, location.href).searchParams;
    if ([...new FormData(form)].some(([key,value]) => value.trim() !== (initial.get(key) || ""))) refresh(0);
    window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
  }

  try {
    const url = sessionStorage.getItem("rat-screening-catalog");
    if (url && /^\/library\/(?:\?|$)/.test(url)) {
      document.querySelectorAll('[data-return][href="/library/"]').forEach(link => link.setAttribute("href", url));
    }
  } catch {}
  function setupVoting(pick) {
    const feedback = pick.querySelector("output");
    const button = pick.querySelector("button[type=submit]");
    const dimensions = scoreNames.filter(name => pick.elements.namedItem(name));
    const asScore = value => value === "" ? null : Number(value);
    const lastSaved = {
      state: pick.querySelector('select[name="state"] option[selected]').value,
      note: pick.elements.namedItem("note").defaultValue
    };
    for (const name of dimensions) lastSaved[name] = asScore(pick.querySelector('input[name="' + name + '"][checked]').value);
    function selection() {
      const values = {state: pick.elements.namedItem("state").value, note: pick.elements.namedItem("note").value};
      for (const name of dimensions) values[name] = asScore(pick.elements.namedItem(name).value);
      return values;
    }
    pick.addEventListener("input", () => { feedback.textContent = "尚未保存"; });
    pick.addEventListener("submit", async event => {
      event.preventDefault();
      if (button.disabled) return;
      const values = selection();
      const payload = {version: pick.dataset.version, reviewer: pick.dataset.reviewer};
      for (const [name, value] of Object.entries(values)) if (value !== lastSaved[name]) payload[name] = value;
      button.disabled = true;
      feedback.textContent = "正在保存…";
      try {
        const response = await fetch("/review/decision", {
          method: "POST", headers: {"Content-Type": "application/json"}, credentials: "same-origin",
          body: JSON.stringify(payload)
        });
        if (response.status === 409) throw new Error("参与身份已变更，请刷新页面后评分。");
        if (!response.ok) throw new Error("保存失败，请重试。");
        if (response.headers.get("content-type")?.startsWith("application/json")) {
          document.dispatchEvent(new CustomEvent("panel:saved", {detail: await response.json()}));
        }
        Object.assign(lastSaved, values);
        const current = selection();
        const changed = Object.keys(values).some(name => values[name] !== current[name]);
        feedback.textContent = changed ? "新修改尚未保存" : "已保存";
      } catch (error) { feedback.textContent = error.message || "保存失败，请重试。"; }
      finally { button.disabled = false; }
    });
    button.disabled = false;
  }
  const pick = document.querySelector("form.rw-pick");
  if (pick) setupVoting(pick);

  const frame = document.getElementById("rw-body");
  if (!frame) return;
  let observer;
  function applyPreferences() {
    const doc = frame.contentDocument;
    if (!doc?.getElementById("rw-reader-style")) return;
    const native = getComputedStyle(document.documentElement);
    for (const [attribute, variable] of Object.entries({
      "--rw-page": "--bg", "--rw-ink": "--text", "--rw-link": "--accent",
      "--rw-site": "--link-site", "--rw-external": "--link-ext", "--rw-term": "--term",
      "--rw-font": "--reader-font"
    })) doc.documentElement.style.setProperty(attribute, native.getPropertyValue(variable));
    doc.documentElement.style.fontSize = native.fontSize;
  }
  document.addEventListener("rw:pref", applyPreferences);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyPreferences);
  const sourcePage = document.querySelector(".rw-meta a[target]")?.href;
  const pageKey = url => url.origin + url.pathname.replace(/\/$/, "") + url.search;
  async function linkTranslations(candidates) {
    if (!candidates.length) return;
    let entries;
    try {
      const response = await fetch("/review/translation-links.json");
      if (!response.ok) return;
      entries = await response.json();
    } catch { return; } // Original destinations already work, even offline.
    const translations = new Map();
    for (const [url, path] of Object.entries(entries)) {
      let original;
      try { original = new URL(url); } catch { continue; }
      if (original.hash) continue;
      const key = pageKey(original);
      translations.set(key, translations.has(key) && translations.get(key) !== path ? null : path);
    }
    for (const [link, key] of candidates) {
      const path = translations.get(key);
      if (path) {
        link.href = new URL(path, location.origin).href;
        link.dataset.rwDest = "site";
      }
    }
  }
  function formatReader() {
    const doc = frame.contentDocument;
    if (!doc?.body || doc.URL === "about:blank" || doc.getElementById("rw-reader-style")) return;
    const style = doc.createElement("style");
    style.id = "rw-reader-style";
    style.textContent = `
      :is(article.body,main) p:not(header *,footer *,nav *,li *,blockquote *,td *,th *,figcaption *,.translation-meta *,.export-notice *,.trial-note *) { text-indent:2em; }
      html, body { background:var(--rw-page); color:var(--rw-ink); }
      body { display:flow-root; box-sizing:border-box; margin:0 auto; padding:0 0.25rem 1.5rem; width:100%; max-width:48rem; min-height:0; overflow-wrap:anywhere; font-family:var(--rw-font),sans-serif; font-size:1.065rem; }
      @media (max-width:48rem) { body { padding-inline:0; } }
      a { color:var(--rw-link); }
      a[data-rw-dest] { text-decoration:underline; text-underline-offset:.22em; }
      a[data-rw-dest="site"] { color:var(--rw-site); }
      a[data-rw-dest="glossary"] { color:var(--rw-term); }
      a[data-rw-dest="external"] { color:var(--rw-external); }
      a[data-rw-dest="external"]::after { content:"↗"; display:inline-block; margin-left:.1em; font-size:.72em; }
      body > .export-nav, body > h1, body > p.meta, body > .export-notice,
      body > header:first-child, body > .trial-note, body > .translation-meta { display:none; }
      img, svg, video {max-width:100%; height:auto;} pre {overflow-x:auto;}
      table {display:block;max-width:100%;overflow-x:auto;} .body,main {margin-top:0;}
    `;
    doc.head.append(style);
    applyPreferences();
    if (sourcePage) {
      const candidates = [];
      for (const link of doc.querySelectorAll("article a[href], main a[href]")) {
        const href = link.getAttribute("href");
        if (!href || href.startsWith("#")) continue;
        let dest;
        const nativePath = /^\/(?!\/)/.test(href) && link.matches(".local,.gloss");
        try { dest = new URL(href, nativePath ? location.origin : sourcePage); } catch { continue; }
        if (!["http:", "https:"].includes(dest.protocol)) continue;
        link.href = dest.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        if (dest.origin === location.origin) {
          link.dataset.rwDest = /^\/glossary(?:\/|$)/.test(dest.pathname) ? "glossary" : "site";
        } else {
          link.dataset.rwDest = "external";
          // Original comments and deep section links keep their exact destination.
          if (!dest.hash) candidates.push([link, pageKey(dest)]);
        }
      }
      void linkTranslations(candidates);
    }
    function resize() {
      // Include the entire content box. Even a few scrollable pixels in the
      // iframe consume a phone's first drag and the first drag after reversing.
      const body = doc.body;
      const height = Math.ceil(body.offsetTop + Math.max(body.getBoundingClientRect().height, body.scrollHeight));
      if (height > 0) frame.style.height = height + "px";
    }
    observer?.disconnect();
    observer = new ResizeObserver(resize);
    observer.observe(doc.body);
    resize();
  }
  let awaitingDocument;
  function watchReaderDocument() {
    const doc = frame.contentDocument;
    if (!doc) return;
    if (doc.URL === "about:blank") {
      awaitingDocument = setTimeout(watchReaderDocument, 100);
    } else if (doc.readyState === "loading") {
      doc.addEventListener("DOMContentLoaded", formatReader, {once:true});
    } else {
      formatReader();
    }
  }
  frame.addEventListener("load", () => {
    if (frame.contentDocument?.URL === "about:blank") return;
    clearTimeout(awaitingDocument);
    formatReader();
  });
  watchReaderDocument();
})();
