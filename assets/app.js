/* The page. Two ways to run:
   - live: api.php answers, so orders and follow-up notes come from the server and are shared by the whole team;
   - file: there is no api.php (GitHub Pages, a local copy), so a CSV is uploaded and notes stay in this browser. */
"use strict";
const {CONFIG, STATUS} = Core;
const POLL_MS = 15000, PAGE = 60, SAVE_MS = 700;
const $ = s => document.querySelector(s);

const S = {
  live: false, user: null, rev: 0, sync: null, online: true,
  orders: new Map(),
  tickets: new Map(),     // code -> its tickets, the oldest first
  drafts: new Map(),      // code -> Map(person -> what they typed and did not send)
  owners: new Map(),      // code -> who looks after it
  typed: new Map(),       // code -> what was typed here and is not on the server yet
  outbox: new Map(),      // uid -> a ticket on its way to the server
  people: [], online: [], quick: CONFIG.quick,
  f: {tab: "follow", view: "all", search: "", status: "", action: "", owner: "", gov: "", courier: "", from: "", to: ""},
  limit: PAGE, period: 90, fileName: ""
};
const rows = new Map();   // code -> row object, kept so a refresh never replaces a field someone is typing in

/* ---------- small helpers ---------- */
function el(tag, props, ...kids){
  const e = document.createElement(tag);
  for (const k in props || {}){
    const v = props[k];
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k in e && k !== "list" && k !== "role") e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false && x !== ""));
  return e;
}
const ar = t => el("span", {class: "ar"}, t);
const num = n => Number(n || 0).toLocaleString("en-US");
/** "Black · XL", each part in its own direction so Arabic and English do not mix. */
const parts = (...x) => x.filter(Boolean).flatMap((t, i) => i ? [" · ", el("bdi", {}, t)] : [el("bdi", {}, t)]);
const pct = x => x == null ? "–" : Math.round(x * 100) + "%";
function flash(msg, button, onclick){
  const e = $("#flash"); e.replaceChildren(msg, ...(button ? [el("button", {onclick: () => { e.classList.remove("on"); onclick(); }}, button)] : [])); e.classList.add("on");
  clearTimeout(flash.t); flash.t = setTimeout(() => e.classList.remove("on"), button ? 6000 : 2200);
}
const fmtDay = d => d ? d.toLocaleDateString("en-GB", {day: "numeric", month: "short"}) : "";
const fmtTime = d => d ? d.toLocaleString("en-GB", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"}) : "";
function ago(sec){
  const s = Math.max(0, Date.now() / 1000 - sec);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return fmtDay(new Date(sec * 1000));
}
function store(key, value){ // true only when the browser really kept it
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); return true; } catch (e){ return false; }
}
function load(key){ try { return JSON.parse(localStorage.getItem(key)); } catch (e){ return null; } }
async function copy(text, done){
  try { await navigator.clipboard.writeText(text); flash(done); }
  catch (e){ flash("Could not copy. Allow clipboard access for this site."); }
}
function download(name, lines){
  const a = el("a", {href: URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\r\n")], {type: "text/csv;charset=utf-8"})), download: name});
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- server ---------- */
class ApiError extends Error { constructor(status, data){ super(data && data.error || "http_" + status); this.status = status; this.data = data || {}; } }
async function api(path, body, keepalive){
  const r = await fetch("api.php?a=" + path, body === undefined ? {cache: "no-store", credentials: "same-origin"} :
    {method: "POST", credentials: "same-origin", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body), keepalive: !!keepalive});
  if (!(r.headers.get("content-type") || "").includes("application/json")) throw new ApiError(r.status, {error: "no_api"});
  const data = await r.json();
  if (!r.ok) throw new ApiError(r.status, data);
  return data;
}

/* ---------- start, sign in ---------- */
function show(id){ for (const x of ["boot", "auth", "app"]) $("#" + x).hidden = x !== id; $("#meta").hidden = id !== "app"; }

async function start(){
  const m = location.hash.match(/^#invite=([0-9a-f]+)$/);
  if (m){ history.replaceState(null, "", location.pathname); return invite(m[1]); }
  try { S.user = await api("me"); S.live = true; }
  catch (e){
    if (e.status === 401) return signIn();
    if (e instanceof ApiError && (e.message === "no_api" && e.status < 500)) return openFileMode();
    $("#boot").replaceChildren(el("p", {}, "The server did not answer. Trying again… ", ar("السيرفر مش بيرد، بنحاول تاني")));
    return setTimeout(start, 5000);
  }
  S.user.must_change ? newPassword() : openLive();
}
// a sign-up link pasted into a tab that already shows the sign-in page only changes the part after #
window.addEventListener("hashchange", () => { if (location.hash.startsWith("#invite=")) location.reload(); });
let authSubmit = null;
/** kind: "in" = name and password, "new" = choose a password, "change" = the same, after giving the current one */
function authView(title, hint, kind, submit){
  const isInvite = kind !== "in";
  show("auth");
  $("#authTitle").textContent = title; $("#authHint").textContent = hint;
  $("#nameField").hidden = isInvite; $("#againField").hidden = !isInvite; $("#oldField").hidden = kind !== "change";
  $("#passLabel").replaceChildren(isInvite ? "New password " : "Password ", ar(isInvite ? "كلمة السر الجديدة" : "كلمة السر"));
  $("#authPass").autocomplete = isInvite ? "new-password" : "current-password";
  $("#authGo").textContent = isInvite ? "Save and open the dashboard" : "Sign in";
  $("#authPass").value = $("#authAgain").value = $("#authOld").value = ""; $("#authError").textContent = "";
  authSubmit = submit;
  $(kind === "change" ? "#authOld" : isInvite ? "#authPass" : "#authName").focus();
}
const AUTH_ERRORS = {
  wrong_login: "Wrong name or password. الاسم أو كلمة السر غلط",
  too_many_tries: "Too many tries. Wait 15 minutes. محاولات كتير، استنى ربع ساعة",
  invite_expired: "This link was used or has expired. Ask for a new one. اللينك ده اتستخدم أو انتهى",
  password_length: "Use 8 characters or more. كلمة السر 8 حروف على الأقل",
  wrong_old_password: "The current password is wrong. كلمة السر الحالية غلط",
  same_password: "Choose a different password from the current one. اختار كلمة سر مختلفة"
};
$("#authForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("#authGo").disabled = true; $("#authError").textContent = "";
  try { S.user = await authSubmit(); S.live = true; S.user.must_change ? newPassword($("#authPass").value) : openLive(); }
  catch (x){ $("#authError").textContent = AUTH_ERRORS[x.message] || x.shown || "The server did not answer. Try again."; }
  $("#authGo").disabled = false;
});
function signIn(){
  stopPolling();
  authView("Sign in", "تسجيل الدخول", "in", () => api("login", {name: $("#authName").value, password: $("#authPass").value}));
}
function samePasswords(){
  if ($("#authPass").value !== $("#authAgain").value) throw Object.assign(new Error("again"), {shown: "The two passwords are different. كلمتين السر مش زي بعض"});
}
/** First sign-in with a password an admin made: the person replaces it, so only they know it. */
function newPassword(old){
  authView("Choose your own password", "An admin made the password you used. Pick one only you know. اختار كلمة سر جديدة محدش غيرك يعرفها", old ? "new" : "change", () => {
    samePasswords();
    return api("password", {old: old || $("#authOld").value, password: $("#authPass").value});
  });
}
async function invite(token){
  let name;
  try { name = (await api("invite-info", {token})).name; }
  catch (e){ signIn(); $("#authError").textContent = AUTH_ERRORS[e.message] || "The server did not answer. Open the link again."; return; }
  authView("Welcome, " + name, "Choose your password. You sign in with the name “" + name + "”. اختار كلمة سر لحسابك", "new", () => {
    samePasswords();
    return api("accept", {token, password: $("#authPass").value});
  });
  $("#authName").value = name;
}

/* ---------- live mode ---------- */
let pollTimer = null, polling = false, tick = null;
function openLive(){
  show("app");
  S.rev = 0; for (const m of [S.orders, S.tickets, S.drafts, S.owners, S.typed, S.outbox]) m.clear(); rows.clear(); $("#rows").replaceChildren();
  S.f.me = S.user.name;
  const saved = load(localKey()) || {};
  for (const c in saved.typed || {}) S.typed.set(c, saved.typed[c]);
  for (const t of saved.outbox || []) S.outbox.set(t.uid, Object.assign(t, {error: ""}));
  const item = (text, a, fn) => el("button", {onclick: () => { menu.open = false; fn(); }}, text + " ", ar(a)), admin = S.user.role === "admin";
  const menu = el("details", {class: "menu"}, el("summary", {dir: "auto"}, S.user.name), el("div", {},
    ...(admin ? [item("Team", "المستخدمين", openTeam), item("Settings", "الإعدادات", openSettings)] : []),
    item("Change my password", "غيّر كلمة السر", openPassword), item("Import old feedback", "استورد الفيدباك القديم", openImport), themeItem(() => menu.open = false), item("Sign out", "خروج", signOut)));
  document.addEventListener("click", e => { if (!menu.contains(e.target)) menu.open = false; });
  $("#who").replaceChildren(el("button", {class: "bell", id: "bell", onclick: openAlerts}), menu);
  $("#saveNote").replaceChildren("Press Enter to send a ticket, Shift + Enter for a new line. What you have not sent is kept as a draft. ",
    ar("دوس Enter عشان تبعت التيكت، والتاريخ بيتسجل لوحده. اللي ما بعتّهوش بيفضل محفوظ مسودة."));
  buildControls();
  $("#empty").hidden = false; $("#empty").textContent = "Loading orders…";
  poll().then(flushAll);
  clearInterval(tick); tick = setInterval(renderSync, 20000);
}
function stopPolling(){ clearTimeout(pollTimer); clearInterval(tick); }
async function poll(){
  clearTimeout(pollTimer);
  if (polling || !S.user) return;
  polling = true;
  try {
    const d = await api("state&since=" + S.rev);
    S.online = true; S.sync = d.sync;
    const rulesMoved = d.rules && (d.rules.stalled !== CONFIG.stalledDays || d.rules.shipped !== CONFIG.stalledDaysByStatus.shipped);
    if (rulesMoved){ CONFIG.stalledDays = d.rules.stalled; CONFIG.stalledDaysByStatus.shipped = d.rules.shipped; }
    if (d.full) for (const m of [S.orders, S.tickets, S.drafts, S.owners]) m.clear();
    for (const r of d.orders){ const o = Core.fromApi(d.fields, r); S.orders.set(o.code, o); }
    for (const t of d.tickets) takeTicket(t);
    for (const x of d.drafts) takeDraft(x);
    for (const x of d.owners) S.owners.set(x.code, x.name);
    S.people = d.people; S.quick = d.quick; renderHere(d.online);
    S.rev = d.rev;
    if (d.full || d.orders.length || d.tickets.length || d.drafts.length || d.owners.length || rulesMoved) refresh();
    announce();
  } catch (e){
    if (e.status === 403 && e.message === "change_password"){ polling = false; return newPassword(); }
    if (e.status === 401){ polling = false; S.user = null; return signIn(); }
    S.online = false;
  }
  polling = false;
  renderSync();
  if (!document.hidden) pollTimer = setTimeout(poll, S.online ? POLL_MS : 30000);
}
document.addEventListener("visibilitychange", () => { if (S.live && S.user && !document.hidden) poll(); });
window.addEventListener("online", () => { if (S.live && S.user){ poll(); flushAll(); } });

function renderSync(){
  const e = $("#sync");
  if (!S.live || !S.sync) return;
  const late = !S.sync.at || Date.now() / 1000 - S.sync.at > 1200 || S.sync.error;
  e.className = "sync" + (!S.online ? " off" : late ? " late" : "");
  const src = Core.parseDate(S.sync.source);
  e.textContent = !S.online ? "No connection, trying again. النت فاصل" :
    late ? "Vendoor data is late. Last checked " + ago(S.sync.at) : "Live. Vendoor data up to " + fmtTime(src);
  e.title = "This page updates by itself. Vendoor's data reaches it about every half hour.";
}
/** The people who have the dashboard open now. */
function renderHere(online){
  if (JSON.stringify(online) === JSON.stringify(S.online) && $("#here").children.length) return;
  S.online = online;
  $("#here").replaceChildren(el("span", {class: "sub"}, "Here now ", ar("موجودين دلوقتي")), ...online.map(n => el("span", {class: "face", title: n, dir: "auto"}, [...n][0].toUpperCase())));
}
async function signOut(){
  if ((S.typed.size || S.outbox.size) && !confirm("Some text is not on the server yet and will be lost. Sign out anyway?")) return;
  try { await api("logout", {}); } catch (e){ if (e.status !== 401) return flash("Could not sign out. Check the connection."); }
  store(localKey(), null); S.user = null; for (const m of [S.orders, S.tickets, S.drafts, S.owners, S.typed, S.outbox]) m.clear(); rows.clear(); $("#rows").replaceChildren();
  signIn();
}

/* ---------- tickets: typed text is kept in the browser at once and on the server a moment later; Enter sends it ---------- */
const localKey = () => "mennova-unsent-v3:" + (S.user ? S.user.name : "");
const FILE_TICKETS = "mennova-tickets-v3";
const me = () => S.user ? S.user.name : "";
const NONE = {last: null, draft: false, owner: "", text: "", count: 0};
function infoOf(code){
  const list = S.tickets.get(code), dr = S.drafts.get(code), typed = S.typed.get(code), owner = S.owners.get(code) || "", out = [...S.outbox.values()].filter(t => t.code === code);
  if (!list && !dr && !typed && !owner && !out.length) return NONE;
  const all = (list || []).concat(out);
  return {last: all[all.length - 1] || null, count: all.length, owner, draft: !!(typed && (typed.text || typed.action)) || [...(dr || new Map())].some(([n, d]) => (d.text || d.action) && !(typed && n === me())),
    text: all.map(t => t.action + " " + t.text + " " + t.by_name).join(" ") + " " + owner};
}
/** What is in this person's ticket box: from this page, or left there earlier or on another device. */
const boxOf = code => S.typed.get(code) || (S.drafts.get(code) || new Map()).get(me()) || {action: "", text: ""};
function keepLocal(){
  return store(localKey(), S.typed.size || S.outbox.size ? JSON.stringify({typed: Object.fromEntries([...S.typed].map(([c, d]) => [c, {action: d.action, text: d.text}])), outbox: [...S.outbox.values()]}) : null);
}
function takeTicket(t){
  const list = (S.tickets.get(t.code) || []).filter(x => x.id !== t.id);
  if (!t.gone) list.push(t);
  list.sort((a, b) => a.id - b.id);
  if (list.length) S.tickets.set(t.code, list); else S.tickets.delete(t.code);
  if (S.outbox.delete(t.uid)) keepLocal();
}
function takeDraft(d){
  if (!S.drafts.has(d.code)) S.drafts.set(d.code, new Map());
  const m = S.drafts.get(d.code);
  if (d.text || d.action) m.set(d.by_name, d); else m.delete(d.by_name);
}
/** One request at a time for each order, in the order they were made: a late draft can never land after the ticket it became. */
const lines = new Map();
function inLine(code, job){ const p = (lines.get(code) || Promise.resolve()).then(job, job); lines.set(code, p); return p; }

function type(code, patch){
  const d = Object.assign({action: "", text: ""}, boxOf(code), patch);
  clearTimeout((S.typed.get(code) || {}).timer);
  const mine = {action: d.action, text: d.text, timer: S.live ? setTimeout(() => saveDraft(code), SAVE_MS) : 0};
  S.typed.set(code, mine); mine.kept = keepLocal();
  paint(code);
}
function saveDraft(code, leaving){
  const d = S.typed.get(code); if (!d || !S.live) return;
  const go = async () => {
    if (S.typed.get(code) !== d) return; // typed on, or sent
    try {
      await api("draft", {code, action: d.action, text: d.text}, leaving);
      if (S.typed.get(code) !== d) return;
      S.typed.delete(code); takeDraft({code, by_name: me(), action: d.action, text: d.text, at: Math.floor(Date.now() / 1000)}); keepLocal();
    } catch (e){
      if (e.status === 401){ S.user = null; return signIn(); }
      if (S.typed.get(code) === d && e.status !== 404){ d.waiting = true; clearTimeout(d.timer); d.timer = setTimeout(() => saveDraft(code), 6000); }
    }
    paint(code);
  };
  return leaving ? go() : inLine(code, go);
}
function newUid(){ return window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(16) + "-" + Math.random().toString(16).slice(2, 14); }
/** Enter: the box becomes a ticket at once; the server gives it its time. */
function sendTicket(code){
  const d = boxOf(code), text = d.text.trim(), o = S.orders.get(code);
  if (!text && !d.action) return flash("Write the ticket first. اكتب التيكت الأول");
  clearTimeout((S.typed.get(code) || {}).timer);
  const t = {uid: newUid(), code, action: d.action, text, by_name: me(), at: Math.floor(Date.now() / 1000), order_status: o ? o.statusText : ""};
  S.typed.delete(code); if (S.drafts.has(code)) S.drafts.get(code).delete(me());
  if (!S.live){
    if (!keepFileTickets(code, (S.tickets.get(code) || []).concat(Object.assign({id: Date.now()}, t)))){ S.typed.set(code, {action: d.action, text: d.text}); flash("Not saved: this browser's storage is full. Export the list first."); }
    else { keepLocal(); flash("Saved in this browser"); }
    return refresh(code);
  }
  S.outbox.set(t.uid, t); keepLocal(); refresh(code);
  inLine(code, () => deliver(t.uid));
}
async function deliver(uid){
  const t = S.outbox.get(uid); if (!t || !S.user) return;
  try {
    const {ticket} = await api("send", {uid, code: t.code, action: t.action, text: t.text});
    takeTicket(ticket);
    flash("Sent. اتبعتت", "Undo  تراجع", () => takeBack(ticket));
  } catch (e){
    if (e.status === 401){ S.user = null; return signIn(); }
    if (e.status === 400 || e.status === 404) t.error = "refused";
    else { t.error = "waiting"; setTimeout(() => inLine(t.code, () => deliver(uid)), 6000); }
  }
  refresh(t.code);
}
async function takeBack(t){
  if (!S.live){ keepFileTickets(t.code, (S.tickets.get(t.code) || []).filter(x => x.id !== t.id)); return refresh(t.code); }
  try { await api("unsend", {id: t.id}); takeTicket(Object.assign({}, t, {gone: 1})); if (!boxOf(t.code).text) type(t.code, {action: t.action, text: t.text}); refresh(t.code); paint(t.code, true); }
  catch (e){ flash("Could not take the ticket back. Try again."); }
}
function flushAll(){ for (const c of S.typed.keys()) saveDraft(c); for (const [u, t] of S.outbox) if (t.error !== "refused") inLine(t.code, () => deliver(u)); }
window.addEventListener("pagehide", () => {
  if (!S.live || !S.user) return;
  for (const c of S.typed.keys()) saveDraft(c, true);
  for (const t of S.outbox.values()) if (t.error !== "refused") api("send", {uid: t.uid, code: t.code, action: t.action, text: t.text}, true).catch(() => {}); // the same uid, so never twice
});
/** File mode: this browser is the only place. */
function keepFileTickets(code, list){
  const old = S.tickets.get(code);
  if (list.length) S.tickets.set(code, list); else S.tickets.delete(code);
  if (store(FILE_TICKETS, JSON.stringify(Object.fromEntries(S.tickets)))) return true;
  if (old) S.tickets.set(code, old); else S.tickets.delete(code);
  return false;
}

/** The tickets of an order and the box to write the next one. In the list it shows the last two, in the order's card all of them. */
function makeTalk(code, whole){
  const list = el("ol", {class: "tickets"}), more = el("button", {class: "link", onclick: () => openOrder(code)}), writing = el("div", {class: "writing"}), state = el("span", {class: "sub"});
  const action = el("select", {"aria-label": "Action", onchange: () => type(code, {action: action.value})});
  const text = el("textarea", {rows: 1, maxLength: 2000, dir: "auto", placeholder: "Write a ticket, Enter sends it…  اكتب التيكت", "aria-label": "Ticket", oninput: () => type(code, {text: text.value}), onkeydown: e => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault(); type(code, {text: text.value}); sendTicket(code); fill(true);
  }});
  const send = el("button", {class: "btn primary", onclick: () => { sendTicket(code); fill(true); text.focus(); }}, "Send");
  const quick = el("div", {class: "quick"});
  const root = el("div", {class: "talk" + (whole ? " whole" : "")}, more, list, writing, el("div", {class: "box"}, action, text, send), quick, state);
  let sig = "", qsig = "";
  function bubble(t){
    const mine = S.live && t.by_name === me(), refused = t.error === "refused";
    return el("li", {class: "bubble" + (t.id ? "" : " going")},
      el("div", {class: "bubble-head"}, t.by_name && el("b", {}, el("bdi", {}, t.by_name)), el("time", {title: new Date(t.at * 1000).toLocaleString("en-GB")}, t.id ? fmtTime(new Date(t.at * 1000)) : refused ? "Not sent" : t.error ? "Waiting for the connection…" : "Sending…"),
        t.id && whole && (mine || !S.live || S.user.role === "admin") && el("button", {class: "link", onclick: () => confirm("Take this ticket back? The team will no longer see it.") && takeBack(t)}, "Take back"),
        refused && el("button", {class: "link", onclick: () => { S.outbox.delete(t.uid); type(code, {action: t.action, text: t.text}); refresh(code); fill(true); }}, "Edit it")),
      t.action && el("span", {class: "tag-action"}, t.action), t.text && el("div", {class: "bubble-text", dir: "auto"}, t.text));
  }
  function fill(force){
    const d = boxOf(code), typed = S.typed.get(code), all = (S.tickets.get(code) || []).concat([...S.outbox.values()].filter(t => t.code === code));
    const others = [...(S.drafts.get(code) || new Map())].filter(([n, x]) => n !== me() && Date.now() / 1000 - x.at < 86400);
    const s = JSON.stringify([all.map(t => [t.id, t.uid, t.text, t.error]), others]);
    if (s !== sig){
      sig = s;
      const shown = whole ? all : all.slice(-2);
      list.replaceChildren(...shown.map(bubble)); list.hidden = !shown.length;
      more.hidden = whole || all.length <= 2; more.textContent = "Show all " + all.length + " tickets";
      writing.replaceChildren(...others.map(([n, x]) => el("div", {}, el("bdi", {}, n), " has a draft: ", el("bdi", {}, [x.action, x.text].filter(Boolean).join(" · "))))); writing.hidden = !others.length;
      if (whole) list.scrollTop = list.scrollHeight;
    }
    if (!action.options.length || (d.action && ![...action.options].some(x => x.value === d.action)))
      action.replaceChildren(el("option", {value: ""}, "Action…"), ...[...new Set(CONFIG.actions.concat(d.action || []))].map(a => el("option", {value: a}, a)));
    const active = document.activeElement, put = (e, v) => { if ((force || e !== active) && e.value !== v) e.value = v; };
    put(action, d.action || ""); put(text, d.text || "");
    const q = JSON.stringify(S.quick);
    if (q !== qsig){ qsig = q; quick.replaceChildren(...S.quick.map(x => el("button", {type: "button", dir: "auto", onmousedown: e => e.preventDefault(), onclick: () => { const now = boxOf(code).text.trim(); type(code, {text: now ? now + " " + x : x}); fill(true); text.focus(); }}, x))); }
    state.textContent = !(d.text || d.action) ? "" : !typed ? "Draft kept" : typed.kept === false ? "Draft not kept: this browser's storage is full" : typed.waiting ? "Draft kept on this device" : S.live ? "Draft, saving…" : "Draft kept in this browser";
  }
  return {el: root, fill, text};
}

/* ---------- controls ---------- */
const TABS = [["follow", "Follow-up", "المتابعة"], ["returns", "Returns & cancellations", "المرتجعات"], ["all", "All orders", "كل الأوردرات"], ["insights", "Numbers", "الأرقام"], ["activity", "Activity", "سجل التعديلات"]];
const VIEW_CHIPS = [["all", "All", "الكل"], ["todo", "Not followed up", "محتاج متابعة"], ["stalled", "Stalled", "واقف"], ["today", "Followed up today", "اتابع النهاردة"], ["mine", "Assigned to me", "بتوعي"], ["draft", "Drafts", "مسودات"]];
function buildControls(){
  $("#tabs").replaceChildren(...TABS.filter(([k]) => k !== "activity" || (S.live && S.user.role === "admin")).map(([k, t, a]) => el("button", {class: "tab", role: "tab", "data-tab": k, onclick: () => { S.f.tab = k; S.f.view = "all"; S.f.status = ""; S.limit = PAGE; refresh(); }}, t + " ", ar(a))));
  $("#views").replaceChildren(...VIEW_CHIPS.map(([k, t, a]) => el("button", {class: "chip", "data-view": k, onclick: () => { S.f.view = k; S.limit = PAGE; refresh(); }}, t + " ", ar(a), el("b", {}))));
}
for (const [id, key] of [["#fStatus", "status"], ["#fAction", "action"], ["#fOwner", "owner"], ["#fGov", "gov"], ["#fCourier", "courier"], ["#fFrom", "from"], ["#fTo", "to"]])
  $(id).addEventListener("change", e => { S.f[key] = e.target.value; S.limit = PAGE; refresh(); });
$("#search").addEventListener("input", e => { S.f.search = e.target.value; S.limit = PAGE; clearTimeout(S.searchTimer); S.searchTimer = setTimeout(refresh, 120); });
$("#clearBtn").addEventListener("click", () => {
  Object.assign(S.f, {view: "all", search: "", status: "", action: "", owner: "", gov: "", courier: "", from: "", to: ""});
  for (const id of ["#search", "#fFrom", "#fTo"]) $(id).value = "";
  S.limit = PAGE; refresh();
});
document.addEventListener("keydown", e => { // "/" goes to the search from anywhere
  if (e.key !== "/" || e.ctrlKey || e.metaKey || dialog.open || $("#listPane").hidden || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  e.preventDefault(); $("#search").focus(); $("#search").select();
});
$("#moreBtn").addEventListener("click", () => { S.limit += PAGE; refresh(); });
function options(id, first, list, value){
  const s = $(id), sig = JSON.stringify(list);
  if (s.sig !== sig){ s.sig = sig; s.replaceChildren(el("option", {value: ""}, first), ...list.map(([v, t]) => el("option", {value: v}, t))); }
  s.value = value;
}
function fillFilters(tabOrders){
  const count = key => { const m = new Map(); for (const o of tabOrders) if (o[key]) m.set(o[key], (m.get(o[key]) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
  const byStatus = new Map(count("status"));
  if (S.f.status && !byStatus.has(S.f.status)) S.f.status = "";
  options("#fStatus", "All statuses", CONFIG.statuses.filter(s => byStatus.has(s.key)).map(s => [s.key, s.label + " (" + num(byStatus.get(s.key)) + ")"]), S.f.status);
  options("#fAction", "All actions", CONFIG.actions.map(a => [a, a]), S.f.action);
  options("#fOwner", "Assigned to anyone", [["-", "Nobody yet"], ...S.people.map(p => [p, p])], S.f.owner);
  $("#fOwner").hidden = !S.live;
  options("#fGov", "All governorates", [...new Set([...S.orders.values()].map(o => o.gov))].filter(Boolean).sort((a, b) => a.localeCompare(b, "ar")).map(g => [g, g]), S.f.gov);
  const couriers = [...new Set([...S.orders.values()].map(o => o.courier))].filter(Boolean).sort();
  options("#fCourier", "All couriers", couriers.map(g => [g, g]), S.f.courier);
  $("#fCourier").hidden = !couriers.length;
}

/* ---------- list ---------- */
let shownList = [], waiting = false;
const typing = () => $("#rows").contains(document.activeElement);
/** Brings the screen up to date. While someone is typing in the list its order stays still; only the contents change. */
function refresh(code){
  if ($("#app").hidden) return;
  const now = new Date(), all = [...S.orders.values()];
  if (card && dialog.open) card.fill();
  renderCards(all, now);
  const insights = S.f.tab === "insights", activity = S.f.tab === "activity", list = !insights && !activity;
  document.querySelectorAll("#tabs .tab").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === S.f.tab));
  $("#listPane").hidden = $("#tools").hidden = !list; $("#insights").hidden = !insights; $("#activity").hidden = !activity;
  if (activity) return openActivity();
  S.activityOpen = false;
  if (insights) return renderInsights(all, now);

  const tab = Core.select(all, infoOf, {tab: S.f.tab}, now);
  document.querySelectorAll("#views .chip").forEach(b => {
    b.setAttribute("aria-pressed", b.dataset.view === S.f.view);
    b.querySelector("b").textContent = num(tab.filter(o => Core.VIEWS[b.dataset.view](o, infoOf(o.code), S.f, now)).length);
    b.hidden = (b.dataset.view === "stalled" && S.f.tab === "returns") || (b.dataset.view === "mine" && !S.live);
  });
  $("#views").hidden = S.f.tab === "follow"; // there the cards above do the same
  fillFilters(tab);
  $("#clearBtn").hidden = !(S.f.search || S.f.status || S.f.action || S.f.owner || S.f.gov || S.f.courier || S.f.from || S.f.to || S.f.view !== "all");
  if (typing()){ waiting = true; for (const c of code ? [code] : rows.keys()) paint(c); return; }

  waiting = false;
  shownList = Core.select(all, infoOf, S.f, now);
  const page = shownList.slice(0, S.limit), keep = new Set(page.map(o => o.code)), box = $("#rows");
  for (const [c, r] of rows) if (!keep.has(c)){ r.el.remove(); rows.delete(c); }
  page.forEach((o, i) => {
    let r = rows.get(o.code);
    if (!r) rows.set(o.code, r = makeRow(o.code));
    r.fill();
    if (box.children[i] !== r.el) box.insertBefore(r.el, box.children[i] || null);
  });
  const order = {follow: "stalled first, then the longest waiting", returns: "newest first", all: "newest orders first"}[S.f.tab];
  $("#tableSub").textContent = S.orders.size ? num(shownList.length) + (shownList.length === 1 ? " order · " : " orders · ") + order +
    (S.f.tab === "follow" ? ". Stalled means more than " + CONFIG.stalledDays + (CONFIG.stalledDays === 1 ? " day" : " days") + " in the same status (" + CONFIG.stalledDaysByStatus.shipped + " when shipped)." : "") : "";
  $("#list").hidden = !page.length;
  $("#empty").hidden = !!page.length;
  if (!page.length) $("#empty").replaceChildren(S.orders.size ? "No orders match. " : S.live ? "No orders yet. " : "Upload the orders file to start. ",
    ar(S.orders.size ? "مفيش أوردرات بالمواصفات دي" : S.live ? "لسه مفيش أوردرات" : "ارفعي ملف الأوردرات من فوق"));
  const rest = shownList.length - page.length;
  $("#moreBtn").hidden = rest <= 0;
  $("#moreBtn").textContent = "Show " + num(Math.min(PAGE, rest)) + " more (" + num(rest) + " left)";
}
$("#rows").addEventListener("focusout", () => setTimeout(() => { if (waiting && !typing()) refresh(); }, 250));
function paint(code, force){ const r = rows.get(code); if (r) r.fill(force); if (card && card.code === code && dialog.open) card.fill(force); }

function makeRow(code){
  const c = {}, box = cls => c[cls] = el("div", {class: "c-" + cls, role: "cell"});
  const row = el("div", {class: "row", role: "row"}, box("order"), box("customer"), box("items"), box("status"), box("ticket"), box("follow"));
  const talk = makeTalk(code, false);
  c.follow.append(talk.el);

  let sig = "";
  function fill(force){
    const o = S.orders.get(code); if (!o) return;
    talk.fill(force);
    const info = infoOf(code), now = new Date(), st = STATUS[o.status], d = Core.daysIn(o, now), late = Core.isStalled(o, now);
    const s = JSON.stringify([o.name, o.phone, o.phone2, o.gov, o.city, o.items, o.more, o.total, o.statusText, o.courier, o.ticket, o.created, d, info.owner, info.last && Core.needsFollowUp(o, info)]);
    if (s !== sig){
      sig = s;
      const url = Core.vendoorLink(code);
      c.order.replaceChildren(el("button", {class: "code", title: "Open the order's card", onclick: () => openOrder(code)}, code.startsWith("~") ? "Details" : code),
        url && el("a", {class: "on-vendoor", href: url, target: "_blank", rel: "noopener noreferrer", title: "Open this order on Vendoor"}, "فيندور ↗"), el("div", {class: "sub"}, fmtDay(o.createdDate)), info.owner && el("div", {class: "owner", title: "Assigned to " + info.owner}, el("bdi", {}, info.owner)));
      const phones = [...new Set([o.phone, o.phone2])].filter(p => Core.phoneDigits(p).length >= 7), wa = Core.whatsapp(o.phone);
      c.customer.replaceChildren(el("div", {class: "name", dir: "auto"}, o.name || "–"),
        el("div", {class: "contact"}, phones.map(p => el("a", {href: "tel:" + Core.phoneDigits(p)}, p)), wa && el("a", {href: wa, target: "_blank", rel: "noopener noreferrer"}, "WhatsApp")),
        el("div", {class: "sub", dir: "auto"}, [o.gov, o.city].filter(Boolean).join("، ")));
      c.items.replaceChildren(...o.items.slice(0, 3).map(i => el("div", {class: "item", dir: "auto"}, (i.qty > 1 ? i.qty + " × " : "") + i.name, el("span", {class: "sub"}, parts(i.color, i.size)))),
        ...(o.items.length > 3 || o.more ? [el("div", {class: "sub"}, o.more ? "and more products" : "and " + (o.items.length - 3) + " more")] : []),
        ...(o.total ? [el("div", {class: "sub"}, num(o.total) + " EGP")] : []));
      c.status.replaceChildren(el("span", {class: "pill " + st.group, title: o.statusText}, o.status === "other" ? o.statusText || "Unknown" : st.label), el("div", {class: "ar start"}, st.ar),
        el("div", {class: late ? "late-tag" : "sub"}, d == null ? "" : (late ? "Stalled, " : "") + (d === 0 ? "since today" : d + (d === 1 ? " day" : " days"))), el("div", {class: "sub"}, o.courier || ""),
        info.last && Core.needsFollowUp(o, info) ? el("div", {class: "moved"}, "Moved after the last ticket ", ar("الحالة اتغيرت بعد آخر تيكت")) : "");
      c.ticket.replaceChildren(...(o.ticket ? [el("div", {dir: "auto"}, o.ticket.length > 140 ? o.ticket.slice(0, 140) + "…" : o.ticket), el("div", {class: "sub"}, fmtTime(Core.parseDate(o.ticketAt)))] : []));
    }
  }
  return {el: row, fill};
}

/* ---------- cards ---------- */
function renderCards(all, now){
  const open = all.filter(o => Core.group(o) === "open"), n = view => open.filter(o => Core.VIEWS[view](o, infoOf(o.code), S.f, now)).length;
  const cards = [["Open orders", "أوردرات مفتوحة", open.length, "all"], ["Not followed up", "محتاجة متابعة", n("todo"), "todo"], ["Stalled", "واقفة أكتر من المسموح", n("stalled"), "stalled"],
    ["Followed up today", "اتابعت النهاردة", n("today"), "today"], ...(S.live ? [["Assigned to me", "بتوعي", n("mine"), "mine"]] : []), ["Drafts", "مسودات لسه ما اتبعتتش", n("draft"), "draft"]];
  const box = $("#cards");
  if (!box.children.length) box.append(...cards.map(([t, a, , view]) => el("button", {class: "card", onclick: () => { Object.assign(S.f, {tab: "follow", view, status: ""}); S.limit = PAGE; refresh(); }},
    el("span", {class: "k"}, t), el("span", {class: "v"}), el("span", {class: "ar"}, a))));
  cards.forEach(([, , v, view], i) => {
    box.children[i].querySelector(".v").textContent = S.orders.size ? num(v) : "–";
    box.children[i].setAttribute("aria-pressed", String(S.f.tab === "follow" && S.f.view === view));
  });
}

/* ---------- numbers ---------- */
function renderInsights(all, now){
  const since = S.period ? Core.dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - S.period + 1)) : "";
  const list = all.filter(o => o.createdDate && Core.dayKey(o.createdDate) >= since), r = Core.rates(list), box = $("#insights");
  const bar = share => { const i = el("i"); i.style.width = Math.round((share || 0) * 100) + "%"; return el("span", {class: "bar", "aria-hidden": "true"}, i); };
  const table = (heads, body) => el("table", {class: "stats"}, el("thead", {}, el("tr", {}, heads.map(h => el("th", {scope: "col"}, h)))), el("tbody", {}, body.map(x => el("tr", {}, x.map((v, i) => el("td", i ? {} : {dir: "auto"}, v))))));
  const rateTable = (name, data) => data.length ? table([name, "Orders", "Returned", "Delivery rate"], data.map(x => [x.name, num(x.orders), num(x.returned), [bar(x.rate), pct(x.rate)]])) : el("p", {class: "hint"}, "Not enough finished orders yet.");
  const statuses = CONFIG.statuses.map(s => [s, list.filter(o => o.status === s.key).length]).filter(x => x[1]);

  const span = Math.min(S.period || 90, 90), perDay = new Map();
  for (let i = span - 1; i >= 0; i--) perDay.set(Core.dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)), 0);
  for (const o of list){ const k = Core.dayKey(o.createdDate); if (perDay.has(k)) perDay.set(k, perDay.get(k) + 1); }
  const cols = [...perDay], high = Math.max(1, ...cols.map(x => x[1])), idle = "Point at a day to see its orders. Highest day: " + num(high) + ".";
  const readout = el("p", {class: "readout"}, idle), label = ([k, v]) => fmtDay(Core.parseDate(k)) + ": " + num(v) + (v === 1 ? " order" : " orders");
  const chart = el("div", {class: "cols", onpointerleave: () => readout.textContent = idle}, cols.map(x => {
    const i = el("i"); i.style.height = Math.round(x[1] / high * 100) + "%";
    const say = () => readout.textContent = label(x);
    return el("button", {type: "button", "aria-label": label(x), onpointerenter: say, onfocus: say}, i);
  }));

  const y = box.scrollTop;
  box.replaceChildren(
    el("div", {class: "period"}, [[30, "Last 30 days"], [90, "Last 90 days"], [0, "Everything"]].map(([d, t]) => el("button", {class: "chip", "aria-pressed": String(S.period === d), onclick: () => { S.period = d; refresh(); }}, t))),
    el("div", {class: "figures"}, [["Orders", "أوردرات", num(r.orders)], ["Delivery rate", "نسبة التسليم", pct(r.rate)], ["Returned", "مرتجع", num(r.returned)], ["Cancelled", "ملغي", num(r.cancelled)], ["Delivered value, EGP", "قيمة اللي اتسلّم", num(r.value)]]
      .map(([t, a, v]) => el("div", {class: "figure"}, el("div", {class: "v"}, v), el("div", {class: "k"}, t + " ", ar(a))))),
    el("p", {class: "hint"}, "Delivery rate = delivered ÷ (delivered + returned). Open, cancelled and refunded orders are left out. Orders are counted by the day they were placed."),
    el("div", {class: "charts"},
      el("section", {class: "wide"}, el("h3", {}, "Orders per day ", ar("الأوردرات كل يوم")), readout, chart, el("div", {class: "axis"}, el("span", {}, fmtDay(Core.parseDate(cols[0][0]))), el("span", {}, "Today"))),
      el("section", {}, el("h3", {}, "Orders by status ", ar("حسب الحالة")), table(["Status", "Orders", "Share"], statuses.map(([s, v]) => [s.label, num(v), [bar(v / list.length), pct(v / list.length)]]))),
      el("section", {}, el("h3", {}, "By governorate ", ar("حسب المحافظة")), rateTable("Governorate", Core.breakdown(list, o => o.gov, 10).slice(0, 15))),
      el("section", {}, el("h3", {}, "Products with the most returns ", ar("أكتر منتجات بترجع")), rateTable("Product", Core.breakdown(list, o => o.items.map(i => Core.productName(i.name)), 5).sort((a, b) => b.returned - a.returned).slice(0, 15))),
      el("section", {}, el("h3", {}, "By courier ", ar("حسب شركة الشحن")), rateTable("Courier", Core.breakdown(list, o => o.courier, 10).slice(0, 10)))));
  box.scrollTop = y;
}

