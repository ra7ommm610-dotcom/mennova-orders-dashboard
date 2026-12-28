/* The rules of the dashboard, with nothing about the page in them. Tested by tests/core.test.js.
   CONFIG is the part that normally needs editing. */
(function (root) {
"use strict";

const CONFIG = {
  // An order is stalled after this many days in its status.
  stalledDays: 3,
  stalledDaysByStatus: {shipped: 5},

  // Ready replies under the ticket box. Admins change them in Settings; these are for the CSV version.
  quick: ["لا يرد", "الرقم مغلق", "مشغول", "تم إرسال رسالة واتساب", "هيستلم", "العميل لغى الأوردر"],

  // The Action dropdown. Edit freely; saved answers keep their text.
  actions: ["Called - confirmed", "No answer", "Phone off", "Postponed", "Wrong number",
    "Cancelled by customer", "Follow up later", "Sent to shipping", "Resolved"],

  // Order statuses, in the order of an order's life. `vendoor` is the exact name Vendoor uses.
  // group: open = needs follow-up, back = returned or cancelled, ok = reached the customer.
  statuses: [
    {key: "new",        vendoor: "New",        label: "New",        ar: "جديد",            group: "open"},
    {key: "pending",    vendoor: "Pending",    label: "Pending",    ar: "معلّق",            group: "open"},
    {key: "processing", vendoor: "Processing", label: "Processing", ar: "بيتجهّز",          group: "open"},
    {key: "printed",    vendoor: "Printed",    label: "Printed",    ar: "اتطبع",            group: "open"},
    {key: "shipped",    vendoor: "Shipped",    label: "Shipped",    ar: "اتشحن",            group: "open"},
    {key: "other",      vendoor: "",           label: "Other",      ar: "حالة تانية",       group: "open"},
    {key: "delivered",  vendoor: "Delivered",  label: "Delivered",  ar: "اتسلّم",           group: "ok"},
    {key: "partial",    vendoor: "Partial delivery", label: "Partly delivered", ar: "تسليم جزئي", group: "ok"},
    {key: "collected",  vendoor: "Collected",  label: "Collected",  ar: "اتحصّل",           group: "ok"},
    {key: "paid",       vendoor: "Commission paid", label: "Commission paid", ar: "العمولة اتدفعت", group: "ok"},
    {key: "returning",  vendoor: "Returned From Shipping But Not Recive", label: "Returned, on the way", ar: "راجع في الطريق", group: "back"},
    {key: "returned",   vendoor: "Returned From Shipping And Recive", label: "Returned, received", ar: "رجع المخزن", group: "back"},
    {key: "cancelled",  vendoor: "Canceled",   label: "Cancelled",  ar: "اتلغى",            group: "back"},
    {key: "refundreq",  vendoor: "Refund request", label: "Refund request", ar: "طلب استرداد", group: "back"},
    {key: "refunded",   vendoor: "Refunded",   label: "Refunded",   ar: "اترد",             group: "back"},
    {key: "refundcom",  vendoor: "Refunded Commission", label: "Commission refunded", ar: "العمولة اتردت", group: "back"}
  ],

  // CSV upload only: header names looked for (Arabic and English). Add a new name here if an export renames a column.
  columns: {
    code:      ["الرقم العشوائي", "order code", "order id", "code", "order no", "order number", "order", "كود", "كود الاوردر", "رقم الاوردر", "رقم الطلب", "الأوردر"],
    name:      ["customer name", "customer", "client name", "client", "name", "اسم العميل", "الاسم", "الإسم", "العميل"],
    phone:     ["phone number", "phone", "mobile", "tel", "telephone", "موبايل", "الموبايل", "تليفون", "التليفون", "هاتف", "الهاتف", "رقم الموبايل"],
    product:   ["product name", "product", "item", "المنتج", "اسم المنتج", "الصنف"],
    status:    ["order status", "status", "الحالة", "حالة الاوردر", "حالة الطلب", "الستاتس"],
    statusDate:["status date", "last update", "last updated", "updated at", "updated", "تاريخ التحديث", "تاريخ اخر تحديث", "اخر تحديث"],
    date:      ["order date", "date", "created at", "created", "التاريخ", "تاريخ الطلب", "تاريخ الاوردر"],
    gov:       ["governorate", "city", "محافظة", "المحافظة", "المدينة"],
    total:     ["total", "الاجمالي", "التوتال"]
  }
};

const STATUS = Object.fromEntries(CONFIG.statuses.map(s => [s.key, s]));

/* ---------- text ---------- */
function norm(s){
  return String(s == null ? "" : s).toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[_\-\/]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Status text -> key. Vendoor's own names match exactly; the rest is for uploaded files with other wording. */
const BY_NAME = Object.fromEntries(CONFIG.statuses.filter(s => s.vendoor).map(s => [norm(s.vendoor), s.key]));
function statusOf(text, exact){
  const s = norm(text);
  if (!s) return "other";
  if (BY_NAME[s]) return BY_NAME[s];
  const has = (...w) => w.some(x => s.includes(norm(x)));
  if (/^shipped/.test(s)) return "shipped";
  if (exact) return "other"; // a status Vendoor just invented is shown by its own name, not guessed
  if (has("cancel", "ملغي", "الغاء", "اتلغي", "لغي")) return "cancelled";
  if (has("return", "مرتجع", "استرجاع", "retour", "راجع")) return has("not rec", "on the way", "في الطريق") ? "returning" : "returned";
  if (has("refus", "رفض")) return "returning";
  // Not there yet, although the word "delivered" or "تسليم" is in it.
  if (has("undeliver", "not deliver", "fail", "لم يتم", "فشل", "out for", "جاري", "جار ", "قيد", "خرج", "في الطريق", "with courier")) return "shipped";
  if (/^delivered|^تم (ال)?(تسليم|توصيل|استلام)|^(completed|done|مكتمل|تسليم|اتسلم)$/.test(s)) return "delivered";
  if (has("collected", "محصل")) return "collected";
  if (has("ship", "شحن", "delivery", "توصيل")) return "shipped";
  if (has("print", "طباع")) return "printed";
  if (has("pending", "معلق", "انتظار")) return "pending";
  if (has("process", "تجهيز")) return "processing";
  if (/\bnew\b/.test(s) || has("جديد", "order received")) return "new";
  return "other";
}

/* ---------- dates: Vendoor's are Cairo time, and so is the team ---------- */
function parseDate(v){
  const s = String(v || "").trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?/i);
  if (m){
    let h = +(m[4] || 0);
    if (m[6]) h = h % 12 + (/pm/i.test(m[6]) ? 12 : 0);
    return new Date(+m[1], +m[2] - 1, +m[3], h, +(m[5] || 0));
  }
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/); // day first, unless that cannot be
  if (m){
    let d = +m[1], mo = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    return new Date(y, mo - 1, d);
  }
  const d = new Date(s);
  return isNaN(d) ? null : d;
}
function days(from, now){
  if (!from) return null;
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((b - a) / 86400000));
}
function dayKey(d){ return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

/* ---------- orders ---------- */
/** Completes an order: {code, name, phone, items:[{name,color,size,qty,price}], statusText, created, statusAt, ...} */
function makeOrder(o, exact){
  o.status = statusOf(o.statusText, exact);
  o.createdDate = parseDate(o.created);
  o.statusDate = parseDate(o.statusAt) || o.createdDate;
  o.search = norm([o.code, o.name, o.phone, o.phone2, o.gov, o.city, o.waybill, o.ticket, o.statusText, STATUS[o.status].ar]
    .concat(o.items.map(i => i.name + " " + i.color + " " + i.size)).join(" "));
  return o;
}
function fromApi(fields, row){
  const r = {};
  fields.forEach((f, i) => r[f] = row[i]);
  return makeOrder({code: r.code, name: r.name, phone: r.phone, phone2: r.phone2, gov: r.gov, city: r.city,
    items: r.items.map(i => ({name: i[0], color: i[1], size: i[2], qty: i[3], price: i[4]})), more: !!r.more,
    total: r.total, ship: r.ship, courier: r.courier, waybill: r.waybill, created: r.created,
    statusText: r.status, statusAt: r.status_at, ticket: r.ticket, ticketAt: r.ticket_at}, true);
}
const group = o => STATUS[o.status].group;
const daysIn = (o, now) => days(o.statusDate, now);
function isStalled(o, now){
  if (group(o) !== "open") return false;
  const d = daysIn(o, now), limit = CONFIG.stalledDaysByStatus[o.status];
  return d != null && d > (limit == null ? CONFIG.stalledDays : limit);
}

/* ---------- follow-up: info = {last: the last ticket, draft, owner, text: everything written, for the search} ---------- */
/** Nobody wrote a ticket, or the order moved to another status after the last one. */
function needsFollowUp(o, info){ return !info.last || statusOf(info.last.order_status) !== o.status; }
const VIEWS = {
  all: () => true,
  todo: (o, i) => needsFollowUp(o, i),
  stalled: (o, i, f, now) => isStalled(o, now),
  today: (o, i, f, now) => !!i.last && dayKey(new Date(i.last.at * 1000)) === dayKey(now),
  mine: (o, i, f) => !!f.me && i.owner === f.me,
  draft: (o, i) => i.draft
};
const inTab = {follow: o => group(o) === "open", returns: o => group(o) === "back", all: () => true};

/** The orders of a tab after the filters, in the order they should be worked on. */
function select(orders, infoOf, f, now){
  const q = norm(f.search || ""), from = f.from || "", to = f.to || "";
  const list = [];
  for (const o of orders){
    if (!inTab[f.tab](o)) continue;
    const n = infoOf(o.code);
    if (!VIEWS[f.view || "all"](o, n, f, now)) continue;
    if (f.status && o.status !== f.status) continue;
    if (f.gov && o.gov !== f.gov) continue;
    if (f.courier && o.courier !== f.courier) continue;
    if (f.action && (n.last ? n.last.action : "") !== f.action) continue;
    if (f.owner && n.owner !== (f.owner === "-" ? "" : f.owner)) continue;
    if (from || to){ const d = o.createdDate ? dayKey(o.createdDate) : ""; if (!d || (from && d < from) || (to && d > to)) continue; }
    if (q && !o.search.includes(q) && !norm(n.text).includes(q)) continue;
    list.push(o);
  }
  const at = o => o.statusDate ? o.statusDate.getTime() : 0, born = o => o.createdDate ? o.createdDate.getTime() : 0;
  const tie = (a, b) => a.code < b.code ? -1 : 1;
  if (f.tab === "follow"){ // stalled first, then the longest in its status
    const st = new Map(list.map(o => [o, isStalled(o, now) ? 1 : 0]));
    list.sort((a, b) => st.get(b) - st.get(a) || at(a) - at(b) || tie(a, b));
  } else if (f.tab === "returns") list.sort((a, b) => at(b) - at(a) || tie(a, b)); // newest first
  else list.sort((a, b) => born(b) - born(a) || tie(a, b));
  return list;
}

/* ---------- numbers ---------- */
const COUNTS_RETURNED = {returning: 1, returned: 1};
/** delivered / (delivered + returned). Orders still open, cancelled or refunded are left out. */
function rates(orders){
  const r = {orders: 0, open: 0, delivered: 0, returned: 0, cancelled: 0, value: 0};
  for (const o of orders){
    r.orders++;
    const g = group(o);
    if (g === "open") r.open++;
    else if (g === "ok"){ r.delivered++; r.value += o.total || 0; }
    else if (COUNTS_RETURNED[o.status]) r.returned++;
    else if (o.status === "cancelled") r.cancelled++;
  }
  r.decided = r.delivered + r.returned;
  r.rate = r.decided ? r.delivered / r.decided : null;
  return r;
}
/** Splits orders by keysOf(order) (one or several names each) and rates every part, the biggest first. */
function breakdown(orders, keysOf, minDecided){
  const m = new Map();
  for (const o of orders) for (const k of new Set([].concat(keysOf(o)))) if (k){ if (!m.has(k)) m.set(k, []); m.get(k).push(o); }
  return [...m].map(([name, list]) => Object.assign({name}, rates(list))).filter(x => x.decided >= (minDecided || 0)).sort((a, b) => b.orders - a.orders);
}
/** "سويت شيرت (مخزن110)" and "سويت شيرت ( مخزن 5 )" are one product for the numbers. */
const productName = s => String(s).replace(/\(\s*مخزن[^)]*\)/g, "").replace(/\s+/g, " ").trim();

