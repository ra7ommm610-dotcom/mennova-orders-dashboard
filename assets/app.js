/* The page. Two ways to run:
   - live: api.php answers, so orders and follow-up notes come from the server and are shared by the whole team;
   - file: there is no api.php (GitHub Pages, a local copy), so a CSV is uploaded and notes stay in this browser. */
"use strict";
const {CONFIG, STATUS} = Core;
const POLL_MS = 15000, PAGE = 60, SAVE_MS = 700;
const $ = s => document.querySelector(s);

const S = {
  live: false, user: null, rev: 0, sync: null, online: true,
  orders: new Map(), notes: new Map(),
  pending: new Map(),     // code -> what was typed here and is not on the server yet
  f: {tab: "follow", view: "all", search: "", status: "", action: "", gov: "", courier: "", from: "", to: ""},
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
function flash(msg){
  const e = $("#flash"); e.textContent = msg; e.classList.add("on");
  clearTimeout(flash.t); flash.t = setTimeout(() => e.classList.remove("on"), 2200);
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
  openLive();
}
// a sign-up link pasted into a tab that already shows the sign-in page only changes the part after #
window.addEventListener("hashchange", () => { if (location.hash.startsWith("#invite=")) location.reload(); });
let authSubmit = null;
function authView(title, hint, isInvite, submit){
  show("auth");
  $("#authTitle").textContent = title; $("#authHint").textContent = hint;
  $("#nameField").hidden = isInvite; $("#againField").hidden = !isInvite;
  $("#authPass").autocomplete = isInvite ? "new-password" : "current-password";
  $("#authGo").textContent = isInvite ? "Save and open the dashboard" : "Sign in";
  $("#authPass").value = $("#authAgain").value = ""; $("#authError").textContent = "";
  authSubmit = submit;
  $(isInvite ? "#authPass" : "#authName").focus();
}
const AUTH_ERRORS = {
  wrong_login: "Wrong name or password. الاسم أو كلمة السر غلط",
  too_many_tries: "Too many tries. Wait 15 minutes. محاولات كتير، استنى ربع ساعة",
  invite_expired: "This link was used or has expired. Ask for a new one. اللينك ده اتستخدم أو انتهى",
  password_length: "Use 8 characters or more. كلمة السر 8 حروف على الأقل"
};
$("#authForm").addEventListener("submit", async e => {
  e.preventDefault();
  $("#authGo").disabled = true; $("#authError").textContent = "";
  try { S.user = await authSubmit(); S.live = true; openLive(); }
  catch (x){ $("#authError").textContent = AUTH_ERRORS[x.message] || x.shown || "The server did not answer. Try again."; }
  $("#authGo").disabled = false;
});
function signIn(){
  stopPolling();
  authView("Sign in", "تسجيل الدخول", false, () => api("login", {name: $("#authName").value, password: $("#authPass").value}));
}
async function invite(token){
  let name;
  try { name = (await api("invite-info", {token})).name; }
  catch (e){ signIn(); $("#authError").textContent = AUTH_ERRORS[e.message] || "The server did not answer. Open the link again."; return; }
  authView("Welcome, " + name, "Choose your password. You sign in with the name “" + name + "”. اختار كلمة سر لحسابك", true, () => {
    if ($("#authPass").value !== $("#authAgain").value) throw Object.assign(new Error("again"), {shown: "The two passwords are different. كلمتين السر مش زي بعض"});
    return api("accept", {token, password: $("#authPass").value});
  });
  $("#authName").value = name;
}

/* ---------- live mode ---------- */
let pollTimer = null, polling = false, tick = null;
function openLive(){
  show("app");
  S.rev = 0; S.orders.clear(); S.notes.clear(); S.pending.clear(); rows.clear(); $("#rows").replaceChildren();
  const saved = load(pendingKey()) || {};
  for (const c in saved) S.pending.set(c, Object.assign(saved[c], {sending: false, clash: null, error: ""}));
  $("#who").replaceChildren(el("span", {dir: "auto"}, S.user.name),
    S.user.role === "admin" && el("button", {class: "link", onclick: openTeam}, "Team"),
    el("button", {class: "link", onclick: openImport}, "Import old feedback"),
    el("button", {class: "link", onclick: signOut}, "Sign out"));
  $("#saveNote").replaceChildren("What you type is kept as a draft and the whole team sees it. Press Save when the follow-up is finished. ",
    ar("اللي بتكتبه بيتحفظ مسودة لوحده وكل الفريق بيشوفه، ودوس Save لما تخلّص المتابعة."));
  buildControls();
  $("#empty").hidden = false; $("#empty").textContent = "Loading orders…";
  poll().then(() => { for (const c of S.pending.keys()) schedule(c, 0); });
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
    if (d.full){ S.orders.clear(); S.notes.clear(); }
    for (const r of d.orders){ const o = Core.fromApi(d.fields, r); S.orders.set(o.code, o); }
    for (const n of d.notes) takeNote(n);
    S.rev = d.rev;
    if (d.full || d.orders.length || d.notes.length) refresh();
  } catch (e){
    if (e.status === 401){ polling = false; S.user = null; return signIn(); }
    S.online = false;
  }
  polling = false;
  renderSync();
  if (!document.hidden) pollTimer = setTimeout(poll, S.online ? POLL_MS : 30000);
}
document.addEventListener("visibilitychange", () => { if (S.live && S.user && !document.hidden) poll(); });
window.addEventListener("online", () => { if (S.live && S.user){ poll(); for (const c of S.pending.keys()) schedule(c, 0); } });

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
async function signOut(){
  if (S.pending.size && !confirm("Some text is not saved on the server yet and will be lost. Sign out anyway?")) return;
  try { await api("logout", {}); } catch (e){ if (e.status !== 401) return flash("Could not sign out. Check the connection."); }
  store(pendingKey(), null); S.user = null; S.orders.clear(); S.notes.clear(); rows.clear(); $("#rows").replaceChildren();
  signIn();
}