/* ---------- windows ---------- */
const dialog = $("#dialog");
$("#dialogClose").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
function openDialog(title, ...body){ $("#dialogTitle").textContent = title; $("#dialogBody").replaceChildren(...body.filter(Boolean)); if (!dialog.open) dialog.showModal(); }

let card = null; // the order's card that is open: {code, fill}
dialog.addEventListener("close", () => { card = null; if (waiting) refresh(); });
async function openOrder(code){
  const o = S.orders.get(code); if (!o) return;
  const st = STATUS[o.status], facts = el("dl", {class: "facts"}), fact = (k, v) => { if (v) facts.append(el("dt", {}, k), el("dd", {dir: "auto"}, v)); };
  fact("Customer", o.name); fact("Phone", [...new Set([o.phone, o.phone2])].filter(Boolean).join(" · ")); fact("Area", [o.gov, o.city].filter(Boolean).join("، "));
  fact("Status", (o.status === "other" ? o.statusText : st.label) + (o.statusDate ? ", since " + fmtTime(o.statusDate) : "")); fact("Courier", o.courier); fact("Waybill", o.waybill);
  fact("Ordered", fmtTime(o.createdDate)); fact("Shipping", o.ship ? num(o.ship) + " EGP" : ""); fact("Total", o.total ? num(o.total) + " EGP" : "");
  (o.extra || []).forEach(([k, v]) => fact(k, v));
  const items = el("section", {}, el("h3", {}, "Products"), el("table", {class: "stats"}, el("tbody", {}, o.items.map(i => el("tr", {}, el("td", {dir: "auto"}, i.name, el("div", {class: "sub"}, parts(i.color, i.size))), el("td", {}, "× " + i.qty), el("td", {}, i.price ? num(i.price) + " EGP" : ""))))));
  const more = el("div", {}, S.live ? "Loading the history…" : ""), talk = makeTalk(code, true);
  const owner = S.live ? el("select", {"aria-label": "Assigned to", onchange: async () => {
    try { await api("assign", {code, name: owner.value}); S.owners.set(code, owner.value); refresh(code); flash(owner.value ? "Assigned to " + owner.value : "Assigned to nobody"); } catch (e){ owner.value = S.owners.get(code) || ""; flash("Could not change it. Try again."); }
  }}, el("option", {value: ""}, "Nobody yet"), ...[...new Set(S.people.concat(S.owners.get(code) || []))].map(p => el("option", {value: p}, p))) : null;
  if (owner) owner.value = S.owners.get(code) || "";
  const url = Core.vendoorLink(code);
  openDialog(code.startsWith("~") ? o.name || "Order" : "Order " + code,
    el("div", {class: "inline"}, url && el("a", {class: "btn", href: url, target: "_blank", rel: "noopener noreferrer"}, "Open on Vendoor  فيندور ↗"), owner && el("label", {class: "assign"}, el("span", {}, "Assigned to ", ar("المسؤول")), owner)),
    facts, items, el("section", {}, el("h3", {}, "Tickets ", ar("التيكتات")), talk.el), more);
  card = {code, fill: talk.fill}; talk.fill();
  if (!S.live) return;
  try {
    const d = await api("order&code=" + encodeURIComponent(code));
    if (!card || card.code !== code) return; // another card was opened meanwhile
    fact("Address", d.address);
    const line = (at, ...x) => el("li", {}, el("time", {}, at), el("div", {dir: "auto"}, ...x));
    more.replaceChildren(
      ...(d.activity.some(x => x.kind !== "sent") ? [el("section", {}, el("h3", {}, "Who changed what ", ar("مين عدّل إيه")), el("ul", {class: "log"}, d.activity.filter(x => x.kind !== "sent").map(x => line(fmtTime(new Date(x.at * 1000)), el("b", {}, el("bdi", {}, x.by_name)), " " + (KINDS[x.kind] || x.kind), ...changes(x)))))] : []),
      el("section", {}, el("h3", {}, "On Vendoor ", ar("سجل فيندور")), d.events.length ? el("ul", {class: "log"}, d.events.map(e => line(fmtTime(Core.parseDate(e.at)), e.text))) : el("p", {class: "hint"}, "Nothing recorded yet.")));
    more.style.display = "grid"; more.style.gap = "20px";
  } catch (e){ more.textContent = "Could not load the history. Close this and open it again."; }
}

