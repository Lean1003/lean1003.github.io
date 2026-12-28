"use strict";
const KEY = document.querySelector("meta[name=key]").content;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const CATS = {24:"Entertainment",2:"Autos & vehicles",1:"Film & animation",23:"Comedy",22:"People & blogs",20:"Gaming",10:"Music",17:"Sports",26:"Howto & style",27:"Education",28:"Science & technology",25:"News & politics",15:"Pets & animals",19:"Travel & events"};
const VIS = [["public","Public now"],["schedule","Schedule"],["unlisted","Unlisted"],["private","Private"]];
let S = {items:[],channels:[]}, sel = null, drawn = "", page = "review", meta = {}, saveT = 0, saving = null, sending = null, posted = null, filter = "";

async function api(path, body, opt = {}) {
  let r;
  try {
    r = await fetch(path, body === undefined ? {headers:{"X-Uploader":KEY}} :
      {method:"POST", headers:{"X-Uploader":KEY, ...opt.headers}, keepalive: path === "/api/save", body: opt.raw ? body : JSON.stringify(body)});
  } catch { throw new Error("offline"); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Something went wrong.");
  return d;
}
let toastT;
function toast(text, act, fn) {
  const t = $("#toast"); clearTimeout(toastT);
  t.innerHTML = `<span>${esc(text)}</span>` + (act ? `<button class="link">${esc(act)}</button>` : "");
  if (act) t.querySelector("button").onclick = () => { t.classList.remove("on"); fn(); };
  t.classList.add("on"); toastT = setTimeout(() => t.classList.remove("on"), act ? 9000 : 5000);
}
const oops = e => { if (e.message !== "offline") toast(e.message); };
const chan = k => S.channels.find(c => c.key === k) || S.channels[0];
const it = i => S.items.find(d => d.id === i);
function ink(hex) {
  const [r,g,b] = [1,3,5].map(i => { const v = parseInt(hex.slice(i,i+2),16)/255; return v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4; });
  return .2126*r + .7152*g + .0722*b > .22 ? "#17181a" : "#fff";
}
const paint = c => `--c:${c.colour};--ch:${c.colour};--on:${ink(c.colour)};--mix:${ink(c.colour) === "#fff" ? 26 : 13}%`;
const face = c => c.avatar ? `<img class="face" src="${esc(c.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="face"></span>`;
const mb = n => (n/1048576).toFixed(n < 1e8 ? 1 : 0) + " MB";
const len = s => Math.floor(s/60) + ":" + String(Math.round(s)%60).padStart(2,"0");
const num = n => Number(n).toLocaleString("en-US");
const vurl = d => `/video/${d.id}?k=${KEY}&v=${d.stamp || 0}`;
const when = t => new Date(t).toLocaleString("en-GB", {weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit"});
const local = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0,16); };
const busy = d => ["waiting","uploading"].includes(d.state);

/* ---------- list ---------- */
function status(d) {
  if (d.missing && d.state !== "posted") return ["bad", "File missing"];
  if (d.state === "waiting") return ["", "Waiting to upload"];
  if (d.state === "uploading") { const l = d.live; return ["", l ? (l.retry ? "Reconnecting" : Math.floor(100*l.sent/l.size) + "%") : "Starting"]; }
  if (d.state === "paused") return ["warn", "Paused"];
  if (d.state === "failed") return ["bad", "Didn't upload"];
  if (d.state === "posted") {
    const c = d.check || {};
    if (d.outside && !d.check) return ["good", "Already uploaded"];
    if (c.blocked === "everywhere" || c.rejected) return ["bad", "Blocked by YouTube"];
    if (c.blocked) return ["warn", "Blocked in some countries"];
    if (c.processing === "gone") return ["warn", "Not on YouTube any more"];
    if (d.visibility === "schedule" && new Date(d.publishAt) > new Date()) return ["", "Goes public " + when(d.publishAt)];
    if (c.processing !== "succeeded") return ["", "YouTube is processing it"];
    return ["good", d.visibility === "private" ? "Uploaded as private" : d.visibility === "unlisted" ? "Uploaded as unlisted" : "Uploaded" + (c.views ? `, ${num(c.views)} views` : "")];
  }
  return ["", d.visibility === "schedule" && d.publishAt ? "Set for " + when(d.publishAt) : "Ready to review"];
}
function drawList() {
  const groups = [["To review", d => d.state !== "posted"], ["Already uploaded", d => d.state === "posted"]];
  let h = "";
  for (const [name, f] of groups) {
    const a = S.items.filter(f); if (!a.length) continue;
    if (name === "Already uploaded") a.sort((x,y) => (y.postedAt||0) - (x.postedAt||0));
    h += `<h2>${name}</h2>` + a.slice(0,40).map(d => {
      const [k, t] = status(d), c = chan(d.channel), l = d.live;
      return `<button class="row" data-id="${d.id}" style="--c:${c.colour}" ${d.id === sel ? "aria-current=true" : ""}>
        ${d.missing ? '<span class="hole"></span>' : `<video muted preload="metadata" tabindex="-1" src="${vurl(d)}#t=0.6"></video>`}
        <span><b>${esc(d.title || d.file)}</b><small class="${k}"><i class="dot"></i>${esc(t)}</small>
        ${d.state === "uploading" ? `<span class="bar" style="display:block"><i style="width:${l ? 100*l.sent/l.size : 0}%"></i></span>` : ""}</span></button>`;
    }).join("");
  }
  const el = $("#list");
  const sig = JSON.stringify(S.items.map(d => [d.id, d.title, d.channel, d.stamp, d.missing, d.id === sel, d.state === "posted", busy(d) && d.state])) + S.channels.map(c => c.colour);
  if (el.dataset.sig !== sig) { el.dataset.sig = sig; el.innerHTML = h; return; }
  for (const d of S.items) {                       // only the moving parts, so the pictures don't flicker
    const r = el.querySelector(`[data-id="${d.id}"]`); if (!r) continue;
    const [k, t] = status(d), s = r.querySelector("small");
    s.className = k; s.lastChild.textContent = t;
    if (d.live) { const b = r.querySelector(".bar i"); if (b) b.style.width = 100*d.live.sent/d.live.size + "%"; }
  }
}
$("#list").onclick = e => { const b = e.target.closest(".row"); if (b) pick(b.dataset.id); };
async function pick(i) { await flush(); sel = i; drawn = ""; draw(); }

/* ---------- preview + form ---------- */
function draw() {
  if (sel && !it(sel)) sel = null;
  if (!sel) sel = (S.items.find(d => d.state !== "posted") || {}).id || null;
  drawList();
  const d = it(sel), k = d ? d.id + "|" + (d.state === "posted" ? "p" : busy(d) ? "u" : "e") + d.stamp + d.missing : "none";
  document.body.style.cssText = d ? paint(chan(d.channel)) : "";
  if (k !== drawn) { drawn = k; drawStage(d); drawDesk(d); }
  else if (d) refresh(d);
}
function drawStage(d) {
  const st = $("#stage"), old = st.querySelector("video");
  if (!d) { st.innerHTML = ""; return; }
  if (d.missing && d.state === "posted") { st.innerHTML = `<p class="dim">The video file isn't on your laptop any more. It's still on YouTube.</p>`; meta = {}; return; }
  if (d.missing) { st.innerHTML = `<p class="dim">The video file isn't there any more. It was moved, renamed or deleted.</p>`; meta = {}; return; }
  if (old && old.dataset.src === vurl(d)) return;
  meta = {};
  st.innerHTML = `<div class="screen"><video controls loop playsinline preload="auto" src="${vurl(d)}" data-src="${vurl(d)}"></video>
    <div class="over"><div class="who"></div><div class="t"></div></div></div>
    <div class="under"><span id="facts"></span><button class="link" id="see">Hide the Shorts text</button><button class="link" id="where">Show the file</button></div>`;
  const v = st.querySelector("video"), o = st.querySelector(".over");
  o.hidden = localStorageGet("over") === "0";
  const lab = () => $("#see").textContent = o.hidden ? "Show the Shorts text" : "Hide the Shorts text"; lab();
  $("#see").onclick = () => { o.hidden = !o.hidden; localStorageSet("over", o.hidden ? "0" : "1"); lab(); };
  $("#where").onclick = () => api("/api/show", {id:d.id}).catch(oops);
  v.onloadedmetadata = () => { meta = {len:v.duration, w:v.videoWidth, h:v.videoHeight}; const x = it(d.id); if (x) refresh(x); };
  v.onerror = () => { meta = {broken:true}; const x = it(d.id); if (x) refresh(x); };
}
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch {} }