/* ---------- drafts: typed text is kept in the browser at once and sent a moment later ---------- */
const pendingKey = () => "mennova-pending-v2:" + (S.user ? S.user.name : "");
const FILE_NOTES = "mennova-notes-v2";
const noteOf = code => S.pending.get(code) || S.notes.get(code);
function keepPending(){
  const o = {};
  for (const [c, p] of S.pending) o[c] = {action: p.action, feedback: p.feedback, due: p.due, state: p.state, base: p.base, seq: p.seq, order_status: p.order_status};
  return store(pendingKey(), S.pending.size ? JSON.stringify(o) : null);
}
/** A note from the server. If something else is being typed here on the same order, show both. */
function takeNote(n){
  S.notes.set(n.code, n);
  const p = S.pending.get(n.code);
  if (!p || p.sending) return;
  if (p.action === n.action && p.feedback === n.feedback && p.due === n.due && (p.state === n.state || p.state === "draft")){ S.pending.delete(n.code); keepPending(); }
  else if (n.ver !== p.base && n.by_name !== S.user.name) p.clash = n;
}
function edit(code, patch){
  const old = noteOf(code) || {}, p = S.pending.get(code), o = S.orders.get(code);
  const next = Object.assign({action: old.action || "", feedback: old.feedback || "", due: old.due || "", state: "draft"}, patch,
    {base: p ? p.base : old.ver || 0, seq: (p ? p.seq : 0) + 1, sending: p ? p.sending : false, clash: p ? p.clash : null, error: "", order_status: o ? o.statusText : ""});
  S.pending.set(code, next);
  if (!S.live) return saveInBrowser(code);
  next.kept = keepPending();
  schedule(code, patch.state === "done" ? 0 : SAVE_MS);
  paint(code);
}
function schedule(code, ms){ const p = S.pending.get(code); if (!p) return; clearTimeout(p.timer); p.timer = setTimeout(() => send(code), ms); }
async function send(code, leaving){
  const p = S.pending.get(code);
  if (!p || p.clash || (p.sending && !leaving)) return;
  clearTimeout(p.timer);
  const seq = p.seq, state = p.state;
  p.sending = true; paint(code);
  try {
    const {note} = await api("note", {code, action: p.action, feedback: p.feedback, due: p.due, state, base: p.base}, leaving);
    if (note) S.notes.set(code, note); else S.notes.delete(code);
    p.sending = false; p.error = "";
    if (p.seq === seq){ S.pending.delete(code); if (state === "done") flash("Saved. اتحفظ"); }
    else { p.base = note ? note.ver : 0; schedule(code, 0); }
    keepPending();
  } catch (e){
    p.sending = false;
    if (e.status === 409){ p.clash = e.data.note; S.notes.set(code, e.data.note); }
    else if (e.status === 401){ S.user = null; return signIn(); }
    else if (e.status === 404 || e.status === 400) p.error = "The server refused this. Copy your text and reload the page.";
    else { p.error = p.kept === false ? "Not saved. Keep this page open." : "Kept on this device. It will be sent when the connection is back."; schedule(code, 6000); }
  }
  refresh(code);
}
/** File mode: this browser is the only place, so say plainly when it could not keep the text. */
function saveInBrowser(code){
  const p = S.pending.get(code);
  clearTimeout(p.timer);
  p.timer = setTimeout(() => {
    const n = {code, action: p.action, feedback: p.feedback, due: p.due, state: p.action || p.feedback || p.due ? p.state : "", order_status: p.order_status, at: Math.floor(Date.now() / 1000), by_name: ""};
    const all = Object.fromEntries(S.notes); all[code] = n;
    if (store(FILE_NOTES, JSON.stringify(all))){ S.notes.set(code, n); S.pending.delete(code); if (n.state === "done") flash("Saved in this browser"); }
    else p.error = "Not saved: this browser's storage is full. Export the list before you close the page.";
    refresh(code);
  }, p.state === "done" ? 0 : 400);
  paint(code);
}
window.addEventListener("pagehide", () => { if (S.live) for (const [c, p] of S.pending) if (!p.error || p.kept === false) send(c, true); });
function settle(code, mine){ // two people wrote on the same order
  const p = S.pending.get(code);
  if (!p || !p.clash) return;
  if (mine){ p.base = p.clash.ver; p.clash = null; p.seq++; keepPending(); send(code); }
  else { S.pending.delete(code); keepPending(); }
  const r = rows.get(code); if (r) r.fill(true);
  refresh(code);
}