const TEAM_ERRORS = {name_taken: "This username is taken. الاسم ده موجود", name_length: "The username needs 2 characters or more.", password_length: AUTH_ERRORS.password_length, not_yourself: "You cannot do this to your own account.", admin_only: "Only admins can do this."};
const problem = e => TEAM_ERRORS[e.message] || AUTH_ERRORS[e.message] || "That did not work. Try again.";
const field = (label, a, input) => el("label", {class: "field"}, el("span", {}, label + " ", ar(a)), input);
function openTeam(){
  const list = el("ul", {class: "log people"}), error = el("p", {class: "error", role: "alert"}), done = el("p", {class: "hint"});
  const name = el("input", {maxLength: 40, dir: "auto", autocomplete: "off"}), pass = el("input", {maxLength: 72, autocomplete: "off", spellcheck: false}), role = el("select", {}, el("option", {value: "member"}, "Team member"), el("option", {value: "admin"}, "Admin")), change = el("input", {type: "checkbox", checked: true});
  const run = async (fn, ok) => { error.textContent = done.textContent = ""; try { await fn(); if (ok) done.textContent = ok; await reload(); } catch (e){ error.textContent = problem(e); } };
  async function reload(){
    const t = await api("team");
    list.replaceChildren(...t.users.map(u => {
      const self = u.name === S.user.name, box = el("div", {class: "inline"});
      const buttons = () => box.replaceChildren(el("span", {class: "sub"}, [u.role === "admin" ? "Admin" : "Team member", !u.active ? "switched off" : u.seen ? "last here " + ago(u.seen) : "has not signed in yet"].join(", ")), ...(self ? [] : [
        el("button", {class: "link", onclick: () => run(() => api("user-edit", {id: u.id, active: !u.active}))}, u.active ? "Switch off" : "Switch on"),
        el("button", {class: "link", onclick: () => run(() => api("user-edit", {id: u.id, role: u.role === "admin" ? "member" : "admin"}))}, u.role === "admin" ? "Make team member" : "Make admin"),
        el("button", {class: "link", onclick: () => { const p = el("input", {maxLength: 72, autocomplete: "off", "aria-label": "New password for " + u.name}); box.replaceChildren(p, el("button", {class: "btn primary", onclick: () => run(() => api("user-edit", {id: u.id, password: p.value}), "New password set. " + u.name + " picks their own at the next sign-in.")}, "Set"), el("button", {class: "btn", onclick: buttons}, "Cancel")); p.focus(); }}, "New password")]));
      buttons();
      return el("li", {}, el("b", {dir: "auto"}, u.name), box);
    }));
  }
  const form = el("form", {class: "grid2", onsubmit: e => { e.preventDefault(); const n = name.value.trim(); run(async () => { await api("user-add", {name: n, password: pass.value, role: role.value, must_change: change.checked}); name.value = pass.value = ""; }, n + " can sign in now. Send them the username and the password."); }},
    field("Username", "اسم المستخدم", name), field("Password, 8 characters or more", "كلمة السر", pass), field("Role", "الصلاحية", role), el("button", {class: "btn primary"}, "Add user"),
    el("label", {class: "check wide"}, change, el("span", {}, "They must pick their own password at the first sign-in, so what is saved under their name is really theirs. ", ar("يغيّر كلمة السر أول ما يدخل"))));
  openDialog("Team", el("section", {}, el("h3", {}, "Add a user ", ar("ضيف مستخدم")), form, error, done), el("section", {}, el("h3", {}, "Who can sign in ", ar("المستخدمين")), list));
  run(async () => {});
}