function drawDesk(d) {
  const el = $("#desk");
  if (!d) {
    const on = S.channels.some(c => c.connected);
    el.innerHTML = `<div class="empty"><h1>${on ? "Nothing to review" : "Connect your channels first"}</h1>
      <p>${on ? "When a video is finished it shows up here with its title and description. You check it, then press Upload. Everything you posted is on the Analytics page." : "It takes about 5 minutes, one time. After that you post to any of your channels from here."}</p>
      <div class="btns"><button class="plain" id="eA">${on ? "Add a video" : "Set up channels"}</button></div></div>`;
    $("#eA").onclick = () => on ? openAdd() : show("channels");
    return;
  }
  if (d.state === "posted") return drawResult(d);
  if (busy(d)) {
    el.innerHTML = `<div class="sheet"><div class="result"><h2>${esc(d.title)}</h2>
      <div class="prog"><strong id="pc"></strong><div class="bar"><i id="pb"></i></div><p id="pt"></p></div>
      <p class="dim">Keep this window open until it's done. You can review the next video while this one uploads.</p>
      <div class="btns"><button class="plain" id="stop">Stop the upload</button></div></div></div>`;
    $("#stop").onclick = () => api("/api/cancel", {id:d.id}).then(poll).catch(oops);
    return refresh(d);
  }
  const c = chan(d.channel);
  el.innerHTML = `<div class="sheet">
    <div class="pick" role="radiogroup" aria-label="Channel">${S.channels.map(x => `<label style="--c:${x.colour}"><input type="radio" name="ch" value="${x.key}" ${x.key === c.key ? "checked" : ""}>${face(x)}${esc(x.name)}</label>`).join("")}</div>
    ${d.note ? `<div class="note">${esc(d.note)}</div>` : ""}
    <div class="field"><label for="f-title">Title <span class="count" id="nt"></span></label><textarea id="f-title" rows="2">${esc(d.title)}</textarea></div>
    <div class="field"><label for="f-desc">Description <span class="count" id="nd"></span></label><textarea id="f-desc" rows="9">${esc(d.description)}</textarea></div>
    <div class="field"><div class="lab">Who can see it</div><div class="seg" role="radiogroup" aria-label="Who can see it">${VIS.map(([k,t]) => `<label><input type="radio" name="vis" value="${k}" ${k === (d.visibility||"public") ? "checked" : ""}>${t}</label>`).join("")}</div>
      <div class="sched" id="sched"><input type="datetime-local" id="f-at" aria-label="Publish at" value="${d.publishAt ? local(d.publishAt) : ""}"><span id="slots" class="sched" style="margin:0"></span></div></div>
    <details><summary>More options</summary><div class="in">
      <div class="field"><label for="f-tags">Tags <span class="count">separated by commas</span></label><input type="text" id="f-tags" value="${esc(d.tags)}"></div>
      <div class="field"><label for="f-cat">Category</label>${cats("f-cat", d.category)}</div>
      ${ticks(d, "f-")}
    </div></details></div>
    <div class="go"><ul id="checks"></ul><button class="main" id="up"></button>
      <div class="alt"><button class="link" id="rm">Remove from the list</button><span id="saved"></span></div></div>`;
  el.querySelectorAll("textarea,input,select").forEach(x => x.addEventListener(x.type === "radio" || x.type === "checkbox" ? "change" : "input", () => changed(x)));
  $("#f-title").onkeydown = e => { if (e.key === "Enter") e.preventDefault(); };
  $("#rm").onclick = async () => { await flush(); try { await api("/api/remove", {id:d.id}); sel = null; await poll(); toast("Removed from the list. The video file is still there.", "Undo", async () => { await api("/api/restore", {id:d.id}); sel = d.id; poll(); }); } catch (e) { oops(e); } };
  $("#up").onclick = go;
  refresh(d);
}
const cats = (id, v) => `<select id="${id}">${Object.entries(CATS).sort((a,b) => a[1].localeCompare(b[1])).map(([k,t]) => `<option value="${k}" ${k === String(v||24) ? "selected" : ""}>${t}</option>`).join("")}</select>`;
const ticks = (d, p) => `
  <label class="tick"><input type="checkbox" id="${p}kids" ${d.kids ? "checked" : ""}><span>Made for kids<small>Turns off comments and some recommendations. Leave it off for these videos.</small></span></label>
  <label class="tick"><input type="checkbox" id="${p}alt" ${d.altered ? "checked" : ""}><span>Shows realistic altered or AI-made scenes<small>YouTube asks for this when a real person or event is faked. A narrator voice alone doesn't need it.</small></span></label>
  <label class="tick"><input type="checkbox" id="${p}note" ${d.notify !== false ? "checked" : ""}><span>Notify subscribers</span></label>`;

