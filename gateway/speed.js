(() => {
  const panel = document.getElementById("rw-speed");
  if (!panel) return;
  if (/^#[A-Za-z0-9_-]{43}$/.test(location.hash)) history.replaceState(null, "", "/review/speed/");
  const sizes = panel.dataset.sizes.split(",").map(Number);
  const get = id => document.getElementById("speed-" + id);
  const start = get("start"), stop = get("stop"), status = get("status");
  const details = ["latency", "download", "upload"].map(key => [key, get(key + "-detail").textContent]);
  let active;

  function randomBytes(size) {
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i += 65536) crypto.getRandomValues(bytes.subarray(i, i + 65536));
    return bytes;
  }
  function formatSize(bytes) {
    return bytes >= 1048576 ? bytes / 1048576 + " MiB" : bytes / 1024 + " KiB";
  }
  function rounded(value) {
    return new Intl.NumberFormat("zh-CN", {maximumSignificantDigits: 3, useGrouping: false}).format(value);
  }
  async function measure(direction, bytes, signal) {
    const upload = direction === "upload";
    const path = direction === "download" ? "download/" + bytes : direction;
    const headers = {"X-Review-Speed": "1"};
    const body = upload ? randomBytes(bytes) : undefined;
    if (upload) headers["Content-Type"] = "application/octet-stream";
    const options = {method: upload ? "POST" : "GET", cache: "no-store", credentials: "same-origin", signal, headers, body};
    const began = performance.now();
    const response = await fetch("/review/speed/" + path, options);
    if (response.status === 403 || response.status === 404) throw new Error("请重新打开专属链接后测速。");
    if (response.status === 429) throw new Error("服务器正在处理其他测速，请稍后重试。");
    if (!response.ok) throw new Error("服务器未完成测试，请重试。");
    if (direction === "ping") {
      if (response.status !== 204) throw new Error("服务器返回了意外的测速响应。");
    } else if (upload) {
      if ((await response.json()).bytes !== bytes) throw new Error("服务器收到的字节数有误，请重试。");
    } else if ((await response.arrayBuffer()).byteLength !== bytes) {
      throw new Error("下载数据不完整，请重试。");
    }
    return Math.max(0.1, performance.now() - began);
  }
  async function transfer(direction, baseline, signal) {
    const label = direction === "download" ? "下载" : "上传";
    const probe = sizes[0];
    status.textContent = "正在测" + label + "速度…";
    const elapsed = await measure(direction, probe, signal);
    // A short probe selects a bounded payload targeting about 1.6 s of transfer.
    const estimatedBytes = probe * 1600 / Math.max(5, elapsed - Math.min(baseline, elapsed * 0.8));
    const size = sizes.reduce((choice, candidate) => candidate <= estimatedBytes ? candidate : choice, probe);
    let duration = elapsed;
    if (size !== probe) {
      status.textContent = "正在" + label + " " + formatSize(size) + "…";
      duration = await measure(direction, size, signal);
    }
    const mbps = size * 8 / (duration * 1000);
    get(direction).textContent = rounded(mbps);
    get(direction + "-detail").textContent = rounded(mbps / 8) + " MB/s · " + formatSize(size) + " / " + rounded(duration / 1000) + " 秒";
  }
  stop.addEventListener("click", () => active?.abort());
  window.addEventListener("pagehide", () => active?.abort());
  start.addEventListener("click", async () => {
    if (active) return;
    const controller = new AbortController();
    active = controller;
    start.disabled = true;
    stop.hidden = false;
    for (const [key, detail] of details) {
      get(key).textContent = "—";
      get(key + "-detail").textContent = detail;
    }
    let expired = false;
    const timer = setTimeout(() => { expired = true; controller.abort(); }, 65000);
    try {
      status.textContent = "正在预热连接…";
      await measure("ping", 0, controller.signal);
      const samples = [];
      for (let i = 1; i <= 5; i++) {
        status.textContent = "正在测往返延迟（" + i + "/5）…";
        samples.push(await measure("ping", 0, controller.signal));
      }
      samples.sort((a, b) => a - b);
      get("latency").textContent = rounded(samples[2]);
      get("latency-detail").textContent = "5 次中位数 · 范围 " + rounded(samples[0]) + "–" + rounded(samples[4]) + " ms";
      await transfer("download", samples[2], controller.signal);
      await transfer("upload", samples[2], controller.signal);
      status.textContent = "测速完成";
    } catch (error) {
      if (controller.signal.aborted) status.textContent = expired ? "连接超时，可以重新测速。" : "测速已停止";
      else status.textContent = error instanceof TypeError ? "网络连接中断，可以重新测速。" : error.message;
    } finally {
      clearTimeout(timer);
      active = undefined;
      start.disabled = false;
      start.textContent = "重新测速";
      if (document.activeElement === stop) start.focus();
      stop.hidden = true;
    }
  });
  start.disabled = false;
  status.textContent = "";
})();
