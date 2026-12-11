'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { boot } = require('./harness');

function setup() {
  const env = boot();
  const shop = env.call('shop.list', {}, env.token).data[0].id;
  const mk = (barcode, name, ps, pt, stock) => env.call('product.save', { shop_id: shop, barcode, name, price_student: ps, price_teacher: pt, initial_stock: stock, cost: 1 }, env.token).data;
  const book = mk('1001', 'สมุด', 12, 10, 10), pen = mk('1002', 'ปากกา', 5, 5, 3);
  const stu = env.call('customer.save', { code: 'S001', name: 'เด็กชายเอ', type: 'student', group_name: 'ป.6/1' }, env.token).data;
  const tch = env.call('customer.save', { code: 'T001', name: 'ครูบี', type: 'teacher' }, env.token).data;
  let n = 0;
  const sell = (over, token) => env.call('sale.create', Object.assign({ shop_id: shop, request_id: 'r' + (++n), method: 'cash', received: 1000, items: [{ product_id: book.id, qty: 1 }] }, over), token || env.token);
  const stock = () => Object.fromEntries(env.call('product.list', { shop_id: shop }, env.token).data.map(p => [p.name, p.stock]));
  return { env, shop, book, pen, stu, tch, sell, stock };
}

test('ขายสด: คิดเงิน ทอน ตัดสต๊อก เลขบิลรัน', () => {
  const { env, book, pen, sell, stock } = setup();
  const r = sell({ items: [{ product_id: book.id, qty: 2 }, { product_id: pen.id, qty: 1 }], received: 50 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.total, 29); assert.equal(r.data.change, 21); assert.equal(r.data.status, 'paid');
  assert.match(r.data.bill_no, /^MAIN-\d{6}-0001$/);
  assert.equal(r.data.items.length, 2);
  assert.deepEqual(stock(), { 'สมุด': 8, 'ปากกา': 2 });
  assert.match(sell().data.bill_no, /-0002$/);
  assert.ok(env);
});

test('ราคาตามประเภทผู้ซื้อ: ครูใช้ราคาครู นักเรียน/ไม่ระบุใช้ราคานักเรียน', () => {
  const { stu, tch, sell } = setup();
  assert.equal(sell({ customer_id: tch.id }).data.total, 10);
  assert.equal(sell({ customer_id: stu.id }).data.total, 12);
  assert.equal(sell().data.total, 12);
  assert.equal(sell({ customer_id: tch.id }).data.customer_name, 'ครูบี');
});

test('ชำระเงิน: เงินไม่พอ, โอน, เชื่อต้องระบุผู้ซื้อ, วิธีไม่ถูกต้อง', () => {
  const { stu, sell } = setup();
  assert.equal(sell({ received: 5 }).error.code, 'PAYMENT_SHORT');
  assert.equal(sell({ received: 'abc' }).error.code, 'PAYMENT_SHORT');
  const t = sell({ method: 'transfer', received: undefined });
  assert.equal(t.data.received, 12); assert.equal(t.data.change, 0);
  assert.equal(sell({ method: 'credit' }).error.code, 'CUSTOMER_REQUIRED');
  assert.equal(sell({ method: 'bitcoin' }).error.code, 'BAD_REQUEST');
  assert.equal(sell({ method: 'credit', customer_id: stu.id }).data.status, 'credit');
});

test('ขายเชื่อ: ยอดค้างเพิ่ม ไม่จำกัดวงเงิน ยกเลิกแล้วยอดค้างกลับ', () => {
  const { env, book, stu, sell } = setup();
  const a = sell({ method: 'credit', customer_id: stu.id, items: [{ product_id: book.id, qty: 5 }] });
  sell({ method: 'credit', customer_id: stu.id, items: [{ product_id: book.id, qty: 5 }] });
  const bal = () => env.call('customer.list', {}, env.token).data.find(c => c.id === stu.id).balance;
  assert.equal(bal(), 120);
  env.call('sale.void', { id: a.data.id, reason: 'ผิดบิล' }, env.token);
  assert.equal(bal(), 60);
});

test('สต๊อกไม่พอ: ปฏิเสธทั้งบิลและไม่ตัดอะไรเลย; รวมรายการซ้ำก่อนเช็ก', () => {
  const { book, pen, sell, stock } = setup();
  const r = sell({ items: [{ product_id: book.id, qty: 1 }, { product_id: pen.id, qty: 2 }, { product_id: pen.id, qty: 2 }] });
  assert.equal(r.error.code, 'INSUFFICIENT_STOCK');
  assert.equal(r.error.detail.short[0].name, 'ปากกา');
  assert.deepEqual(stock(), { 'สมุด': 10, 'ปากกา': 3 });
});

test('request_id ซ้ำ (เน็ตหลุด/กดซ้ำ) ได้บิลเดิม ไม่ตัดสต๊อกซ้ำ', () => {
  const { sell, stock } = setup();
  const a = sell({ request_id: 'same' }), b = sell({ request_id: 'same' });
  assert.equal(a.data.id, b.data.id);
  assert.equal(stock()['สมุด'], 9);
});

test('ตรวจข้อมูลขาย: ตะกร้าว่าง จำนวนผิด สินค้าปิดขาย ลูกค้าไม่มี ไม่มี request_id', () => {
  const { env, book, sell } = setup();
  assert.equal(sell({ items: [] }).error.code, 'BAD_REQUEST');
  assert.equal(sell({ items: [{ product_id: book.id, qty: 0 }] }).error.code, 'BAD_REQUEST');
  assert.equal(sell({ items: [{ product_id: book.id, qty: 1.5 }] }).error.code, 'BAD_REQUEST');
  assert.equal(sell({ items: [{ product_id: 'nope', qty: 1 }] }).error.code, 'NOT_FOUND');
  assert.equal(sell({ customer_id: 'nope' }).error.code, 'NOT_FOUND');
  assert.equal(sell({ request_id: '' }).error.code, 'BAD_REQUEST');
  env.call('product.setActive', { id: book.id, active: false }, env.token);
  assert.equal(sell().error.code, 'NOT_FOUND');
});

test('ยกเลิกบิล: คืนสต๊อก ต้องมีเหตุผล ทำซ้ำไม่ได้ แคชเชียร์ทำไม่ได้', () => {
  const { env, shop, sell, stock } = setup();
  env.call('user.save', { name: 'แคช', role: 'cashier', shop_ids: [shop], pin: '1357' }, env.token);
  const ct = env.call('login', { pin: '1357' }).data.token;
  const s = sell({}, ct);
  assert.equal(s.ok, true);
  assert.equal(env.call('sale.void', { id: s.data.id, reason: 'x' }, ct).error.code, 'FORBIDDEN');
  assert.equal(env.call('sale.void', { id: s.data.id, reason: '' }, env.token).error.code, 'BAD_REQUEST');
  const v = env.call('sale.void', { id: s.data.id, reason: 'ลูกค้าเปลี่ยนใจ' }, env.token);
  assert.equal(v.data.status, 'void');
  assert.equal(stock()['สมุด'], 10);
  assert.equal(env.call('sale.void', { id: s.data.id, reason: 'x' }, env.token).error.code, 'ALREADY_VOID');
});

test('รายการขายวันนี้: ยอดรวมแยกวิธีชำระ ไม่นับบิลยกเลิก', () => {
  const { env, shop, stu, sell } = setup();
  sell(); sell({ method: 'transfer' }); sell({ method: 'credit', customer_id: stu.id });
  const v = sell(); env.call('sale.void', { id: v.data.id, reason: 'x' }, env.token);
  const r = env.call('sale.list', { shop_id: shop }, env.token).data;
  assert.deepEqual(r.totals, { count: 3, void_count: 1, cash: 12, transfer: 12, credit: 12, total: 36 });
  assert.equal(r.sales.length, 4);
  assert.equal(env.call('sale.list', { shop_id: shop, date: '2000-01-01' }, env.token).data.sales.length, 0);
  assert.equal(env.call('sale.list', { shop_id: shop, date: 'bad' }, env.token).error.code, 'BAD_REQUEST');
});

test('แคชเชียร์ขายได้เฉพาะหน่วยงานตัวเอง', () => {
  const { env, shop, book, sell } = setup();
  const s2 = env.call('shop.save', { name: 'สหกรณ์', code: 'COOP' }, env.token).data;
  env.call('user.save', { name: 'แคช', role: 'cashier', shop_ids: [shop], pin: '1357' }, env.token);
  const ct = env.call('login', { pin: '1357' }).data.token;
  assert.equal(env.call('sale.create', { shop_id: s2.id, request_id: 'z', method: 'cash', received: 99, items: [{ product_id: book.id, qty: 1 }] }, ct).error.code, 'FORBIDDEN');
  assert.equal(sell({}, ct).ok, true);
});

test('พักบิล: บันทึก ดูรายการ ลบ', () => {
  const { env, shop, book } = setup();
  const h = env.call('hold.save', { shop_id: shop, label: 'ป้าแดง', items: [{ product_id: book.id, qty: 3 }] }, env.token);
  assert.equal(h.ok, true);
  const l = env.call('hold.list', { shop_id: shop }, env.token).data;
  assert.equal(l.length, 1); assert.equal(l[0].items[0].qty, 3);
  env.call('hold.delete', { id: h.data.id }, env.token);
  assert.equal(env.call('hold.list', { shop_id: shop }, env.token).data.length, 0);
  assert.equal(env.call('hold.save', { shop_id: shop, items: [] }, env.token).error.code, 'BAD_REQUEST');
});

test('ปิดกะ: สรุปเฉพาะบิลของตัวเองตั้งแต่ปิดกะล่าสุด คำนวณส่วนต่างเงินสด', () => {
  const { env, shop, stu, sell } = setup();
  sell(); sell({ method: 'transfer' }); sell({ method: 'credit', customer_id: stu.id });
  const v = sell(); env.call('sale.void', { id: v.data.id, reason: 'x' }, env.token);
  const sum = env.call('shift.summary', { shop_id: shop }, env.token).data;
  assert.deepEqual([sum.bill_count, sum.cash_sales, sum.transfer_sales, sum.credit_sales, sum.expected_cash], [3, 12, 12, 12, 12]);
  assert.equal(env.call('shift.close', { shop_id: shop }, env.token).error.code, 'BAD_REQUEST');
  const c = env.call('shift.close', { shop_id: shop, counted_cash: 10 }, env.token).data;
  assert.equal(c.diff, -2);
  env.state.clockSkew = 5000;
  assert.equal(env.call('shift.summary', { shop_id: shop }, env.token).data.bill_count, 0);
  sell();
  assert.equal(env.call('shift.summary', { shop_id: shop }, env.token).data.cash_sales, 12);
});

test('ลูกค้า: รหัสซ้ำ ประเภทผิด สแกนรหัส ค้นหา และนำเข้า', () => {
  const { env } = setup();
  assert.equal(env.call('customer.save', { code: 'S001', name: 'ซ้ำ', type: 'student' }, env.token).error.code, 'DUPLICATE');
  assert.equal(env.call('customer.save', { code: 'X', name: 'ก', type: 'alien' }, env.token).error.code, 'BAD_REQUEST');
  assert.equal(env.call('customer.byCode', { code: 'T001' }, env.token).data.name, 'ครูบี');
  assert.equal(env.call('customer.byCode', { code: 'nope' }, env.token).error.code, 'NOT_FOUND');
  assert.equal(env.call('customer.list', { q: 'ป.6' }, env.token).data.length, 1);
  const rows = [{ code: 'S002', name: 'ข', type: 'นักเรียน', group_name: 'ป.1' }, { code: 'S001', name: 'เอใหม่', type: 'student' }, { code: 'T9', name: 'ค', type: 'ครู' }];
  const dry = env.call('customer.import', { rows, dry_run: true }, env.token).data;
  assert.deepEqual([dry.create, dry.update], [2, 1]);
  assert.equal(env.call('customer.list', {}, env.token).data.length, 2);
  env.call('customer.import', { rows }, env.token);
  assert.equal(env.call('customer.list', {}, env.token).data.length, 4);
  assert.equal(env.call('customer.byCode', { code: 'S001' }, env.token).data.name, 'เอใหม่');
  const bad = env.call('customer.import', { rows: [{ code: 'A', name: 'ก', type: 'student' }, { code: 'A', name: 'ข', type: 'student' }, { code: 'B', name: '', type: 'student' }] }, env.token);
  assert.equal(bad.error.code, 'IMPORT_INVALID');
  assert.equal(env.call('customer.list', {}, env.token).data.length, 4);
});

test('ปิดใช้งานลูกค้าแล้วขายให้ไม่ได้', () => {
  const { env, stu, sell } = setup();
  env.call('customer.save', { id: stu.id, code: 'S001', name: 'เด็กชายเอ', type: 'student', active: false }, env.token);
  assert.equal(sell({ customer_id: stu.id }).error.code, 'NOT_FOUND');
});
