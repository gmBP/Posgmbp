'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { boot } = require('./harness');

function setup() {
  const env = boot();
  const shop = env.call('shop.list', {}, env.token).data[0].id;
  const card = env.call('product.save', { shop_id: shop, barcode: 'CARD', name: 'บัตรนักเรียน', price_student: 50, no_stock: true, initial_stock: 99 }, env.token).data;
  const book = env.call('product.save', { shop_id: shop, barcode: '1001', name: 'สมุด', price_student: 12, initial_stock: 3 }, env.token).data;
  const stu = env.call('customer.save', { code: 'S001', name: 'เด็กชายเอ', type: 'student', group_name: 'ป.6/1' }, env.token).data;
  const stu2 = env.call('customer.save', { code: 'S002', name: 'เด็กหญิงบี', type: 'student', group_name: 'ป.6/2' }, env.token).data;
  let n = 0;
  const create = (over) => env.call('preorder.create', Object.assign({ shop_id: shop, request_id: 'p' + (++n), customer_id: stu.id, items: [{ product_id: card.id, qty: 1 }] }, over), env.token);
  return { env, shop, card, book, stu, stu2, create };
}

test('สินค้าไม่นับสต๊อก: ไม่มียอดสต๊อกตั้งต้น ขายได้ไม่ติดสต๊อก ไม่เตือนใกล้หมด', () => {
  const { env, shop, card, stu } = setup();
  const p = env.call('product.list', { shop_id: shop }, env.token).data.find(x => x.id === card.id);
  assert.equal(p.no_stock, true); assert.equal(p.stock, 0); assert.equal(p.low, false);
  const s = env.call('sale.create', { shop_id: shop, request_id: 'x', method: 'cash', received: 200, customer_id: stu.id, items: [{ product_id: card.id, qty: 3 }] }, env.token);
  assert.equal(s.ok, true, JSON.stringify(s)); assert.equal(s.data.total, 150);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data.find(x => x.id === card.id).stock, 0);
  env.call('sale.void', { id: s.data.id, reason: 'ทดสอบ' }, env.token);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data.find(x => x.id === card.id).stock, 0, 'ยกเลิกบิลไม่สร้างสต๊อกให้สินค้าไม่นับสต๊อก');
});

test('สร้างพรีออเดอร์: เลขที่รัน ต้องมีผู้ซื้อ/สินค้า กันซ้ำด้วย request_id', () => {
  const { env, shop, card, create } = setup();
  const a = create({ request_id: 'same', note: 'ถ่ายรูปแล้ว' }), b = create({ request_id: 'same' });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.data.id, b.data.id);
  assert.match(a.data.order_no, /^MAIN-P\d{6}-0001$/); assert.equal(a.data.status, 'ordered');
  assert.equal(a.data.group_name, 'ป.6/1');
  assert.match(create().data.order_no, /-0002$/);
  assert.equal(create({ customer_id: '' }).error.code, 'NOT_FOUND');
  assert.equal(create({ items: [] }).error.code, 'BAD_REQUEST');
  assert.equal(create({ items: [{ product_id: card.id, qty: 0 }] }).error.code, 'BAD_REQUEST');
  assert.equal(create({ items: [{ product_id: 'x', qty: 1 }] }).error.code, 'NOT_FOUND');
  assert.equal(env.call('preorder.list', { shop_id: shop }, env.token).data.preorders.length, 2);
});

test('ลำดับสถานะ: เปลี่ยนได้ตามที่กำหนด ข้ามขั้นผิดไม่ได้ ยกเลิกต้องมีเหตุผล', () => {
  const { env, create } = setup();
  const id = create().data.id, st = (status, reason) => env.call('preorder.status', { id, status, reason }, env.token);
  assert.equal(st('processing').data.status, 'processing');
  assert.equal(st('ready').data.status, 'ready');
  assert.ok(env.call('preorder.get', { id }, env.token).data.ready_at);
  assert.equal(st('ordered').error.code, 'BAD_TRANSITION');
  assert.equal(st('done').error.code, 'BAD_REQUEST');
  assert.equal(st('weird').error.code, 'BAD_REQUEST');
  assert.equal(st('cancelled').error.code, 'BAD_REQUEST');
  assert.equal(st('cancelled', 'ไม่ต้องการแล้ว').data.status, 'cancelled');
  assert.equal(st('processing').error.code, 'BAD_TRANSITION');
});