function openPassword(){
  const old = el("input", {type: "password", autocomplete: "current-password"}), a = el("input", {type: "password", autocomplete: "new-password", maxLength: 72}), b = el("input", {type: "password", autocomplete: "new-password", maxLength: 72}), error = el("p", {class: "error", role: "alert"});
  openDialog("Change my password", el("form", {class: "narrow", onsubmit: async e => {
    e.preventDefault(); error.textContent = "";
    if (a.value !== b.value) return error.textContent = "The two passwords are different. كلمتين السر مش زي بعض";
    try { await api("password", {old: old.value, password: a.value}); dialog.close(); flash("Password changed. Other devices were signed out."); } catch (x){ error.textContent = problem(x); }
  }}, field("Password now", "الحالية", old), field("New password", "الجديدة", a), field("New password again", "الجديدة تاني", b), error, el("button", {class: "btn primary"}, "Change password")));
}

/* ---------- who changed what ---------- */
const KINDS = {sent: "sent a ticket", unsent: "took a ticket back", assign: "assigned the order", draft: "wrote a draft", done: "finished a follow-up", cleared: "cleared the note", import: "imported a note", "user-add": "added a user", "user-off": "switched off", "user-on": "switched on", "user-role": "changed the role of", "user-password": "set a new password for",
  password: "changed their own password", settings: "changed the settings", "telegram-on": "connected Telegram", "telegram-off": "disconnected Telegram", report: "sent the report to Telegram"};