function read() {
  return {channel: $("input[name=ch]:checked").value, title: $("#f-title").value.replace(/\s*\n\s*/g," "), description: $("#f-desc").value,
    visibility: $("input[name=vis]:checked").value, publishAt: $("#f-at").value ? new Date($("#f-at").value).toISOString() : null,
    tags: $("#f-tags").value, category: $("#f-cat").value, kids: $("#f-kids").checked, altered: $("#f-alt").checked, notify: $("#f-note").checked};
}
function changed(x) {
  const d = it(sel); if (!d) return;
  if (x.name === "ch") {                        // the new channel's own options come along
    const c = chan(x.value), old = chan(d.channel), desc = $("#f-desc");
    $("#f-cat").value = c.category; $("#f-kids").checked = c.kids; $("#f-alt").checked = c.altered; $("#f-note").checked = c.notify;
    if (($("#f-tags").value.trim()) === (old.tags||"").trim()) $("#f-tags").value = c.tags || "";
    if (old.ending && desc.value.trimEnd().endsWith(old.ending.trim())) desc.value = desc.value.trimEnd().slice(0, -old.ending.trim().length).trimEnd();
    if (c.ending && !desc.value.includes(c.ending.trim())) desc.value = (desc.value.trimEnd() + "\n" + c.ending.trim()).trim();
    const v = $(`input[name=vis][value=${c.visibility}]`); if (v && d.visibility !== "schedule") v.checked = true;
  }
  if (x.name === "vis" && x.value === "schedule" && !$("#f-at").value) { const s = slots(chan(read().channel))[0]; $("#f-at").value = local(s || Date.now() + 36e5); }
  Object.assign(d, read());
  document.body.style.cssText = paint(chan(d.channel));
  refresh(d); drawList();
  $("#saved").textContent = ""; clearTimeout(saveT); saveT = setTimeout(flush, 500); saving = d.id;
}
async function flush() {
  clearTimeout(saveT);
  if (!saving) return true;
  const i = saving, d = it(i); saving = null; if (!d) return true; sending = i;
  try { await api("/api/save", {id:i, ...Object.fromEntries(["channel","title","description","visibility","publishAt","tags","category","kids","altered","notify"].map(k => [k, d[k] ?? null]))}); if ($("#saved")) $("#saved").textContent = "Saved"; return true; }
  catch (e) { oops(e); return false; } finally { sending = null; }
}
function slots(c) {                              // the channel's next posting times that nothing else is using
  const t = (c.times || "").split(",").map(s => s.trim()).filter(Boolean), out = [];
  const taken = S.items.filter(d => d.id !== sel && d.channel === c.key && d.visibility === "schedule" && d.publishAt).map(d => +new Date(d.publishAt));
  for (let day = 0; day < 14 && out.length < 3; day++) for (const x of t) {
    const [h, m] = x.split(":").map(Number), d = new Date(); d.setDate(d.getDate() + day); d.setHours(h, m, 0, 0);
    if (+d > Date.now() + 9e5 && !taken.some(y => Math.abs(y - d) < 6e4) && out.length < 3) out.push(+d);
  }
  return out;
}
function checks(d) {
  const c = chan(d.channel), a = [], t = (d.title||"").trim(), ds = d.description || "";
  const stop = s => a.push(["stop", s]), warn = s => a.push(["", s]);
  if (!c.connected) stop(`${c.name} isn't connected yet. <button class="link" data-go="channels">Connect it</button>`);
  if (d.missing) stop("The video file is missing.");
  if (meta.broken) stop("This video can't be played, so the file may be damaged.");
  if (!t) stop("Write a title.");
  if (t.length > 100) stop(`The title is ${t.length - 100} characters too long.`);
  if (ds.trim().length > 5000) stop("The description is over 5,000 characters.");
  if (/[<>]/.test(t + ds)) stop("YouTube doesn't allow &lt; or &gt; in the title or description.");
  if (d.visibility === "schedule" && (!d.publishAt || new Date(d.publishAt) < Date.now() + 3e5)) stop("Pick a time at least 5 minutes from now.");
  if (meta.len > 180.5) warn("Over 3 minutes, so YouTube will post it as a normal video, not a Short.");
  else if (meta.len > 60.5) warn(`It's ${len(meta.len)} long. Over a minute, a music claim blocks a Short everywhere.`);
  if (meta.w > meta.h) warn("It's wider than it is tall, so it won't be a Short.");
  if (d.title && /^[\w\- ]+(_edit|_story)$/.test(t)) warn("The title is still the file name.");
  if (!ds.trim()) warn("There's no description.");
  if (/music:/i.test(ds) && /macleod|scott buckley/i.test(ds) && !/creative ?commons|cc-by/i.test(ds)) warn("The free song needs its full credit line in the description.");
  if (posted && (posted.videos||[]).some(v => v.channel === c.key && v.title.trim() === t)) warn(`${esc(c.name)} already has a video with this title.`);
  return a;
}
function refresh(d) {
  const c = chan(d.channel), o = $("#stage .over");
  if (o) { o.querySelector(".who").innerHTML = face(c) + esc(c.name); o.querySelector(".t").textContent = d.title; }
  if ($("#facts")) $("#facts").textContent = meta.len ? `${len(meta.len)} long, ${meta.w} × ${meta.h}, ${mb(d.size)}` : "";
  if (d.state === "posted") { const r = $("#desk"), k = JSON.stringify([d.check, d.videoId, c]); if (r.dataset.k !== k) drawResult(d); return; }
  if (busy(d)) {
    const l = d.live, p = l ? l.sent/l.size : 0; if (!$("#pc")) return;
    $("#pc").textContent = d.state === "waiting" ? "Next in line" : Math.floor(p*100) + "%"; $("#pb").style.width = p*100 + "%";
    const s = l && l.speed ? (l.size - l.sent)/l.speed : 0;
    $("#pt").textContent = d.state === "waiting" ? "Another video is uploading first." : !l ? "Starting." : l.retry ? "The internet dropped. Trying again by itself." :
      l.sent >= l.size ? "Everything is sent. Waiting for YouTube to confirm." : `${mb(l.sent)} of ${mb(l.size)} sent to ${c.name}` + (s ? `, about ${s < 90 ? Math.max(5, Math.round(s/5)*5) + " seconds" : Math.round(s/60) + " minutes"} left` : "");
    return;
  }
  if (!$("#nt")) return;
  $("#nt").textContent = `${(d.title||"").trim().length} / 100`; $("#nt").className = "count" + ((d.title||"").trim().length > 100 ? " bad" : "");
  $("#nd").textContent = `${num((d.description||"").trim().length)} / 5,000`;
  $("#sched").hidden = d.visibility !== "schedule";
  const sl = $("#slots"), sh = slots(c).map(t => `<button class="chip" data-t="${t}">${when(t)}</button>`).join("");
  if (sl.dataset.h !== sh) { sl.dataset.h = sh; sl.innerHTML = sh; sl.querySelectorAll("button").forEach(b => b.onclick = () => { $("#f-at").value = local(+b.dataset.t); changed($("#f-at")); }); }
  const a = checks(d), stop = a.some(x => x[0]);
  let h = (d.state === "failed" || d.state === "paused") && d.error ? `<li class="${d.state === "failed" ? "stop" : ""}"><span>${esc(d.error)}</span></li>` : "";
  h += a.map(([k,s]) => `<li class="${k}"><span>${s}</span></li>`).join("");
  if (!h) h = `<li class="ok"><span>Everything checks out.</span></li>`;
  const ul = $("#checks"); if (ul.dataset.h !== h) { ul.dataset.h = h; ul.innerHTML = h; ul.querySelectorAll("[data-go]").forEach(b => b.onclick = () => show(b.dataset.go)); }
  const b = $("#up"); b.disabled = stop;
  b.textContent = d.state === "paused" ? "Continue the upload" : d.visibility === "schedule" ? `Schedule on ${c.name}` : d.visibility === "public" ? `Upload to ${c.name}` : `Upload to ${c.name} as ${d.visibility}`;
}
async function go() {
  const d = it(sel); $("#up").disabled = true;
  if (!await flush()) return refresh(d);
  try { await api("/api/upload", {id:d.id}); } catch (e) { oops(e); }
  await poll();
}
function drawResult(d) {
  const c = chan(d.channel), k = d.check || {}, el = $("#desk"), later = d.visibility === "schedule" && new Date(d.publishAt) > new Date();
  el.dataset.k = JSON.stringify([d.check, d.videoId, c]);
  const all = k.blocked === "everywhere" || k.rejected;
  const msg = all ? `<p class="bad">YouTube blocked this video${k.rejected ? " (" + esc(k.rejected) + ")" : " in every country"}, usually because of the music or the clip. Open it in Studio to see what was claimed. If it's the song, post a version with free music.</p>`
    : k.blocked ? `<p class="warn">Blocked in ${Array.isArray(k.blocked) ? k.blocked.length + (k.blocked.length === 1 ? " country" : " countries") + ": " + esc(k.blocked.slice(0,12).join(", ")) : "almost every country"}.</p>`
    : k.processing === "gone" ? `<p class="warn">YouTube doesn't show this video any more. It may have been deleted.</p>`
    : k.processing === "succeeded" ? `<p class="good">YouTube finished processing it and hasn't blocked it. Copyright claims can still show up later.</p>`
    : d.outside ? `<p class="dim">This one is on YouTube already, so there is nothing to upload.${d.videoId ? "" : " Its link isn't known yet."}</p>`
    : `<p class="dim">YouTube is processing it. This page checks for blocks for the next 24 hours while the app is open.</p>`;
  el.innerHTML = `<div class="sheet"><div class="result"><h2>${later ? "Scheduled on" : d.outside ? "Already uploaded to" : "Uploaded to"} ${esc(c.name)}</h2><p>${esc(d.title)}</p>${d.note ? `<div class="note">${esc(d.note)}</div>` : ""}
    ${later ? `<p>Goes public ${when(d.publishAt)}. Your laptop can be off by then.</p>` : `<p class="dim">${when(d.postedAt*1000)}${k.views ? `, ${num(k.views)} views` : ""}</p>`}${msg}
    <div class="btns">${d.videoId ? `<button class="plain" data-u="https://www.youtube.com/shorts/${d.videoId}">Watch it</button><button class="plain" data-u="https://studio.youtube.com/video/${d.videoId}/edit">Open in Studio</button>` : ""}<button class="plain" id="rm">Remove from the list</button></div>
    ${d.outside || k.processing === "gone" ? `<p style="margin-top:14px"><button class="link" id="ag">It isn't on YouTube. Put it back in review</button></p>` : ""}</div></div>`;
  if ($("#ag")) $("#ag").onclick = async () => { try { await api("/api/again", {id:d.id}); await poll(); } catch (e) { oops(e); } };
  links(el);
  $("#rm").onclick = async () => { try { await api("/api/remove", {id:d.id}); sel = null; await poll(); toast("Removed from the list. The video stays on YouTube."); } catch (e) { oops(e); } };
}
const links = el => el.querySelectorAll("[data-u]").forEach(b => b.onclick = () => api("/api/open", {url:b.dataset.u}).catch(oops));

