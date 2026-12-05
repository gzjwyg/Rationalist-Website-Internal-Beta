(() => {
  const scoreNames = ["popularity", "recommendation"];
  const catalog = document.querySelector(".rw-search");
  if (catalog) {
    if (/^#[A-Za-z0-9_-]{43}$/.test(location.hash)) {
      history.replaceState(null, "", "/library/" + location.search);
    }
    const inputs = ["q", "source", "state", ...scoreNames].map(name => catalog.elements.namedItem(name)).filter(Boolean);
    const params = new URLSearchParams(location.search);
    for (const input of inputs) if (params.has(input.name)) input.value = params.get(input.name);
    const rows = Array.from(document.querySelectorAll("[data-work]"), element => {
      const title = element.querySelector("h2 a");
      return {element, title, originalTitle: title.textContent, text: element.dataset.search.toLocaleLowerCase(),
        source: element.dataset.source, versions: Array.from(element.querySelectorAll(".rw-version"))};
    });
    const count = document.getElementById("rw-count");
    function matchesScore(value, filter) {
      if (!filter) return true;
      if (filter === "unrated") return !value;
      if (filter === "rated") return Boolean(value);
      if (filter.startsWith("min")) return Boolean(value) && Number(value) >= Number(filter.slice(3));
      return value === filter;
    }
    function filter() {
      const [query, source, state, popularity, recommendation] = inputs.map(input => input.value.trim());
      const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
      let visible = 0;
      for (const row of rows) {
        if ((source && row.source !== source) || !words.every(word => row.text.includes(word))) {
          row.element.hidden = true;
          continue;
        }
        let first;
        for (const link of row.versions) {
          const match = (!state || state === link.dataset.state)
            && matchesScore(link.dataset.popularity, popularity)
            && matchesScore(link.dataset.recommendation, recommendation);
          link.hidden = !match;
          if (match && !first) first = link;
        }
        row.element.hidden = !first;
        if (first) {
          if (row.versions.length > 1) {
            row.title.href = first.getAttribute("href");
            row.title.textContent = first.dataset.title || row.originalTitle;
          }
          visible++;
        }
      }
      count.textContent = visible === rows.length ? rows.length + " 篇" : visible + " / " + rows.length + " 篇";
      document.getElementById("rw-none").hidden = visible !== 0;
      const next = new URLSearchParams();
      for (const input of inputs) if (input.value.trim()) next.set(input.name, input.value.trim());
      const url = "/library/" + (next.size ? "?" + next : "");
      if (url !== location.pathname + location.search) history.replaceState(null, "", url);
      try { sessionStorage.setItem("rat-screening-catalog", url); } catch {}
    }
    catalog.addEventListener("input", filter);
    catalog.addEventListener("change", filter);
    catalog.addEventListener("submit", event => { event.preventDefault(); filter(); });
    filter();
    window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
  }

  try {
    const url = sessionStorage.getItem("rat-screening-catalog");
    if (url && /^\/library\/(?:\?|$)/.test(url)) {
      document.querySelectorAll("[data-return]").forEach(link => link.setAttribute("href", url));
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