/** The before and after of one line, only the parts that changed. */
function changes(x){
  if (x.kind === "assign") return [x.now ? " to " : " to nobody", x.now ? el("bdi", {}, x.now) : "", x.was ? " (was " : "", x.was ? el("bdi", {}, x.was) : "", x.was ? ")" : ""];
  if (!x.code) return x.kind === "user-role" ? [" ", el("bdi", {}, x.was), " to " + x.now] : x.now ? [" ", el("bdi", {}, x.now)] : [];
  const read = t => { try { return JSON.parse(t) || {}; } catch (e){ return {}; } }, was = read(x.was), now = read(x.now);
  return [["action", "Action"], ["feedback", "Ticket"], ["due", "Again on"]].filter(([k]) => (was[k] || "") !== (now[k] || "")).map(([k, t]) => el("div", {class: "change"}, el("span", {class: "sub"}, t + ": "),
    was[k] && el("del", {}, el("bdi", {}, was[k])), was[k] && now[k] ? " → " : "", now[k] ? el("bdi", {}, now[k]) : was[k] ? " (removed)" : ""));
}
const act = {days: 1, user: "", code: ""};
async function openActivity(force){
  if (S.activityOpen && !force) return;
  S.activityOpen = true;
  const box = $("#activity"), now = new Date(), from = Core.dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - act.days + 1));
  if (!box.children.length) box.append(el("p", {class: "hint"}, "Loading…"));
  let d;
  try { d = await api("activity&from=" + from + "&to=" + Core.dayKey(now) + "&user=" + encodeURIComponent(act.user)); }
  catch (e){ S.activityOpen = false; return box.replaceChildren(el("p", {class: "hint"}, "Could not load the activity. "), el("button", {class: "btn", onclick: () => openActivity(true)}, "Try again")); }
  const again = o => { Object.assign(act, o); openActivity(true); };
  const lines = d.list.map(x => el("li", {}, el("time", {}, fmtTime(new Date(x.at * 1000))), el("div", {}, el("b", {}, el("bdi", {}, x.by_name)), " " + (KINDS[x.kind] || x.kind), x.code && " on ", x.code && (S.orders.has(x.code) ? el("button", {class: "link", onclick: () => openOrder(x.code)}, x.code) : x.code), ...changes(x))));
  box.replaceChildren(
    el("div", {class: "period"}, [[1, "Today"], [7, "Last 7 days"], [30, "Last 30 days"]].map(([n, t]) => el("button", {class: "chip", "aria-pressed": String(act.days === n), onclick: () => again({days: n})}, t)), el("button", {class: "btn", onclick: () => openActivity(true)}, "Refresh")),
    d.people.length ? el("table", {class: "stats"}, el("thead", {}, el("tr", {}, ["Person", "Tickets sent", "Orders worked on", "Last change"].map(t => el("th", {scope: "col"}, t)))),
      el("tbody", {}, d.people.map(p => el("tr", {}, el("td", {}, el("button", {class: "link", dir: "auto", onclick: () => again({user: act.user === p.by_name ? "" : p.by_name})}, p.by_name)), el("td", {}, num(p.done)), el("td", {}, num(p.orders)), el("td", {}, ago(p.last))))))  : "",
    act.user ? el("p", {class: "table-sub"}, "Showing ", el("bdi", {}, act.user), " only. ", el("button", {class: "link", onclick: () => again({user: ""})}, "Show everyone")) : "",
    lines.length ? el("ul", {class: "log wide-log"}, lines) : el("div", {class: "empty"}, "Nothing was changed in these days. ", ar("مفيش تعديلات في الفترة دي")),
    lines.length === 500 ? el("p", {class: "hint"}, "Only the latest 500 lines are shown.") : "");
}

