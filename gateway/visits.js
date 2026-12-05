(() => {
  const receipt = document.currentScript?.dataset.view;
  if (!receipt || window.top !== window.self) return;
  let sent = false;
  let pending = false;
  let retries = 0;

  function browserId() {
    const key = "ratwebs.visitor.v1";
    try {
      let id = localStorage.getItem(key);
      if (!id || !/^[0-9a-f]{32}$/.test(id)) {
        id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
        localStorage.setItem(key, id);
      }
      return id;
    } catch {
      return null;
    }
  }

  async function confirmView() {
    if (sent || pending || document.prerendering || document.visibilityState !== "visible") return;
    pending = true;
    try {
      let visitor;
      try {
        visitor = navigator.locks ? await navigator.locks.request("ratwebs.visitor", browserId) : browserId();
      } catch {
        visitor = browserId();
      }
      const response = await fetch("/review/visit", {
        method: "POST", headers: {"Content-Type": "application/json"}, keepalive: true,
        body: JSON.stringify({receipt, visitor}), referrerPolicy: "no-referrer"
      });
      sent = response.ok || response.status < 500;
    } catch {
      // Retry with the same receipt so a lost response cannot count a second view.
    } finally {
      pending = false;
      if (!sent && retries++ < 2) window.setTimeout(confirmView, 2000 * retries);
    }
    if (sent) {
      document.removeEventListener("visibilitychange", confirmView);
      document.removeEventListener("prerenderingchange", confirmView);
      window.removeEventListener("online", confirmView);
    }
  }
  document.addEventListener("visibilitychange", confirmView);
  document.addEventListener("prerenderingchange", confirmView);
  window.addEventListener("online", confirmView);
  confirmView();
})();