/* ---------- analytics ---------- */
let period = +localStorageGet("period") || 28, stat = {}, tabSet = false;
const short = n => n >= 1e6 ? +(n/1e6).toFixed(n < 1e7 ? 1 : 0) + "M" : n >= 1e4 ? +(n/1e3).toFixed(n < 1e5 ? 1 : 0) + "K" : num(Math.round(n));
const dayName = d => new Date(d + "T12:00").toLocaleDateString("en-GB", {day:"numeric", month:"short"});
const pct = x => x == null || !isFinite(x) ? "" : Math.round(x) + "%";
const kept = v => v && v.views ? 100*v.engagedViews/v.views : null;
const SRC = {SHORTS:"Shorts feed", YT_SEARCH:"YouTube search", SUBSCRIBER:"Home and subscriptions", YT_CHANNEL:"Channel pages", YT_OTHER_PAGE:"Other YouTube pages", RELATED_VIDEO:"Suggested videos", EXT_URL:"Other websites",
  NO_LINK_OTHER:"Direct or unknown", NO_LINK_EMBEDDED:"Embedded players", NOTIFICATION:"Notifications", PLAYLIST:"Playlists", HASHTAGS:"Hashtag pages", SOUND_PAGE:"Sound pages", SHORTS_CONTENT_LINKS:"Links in Shorts", VIDEO_REMIXES:"Remixes", END_SCREEN:"End screens", ADVERTISING:"Ads", PROMOTED:"YouTube promotions"};