/* ---------- alerts on the page ---------- */
function alerts(now){
  const late = Core.select([...S.orders.values()], infoOf, {tab: "follow", view: "stalled"}, now).filter(o => Core.needsFollowUp(o, infoOf(o.code)));
  const mine = Core.select([...S.orders.values()], infoOf, {tab: "follow", view: "mine", me: me()}, now).filter(o => Core.needsFollowUp(o, infoOf(o.code)));
  return {late, mine, all: new Set([...late, ...mine].map(o => o.code))};
}
let known = null;
function announce(){ // the bell, the tab's title, and a notification on this device when it was allowed
  const a = alerts(new Date()), n = a.all.size, bell = $("#bell");
  if (bell){ bell.replaceChildren("Alerts ", ar("تنبيهات"), el("b", {class: n ? "on" : ""}, num(n))); }
  document.title = (n ? "(" + n + ") " : "") + "MENNOVA Operation Follow-up Dashboard";
  const fresh = known ? [...a.all].filter(c => !known.has(c)) : [];
  known = a.all;
  if (fresh.length && load("mennova-notify") && window.Notification && Notification.permission === "granted")
    try { new Notification("MENNOVA: " + fresh.length + (fresh.length === 1 ? " order needs" : " orders need") + " a follow-up", {body: fresh.slice(0, 6).join(", "), tag: "mennova"}).onclick = () => { window.focus(); openAlerts(); }; } catch (e){}
}
function openAlerts(){
  const now = new Date(), a = alerts(now), list = (title, arabic, l) => el("section", {}, el("h3", {}, title + " (" + num(l.length) + ") ", ar(arabic)), l.length ? el("ul", {class: "log"}, l.slice(0, 50).map(o => el("li", {}, el("button", {class: "link", onclick: () => openOrder(o.code)}, o.code), el("div", {}, STATUS[o.status].label + ", " + Core.daysIn(o, now) + " days", el("div", {class: "sub", dir: "auto"}, o.name))))) : el("p", {class: "hint"}, "Nothing right now."), l.length > 50 && el("p", {class: "hint"}, "and " + num(l.length - 50) + " more in the list"));
  const can = "Notification" in window, on = can && Notification.permission === "granted" && load("mennova-notify");
  const toggle = can ? el("button", {class: "btn", onclick: async () => {
    if (on) store("mennova-notify", null); else if (await Notification.requestPermission() === "granted") store("mennova-notify", "1"); else return flash("The browser blocked notifications for this site");
    openAlerts();
  }}, on ? "Stop notifications on this device" : "Notify me on this device") : null;
  openDialog("Alerts", list("Assigned to you and not followed up", "بتوعك ومحتاجة متابعة", a.mine), list("Stalled and not followed up", "واقفة ومحتاجة متابعة", a.late), toggle && el("div", {}, toggle, el("p", {class: "hint"}, "Works while this page is open. For alerts at any time, an admin can connect Telegram in Settings.")));
}