test('ตามรับ: นับครั้งและเก็บประวัติ ตามไม่ได้เมื่อจบแล้ว', () => {
  const { env, create } = setup();
  const id = create().data.id;
  env.call('preorder.status', { id, status: 'ready' }, env.token);
  env.state.clockSkew = 3000;
  env.call('preorder.follow', { id, note: 'ฝากครูประจำชั้น' }, env.token);
  const f = env.call('preorder.follow', { id }, env.token).data;
  assert.equal(f.follow_count, 2);
  const g = env.call('preorder.get', { id }, env.token).data;
  assert.deepEqual(g.log.map(l => l.type), ['create', 'status', 'follow', 'follow']);
  assert.equal(g.log[2].note, 'ฝากครูประจำชั้น');
  env.call('preorder.status', { id, status: 'cancelled', reason: 'ย้ายโรงเรียน' }, env.token);
  assert.equal(env.call('preorder.follow', { id }, env.token).error.code, 'BAD_TRANSITION');
});

test('รับสินค้า: ต้องพร้อมรับก่อน, สร้างบิลชำระตอนรับ, ทำซ้ำได้บิลเดิม, จบแล้ว', () => {
  const { env, shop, create, book } = setup();
  const id = create({ items: [{ product_id: book.id, qty: 2 }] }).data.id;
  const pick = (over) => env.call('preorder.pickup', Object.assign({ id, method: 'cash', received: 100 }, over), env.token);
  assert.equal(pick().error.code, 'NOT_READY');
  env.call('preorder.status', { id, status: 'ready' }, env.token);
  assert.equal(pick({ received: 5 }).error.code, 'PAYMENT_SHORT');
  assert.equal(env.call('preorder.get', { id }, env.token).data.status, 'ready', 'จ่ายไม่พอต้องไม่เปลี่ยนสถานะ');
  const r = pick();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.sale.total, 24); assert.equal(r.data.sale.change, 76);
  assert.match(r.data.sale.note, /พรีออเดอร์ MAIN-P/);
  assert.equal(r.data.preorder.status, 'done'); assert.equal(r.data.preorder.sale_id, r.data.sale.id);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data.find(p => p.id === book.id).stock, 1);
  const again = pick();
  assert.equal(again.data.sale.id, r.data.sale.id);
  assert.equal(env.call('sale.list', { shop_id: shop }, env.token).data.sales.length, 1);
  assert.equal(env.call('preorder.status', { id, status: 'cancelled', reason: 'x' }, env.token).error.code, 'BAD_TRANSITION');
});

test('รับสินค้าที่สต๊อกไม่พอ: ปฏิเสธและยังรอรับอยู่; รับแบบขายเชื่อได้', () => {
  const { env, create, book } = setup();
  const id = create({ items: [{ product_id: book.id, qty: 9 }] }).data.id;
  env.call('preorder.status', { id, status: 'ready' }, env.token);
  assert.equal(env.call('preorder.pickup', { id, method: 'cash', received: 999 }, env.token).error.code, 'INSUFFICIENT_STOCK');
  const id2 = create().data.id;
  env.call('preorder.status', { id: id2, status: 'ready' }, env.token);
  const r = env.call('preorder.pickup', { id: id2, method: 'credit' }, env.token);
  assert.equal(r.data.sale.status, 'credit');
  assert.equal(env.call('customer.list', {}, env.token).data.find(c => c.code === 'S001').balance, 50);
});

