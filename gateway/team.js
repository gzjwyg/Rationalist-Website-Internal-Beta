(() => {
  const join = document.getElementById("panel-join");
  const validLink = value => typeof value === "string" && /^[A-Za-z0-9_-]{18,64}$/.test(value);
  const personalLink = value => /^P(?:-[A-Z2-7]{4}){6}$/i.test(value);
  function enableFeedback(invite = "") {
    if (window.top !== window.self) return;
    const launch = document.createElement("button");
    launch.type = "button";
    launch.className = "feedback-launch";
    launch.textContent = "提建议";
    launch.setAttribute("aria-haspopup", "dialog");
    const dialog = document.createElement("dialog");
    dialog.className = "feedback-dialog";
    dialog.setAttribute("aria-labelledby", "feedback-heading");
    dialog.innerHTML = `<div class="feedback-head"><h2 id="feedback-heading">提改进建议</h2>
      <button type="button" class="feedback-close" aria-label="关闭建议窗口">关闭</button></div>
      <form><label for="feedback-message">你希望这里怎么改？</label>
      <textarea id="feedback-message" name="message" required maxlength="2000" rows="4"></textarea>
      <small>会附上当前页面，方便我们找到问题。</small>
      <button type="submit">提交建议</button></form><p role="status" aria-live="polite"></p>`;
    // Novels and podcasts are read for an hour at a time: there the floating button would sit on the
    // text, so the way in is the Aa settings panel and the footer, which every page has as well.
    const reading = document.querySelector('[data-reader][data-kind="chapter"], [data-reader][data-kind="episode"]');
    let opener = launch;
    const entries = [];
    const settings = document.getElementById("settings");
    if (settings) {
      const p = document.createElement("p");
      p.className = "panel-note panel-feedback";
      p.innerHTML = '觉得哪里可以改进？<button type="button" class="link-btn" aria-haspopup="dialog">提建议</button>';
      settings.append(p);
      entries.push(p.querySelector("button"));
    }
    const footer = document.querySelector(".site-footer nav");
    if (footer) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "link-btn feedback-footer";
      b.textContent = "提建议";
      b.setAttribute("aria-haspopup", "dialog");
      footer.append(b);
      entries.push(b);
    }
    if (reading) document.body.append(dialog);
    else document.body.append(launch, dialog);
    const form = dialog.querySelector("form");
    const field = form.elements.message;
    const submit = form.querySelector("button");
    const close = dialog.querySelector(".feedback-close");
    const status = dialog.querySelector("[role=status]");
    let previousMessage, requestId;
    const open = event => {
      opener = event.currentTarget;
      if (form.hidden) {
        form.hidden = false;
        status.textContent = "";
      }
      // The settings panel closes on the next outside tap; close it first so it is not left behind.
      if (settings && !settings.hidden) document.getElementById("settings-btn")?.click();
      dialog.showModal();
      // Opening on a phone should leave the full prompt visible until the user taps to type.
      close.focus({preventScroll:true});
    };
    for (const b of [launch, ...entries]) b.addEventListener("click", open);
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => (opener.isConnected ? opener : launch).focus({preventScroll:true}));
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const message = field.value.trim();
      if (!message) { status.textContent = "请先写下你的建议。"; field.focus(); return; }
      if (previousMessage !== message) {
        requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
        previousMessage = message;
      }
      const payload = {request_id:requestId, message, page:location.pathname, title:Array.from(document.title).slice(0, 200).join("")};
      if (invite) payload.invite = invite;
      submit.disabled = field.readOnly = true;
      status.textContent = "正在提交…";
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const response = await fetch("/review/feedback", {method:"POST", credentials:"same-origin", signal:controller.signal,
          headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)});
        if (!response.ok) {
          if (response.status === 403) throw new Error("请重新打开组内链接后再提交。");
          throw new Error("暂时无法提交，请重试。");
        }
        form.reset();
        form.hidden = true;
        previousMessage = undefined;
        status.textContent = "建议已收到，谢谢。";
        if (dialog.open) close.focus({preventScroll:true});
      } catch (error) {
        status.textContent = error.name === "Error" ? error.message : "连接未完成，建议仍在这里，可以重试。";
      } finally {
        clearTimeout(timer);
        submit.disabled = field.readOnly = false;
      }
    });
  }
  if (join) {
    const fragment = location.hash.slice(1);
    const token = fragment || history.state?.reviewEntry || "";
    if (fragment) {
      history.replaceState(validLink(fragment) ? {reviewEntry:fragment} : null, "", location.pathname + location.search);
    }
    window.addEventListener("hashchange", () => { if (location.hash) location.reload(); });
    const authorized = validLink(token) || join.dataset.invited === "yes";
    join.hidden = !authorized;
    document.getElementById("link-hint").hidden = authorized;
    if (!authorized) return;
    enableFeedback(token);

    const nickname = join.elements.nickname;
    const roles = document.getElementById("first-role");
    const submit = join.querySelector("button[type=submit]");
    const browse = document.getElementById("browse-only");
    const message = join.querySelector("output");
    const legacy = personalLink(token);
    document.getElementById("nickname-label").hidden = legacy;
    nickname.disabled = legacy;
    browse.hidden = legacy;
    if (legacy) document.getElementById("entry-hint").textContent = "用原参与链接继续使用已有昵称和评分。";
    const busy = value => { submit.disabled = value; browse.disabled = value; };
    function enterHome() {
      history.replaceState(null, "", location.pathname);
      location.replace("/");
    }
    nickname.addEventListener("input", () => {
      roles.disabled = roles.hidden = true;
      roles.querySelectorAll("input").forEach(input => { input.checked = false; });
      message.textContent = "";
    });
    join.addEventListener("submit", async event => {
      event.preventDefault();
      if (submit.disabled || !join.reportValidity()) return;
      const name = nickname.value.trim();
      if (!legacy && !name) { nickname.focus(); message.textContent = "请填写昵称。"; return; }
      const role = roles.disabled ? null : join.elements.role.value;
      busy(true);
      nickname.readOnly = true;
      message.textContent = "正在进入…";
      try {
        const response = await fetch("/review/nickname", {method:"POST", credentials:"same-origin",
          headers:{"Content-Type":"application/json"}, body:JSON.stringify({nickname:name,role,token})});
        if (!response.ok) {
          message.textContent = response.status === 400 ? "昵称请使用 1 至 64 个可见字符。" :
            response.status === 403 ? "请重新打开组内分享的完整主站链接。" : "暂时无法登录，请重试。";
          return;
        }
        const result = await response.json();
        if (result.needs_role) {
          roles.disabled = roles.hidden = false;
          message.textContent = "选好身份后即可进入。";
          roles.querySelector("input").focus();
          return;
        }
        enterHome();
      } catch { message.textContent = "网络连接失败，请重试。"; }
      finally { busy(false); nickname.readOnly = false; }
    });
    browse.addEventListener("click", async () => {
      if (browse.disabled) return;
      busy(true);
      try {
        const response = await fetch("/review/browse", {method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({token})});
        if (response.ok) enterHome();
        else message.textContent = "请重新打开组内分享的完整主站链接。";
      } catch { message.textContent = "网络连接失败，请重试。"; }
      finally { busy(false); }
    });
    busy(false);
    return;
  }
  enableFeedback();
  const inbox = document.getElementById("feedback-inbox");
  inbox?.addEventListener("click", async event => {
    const button = event.target.closest("button[data-feedback-id]");
    if (!button || button.disabled) return;
    const handled = button.getAttribute("aria-pressed") !== "true";
    const status = inbox.querySelector("output");
    button.disabled = true;
    try {
      const response = await fetch("/review/feedback/status", {method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:Number(button.dataset.feedbackId), handled})});
      if (!response.ok) throw new Error();
      if (new URLSearchParams(location.search).get("status")) {
        location.reload();
        return;
      }
      button.setAttribute("aria-pressed", String(handled));
      button.textContent = handled ? "重新标为待处理" : "标为已处理";
      button.closest("li").querySelector("[data-status]").textContent = handled ? "已处理" : "待处理";
      status.textContent = "处理状态已保存。";
    } catch { status.textContent = "保存失败，请重试。"; }
    finally { button.disabled = false; }
  });
  inbox?.querySelectorAll("button[data-feedback-id]").forEach(button => { button.disabled = false; });
  const bar = document.querySelector(".panel-bar");
  function openInvite() {
    const fragment = location.hash.slice(1);
    if (location.pathname !== "/" || !validLink(fragment)) return;
    history.replaceState(null, "", "/");
    if (personalLink(fragment) || bar?.dataset.guest === "1") location.replace("/review/identify/#" + fragment);
  }
  openInvite();
  window.addEventListener("hashchange", openInvite);
  const leave = bar?.querySelector("[data-panel-leave]");
  leave?.addEventListener("click", async () => {
    leave.disabled = true;
    try {
      const response = await fetch("/review/leave", {method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      if (response.ok || response.status === 403) location.replace("/");
      else leave.textContent = "重试退出";
    } catch { leave.textContent = "重试退出"; }
    finally { leave.disabled = false; }
  });
  if (document.getElementById("member-list") && location.hash) history.replaceState(null, "", location.pathname);
  try {
    const back = sessionStorage.getItem("panel-term-list");
    if (back && /^\/glossary\/(?:\?|$)/.test(back)) {
      for (const link of document.querySelectorAll('[data-glossary-return][href="/glossary/"]')) link.href = back;
    }
  } catch {}
  function totals(groups) {
    for(const [dim,roles] of Object.entries(groups)) for(const [role,v] of Object.entries(roles)){
      const cell=document.querySelector('[data-tally="'+dim+'-'+role+'"]');
      if(cell) cell.textContent=v.n ? v.mean.toFixed(2)+" 分 · "+v.n+" 票"+(dim==="foundation"?" · 非术语 "+v.zero+" 票":"") : "暂无评分";
    }
  }
  document.addEventListener("panel:saved", event=>totals(event.detail));
  const vote=document.querySelector(".panel-vote");
  if(!vote)return;
  const button=vote.querySelector("button"), message=vote.querySelector("output");
  vote.addEventListener("input",()=>{message.textContent="尚未保存";});
  vote.addEventListener("submit",async event=>{
    event.preventDefault(); if(button.disabled)return;
    const choice=vote.elements.foundation.value;button.disabled=true;
    try{
      const response=await fetch("/review/term-vote",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({id:vote.dataset.termId,reviewer:vote.dataset.reviewer,foundation:choice===""?null:Number(choice)})});
      if(response.status===409)throw new Error("参与身份已变更，请刷新页面后评分。");
      if(!response.ok)throw new Error("保存失败，请从主站入口确认身份后重试。");
      totals(await response.json());
      message.textContent=choice===vote.elements.foundation.value?"已保存":"新修改尚未保存";
    }catch(error){message.textContent=error.message || "保存失败，请重试。";}
    finally{button.disabled=false;}
  });button.disabled=false;
})();