/* ---------- phones ---------- */
function phoneDigits(p){ return norm(p).replace(/\D/g, ""); }
function whatsapp(p){
  let d = phoneDigits(p).replace(/^00/, "");
  if (/^1[0125]\d{8}$/.test(d)) d = "0" + d; // Excel eats the leading zero
  if (/^01[0125]\d{8}$/.test(d)) d = "2" + d;
  return d.length >= 11 ? "https://wa.me/" + d : "";
}

/** The order's page on Vendoor. Only for codes that look like Vendoor's, such as xs2761. */
const vendoorLink = code => /^[a-z]{2}\d{3,6}$/i.test(code) ? "https://aff.ven-door.com/view-order-details/" + code : "";

/* ---------- CSV ---------- */
function detectDelimiter(text){
  const counts = {",": 0, ";": 0, "\t": 0};
  let inQ = false, lines = 0;
  for (let i = 0; i < text.length && lines < 5; i++){
    const c = text[i];
    if (c === '"') inQ = !inQ;
    else if (!inQ && c === "\n") lines++;
    else if (!inQ && counts[c] !== undefined) counts[c]++;
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
}
function parseCSV(text){
  const delim = detectDelimiter(text), rows = [];
  let row = [], field = "", inQ = false;
  for (let i = 0; i < text.length; i++){
    const c = text[i];
    if (inQ){
      if (c !== '"') field += c;
      else if (text[i + 1] === '"'){ field += '"'; i++; }
      else inQ = false;
    } else if (c === '"') inQ = true;
    else if (c === delim){ row.push(field); field = ""; }
    else if (c === "\n"){ row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length){ row.push(field); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ""));
}
function decodeBuffer(buf){
  const bytes = new Uint8Array(buf);
  let text;
  try { text = new TextDecoder("utf-8", {fatal: true}).decode(bytes); }
  catch (e){ text = new TextDecoder("windows-1256").decode(bytes); }
  return text.replace(/^\uFEFF/, "");
}
/** One cell of an exported CSV. A leading = + - @ would run as a formula in Excel, so it gets a quote mark. */
function csvCell(v){
  let s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s.]+$/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function detectColumns(headers){
  const h = headers.map(norm), out = {}, taken = new Set();
  const keys = Object.keys(CONFIG.columns);
  for (const pass of [(x, a) => x === a, (x, a) => x.includes(a)])
    for (const key of keys){
      if (out[key] != null) continue;
      for (const a of CONFIG.columns[key].map(norm)){
        const i = h.findIndex((x, n) => x && !taken.has(n) && pass(x, a));
        if (i !== -1){ out[key] = i; taken.add(i); break; }
      }
    }
  return out;
}
/** Uploaded rows (header first) -> orders. Lines with the same code are one order with several products. */
function ordersFromRows(rows){
  const headers = rows[0].map(x => String(x).replace(/\s+/g, " ").trim()), col = detectColumns(headers);
  const cell = (r, k) => col[k] == null ? "" : String(r[col[k]] == null ? "" : r[col[k]]).trim();
  const used = new Set(Object.values(col)), byCode = new Map(), seen = new Map();
  for (const r of rows.slice(1)){
    let code = cell(r, "code");
    if (!code){ // no code: the customer and the order are the identity, never the line number, which changes daily
      code = "~" + norm([cell(r, "name"), phoneDigits(cell(r, "phone")), cell(r, "product"), cell(r, "date")].join("|"));
      if (code === "~|||" || code === "~") continue;
      const n = (seen.get(code) || 0) + 1; seen.set(code, n);
      if (n > 1) code += "#" + n;
    }
    const item = {name: cell(r, "product"), color: "", size: "", qty: 1, price: 0};
    const old = byCode.get(code);
    if (old){ if (item.name) old.items.push(item); continue; }
    byCode.set(code, {code, name: cell(r, "name"), phone: cell(r, "phone"), phone2: "", gov: cell(r, "gov"), city: "", items: item.name ? [item] : [],
      more: false, total: parseFloat(cell(r, "total").replace(/,/g, "")) || 0, ship: 0, courier: "", waybill: "", created: cell(r, "date"),
      statusText: cell(r, "status"), statusAt: cell(r, "statusDate"), ticket: "", ticketAt: "",
      extra: headers.map((x, i) => [x, String(r[i] || "").trim()]).filter((x, i) => !used.has(i) && x[1])});
  }
  return [...byCode.values()].map(o => makeOrder(o));
}

const Core = {CONFIG, STATUS, VIEWS, norm, statusOf, parseDate, days, dayKey, makeOrder, fromApi, group, daysIn, isStalled, needsFollowUp,
  select, rates, breakdown, productName, whatsapp, vendoorLink, phoneDigits, parseCSV, decodeBuffer, csvCell, detectColumns, ordersFromRows};
if (typeof module !== "undefined" && module.exports) module.exports = Core; else root.Core = Core;
})(this);