test('รายการ: กรองสถานะ/ค้นหา นับจำนวนแต่ละสถานะ; แคชเชียร์เห็นเฉพาะหน่วยงานตัวเอง', () => {
  const { env, shop, create, stu2 } = setup();
  const a = create().data.id, b = create({ customer_id: stu2.id }).data.id;
  env.call('preorder.status', { id: a, status: 'ready' }, env.token);
  const list = (o) => env.call('preorder.list', Object.assign({ shop_id: shop }, o), env.token).data;
  assert.deepEqual(list().counts, { ordered: 1, processing: 0, ready: 1 });
  assert.equal(list({ status: 'ready' }).preorders.length, 1);
  assert.equal(list({ q: 'ป.6/2' }).preorders[0].id, b);
  env.call('preorder.pickup', { id: a, method: 'transfer' }, env.token);
  assert.equal(list().preorders.length, 1);
  assert.equal(list({ status: 'all' }).preorders.length, 2);
  assert.equal(list({ status: 'done' }).preorders.length, 1);
  const s2 = env.call('shop.save', { name: 'สหกรณ์', code: 'COOP' }, env.token).data;
  env.call('user.save', { name: 'แคช', role: 'cashier', shop_ids: [s2.id], pin: '1357' }, env.token);
  const ct = env.call('login', { pin: '1357' }).data.token;
  assert.equal(env.call('preorder.list', { shop_id: shop }, ct).error.code, 'FORBIDDEN');
  assert.equal(env.call('preorder.get', { id: b }, ct).error.code, 'FORBIDDEN');
  assert.equal(env.call('preorder.status', { id: b, status: 'ready' }, ct).error.code, 'FORBIDDEN');
});