/* ---------- controls ---------- */
const TABS = [["follow", "Follow-up", "المتابعة"], ["returns", "Returns & cancellations", "المرتجعات"], ["all", "All orders", "كل الأوردرات"], ["insights", "Numbers", "الأرقام"]];
const VIEW_CHIPS = [["all", "All", "الكل"], ["todo", "Not followed up", "محتاج متابعة"], ["stalled", "Stalled", "واقف"], ["due", "Due today", "ميعاده جه"], ["draft", "Drafts", "مسودات"]];
function buildControls(){
  $("#tabs").replaceChildren(...TABS.map(([k, t, a]) => el("button", {class: "tab", role: "tab", "data-tab": k, onclick: () => { S.f.tab = k; S.f.view = "all"; S.f.status = ""; S.limit = PAGE; refresh(); }}, t + " ", ar(a))));
  $("#views").replaceChildren(...VIEW_CHIPS.map(([k, t, a]) => el("button", {class: "chip", "data-view": k, onclick: () => { S.f.view = k; S.limit = PAGE; refresh(); }}, t + " ", ar(a), el("b", {}))));
}
for (const [id, key] of [["#fStatus", "status"], ["#fAction", "action"], ["#fGov", "gov"], ["#fCourier", "courier"], ["#fFrom", "from"], ["#fTo", "to"]])
  $(id).addEventListener("change", e => { S.f[key] = e.target.value; S.limit = PAGE; refresh(); });
