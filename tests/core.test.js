// node tests/core.test.js
const C = require("../assets/core.js");
const fs = require("fs"), path = require("path"), assert = require("assert");
let n = 0;
const test = (name, fn) => { try { fn(); n++; } catch (e) { console.error("FAIL " + name + "\n  " + e.message); process.exitCode = 1; } };
const now = new Date(2026, 11, 28, 12);
const order = (code, status, at, more) => C.makeOrder(Object.assign({code, name: "Test", phone: "01000000001", phone2: "", gov: "Cairo", city: "", waybill: "", ticket: "",
  items: [{name: "Coat", color: "", size: "", qty: 1, price: 10}], total: 10, courier: "", created: at, statusText: status, statusAt: at}, more));

test("Vendoor's own statuses", () => {
  for (const s of C.CONFIG.statuses) if (s.vendor) assert.equal(C.statusOf(s.vendor), s.key);
});
test("orders on the way are not counted as delivered", () => {
  for (const s of ["Out for delivery", "Out-for-Delivery", "Undelivered", "Not delivered", "Delivery failed", "لم يتم التسليم", "جاري التسليم", "جاري التوصيل", "خرج للتوصيل", "Shipped to TEXORA QP"])
    assert.equal(C.statusOf(s), "shipped", s);
  assert.equal(C.statusOf("Order received"), "new");
  assert.equal(C.statusOf("Abandoned"), "other");
  for (const s of ["Delivered", "delivered ", "تم التسليم", "تم الاستلام", "Completed"]) assert.equal(C.statusOf(s), "delivered", s);
  for (const s of ["ملغي", "Order Cancelled", "إلغاء"]) assert.equal(C.statusOf(s), "cancelled", s);
  assert.equal(C.statusOf("مرتجع"), "returned");
});
test("a status Vendoor invents is shown as it is", () => {
  const o = C.fromApi(["code", "items", "status", "created", "status_at"], ["a", [["Coat", "", "", 1, 5]], "Brand new hold", "2026-12-20 10:00:00", "2026-12-20 10:00:00"]);
  assert.equal(o.status, "other"); assert.equal(C.group(o), "open");
  assert.equal(C.fromApi(["items", "status"], [[], "Shipped to X QP"]).status, "shipped");
});
test("dates", () => {
  assert.equal(+C.parseDate("2026-12-27 4:26 PM"), +new Date(2026, 11, 27, 16, 26));
  assert.equal(+C.parseDate("2026-12-27 12:05 AM"), +new Date(2026, 11, 27, 0, 5));
  assert.equal(+C.parseDate("2026-12-27 21:03:09"), +new Date(2026, 11, 27, 21, 3));
  assert.equal(+C.parseDate("05/12/2026"), +new Date(2026, 11, 5));
  assert.equal(+C.parseDate("12/25/2026"), +new Date(2026, 11, 25));
  assert.equal(C.parseDate(""), null);
});
test("stalled", () => {
  assert.equal(C.isStalled(order("a", "Printed", "2026-12-25 10:00:00"), now), false); // 3 days
  assert.equal(C.isStalled(order("a", "Printed", "2026-12-24 10:00:00"), now), true);
  assert.equal(C.isStalled(order("a", "Shipped", "2026-12-23 10:00:00"), now), false); // 5 days
  assert.equal(C.isStalled(order("a", "Shipped", "2026-12-22 10:00:00"), now), true);
  assert.equal(C.isStalled(order("a", "Delivered", "2026-01-01"), now), false);
});
const list = [order("p1", "Printed", "2026-12-27"), order("p2", "Printed", "2026-12-20"), order("s1", "Shipped", "2026-12-26"), order("n1", "New", "2026-12-10"),
  order("r1", "Returned From Shipping And Recive", "2026-12-01"), order("r2", "Canceled", "2026-12-20", {name: "سارة أحمد"}), order("d1", "Delivered", "2026-12-20")];
const at = d => +new Date(d + "T10:00:00") / 1000, none = {last: null, draft: false, owner: "", text: ""};
const infos = {p1: {last: null, draft: true, owner: "Mona", text: "typed"}, s1: {last: {action: "Resolved", order_status: "Printed", at: at("2026-12-28")}, draft: false, owner: "", text: "Resolved العميل هيستلم"},
  p2: {last: {action: "Resolved", order_status: "Printed", at: at("2026-12-27")}, draft: false, owner: "Sara", text: "Resolved"}};