const land = c => { try { return new Intl.DisplayNames(["en"], {type:"region"}).of(c); } catch { return c; } };
const cur = () => stat[filter + period] || {};
async function loadPosted(fresh) {
  if (!posted) try { posted = await api("/api/posted"); } catch {}
  if (!tabSet && S.channels.length) { tabSet = true; filter = localStorageGet("tab") ?? (S.channels[0]||{}).key ?? ""; if (filter && !S.channels.some(c => c.key === filter)) filter = ""; }
  if (page === "posted") drawPosted(fresh);
  if (!fresh || !S.channels.some(c => c.connected)) return;
  const k = filter, d = period, wait = [api("/api/posted?refresh=1").then(x => posted = x).catch(oops)];
  if (k && chan(k).connected) wait.push(api(`/api/analytics?channel=${k}&days=${d}${fresh === "now" ? "&refresh=1" : ""}`).then(x => stat[k + d] = x).catch(oops));
  await Promise.all(wait);
  if (page === "posted" && filter === k && period === d) drawPosted();
}
function delta(a, b, points) {
  if (b == null || a == null) return "";
  if (points) { const x = Math.round(a - b); return x ? `<small class="${x > 0 ? "good" : "warn"}">${x > 0 ? "+" : "−"}${Math.abs(x)} points</small>` : `<small>no change</small>`; }
  if (!b) return "";
  const x = Math.round(100*(a - b)/b); return x ? `<small class="${x > 0 ? "good" : "warn"}">${x > 0 ? "+" : "−"}${num(Math.abs(x))}%</small>` : `<small>no change</small>`;
}
const tile = (t, v, d, hint) => `<div class="tile" ${hint ? `title="${esc(hint)}"` : ""}><span>${t}</span><strong>${v}</strong>${d || ""}</div>`;
function steps(max) {                             // round numbers for the axis
  const p = 10**Math.floor(Math.log10(Math.max(max, 1) / 3)), u = [1,2,5,10].map(x => x*p).find(x => x*4 >= max) || p*10, one = Math.max(1, u);
  const o = []; for (let x = 0; x < max + one; x += one) { o.push(x); if (x >= max) break; } return o;
}
function dayChart(a) {
  const ax = steps(Math.max(...a.map(d => d.views))), top = ax[ax.length-1] || 1, every = Math.ceil(a.length / 7), best = a.reduce((x,d) => d.views > x.views ? d : x, a[0]);
  return `<div class="plot" role="img" aria-label="Views per day, best day ${dayName(best.day)} with ${num(best.views)}">
    ${ax.map(x => `<div class="gl" style="bottom:${100*x/top}%"><span>${short(x)}</span></div>`).join("")}
    <div class="cols">${a.map((d,i) => `<div class="col" data-tip="${esc(`${dayName(d.day)}|${num(d.views)} views|${pct(kept(d))} kept watching|${pct(d.averageViewPercentage)} watched on average|${d.subscribersGained - d.subscribersLost >= 0 ? "+" : "−"}${Math.abs(d.subscribersGained - d.subscribersLost)} subscribers`)}">
      ${d === best && d.views ? `<em style="bottom:calc(${100*d.views/top}% + 3px)">${short(d.views)}</em>` : ""}<i style="height:${100*d.views/top}%"></i>${(a.length - 1 - i) % every === 0 ? `<b>${dayName(d.day)}</b>` : ""}</div>`).join("")}</div></div>`;
}
function bars(a, name, views) {                // shares of all views, not only of the rows shown
  const all = Math.max(views, a.reduce((x,r) => x + r[1], 0)), big = a.length ? a[0][1] : 1;
  return a.length ? `<div class="bars">${a.map(([k,v]) => `<div data-tip="${esc(`${name(k)}|${num(v)} views`)}"><span>${esc(name(k))}</span><i><u style="width:${100*v/big}%"></u></i><b>${v/all < .005 ? "<1%" : pct(100*v/all)}</b></div>`).join("")}</div>` : `<p class="dim">No numbers yet.</p>`;
}
function drawPosted(loading) {
  const el = $("#posted"), on = S.channels.filter(c => c.connected), have = posted && (posted.videos||[]).length, c = filter ? chan(filter) : null, a = c ? cur() : {}, top = el.scrollTop;
  if (!on.length && !have) {
    el.innerHTML = `<div class="empty"><h1>How your channels are doing</h1><p>Connect a channel and this page shows its views per day, how much of each video people watch, where they come from, and a warning if YouTube blocked something.</p><div class="btns"><button class="plain">Set up channels</button></div></div>`;
    el.querySelector("button").onclick = () => show("channels"); return;
  }
  el.style.cssText = c ? paint(c) : "";
  posted = posted || {}; const v = (posted.videos||[]).filter(x => !c || x.channel === c.key), sum = v.reduce((n,x) => n + x.views, 0), t = a.total, b = a.before, V = a.videos || {}, deep = c && t;
  const api2 = c && c.project ? "?project=" + encodeURIComponent(c.project) : "";
  const warn = !c ? "" : !c.connected ? `<div class="notice"><p>${esc(c.name)} isn't connected, so there are no numbers for it yet.</p><button class="plain" data-goch>Connect it</button></div>`
    : a.need === "enable" ? `<div class="notice"><p>One switch is missing. Turn on YouTube Analytics API in your Google project, wait a minute, then press Update. Until then you only see the live view counts.</p><button class="plain" data-u="https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com${api2}">Turn it on</button></div>`
    : a.need === "permission" ? `<div class="notice"><p>The app may not read this channel's analytics yet. Connect it again and tick all the boxes.</p><button class="plain" data-goch>Connect again</button></div>`
    : a.error ? `<div class="notice"><p>${esc(a.error)}</p></div>` : "";
  el.innerHTML = `<div class="wrap"><div class="filter tabs">${S.channels.map(x => `<button data-f="${x.key}" style="--c:${x.colour}" aria-pressed="${filter === x.key}"><i class="dot"></i>${esc(x.name)}</button>`).join("")}<button data-f="" aria-pressed="${!filter}">All channels</button></div>
    <div class="head"><div><h1>${c ? `${num(sum)} views on ${esc(c.name)}` : `${num(sum)} views on ${v.length} videos`}</h1>
      <p>${c && a.now ? `${num(a.now.subscribers)} subscribers, ${v.length} videos. ` : ""}${loading ? "Getting the newest numbers." : posted.at ? "Live count from " + when(posted.at*1000) + "." : ""}</p></div>
      <div class="btns">${c ? `<div class="seg small" role="group" aria-label="Period">${[7,28,90].map(d => `<button data-d="${d}" aria-pressed="${period === d}">${d} days</button>`).join("")}</div>` : ""}<button class="plain" id="again" ${loading ? "disabled" : ""}>Update</button></div></div>
    ${warn}${(posted.errors||[]).map(e => `<p class="warn" style="margin-bottom:10px">${esc(e)}</p>`).join("")}
    ${deep ? `<p class="dim" style="margin-bottom:12px">${dayName(a.from)} to ${dayName(a.to)}${b ? `, compared with the ${a.days} days before` : ""}. YouTube's detailed numbers are 2 to 3 days behind the live count.</p>
    <div class="tiles">${tile("Views", short(t.views), delta(t.views, b && b.views))}
      ${tile("Kept watching", pct(kept(t)), delta(kept(t), b && kept(b), 1), "Of all the times a video started, how often people stayed instead of swiping on right away.")}
      ${tile("Average watched", pct(t.averageViewPercentage), delta(t.averageViewPercentage, b && b.averageViewPercentage, 1), "How much of a video people watch on average. Over 100% means they watch it again.")}
      ${tile("New subscribers", (t.subscribersGained - t.subscribersLost < 0 ? "−" : "") + short(Math.abs(t.subscribersGained - t.subscribersLost)), b ? delta(t.subscribersGained - t.subscribersLost, b.subscribersGained - b.subscribersLost) : "")}
      ${tile("Hours watched", short(t.estimatedMinutesWatched/60), delta(t.estimatedMinutesWatched, b && b.estimatedMinutesWatched))}</div>
    <section class="panel"><h2>Views per day</h2>${dayChart(a.daily)}</section>
    <div class="pair"><section class="panel"><h2>Where viewers come from</h2>${bars((a.traffic||[]).slice(0,6), k => SRC[k] || k.toLowerCase().replace(/_/g, " "), t.views)}</section>
      <section class="panel"><h2>Top countries</h2>${bars(a.countries||[], land, t.views)}</section></div>` : c && c.connected && !loading && !a.need && !a.error && a.at ? `<div class="notice"><p>YouTube has no detailed numbers for this channel yet. They appear 2 to 3 days after the first views.</p></div>` : ""}
    <h2 class="sec">Videos</h2>${deep ? `<p class="dim" style="margin-bottom:6px">Press a video to see where people stop watching.</p>` : ""}
    <table><thead><tr><th colspan="2">Video</th><th class="num">Views now</th><th class="num">Gained</th>${deep ? `<th class="num">Kept watching</th><th class="num">Average watched</th><th class="num hidesm">New subs</th>` : ""}<th class="num hidesm">Likes</th><th class="num hidesm">Comments</th></tr></thead><tbody>
    ${v.map(x => { const k = chan(x.channel), m = V[x.id], w = x.blocked === "everywhere" || x.rejected ? ["bad","Blocked in every country"] : x.blocked ? ["warn", "Blocked in some countries"] : x.scheduled ? ["", "Goes public " + when(x.published)] : x.privacy !== "public" ? ["warn", x.privacy === "private" ? "Private" : "Unlisted"] : null;
      return `<tr><td class="pic">${x.thumb ? `<img src="${esc(x.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</td><td><div class="t">${c ? "" : `<i class="dot" style="--c:${k.colour}"></i>`}<button class="link" style="text-align:left" data-v="${x.id}">${esc(x.title)}</button></div><small class="${w ? w[0] : ""}">${w ? w[1] : (c ? "" : esc(k.name) + ", ") + when(x.published)}</small></td>
      <td class="num views">${num(x.views)}</td><td class="num ${x.gained && x.gained.views ? "good" : "dim"}">${x.gained ? `+${num(x.gained.views)}<small>in ${Math.max(1,x.gained.hours)} h</small>` : ""}</td>
      ${deep ? `<td class="num">${m ? pct(kept(m)) : ""}</td><td class="num">${m ? pct(m.averageViewPercentage) : ""}</td><td class="num hidesm">${m ? num(m.subscribersGained) : ""}</td>` : ""}<td class="num hidesm">${num(x.likes)}</td><td class="num hidesm">${num(x.comments)}</td></tr>`; }).join("")}</tbody></table>
    ${deep ? `<details class="more"><summary>Numbers per day</summary><table><thead><tr><th>Day</th><th class="num">Views</th><th class="num">Kept watching</th><th class="num">Average watched</th><th class="num">New subs</th><th class="num">Likes</th></tr></thead><tbody>${a.daily.slice().reverse().map(d => `<tr><td>${dayName(d.day)}</td><td class="num">${num(d.views)}</td><td class="num">${pct(kept(d))}</td><td class="num">${d.views ? pct(d.averageViewPercentage) : ""}</td><td class="num">${d.subscribersGained - d.subscribersLost}</td><td class="num">${num(d.likes)}</td></tr>`).join("")}</tbody></table></details>` : ""}</div>`;
  el.scrollTop = top; links(el); tips(el);
  $("#again").onclick = () => loadPosted("now");
  el.querySelectorAll("[data-goch]").forEach(b => b.onclick = () => show("channels"));
  el.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { filter = b.dataset.f; localStorageSet("tab", filter); loadPosted(true); });
  el.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { period = +b.dataset.d; localStorageSet("period", period); loadPosted(true); });
  el.querySelectorAll("[data-v]").forEach(b => b.onclick = () => oneVideo((posted.videos||[]).find(x => x.id === b.dataset.v)));
}
function tips(root) {                             // one tooltip for every chart
  let t = $("#tip"); if (!t) { t = document.createElement("div"); t.id = "tip"; } const host = root.closest("dialog") || document.body; if (t.parentNode !== host) host.append(t);          // a dialog covers everything outside it
  const put = (e, h) => { t.innerHTML = h.split("|").map((x,i) => i ? `<div>${esc(x)}</div>` : `<b>${esc(x)}</b>`).join(""); t.className = "on"; const w = t.offsetWidth, hh = t.offsetHeight; t.style.left = Math.min(innerWidth - w - 8, Math.max(8, e.clientX + 14)) + "px"; t.style.top = Math.max(8, e.clientY - hh - 12) + "px"; };
  root.querySelectorAll("[data-tip]").forEach(x => { x.onmousemove = e => put(e, x.dataset.tip); x.onmouseleave = () => t.className = ""; });
  return {put, hide: () => t.className = ""};
}
async function oneVideo(x) {
  const g = $("#vidDlg"), m = (cur().videos||{})[x.id], c = chan(x.channel), sec = (/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(x.length||"") || []).slice(1).reduce((n,p) => n*60 + (+p||0), 0);
  g.style.cssText = paint(c);
  g.innerHTML = `<h1 style="font-size:27px">${esc(x.title)}</h1><p class="dim" style="margin-top:6px">${num(x.views)} views now${m ? `, ${pct(kept(m))} kept watching, ${pct(m.averageViewPercentage)} watched on average` : ""}</p>
    <div id="curve" style="margin:18px 0 8px"><p class="dim">${c.connected ? "Getting the numbers from YouTube." : "Connect the channel to see where people stop watching."}</p></div>
    <div class="btns" style="margin-top:16px"><button class="plain" data-u="https://www.youtube.com/shorts/${x.id}">Watch it</button><button class="plain" data-u="https://studio.youtube.com/video/${x.id}/analytics">Open in Studio</button><button class="plain" id="vx">Close</button></div>`;
  g.showModal(); links(g); $("#vx").onclick = () => g.close(); g.onclose = () => { if ($("#tip")) $("#tip").className = ""; };
  if (!c.connected) return;
  let p; try { p = (await api(`/api/retention?channel=${x.channel}&id=${x.id}`)).points; } catch (e) { if ($("#curve")) $("#curve").innerHTML = `<p class="warn">${esc(e.message)}</p>`; return; }
  if (!$("#curve")) return;
  if (p.length < 5) { $("#curve").innerHTML = `<p class="dim">YouTube has no watch curve for this video yet. It needs more views, or 2 to 3 more days.</p>`; return; }
  const W = 620, H = 210, L = 44, B = 26, hi = Math.max(1, ...p.map(q => q[1])), ax = steps(hi*100), top = ax[ax.length-1]/100, X = r => L + (W - L - 10)*r, Y = y => 8 + (H - B - 8)*(1 - y/top), at = r => sec ? len(r*sec) : pct(r*100);
  const near = r => p.reduce((q,z) => Math.abs(z[0]-r) < Math.abs(q[0]-r) ? z : q), three = near(sec ? Math.min(1, 3/sec) : .1), end = p[p.length-1];
  let drop = null; for (let i = 0; i < p.length; i++) { const j = p.findIndex(q => q[0] >= p[i][0] + .06); if (j > 0 && p[i][0] > (sec ? 3/sec : .1) && (!drop || p[i][1] - p[j][1] > drop[2])) drop = [p[i][0], p[j][0], p[i][1] - p[j][1]]; }
  $("#curve").innerHTML = `<h2>How many are still watching</h2><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Watch curve">${ax.map(v => `<line x1="${L}" x2="${W-10}" y1="${Y(v/100)}" y2="${Y(v/100)}" stroke="#4a4f56"/><text x="${L-7}" y="${Y(v/100)+4}" text-anchor="end">${v}%</text>`).join("")}
    ${[0,.25,.5,.75,1].map(r => `<text x="${X(r)}" y="${H-6}" text-anchor="${r === 1 ? "end" : r ? "middle" : "start"}">${at(r)}</text>`).join("")}
    <polyline points="${p.map(q => X(q[0]) + "," + Y(q[1])).join(" ")}" fill="none" stroke="var(--c2)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><g id="cross" visibility="hidden"><line y1="8" y2="${H-B}" stroke="#b6bcc4"/><circle r="5" fill="var(--c2)" stroke="#2e3135" stroke-width="2"/></g><rect x="${L}" y="0" width="${W-L-10}" height="${H-B}" fill="transparent" id="hit"/></svg>
    <p style="margin-top:8px">After ${sec ? "3 seconds" : "the start"}: ${pct(three[1]*100)}. At the end: ${pct(end[1]*100)}.${drop && drop[2] > .03 ? ` The biggest drop after the opening is between ${at(drop[0])} and ${at(drop[1])}.` : ""}</p>${hi > 1.02 ? `<p class="dim">Over 100% means people watched that part again.</p>` : ""}`;
  const svg = $("#curve svg"), tp = tips(g);
  $("#hit").onmousemove = e => { const b = svg.getBoundingClientRect(), q = near(((e.clientX - b.left)*W/b.width - L)/(W - L - 10)), z = $("#cross"); z.setAttribute("visibility","visible"); z.children[0].setAttribute("x1", X(q[0])); z.children[0].setAttribute("x2", X(q[0])); z.children[1].setAttribute("cx", X(q[0])); z.children[1].setAttribute("cy", Y(q[1])); tp.put(e, `${at(q[0])}|${pct(q[1]*100)} still watching`); };
  $("#hit").onmouseleave = () => { $("#cross").setAttribute("visibility","hidden"); tp.hide(); };
}

/* ---------- free up space ---------- */
let room = null, chosen = new Set();
const gb = n => n >= 1e9 ? (n/1073741824).toFixed(1) + " GB" : Math.round(n/1048576) + " MB";
const GROUPS = [
  ["uploaded", "Already uploaded", "These stay on YouTube. Only the file on your laptop goes."],
  ["sources", "Original clips in edithere", "Keep the ones you still want to edit."],
  ["other", "Other versions and songs", "Never uploaded. Older edits, copies with other music, and your song videos."]];
async function loadSpace() {
  if (!room) $("#space").innerHTML = `<div class="wrap"><p class="dim">Looking at your videos.</p></div>`;
  try { room = await api("/api/space"); } catch (e) { oops(e); return; }
  chosen = new Set(room.videos.map(v => v.path).filter(p => chosen.has(p)));
  if (page === "space") drawSpace();
}
function drawSpace() {
  const el = $("#space"), all = room.videos.reduce((a,v) => a + v.size, 0) + room.waitingSize, top = el.scrollTop, week = Date.now()/1000 - 7*86400;
  el.innerHTML = `<div class="wrap"><div class="head"><div><h1>Your videos use ${gb(all)}</h1><p>${room.free ? gb(room.free) + " free on this disk. " : ""}Pick what you don't need any more.</p></div></div>
    ${GROUPS.map(([k, name, hint]) => { const a = room.videos.filter(v => v.group === k); if (!a.length) return "";
      const old = a.filter(v => v.at < week);
      return `<section class="group"><div class="top2"><div><h2>${name}, ${gb(a.reduce((x,v) => x + v.size, 0))}</h2><p class="dim">${hint}</p></div>
        <div>${old.length && old.length < a.length ? `<button class="link" data-old="${k}">Older than a week</button>` : ""}<button class="link" data-all="${k}">Select all</button></div></div>
        ${a.map(v => `<label class="file"><input type="checkbox" data-p="${room.videos.indexOf(v)}" ${chosen.has(v.path) ? "checked" : ""}><span><b>${esc(v.name)}</b><small>${esc(v.folder)}${v.blocked ? `, <span class="warn">has a block on YouTube</span>` : ""}</small></span>
          <small>${k === "uploaded" ? "uploaded " : ""}${new Date(v.at*1000).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</small><span class="num">${gb(v.size)}</span></label>`).join("")}</section>`; }).join("")}
    ${room.videos.length ? "" : `<p class="dim">There are no videos to delete.</p>`}
    ${room.waiting ? `<p class="dim" style="margin-bottom:24px">${room.waiting === 1 ? "1 video in review isn't" : room.waiting + " videos in review aren't"} shown here, so you can't delete ${room.waiting === 1 ? "it" : "them"} by mistake.</p>` : ""}</div>
    <div class="sweep"><span id="sum"></span><button class="danger" id="del">Delete</button></div>`;
  el.scrollTop = top;
  el.querySelectorAll("[data-p]").forEach(b => b.onchange = () => { const p = room.videos[b.dataset.p].path; b.checked ? chosen.add(p) : chosen.delete(p); sums(); });
  const pickAll = (k, f) => { const a = room.videos.filter(v => v.group === k && f(v)), on = !a.every(v => chosen.has(v.path)); a.forEach(v => on ? chosen.add(v.path) : chosen.delete(v.path)); drawSpace(); };
  el.querySelectorAll("[data-all]").forEach(b => b.onclick = () => pickAll(b.dataset.all, () => true));
  el.querySelectorAll("[data-old]").forEach(b => b.onclick = () => pickAll(b.dataset.old, v => v.at < week));
  $("#del").onclick = askDelete; sums();
}
const picked = () => room.videos.filter(v => chosen.has(v.path));
const vids = n => n === 1 ? "1 video" : n + " videos";
function sums() {
  const a = picked(), s = a.reduce((x,v) => x + v.size, 0);
  $("#sum").textContent = a.length ? `${vids(a.length)} selected, ${gb(s)}` : "Nothing selected"; $("#del").disabled = !a.length;
  $("#del").textContent = a.length ? `Delete ${vids(a.length)}` : "Delete";
  document.querySelectorAll("[data-all]").forEach(b => { const g = room.videos.filter(v => v.group === b.dataset.all); b.textContent = g.every(v => chosen.has(v.path)) ? "Select none" : "Select all"; });
}
function askDelete() {
  const a = picked(), s = gb(a.reduce((x,v) => x + v.size, 0)), never = a.filter(v => v.group !== "uploaded").length, g = $("#delDlg");
  g.innerHTML = `<h1 id="delTitle">Delete ${vids(a.length)} (${s})?</h1>
    <div class="items" style="max-height:32vh">${a.map(v => `<div class="dim" style="padding:3px 0">${esc(v.name)}</div>`).join("")}</div>
    <p style="margin-top:14px">Nothing on YouTube changes.${never ? ` <span class="warn">${never === a.length ? (never === 1 ? "This one was" : "These were") : never + (never === 1 ? " of these was" : " of these were")} never uploaded from here, so ${never === 1 ? "it has" : "they have"} no copy on YouTube.</span>` : ""}</p>
    <label class="tick" style="margin:14px 0"><input type="checkbox" id="ever"><span>Delete for good<small>Skips the Recycle Bin. The space is free right away, but you can't get the videos back.</small></span></label>
    <div class="btns"><button class="danger" id="yes">Move to the Recycle Bin</button><button class="plain" id="no">Cancel</button></div>`;
  g.showModal(); $("#no").focus();
  $("#no").onclick = () => g.close();
  $("#ever").onchange = e => $("#yes").textContent = e.target.checked ? "Delete for good" : "Move to the Recycle Bin";
  $("#yes").onclick = async () => {
    const forever = $("#ever").checked; $("#yes").disabled = $("#no").disabled = true; $("#yes").textContent = "Deleting";
    document.querySelectorAll("#stage video,#list video").forEach(v => { v.removeAttribute("src"); v.load(); });          // let go of the files
    $("#list").dataset.sig = ""; drawn = "";
    try {
      const r = await api("/api/delete", {paths:a.map(v => v.path), forever}); chosen.clear(); g.close();
      if (r.failed.length) toast(`${r.gone ? vids(r.gone) + " deleted. " : ""}Couldn't delete: ${r.failed.join(", ")}`);
      else if (forever) toast(`Deleted. ${gb(r.size)} is free again.`);
      else toast(`Moved to the Recycle Bin. Empty it to get the ${gb(r.size)} back.`, "Open the bin", () => api("/api/show", {bin:true}).catch(oops));
    } catch (e) { g.close(); oops(e); }
    await loadSpace(); poll();
  };
}