$("#search").addEventListener("input", e => { S.f.search = e.target.value; S.limit = PAGE; clearTimeout(S.searchTimer); S.searchTimer = setTimeout(refresh, 120); });
$("#clearBtn").addEventListener("click", () => {
  Object.assign(S.f, {view: "all", search: "", status: "", action: "", gov: "", courier: "", from: "", to: ""});
  for (const id of ["#search", "#fFrom", "#fTo"]) $(id).value = "";
  S.limit = PAGE; refresh();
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
  renderCards(all, now);
  const insights = S.f.tab === "insights";
  document.querySelectorAll("#tabs .tab").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === S.f.tab));
  $("#listPane").hidden = insights; $("#insights").hidden = !insights; $("#tools").hidden = insights;
  if (insights) return renderInsights(all, now);

  const tab = Core.select(all, noteOf, {tab: S.f.tab}, now);
  document.querySelectorAll("#views .chip").forEach(b => {
    b.setAttribute("aria-pressed", b.dataset.view === S.f.view);
    b.querySelector("b").textContent = num(tab.filter(o => Core.VIEWS[b.dataset.view](o, noteOf(o.code), now)).length);
    b.hidden = b.dataset.view === "stalled" && S.f.tab === "returns";
  });
  $("#views").hidden = S.f.tab === "follow"; // there the cards above do the same
  fillFilters(tab);
  $("#clearBtn").hidden = !(S.f.search || S.f.status || S.f.action || S.f.gov || S.f.courier || S.f.from || S.f.to || S.f.view !== "all");
  if (typing()){ waiting = true; for (const c of code ? [code] : rows.keys()) paint(c); return; }

  waiting = false;
  shownList = Core.select(all, noteOf, S.f, now);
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
    (S.f.tab === "follow" ? ". Stalled means more than " + CONFIG.stalledDays + " days in the same status (" + CONFIG.stalledDaysByStatus.shipped + " when shipped)." : "") : "";
  $("#list").hidden = !page.length;
  $("#empty").hidden = !!page.length;
  if (!page.length) $("#empty").replaceChildren(S.orders.size ? "No orders match. " : S.live ? "No orders yet. " : "Upload the orders file to start. ",
    ar(S.orders.size ? "مفيش أوردرات بالمواصفات دي" : S.live ? "لسه مفيش أوردرات" : "ارفعي ملف الأوردرات من فوق"));
  const rest = shownList.length - page.length;
  $("#moreBtn").hidden = rest <= 0;
  $("#moreBtn").textContent = "Show " + num(Math.min(PAGE, rest)) + " more (" + num(rest) + " left)";
}
$("#rows").addEventListener("focusout", () => setTimeout(() => { if (waiting && !typing()) refresh(); }, 250));
function paint(code){ const r = rows.get(code); if (r) r.fill(); }