const codes = f => C.select(list, c => infos[c] || none, Object.assign({tab: "follow", me: "Mona"}, f), now).map(o => o.code).join();
test("follow-up order: stalled first, then the longest waiting", () => assert.equal(codes({}), "n1,p2,s1,p1"));
test("returns are really newest first", () => assert.equal(codes({tab: "returns"}), "r2,r1"));
test("views", () => {
  assert.equal(codes({view: "draft"}), "p1");
  assert.equal(codes({view: "today"}), "s1");
  assert.equal(codes({view: "mine"}), "p1");
  assert.equal(codes({view: "mine", me: ""}), "");
  assert.equal(codes({view: "stalled"}), "n1,p2");
  assert.equal(codes({view: "todo"}), "n1,s1,p1"); // s1's last ticket was written while it was Printed, and it is Shipped now
});
test("search and filters", () => {
  assert.equal(codes({tab: "all", search: "ساره احمد"}), "r2");
  assert.equal(codes({tab: "all", search: "٠١٠٠٠٠٠٠٠٠١", status: "new"}), "n1");
  assert.equal(codes({action: "Resolved"}), "p2,s1");
  assert.equal(codes({owner: "Sara"}), "p2");
  assert.equal(codes({owner: "-"}), "n1,s1");
  assert.equal(codes({search: "هيستلم"}), "s1");
  assert.equal(codes({tab: "all", from: "2026-12-26", to: "2026-12-27"}), "p1,s1");
});
test("rates leave open and cancelled orders out", () => {
  const r = C.rates(list);
  assert.deepEqual([r.delivered, r.returned, r.cancelled, r.open, r.rate], [1, 1, 1, 4, 0.5]);
  assert.equal(C.productName("سويت شيرت  ( مخزن 127 )"), "سويت شيرت");
});
test("Vendoor links", () => {
  assert.equal(C.vendoorLink("xs2761"), "https://aff.ven-door.com/view-order-details/xs2761");
  assert.equal(C.vendoorLink("MN-10241"), ""); assert.equal(C.vendoorLink("~mona|010"), "");
});
test("WhatsApp numbers", () => {
  assert.equal(C.whatsapp("01012345678"), "https://wa.me/201012345678");
  assert.equal(C.whatsapp("1012345678"), "https://wa.me/201012345678");
  assert.equal(C.whatsapp("+20 101 234 5678"), "https://wa.me/201012345678");
  assert.equal(C.whatsapp("123"), "");
});
test("CSV", () => {
  assert.deepEqual(C.parseCSV('a;b\n"x;1";"he said ""hi"""\n\n'), [["a", "b"], ["x;1", 'he said "hi"']]);
  assert.equal(C.csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(C.csvCell("+201012345678"), '"+201012345678"');
});
test("sample file", () => {
  const o = C.ordersFromRows(C.parseCSV(C.decodeBuffer(fs.readFileSync(path.join(__dirname, "../sample-orders.csv")))));
  assert.equal(o.length, 12);
  assert.deepEqual([o[0].code, o[0].name, o[0].gov, o[0].status, o[0].total, C.dayKey(o[2].statusDate)], ["MN-10241", "سارة أحمد", "Cairo", "new", 1250, "2026-12-21"]);
});
test("orders without a code keep their identity when the file's order changes", () => {
  const h = ["Customer Name", "Phone", "Product", "Status", "Order Date"], a = ["Mona", "010", "Coat", "New", "2026-12-01"], b = ["Hana", "011", "Bag", "New", "2026-12-02"];
  const x = C.ordersFromRows([h, a, b]), y = C.ordersFromRows([h, b, a]);
  assert.equal(x[0].code, y[1].code); assert.notEqual(x[0].code, x[1].code); assert.equal(x[0].name, "Mona");
});
test("several products of one order", () => {
  const o = C.ordersFromRows([["Order Code", "Product", "Status"], ["A1", "Coat", "New"], ["A1", "Bag", "New"]]);
  assert.equal(o.length, 1); assert.equal(o[0].items.length, 2);
});
if (!process.exitCode) console.log(n + " tests passed");