/* ---------- settings: Telegram, alerts, rules ---------- */
const SET_ERRORS = {bad_token: "Telegram does not know this token. Copy it again from @BotFather. التوكن غلط", bot_in_use: "Another app already uses this bot (for example n8n). Make a new bot for the dashboard. البوت ده مستخدم في حاجة تانية، اعمل بوت جديد", telegram_down: "Telegram did not answer. Try again in a minute.",
  bad_quick: "12 ready replies at most, each up to 120 characters.", bad_days: "Days must be from 1 to 60.", bad_time: "Check the times.", bad_hours: "“From” must be earlier than “to”.", report_outside_hours: "A report time is outside the sending hours. ميعاد الريبورت بره ساعات الإرسال", too_many_tries: "Too many reports in a short time. Wait 15 minutes."};
const setProblem = e => e.message === "telegram_refused" ? "Telegram refused the message: " + e.data.detail : SET_ERRORS[e.message] || "That did not work. Try again.";
let waitChat = null;
dialog.addEventListener("close", () => clearTimeout(waitChat));
async function openSettings(){
  openDialog("Settings", el("p", {class: "hint"}, "Loading…"));
  let s; try { s = await api("settings"); } catch (e){ return openDialog("Settings", el("p", {class: "error"}, "Could not load the settings. Close this and open it again.")); }
  const tg = el("section", {}), rules = settingsForm(s);
  const paint = s => {
    clearTimeout(waitChat);
    const error = el("p", {class: "error", role: "alert"}, s.error ? SET_ERRORS[s.error] || "Telegram says: " + s.error : "");
    const run = async (fn, ok) => { error.textContent = ""; try { const r = await fn(); if (r && "bot" in r) paint(r); if (ok) flash(ok); } catch (e){ error.textContent = setProblem(e); } };
    const off = el("button", {class: "btn", onclick: () => confirm("Stop sending alerts and reports to Telegram?") && run(() => api("tg-off", {}))}, "Disconnect");
    const head = el("h3", {}, "Telegram ", ar("تليجرام"));
    if (!s.bot){
      const token = el("input", {autocomplete: "off", spellcheck: false, placeholder: "123456789:AA…", "aria-label": "Bot token"});
      tg.replaceChildren(head, el("ol", {class: "steps"},
        el("li", {}, "Open ", el("a", {href: "https://t.me/BotFather", target: "_blank", rel: "noopener noreferrer"}, "@BotFather"), ", send ", el("code", {}, "/newbot"), " and give it a name. ", ar("اعمل بوت جديد من BotFather")),
        el("li", {}, "Copy the token it gives you and paste it here. ", ar("انسخ التوكن والصقه هنا"), el("form", {class: "copybox", onsubmit: e => { e.preventDefault(); run(() => api("tg-connect", {token: token.value.trim()})); }}, token, el("button", {class: "btn primary"}, "Connect")))), error);
    } else if (s.code){
      const link = k => "https://t.me/" + s.bot + "?" + k + "=" + s.code;
      tg.replaceChildren(head, el("p", {}, "The bot @" + s.bot + " is ready. Choose where the messages go: ", ar("اختار الرسايل توصل فين")), el("div", {class: "inline"}, el("a", {class: "btn primary", href: link("startgroup"), target: "_blank", rel: "noopener noreferrer"}, "A group  جروب"), el("a", {class: "btn", href: link("start"), target: "_blank", rel: "noopener noreferrer"}, "A private chat  شات خاص"), off),
        el("p", {class: "hint"}, "Waiting for you to pick a group or press Start in Telegram. This page notices by itself. If nothing happens, send this in the group: ", el("code", {}, "/start@" + s.bot + " " + s.code)), error);
      waitChat = setTimeout(async () => { if (!dialog.open || !tg.isConnected) return; try { const n = await api("settings"); paint(n); if (n.chat) flash("Telegram is connected"); } catch (e){ paint(s); } }, 3000);
    } else if (!s.chat) tg.replaceChildren(head, el("p", {}, "The bot @" + s.bot + " is not in a chat yet."), el("div", {class: "inline"}, el("button", {class: "btn primary", onclick: () => run(() => api("tg-code", {}))}, "Choose a chat"), off), error);
    else tg.replaceChildren(head, el("p", {}, "Connected to ", el("b", {}, el("bdi", {}, s.chat)), " through @" + s.bot + "."), el("div", {class: "inline"}, el("button", {class: "btn primary", onclick: () => run(() => api("tg-report", {}), "Report sent")}, "Send the report now"), el("button", {class: "btn", onclick: () => run(() => api("tg-code", {}))}, "Use another chat"), off),
      el("p", {class: "hint"}, "Messages hold order codes, statuses and totals, never a customer's name, phone or address."), error);
  };
  paint(s);
  openDialog("Settings", tg, rules);
}
function settingsForm(s){
  const number = v => el("input", {type: "number", min: 1, max: 60, value: v}), check = v => el("input", {type: "checkbox", checked: v}), time = v => el("input", {type: "time", value: v});
  const a = number(s.stalled), b = number(s.stalled_shipped), late = check(s.alert_stalled), quick = el("textarea", {rows: 6, dir: "auto", value: s.quick.join("\n")}), from = time(s.day_from), to = time(s.day_to), times = el("div", {class: "inline"}), error = el("p", {class: "error", role: "alert"});
  const addTime = v => { const t = time(v), w = el("span", {class: "timebox"}, t, el("button", {type: "button", class: "link", "aria-label": "Remove this time", onclick: () => w.remove()}, "Remove")); times.append(w); };
  s.reports.forEach(addTime);
  return el("form", {class: "settings", onsubmit: async e => {
    e.preventDefault(); error.textContent = "";
    try {
      await api("settings", {stalled: a.valueAsNumber, stalled_shipped: b.valueAsNumber, alert_stalled: late.checked, quick: quick.value.split("\n").map(x => x.trim()).filter(Boolean), day_from: from.value, day_to: to.value, reports: [...times.querySelectorAll("input")].map(x => x.value).filter(Boolean)});
      flash("Settings saved"); poll();
    } catch (x){ error.textContent = setProblem(x); }
  }},
    el("section", {}, el("h3", {}, "Telegram messages ", ar("الرسايل")), el("label", {class: "check"}, late, el("span", {}, "An order becomes stalled and nobody followed it up ", ar("أوردر وقف ومحدش تابعه"))),
      el("p", {class: "label"}, "Report times ", ar("مواعيد الريبورت")), times, el("button", {type: "button", class: "link", onclick: () => times.children.length < 6 ? addTime("12:00") : flash("Six reports a day at most")}, "Add a time"),
      el("p", {class: "label"}, "Send only between ", ar("ساعات الإرسال، بتوقيت القاهرة")), el("div", {class: "inline"}, field("From", "من", from), field("To", "لحد", to))),
    el("section", {}, el("h3", {}, "When an order is stalled ", ar("الأوردر يتحسب واقف بعد كام يوم")), el("div", {class: "inline"}, field("Days in one status", "أيام في نفس الحالة", a), field("Days when shipped", "أيام وهو مشحون", b))),
    el("section", {}, el("h3", {}, "Ready replies ", ar("ردود جاهزة")), field("One on each line, 12 at most", "كل رد في سطر", quick)),
    error, el("button", {class: "btn primary"}, "Save settings"));
}