function makeRow(code){
  const c = {}, box = cls => c[cls] = el("div", {class: "c-" + cls, role: "cell"});
  const row = el("div", {class: "row", role: "row"}, box("order"), box("customer"), box("items"), box("status"), box("ticket"), box("follow"));
  const action = el("select", {"aria-label": "Action", onchange: () => edit(code, {action: action.value})});
  const due = el("input", {type: "date", onchange: () => edit(code, {due: due.value})});
  const save = el("button", {class: "btn", title: "The follow-up is finished", onclick: () => edit(code, {state: "done"})}, "Save");
  const text = el("textarea", {rows: 1, maxLength: 2000, dir: "auto", placeholder: "Write the reply…  اكتب الرد", "aria-label": "Feedback", oninput: () => edit(code, {feedback: text.value}),
    onkeydown: e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) edit(code, {state: "done", feedback: text.value}); }});
  const state = el("div", {class: "state"}), clash = el("div", {class: "clash", hidden: true});
  c.follow.append(el("div", {class: "follow"}, action, el("label", {class: "due"}, "Follow up again on", due), save, text, state, clash));

  let sig = "", stateSig = "";
  function fill(force){
    const o = S.orders.get(code); if (!o) return;
    const n = noteOf(code) || {}, now = new Date(), st = STATUS[o.status], d = Core.daysIn(o, now), late = Core.isStalled(o, now);
    const s = JSON.stringify([o.name, o.phone, o.phone2, o.gov, o.city, o.items, o.more, o.total, o.statusText, o.courier, o.ticket, o.created, d]);
    if (s !== sig){
      sig = s;
      c.order.replaceChildren(el("button", {class: "code", onclick: () => openOrder(code)}, code.startsWith("~") ? "Details" : code), el("div", {class: "sub"}, fmtDay(o.createdDate)));
      const phones = [...new Set([o.phone, o.phone2])].filter(p => Core.phoneDigits(p).length >= 7), wa = Core.whatsapp(o.phone);
      c.customer.replaceChildren(el("div", {class: "name", dir: "auto"}, o.name || "–"),
        el("div", {class: "contact"}, phones.map(p => el("a", {href: "tel:" + Core.phoneDigits(p)}, p)), wa && el("a", {href: wa, target: "_blank", rel: "noopener noreferrer"}, "WhatsApp")),
        el("div", {class: "sub", dir: "auto"}, [o.gov, o.city].filter(Boolean).join("، ")));
      c.items.replaceChildren(...o.items.slice(0, 3).map(i => el("div", {class: "item", dir: "auto"}, (i.qty > 1 ? i.qty + " × " : "") + i.name, el("span", {class: "sub"}, parts(i.color, i.size)))),
        ...(o.items.length > 3 || o.more ? [el("div", {class: "sub"}, o.more ? "and more products" : "and " + (o.items.length - 3) + " more")] : []),
        ...(o.total ? [el("div", {class: "sub"}, num(o.total) + " EGP")] : []));
      c.status.replaceChildren(el("span", {class: "pill " + st.group, title: o.statusText}, o.status === "other" ? o.statusText || "Unknown" : st.label), el("div", {class: "ar start"}, st.ar),
        el("div", {class: late ? "late-tag" : "sub"}, d == null ? "" : (late ? "Stalled, " : "") + (d === 0 ? "since today" : d + (d === 1 ? " day" : " days"))), el("div", {class: "sub"}, o.courier || ""));
      c.ticket.replaceChildren(...(o.ticket ? [el("div", {dir: "auto"}, o.ticket.length > 140 ? o.ticket.slice(0, 140) + "…" : o.ticket), el("div", {class: "sub"}, fmtTime(Core.parseDate(o.ticketAt)))] : []));
    }
    const active = document.activeElement, put = (e, v) => { if ((force || e !== active) && e.value !== v) e.value = v; };
    if (!action.options.length || (n.action && ![...action.options].some(x => x.value === n.action)))
      action.replaceChildren(el("option", {value: ""}, "Action…"), ...[...new Set(CONFIG.actions.concat(n.action || []))].map(a => el("option", {value: a}, a)));
    put(action, n.action || ""); put(due, n.due || ""); put(text, n.feedback || "");

    const p = S.pending.get(code), moved = !p && n.state === "done" && Core.needsFollowUp(o, n);
    const ss = JSON.stringify([n.state, n.by_name, n.at && ago(n.at), p && [p.sending, p.error, p.clash], moved]);
    if (ss === stateSig) return;
    stateSig = ss;
    save.disabled = !(n.action || n.feedback || n.due) || (n.state === "done" && !p);
    save.classList.toggle("primary", n.state === "draft");
    state.replaceChildren(...(p && p.error ? [el("span", {class: "tag bad"}, p.error)] : p && !p.clash ? [el("span", {class: "tag draft"}, p.state === "done" ? "Saving…" : "Draft"), p.state === "done" ? "" : "saving…"] :
      n.state ? [el("span", {class: "tag " + n.state}, n.state === "done" ? "Saved" : "Draft"), el("span", {dir: "auto"}, n.by_name || ""), el("span", {}, n.at ? ago(n.at) : "")] : []).filter(Boolean));
    if (moved) state.append(el("div", {class: "moved"}, "The order moved to “" + st.label + "” after this. ", ar("حالة الأوردر اتغيرت بعد المتابعة دي")));
    clash.hidden = !(p && p.clash);
    if (p && p.clash) clash.replaceChildren(el("span", {dir: "auto"}, p.clash.by_name), " also wrote on this order: ", el("q", {dir: "auto"}, [p.clash.action, p.clash.feedback, p.clash.due].filter(Boolean).join(" · ") || "(cleared it)"),
      el("div", {}, el("button", {class: "btn", onclick: () => settle(code, false)}, "Use theirs"), el("button", {class: "btn", onclick: () => settle(code, true)}, "Keep mine")));
  }
  return {el: row, fill};
}