/* ---------- channels ---------- */
let guide = false;
function drawChannels() {
  const el = $("#channels"), G = "https://console.cloud.google.com/", lk = (u, t) => `<button class="link" data-u="${G}${u}">${t}</button>`;
  const pj = S.project ? "?project=" + encodeURIComponent(S.project) : "", done = S.google && S.channels.every(c => c.connected);
  el.innerHTML = `<div class="wrap"><div class="setup"><h2>${S.google ? "Google file added" : "Step 1: get your Google file (one time)"}</h2>
    ${S.google && !guide ? `<p class="dim" style="margin-top:6px">${S.project ? "Project: " + esc(S.project) + ". " : ""}<button class="link" id="again2">Show the steps again, or add another Google file</button></p>` : `
    <ol><li><b>Put two small pages online.</b> Google asks for them. On <button class="link" data-u="https://github.com/new">GitHub</button> make a public repository called <b>yourname.github.io</b> (your exact GitHub user name). Upload the two files from this <button class="link" id="gp">folder</button>. After a minute or two, https://yourname.github.io opens.</li>
    <li>${lk("auth/branding","Open Branding")} in the project you made for the trend report. If you see Get started, press it: any app name, your email, audience <b>External</b>. Then fill in:<br>Home page: https://yourname.github.io/<br>Privacy policy: https://yourname.github.io/privacy.html<br>Authorized domain: yourname.github.io<br>Leave the logo and terms empty and press <b>Save</b>.</li>
    <li>${lk("auth/audience","Open Audience")} and press <b>Publish app</b>. Without this, Google signs you out every 7 days.</li>
    <li>${lk("auth/clients/create","Create a client")}. Type: <b>Desktop app</b>. Press Create, then <b>Download JSON</b>.</li>
    <li>Drop that file here. Its name starts with client_secret. Don't send it to anyone.</li></ol>
    <div class="drop" id="drop"><button class="plain" id="gf">Choose the file</button><span class="dim">or drop it here</span><input type="file" id="gi" accept=".json,application/json" hidden></div>`}</div>
    ${done ? "" : `<div class="setup"><h2>Step 2: turn on two switches</h2><p class="dim" style="margin:6px 0 12px">Press <b>Enable</b> on both pages. ${S.google ? "The links open your project." : "Do step 1 first, then these links open the right project."}</p>
      <div class="btns"><button class="plain" data-u="${G}apis/library/youtube.googleapis.com${pj}" ${S.google ? "" : "disabled"}>YouTube Data API v3 (uploads)</button><button class="plain" data-u="${G}apis/library/youtubeanalytics.googleapis.com${pj}" ${S.google ? "" : "disabled"}>YouTube Analytics API (analytics)</button></div></div>`}
    <div class="head"><div><h1>${done ? "Your channels" : "Step 3: connect each channel"}</h1><p>Every channel keeps its own options. New videos start with them, and you can still change each video.</p></div><button class="plain" id="newc">Add another channel</button></div>
    ${S.channels.map(card).join("")}
    <p class="dim">When Google says it hasn't verified this app, press Advanced, then Go to (your app name). That is normal: the app is yours. If you see client_user_mismatch, the file comes from Google's Personal mode, which can't be used with most YouTube channels. Use the steps above instead. <button class="link" id="lg">Open log folder</button></p></div>`;
  links(el);
  if ($("#gp")) $("#gp").onclick = () => api("/api/show", {pages:true}).catch(oops);
  $("#lg").onclick = () => api("/api/show", {log:true}).catch(oops);
  $("#newc").onclick = () => api("/api/newchannel", {}).then(poll).then(() => { drawChannels(); el.scrollTo(0, 1e6); }).catch(oops);
  if ($("#again2")) $("#again2").onclick = () => { guide = true; drawChannels(); };
  const dz = $("#drop");
  if (dz) {
    const take = async f => { if (!f) return; try { if (f.size > 1e5) throw new Error("That isn't the Google file. Its name starts with client_secret."); await api("/api/google", await f.text(), {raw:true}); guide = false; await poll(); drawChannels(); toast("Google file added. Now turn on the two switches."); } catch (e) { oops(e); } };
    $("#gf").onclick = () => $("#gi").click(); $("#gi").onchange = e => take(e.target.files[0]);
    dz.ondragover = e => { e.preventDefault(); e.stopPropagation(); dz.classList.add("over"); }; dz.ondragleave = () => dz.classList.remove("over");
    dz.ondrop = e => { e.preventDefault(); e.stopPropagation(); dz.classList.remove("over"); document.body.classList.remove("dragging"); take(e.dataTransfer.files[0]); };
  }
  el.querySelectorAll(".chan").forEach(b => {
    const key = b.dataset.key, q = s => b.querySelector(s);
    q("[data-con]").onclick = () => api("/api/connect", {channel:key}).then(() => toast("Sign in in the browser tab that just opened, then come back here.")).catch(oops);
    if (q("[data-dis]")) q("[data-dis]").onclick = () => api("/api/disconnect", {channel:key}).then(poll).then(() => { drawChannels(); toast("Disconnected. To remove the app's access completely, use your Google account's security page."); }).catch(oops);
    b.querySelectorAll(".right input,.right select,.right textarea").forEach(x => x.addEventListener("change", async () => {
      const v = {key, name:q("[data-n=name]").value, colour:q("[data-n=colour]").value, visibility:q("[data-n=visibility]").value, times:q("[data-n=times]").value, category:q("[id$=-cat]").value,
        tags:q("[data-n=tags]").value, ending:q("[data-n=ending]").value, kids:q("[id$=kids]").checked, altered:q("[id$=alt]").checked, notify:q("[id$=note]").checked};
      try { await api("/api/channel", v); await poll(); b.style.cssText = paint(chan(key)); q("h2").textContent = chan(key).name; q("[data-n=times]").value = chan(key).times; toast("Saved."); } catch (e) { oops(e); }
    }));
  });
}
function card(c) {
  const p = c.key + "-";
  return `<section class="chan" data-key="${c.key}" style="${paint(c)}"><div class="left">${face(c)}<h2>${esc(c.name)}</h2><p>${c.connected ? "Connected" + (c.youtubeName ? " to " + esc(c.youtubeName) : "") : "Not connected"}</p>
    <button class="plain" data-con ${S.google ? "" : "disabled"}>${c.connected ? "Connect again" : "Connect"}</button>${c.connected ? `<button class="link" data-dis style="text-align:left">Disconnect</button>` : S.google ? "" : "<small>Add the Google file first.</small>"}</div>
  <div class="right"><div class="field"><label for="${p}n">Name and colour</label><div class="two"><input type="text" id="${p}n" data-n="name" value="${esc(c.name)}"><input type="color" data-n="colour" value="${c.colour}" aria-label="Colour"></div></div>
    <div class="field"><label for="${p}v">Post new videos as</label><select id="${p}v" data-n="visibility">${VIS.map(([k,t]) => `<option value="${k}" ${k === c.visibility ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    <div class="field"><label for="${p}t">Posting times</label><input type="text" id="${p}t" data-n="times" value="${esc(c.times)}" placeholder="09:00, 19:00"><p class="hint">Gives you one-click times when you schedule.</p></div>
    <div class="field"><label for="${p}cat">Category</label>${cats(p + "cat", c.category)}</div>
    <div class="field wide"><label for="${p}e">Add to the end of every description</label><textarea id="${p}e" data-n="ending" rows="2" placeholder="Hashtags, links, credits">${esc(c.ending)}</textarea></div>
    <div class="field wide"><label for="${p}g">Tags <span class="count">separated by commas</span></label><input type="text" id="${p}g" data-n="tags" value="${esc(c.tags)}"></div>
    <div class="wide">${ticks(c, p)}</div></div></section>`;
}

/* ---------- add ---------- */
async function openAdd() {
  const g = $("#addDlg"); let f = [];
  try { f = await api("/api/found"); } catch (e) { return oops(e); }
  g.innerHTML = `<div class="head" style="margin:0"><h1 id="addTitle">Add a video</h1><form method="dialog"><button class="plain">Close</button></form></div>
    <p class="dim" style="margin:8px 0 14px">Pick a finished edit, or choose any video from your laptop. You can also drop one anywhere on this window.</p>
    <button class="plain" id="af">Choose a file</button><input type="file" id="ai" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm" hidden>
    <div class="items">${f.map((x,i) => `<button data-i="${i}"><span>${esc(x.name)}</span><small>${esc(x.folder)}, ${new Date(x.at*1000).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}</small></button>`).join("")}</div>`;
  g.showModal();
  $("#af").onclick = () => $("#ai").click(); $("#ai").onchange = e => { g.close(); send(e.target.files[0]); };
  g.querySelectorAll("[data-i]").forEach(b => b.onclick = async () => {
    const x = f[b.dataset.i];
    try { const r = await api("/api/add", {path:x.path, channel: /story/i.test(x.folder) ? "dealbusted" : undefined}); g.close(); sel = r.id; await show("review"); await poll(); } catch (e) { oops(e); }
  });
}
async function send(f) {
  if (!f) return;
  if (!/\.(mp4|mov|m4v|webm)$/i.test(f.name)) return toast("That isn't a video. Use an .mp4, .mov or .webm file.");
  toast("Copying " + f.name);
  try { const r = await api("/api/file", f, {raw:true, headers:{"X-Name":encodeURIComponent(f.name)}}); await flush(); sel = r.id; await show("review"); await poll(); toast("Added. Check the title and channel."); } catch (e) { oops(e); }
}
$("#addBtn").onclick = openAdd;
let deep = 0;
addEventListener("dragenter", e => { if (e.dataTransfer.types.includes("Files")) { deep++; if (page !== "channels") document.body.classList.add("dragging"); } });
addEventListener("dragleave", () => { if (--deep <= 0) { deep = 0; document.body.classList.remove("dragging"); } });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); deep = 0; document.body.classList.remove("dragging"); if (page !== "channels") send(e.dataTransfer.files[0]); });

/* ---------- pages ---------- */
async function show(p) {
  await flush(); page = p;
  for (const x of ["review","posted","channels","space"]) $("#" + x).hidden = x !== p;
  document.querySelectorAll("[data-page]").forEach(b => b.dataset.page === p ? b.setAttribute("aria-current","page") : b.removeAttribute("aria-current"));
  const v = $("#stage video"); if (v && p !== "review") v.pause();
  if (p === "posted") poll().then(() => { if (page === "posted") loadPosted(true); });
  if (p === "channels") drawChannels();
  if (p === "space") loadSpace();
  if (p === "review") draw();
}
document.querySelectorAll("[data-page]").forEach(b => b.onclick = () => show(b.dataset.page));
let lastCon = "";
async function poll() {
  let n; const wasSending = saving || sending;
  try { n = await api("/api/state"); $("#offline").hidden = true; } catch (e) { if (e.message === "offline") $("#offline").hidden = false; else if (e.message === "Not found" && !saving) location.reload(); return; }
  const mine = (saving || wasSending) && it(saving || wasSending);
  if (mine) n.items = n.items.map(d => d.id === mine.id ? {...d, ...Object.fromEntries(["channel","title","description","visibility","publishAt","tags","category","kids","altered","notify"].map(k => [k, mine[k]]))} : d);
  const cur = it(sel), nw = n.items.find(d => d.id === sel);
  if (cur && nw && !saving && !wasSending && !busy(nw) && nw.state !== "posted" && ["title","description","channel"].some(k => (cur[k]||"") !== (nw[k]||""))) drawn = "";   // changed from outside
  S = n;
  if (page === "review") draw();
  const con = S.google + S.channels.map(c => c.key + c.connected + c.avatar).join();
  if (page === "channels" && lastCon && con !== lastCon) { drawChannels(); toast("Your channels are up to date."); }
  if (page === "posted" && lastCon && con !== lastCon) loadPosted(true);
  lastCon = con;
}
addEventListener("beforeunload", () => { if (saving) flush(); });
(async function loop() { await poll(); setTimeout(loop, S.items.some(busy) ? 700 : 2500); })();
loadPosted(false);