test('เหตุผลและเบอร์โทร: เก็บ ตรวจรูปแบบ ค้นหาด้วยเบอร์ได้', () => {
  const { env, shop, create } = setup();
  const ok = create({ reason: 'บัตรหาย', contact_phone: '081-234-5678' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.reason, 'บัตรหาย'); assert.equal(ok.data.contact_phone, '0812345678');
  assert.equal(create({ contact_phone: '+66 81 234 5678' }).data.contact_phone, '0812345678');
  assert.equal(create({ contact_phone: '021234567' }).data.contact_phone, '021234567');
  assert.equal(create({ contact_phone: '12345' }).error.code, 'BAD_PHONE');
  assert.equal(create({ contact_phone: 'abc' }).error.code, 'BAD_PHONE');
  const none = create();
  assert.equal(none.data.contact_phone, ''); assert.equal(none.data.reason, '');
  assert.equal(env.call('preorder.list', { shop_id: shop, q: '0812345678' }, env.token).data.preorders.length, 2);
  assert.equal(create({ reason: 'ก'.repeat(500) }).data.reason.length, 200);
});

test('แก้รายละเอียด: เปลี่ยนเบอร์/เหตุผล มีประวัติ แก้ทีละช่อง จบแล้วแก้ไม่ได้', () => {
  const { env, create } = setup();
  const id = create({ reason: 'บัตรหาย', contact_phone: '0812345678' }).data.id;
  const up = (o) => env.call('preorder.update', Object.assign({ id }, o), env.token);
  const r = up({ contact_phone: '0899999999' });
  assert.equal(r.data.contact_phone, '0899999999'); assert.equal(r.data.reason, 'บัตรหาย', 'ช่องที่ไม่ส่งต้องไม่เปลี่ยน');
  assert.equal(up({ reason: '' }).data.reason, '', 'ล้างเหตุผลได้');
  assert.equal(up({ contact_phone: '1' }).error.code, 'BAD_PHONE');
  assert.equal(up({}).error.code, 'BAD_REQUEST');
  assert.deepEqual(env.call('preorder.get', { id }, env.token).data.log.map(l => l.type), ['create', 'edit', 'edit']);
  env.call('preorder.status', { id, status: 'cancelled', reason: 'x' }, env.token);
  assert.equal(up({ reason: 'y' }).error.code, 'BAD_TRANSITION');
});

test('ล้างข้อมูลปลายปี: ลบข้อมูลส่วนตัวทุกที่ ยอดขายยังอยู่ ข้ามคนที่มียอดค้าง/พรีออเดอร์ค้าง', () => {
  const { env, shop, card, stu, stu2, create } = setup();
  const t = env.call('customer.save', { code: 'S003', name: 'เด็กชายซี', type: 'student', group_name: 'ป.6/1' }, env.token).data;
  const sell = (cid, method) => env.call('sale.create', { shop_id: shop, request_id: 'q' + cid + method, method, received: 500, customer_id: cid, items: [{ product_id: card.id, qty: 1 }] }, env.token).data;
  sell(stu.id, 'cash');                                   // เด็กชายเอ: มีบิลเงินสด + พรีออเดอร์ที่จบแล้ว
  const po = create({ reason: 'บัตรหาย', contact_phone: '0812345678', note: 'ลับ' }).data;
  env.call('preorder.follow', { id: po.id, note: 'โทรหาแม่แล้ว' }, env.token);
  env.call('preorder.status', { id: po.id, status: 'ready' }, env.token);
  env.call('preorder.pickup', { id: po.id, method: 'cash', received: 100 }, env.token);
  env.call('hold.save', { shop_id: shop, customer_id: stu.id, items: [{ product_id: card.id, qty: 1 }] }, env.token);
  sell(stu2.id, 'credit');                                // เด็กหญิงบี: ค้างชำระ -> ต้องถูกข้าม
  create({ customer_id: t.id });                          // เด็กชายซี: พรีออเดอร์ยังค้าง -> ต้องถูกข้าม
  const ids = [stu.id, stu2.id, t.id];
  const dry = env.call('customer.purge', { ids }, env.token).data;
  assert.equal(dry.dry_run, true); assert.equal(dry.purge, 1);
  assert.equal(dry.skipped_balance[0].name, 'เด็กหญิงบี'); assert.equal(dry.skipped_open_preorder[0].name, 'เด็กชายซี');
  assert.equal(env.call('customer.byCode', { code: 'S001' }, env.token).data.name, 'เด็กชายเอ', 'dry-run ต้องไม่แตะข้อมูล');
  const done = env.call('customer.purge', { ids, confirm: true }, env.token).data;
  assert.equal(done.purge, 1); assert.equal(done.dry_run, false);
  assert.equal(env.call('customer.byCode', { code: 'S001' }, env.token).error.code, 'NOT_FOUND');
  assert.equal(env.call('customer.list', {}, env.token).data.some(c => c.id === stu.id), false);
  // ข้อมูลส่วนตัวหายจากทุกตาราง แต่ยอดขายยังอยู่
  const all = JSON.stringify([env.sheets.Sales.data, env.sheets.Preorders.data, env.sheets.PreorderLog.data, env.sheets.Customers.data, env.sheets.Holds.data]);
  for (const secret of ['เด็กชายเอ', 'S001', '0812345678', 'บัตรหาย', 'โทรหาแม่แล้ว', 'ลับ']) assert.ok(!all.includes(secret), 'ยังเหลือ: ' + secret);
  assert.equal(env.sheets.Holds.data.length, 1, 'ลบบิลที่พักของคนนี้');
  const sales = env.call('sale.list', { shop_id: shop }, env.token).data;
  assert.equal(sales.totals.cash, 100); assert.ok(sales.sales.some(s => s.customer_name === '(ล้างข้อมูลแล้ว)'));
  // ผู้ที่ถูกข้ามยังอยู่ครบ และ audit ไม่เก็บชื่อ
  assert.equal(env.call('customer.byCode', { code: 'S002' }, env.token).data.name, 'เด็กหญิงบี');
  assert.ok(!JSON.stringify(env.sheets.AuditLog.data).includes('เด็กชายเอ'));
  // ล้างซ้ำ/แก้ไขที่ถูกล้างไม่ได้ และรหัสเดิมใช้สร้างใหม่ได้
  assert.equal(env.call('customer.purge', { ids: [stu.id], confirm: true }, env.token).data.purge, 0);
  assert.equal(env.call('customer.save', { id: stu.id, code: 'X', name: 'ก', type: 'student' }, env.token).error.code, 'PURGED');
  assert.equal(env.call('customer.save', { code: 'S001', name: 'คนใหม่', type: 'student' }, env.token).ok, true);
  // สิทธิ์: เฉพาะผู้ดูแลระบบ
  env.call('user.save', { name: 'ผจก', role: 'manager', pin: '2468' }, env.token);
  const mt = env.call('login', { pin: '2468' }).data.token;
  assert.equal(env.call('customer.purge', { ids: [stu2.id], confirm: true }, mt).error.code, 'FORBIDDEN');
  assert.equal(env.call('customer.purge', { ids: [] }, env.token).error.code, 'BAD_REQUEST');
});