/* ---------- cards ---------- */
function renderCards(all, now){
  const open = all.filter(o => Core.group(o) === "open"), n = view => open.filter(o => Core.VIEWS[view](o, noteOf(o.code), now)).length;
  const cards = [["Open orders", "أوردرات مفتوحة", open.length, "all"], ["Not followed up", "محتاجة متابعة", n("todo"), "todo"], ["Stalled", "واقفة أكتر من المسموح", n("stalled"), "stalled"],
    ["Due today", "ميعاد متابعتها جه", n("due"), "due"], ["Drafts", "مسودات لسه ما خلصتش", n("draft"), "draft"]];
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
function openDialog(title, ...body){ $("#dialogTitle").textContent = title; $("#dialogBody").replaceChildren(...body); if (!dialog.open) dialog.showModal(); }

async function openOrder(code){
  const o = S.orders.get(code); if (!o) return;
  const st = STATUS[o.status], facts = el("dl", {class: "facts"}), fact = (k, v) => { if (v) facts.append(el("dt", {}, k), el("dd", {dir: "auto"}, v)); };
  fact("Customer", o.name); fact("Phone", [...new Set([o.phone, o.phone2])].filter(Boolean).join(" · ")); fact("Area", [o.gov, o.city].filter(Boolean).join("، "));
  fact("Status", (o.status === "other" ? o.statusText : st.label) + (o.statusDate ? ", since " + fmtTime(o.statusDate) : "")); fact("Courier", o.courier); fact("Waybill", o.waybill);
  fact("Ordered", fmtTime(o.createdDate)); fact("Shipping", o.ship ? num(o.ship) + " EGP" : ""); fact("Total", o.total ? num(o.total) + " EGP" : "");
  (o.extra || []).forEach(([k, v]) => fact(k, v));
  const items = el("section", {}, el("h3", {}, "Products"), el("table", {class: "stats"}, el("tbody", {}, o.items.map(i => el("tr", {}, el("td", {dir: "auto"}, i.name, el("div", {class: "sub"}, parts(i.color, i.size))), el("td", {}, "× " + i.qty), el("td", {}, i.price ? num(i.price) + " EGP" : ""))))));
  const more = el("div", {}, S.live ? "Loading the history…" : "");
  openDialog(code.startsWith("~") ? o.name || "Order" : "Order " + code, facts, items, more);
  if (!S.live) return;
  try {
    const d = await api("order&code=" + encodeURIComponent(code));
    fact("Address", d.address);
    const line = (at, ...x) => el("li", {}, el("time", {}, at), el("div", {dir: "auto"}, ...x));
    more.replaceChildren(
      ...(d.notes.length ? [el("section", {}, el("h3", {}, "Follow-up history ", ar("متابعات الفريق")), el("ul", {class: "log"}, d.notes.map(n => line(fmtTime(new Date(n.at * 1000)), [n.action, n.feedback, n.due && "again on " + n.due].filter(Boolean).join(" · "), el("div", {class: "sub"}, n.by_name + (n.kind === "draft" ? ", draft that was replaced" : ""))))))] : []),
      el("section", {}, el("h3", {}, "On Vendoor ", ar("سجل فيندور")), d.events.length ? el("ul", {class: "log"}, d.events.map(e => line(fmtTime(Core.parseDate(e.at)), e.text))) : el("p", {class: "hint"}, "Nothing recorded yet.")));
    more.style.display = "grid"; more.style.gap = "20px";
  } catch (e){ more.textContent = "Could not load the history. Close this and open it again."; }
}

async function openTeam(){
  const list = el("ul", {class: "log"}), name = el("input", {maxLength: 60, dir: "auto"}), role = el("select", {}, el("option", {value: "member"}, "Team member"), el("option", {value: "admin"}, "Admin, can manage the team"));
  const link = el("div", {}), error = el("p", {class: "error"});
  async function reload(){
    const t = await api("team");
    list.replaceChildren(...t.users.map(u => el("li", {}, el("span", {dir: "auto"}, u.name), el("div", {class: "inline"}, el("span", {class: "sub"}, (u.role === "admin" ? "Admin" : "Team member") + (!u.active ? ", switched off" : u.seen ? ", last here " + ago(u.seen) : "")),
      u.name !== S.user.name && el("button", {class: "link", onclick: () => run(() => api("member", {id: u.id, active: !u.active}))}, u.active ? "Switch off" : "Switch on"),
      u.name !== S.user.name && u.active && el("button", {class: "link", onclick: () => makeLink(u.name, u.role)}, "New password link")))),
      ...t.invites.map(i => el("li", {}, el("span", {dir: "auto"}, i.name), el("span", {class: "sub"}, "Invited, has not opened the link yet"))));
  }
  const run = async fn => { error.textContent = ""; try { await fn(); await reload(); } catch (e){ error.textContent = "That did not work. Try again."; } };
  const makeLink = (n, r) => run(async () => {
    const {token} = await api("invite", {name: n, role: r}), url = location.origin + location.pathname + "#invite=" + token;
    const box = el("input", {readOnly: true, value: url, "aria-label": "Link"});
    link.replaceChildren(el("p", {class: "hint", dir: "auto"}, "Send this link to " + n + " only. It works once, for 7 days, and they pick their own password."), el("div", {class: "copybox"}, box, el("button", {class: "btn primary", onclick: () => copy(url, "Link copied")}, "Copy link")));
  });
  const form = el("form", {class: "inline", onsubmit: e => { e.preventDefault(); if (name.value.trim()) makeLink(name.value.trim(), role.value).then(() => name.value = ""); }},
    el("label", {class: "field"}, "Name", name), el("label", {class: "field"}, "Role", role), el("button", {class: "btn primary"}, "Create link"));
  openDialog("Team", el("section", {}, el("h3", {}, "Add someone ", ar("ضيف حد للفريق")), form, error, link), el("section", {}, el("h3", {}, "Who can sign in"), list));
  run(async () => {});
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
$("#copyBtn").addEventListener("click", () => {
  const codes = shownList.map(o => o.code).filter(c => !c.startsWith("~"));
  codes.length ? copy(codes.join("\n"), num(codes.length) + " codes copied") : flash("No order codes to copy");
});
$("#exportBtn").addEventListener("click", () => {
  if (!shownList.length) return flash("Nothing to export");
  const now = new Date(), head = ["Order Code", "Date", "Customer", "Phone", "Phone 2", "Governorate", "City", "Products", "Total", "Status", "Days in status", "Courier", "Vendoor comment", "Action", "Feedback", "Follow up on", "Note state", "By", "Updated at"];
  const lines = shownList.map(o => { const n = noteOf(o.code) || {}; return [o.code.startsWith("~") ? "" : o.code, o.createdDate ? Core.dayKey(o.createdDate) : "", o.name, o.phone, o.phone2, o.gov, o.city,
    o.items.map(i => i.qty + " × " + [i.name, i.color, i.size].filter(Boolean).join(" ")).join(" | "), o.total, o.status === "other" ? o.statusText : STATUS[o.status].label, Core.daysIn(o, now), o.courier, o.ticket, n.action, n.feedback, n.due, n.state, n.by_name, n.at ? fmtTime(new Date(n.at * 1000)) : ""].map(Core.csvCell).join(","); });
  download("mennova-" + S.f.tab + "-" + Core.dayKey(now) + ".csv", [head.map(Core.csvCell).join(","), ...lines]);
  flash(num(lines.length) + (lines.length === 1 ? " order exported" : " orders exported"));
});

/* ---------- file mode ---------- */
const FILE_DATA = "mennova-file-v2";
function openFileMode(){
  S.live = false; show("app"); $("#uploadCard").hidden = false; $("#who").hidden = true;
  buildControls();
  S.notes = new Map(Object.entries(load(FILE_NOTES) || {}));
  const old = load("mennova-feedback-v1") || {}; // notes of the first version
  for (const c in old) if (!S.notes.has(c)) S.notes.set(c, {code: c, action: old[c].action || "", feedback: old[c].feedback || "", due: "", state: "done", order_status: "", at: Math.floor((old[c].at || 0) / 1000), by_name: ""});
  $("#saveNote").replaceChildren("Action and feedback are kept in this browser only. ", ar("الأكشن والفيدباك بيتحفظوا في المتصفح ده بس."));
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