/* ---------- light and dark ---------- */
const THEME = "mennova-theme";
document.documentElement.dataset.theme = localStorageTheme();
function localStorageTheme(){ try { return localStorage.getItem(THEME) === "dark" ? "dark" : "light"; } catch (e){ return "light"; } }
function themeItem(close){
  const b = el("button", {onclick: () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; store(THEME, t); name(); close(); }});
  const name = () => b.replaceChildren(document.documentElement.dataset.theme === "dark" ? "Light colours " : "Dark colours ", ar(document.documentElement.dataset.theme === "dark" ? "الوضع الفاتح" : "الوضع الليلي"));
  name(); return b;
}

function openImport(){
  const result = el("p", {class: "hint"});
  const input = el("input", {type: "file", accept: ".csv,text/csv", onchange: async () => {
    try {
      const rows = Core.parseCSV(Core.decodeBuffer(await input.files[0].arrayBuffer())), h = rows[0].map(Core.norm);
      const [c, a, f] = ["order code", "action", "feedback"].map(x => h.indexOf(x));
      if (c < 0 || a < 0 || f < 0) throw new Error("columns");
      const d = await api("import", {rows: rows.slice(1).map(r => [r[c] || "", r[a] || "", r[f] || ""])});
      result.textContent = num(d.added) + " added. " + num(d.kept) + " left alone because the order already has a note here. " + num(d.unknown) + " codes were not found.";
      poll();
    } catch (e){ result.textContent = e.message === "columns" ? "This is not an Export feedback file: it needs the columns Order Code, Action and Feedback." : "Could not read this file. Try again."; }
  }});
  openDialog("Import old feedback", el("p", {class: "hint"}, "Choose the file you got from “Export feedback” in the old version. Notes that are already here are never replaced. ", ar("اختار ملف Export feedback من النسخة القديمة")), input, result);
}

/* ---------- copy, export ---------- */
/** Plain codes for a chat, and the same codes as Vendoor links where links are kept (Google Sheets, Docs, Excel). */
async function copyCodes(codes){
  const box = el("table", {}, codes.map(c => el("tr", {}, el("td", {}, Core.vendoorLink(c) ? el("a", {href: Core.vendoorLink(c)}, c) : c))));
  try {
    await navigator.clipboard.write([new ClipboardItem({"text/plain": new Blob([codes.join("\n")], {type: "text/plain"}), "text/html": new Blob([box.outerHTML], {type: "text/html"})})]);
    flash(num(codes.length) + (codes.length === 1 ? " code copied" : " codes copied"));
  } catch (e){ copy(codes.join("\n"), num(codes.length) + " codes copied"); }
}
$("#copyBtn").addEventListener("click", () => {
  const codes = shownList.map(o => o.code).filter(c => !c.startsWith("~"));
  codes.length ? copyCodes(codes) : flash("No order codes to copy");
});
$("#exportBtn").addEventListener("click", () => {
  if (!shownList.length) return flash("Nothing to export");
  const now = new Date(), head = ["Order Code", "Vendoor link", "Date", "Customer", "Phone", "Phone 2", "Governorate", "City", "Products", "Total", "Status", "Days in status", "Courier", "Vendoor comment", "Assigned to", "Tickets", "Last action", "Last ticket", "By", "Sent at", "All tickets"];
  const lines = shownList.map(o => { const i = infoOf(o.code), t = i.last || {}, when = x => fmtTime(new Date(x.at * 1000)); return [o.code.startsWith("~") ? "" : o.code, Core.vendoorLink(o.code), o.createdDate ? Core.dayKey(o.createdDate) : "", o.name, o.phone, o.phone2, o.gov, o.city,
    o.items.map(i => i.qty + " × " + [i.name, i.color, i.size].filter(Boolean).join(" ")).join(" | "), o.total, o.status === "other" ? o.statusText : STATUS[o.status].label, Core.daysIn(o, now), o.courier, o.ticket, i.owner, i.count, t.action, t.text, t.by_name, t.at ? when(t) : "", (S.tickets.get(o.code) || []).map(x => "[" + when(x) + (x.by_name ? " " + x.by_name : "") + "] " + [x.action, x.text].filter(Boolean).join(": ")).join(" | ")].map(Core.csvCell).join(","); });
  download("mennova-" + S.f.tab + "-" + Core.dayKey(now) + ".csv", [head.map(Core.csvCell).join(","), ...lines]);
  flash(num(lines.length) + (lines.length === 1 ? " order exported" : " orders exported"));
});

/* ---------- file mode ---------- */
const FILE_DATA = "mennova-file-v2";
function openFileMode(){
  S.live = false; show("app"); $("#uploadCard").hidden = false; $("#who").hidden = true;
  buildControls();
  S.tickets = new Map(Object.entries(load(FILE_TICKETS) || {}));
  for (const [c, x] of Object.entries((load(localKey()) || {}).typed || {})) S.typed.set(c, x);
  const old = Object.assign({}, load("mennova-feedback-v1"), load("mennova-notes-v2")); // what the earlier versions kept
  for (const c in old) if (!S.tickets.has(c) && (old[c].action || old[c].feedback)) S.tickets.set(c, [{id: 1, uid: "old-" + c, code: c, action: old[c].action || "", text: old[c].feedback || "", by_name: "", at: old[c].at > 1e11 ? Math.floor(old[c].at / 1000) : old[c].at || 0, order_status: old[c].order_status || ""}]);
  $("#saveNote").replaceChildren("Press Enter to save a ticket. Tickets are kept in this browser only. ", ar("التيكتات بتتحفظ في المتصفح ده بس."));
  const d = load(FILE_DATA);
  if (d) useRows(d.rows, d.name, d.at); else refresh();
}
function useRows(data, name, at){
  S.orders = new Map(Core.ordersFromRows(data).map(o => [o.code, o]));
  rows.clear(); $("#rows").replaceChildren(); S.limit = PAGE;
  $("#sync").textContent = "File: " + name + ", " + fmtTime(new Date(at)); $("#sync").className = "sync";
  refresh();
}
function takeFile(data, name){
  if (data.length < 2) return flash("The file looks empty");
  if (Core.detectColumns(data[0]).status == null) return flash("No status column found in this file");
  const at = Date.now();
  useRows(data, name, at);
  store(FILE_DATA, null); // never leave yesterday's file behind when today's does not fit
  flash(num(S.orders.size) + " orders loaded" + (store(FILE_DATA, JSON.stringify({rows: data, name, at})) ? "" : ". Too big to keep: upload it again after a refresh."));
}
$("#fileInput").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try { takeFile(Core.parseCSV(Core.decodeBuffer(await f.arrayBuffer())), f.name); } catch (x){ flash("Could not read this file"); }
  e.target.value = "";
});
$("#sampleBtn").addEventListener("click", async () => {
  try { takeFile(Core.parseCSV(await (await fetch("sample-orders.csv")).text()), "sample-orders.csv"); } catch (e){ flash("Could not load the sample"); }
});

start();
