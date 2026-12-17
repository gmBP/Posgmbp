'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { boot } = require('./harness');

function setup() {
  const env = boot();
  const shop = env.call('shop.list', {}, env.token).data[0].id;
  const cat = (name) => env.call('category.save', { name }, env.token).data.id;
  const stationery = cat('เครื่องเขียน'), books = cat('สมุด/กระดาษ');
  const mk = (b, n, c, price, st, extra) => env.call('product.save', Object.assign({ shop_id: shop, barcode: b, name: n, category_id: c, cost: price / 2, price_student: price, initial_stock: st }, extra), env.token).data;
  const pen = mk('P1', 'ปากกา', stationery, 10, 50), note = mk('N1', 'สมุด', books, 30, 20), card = mk('C1', 'บัตร', '', 50, 0, { no_stock: true });
  let n = 0;
  const sell = (method, lines, cust) => env.call('sale.create', { shop_id: shop, request_id: 'r' + (++n), method, received: method === 'cash' ? 9999 : 0, customer_id: cust || '', items: lines }, env.token);
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const data = (o) => env.call('report.data', Object.assign({ shop_id: shop, from: today, to: today }, o), env.token);
  return { env, shop, pen, note, card, stationery, books, sell, data, today, mk };
}

test('รายงาน: สรุปตามหมวด วิธีชำระ และสินค้าคงเหลือ ไม่นับบิลยกเลิก/สินค้าไม่นับสต๊อกในคงเหลือ', () => {
  const { env, shop, pen, note, card, sell, data } = setup();
  const stu = env.call('customer.save', { code: 'S1', name: 'เด็ก', type: 'student', group_name: 'ป.1' }, env.token).data;
  sell('cash', [{ product_id: pen.id, qty: 5 }, { product_id: note.id, qty: 2 }]);          // 50 + 60 = 110 เงินสด
  sell('transfer', [{ product_id: pen.id, qty: 3 }]);                                          // 30 โอน
  sell('credit', [{ product_id: note.id, qty: 1 }, { product_id: card.id, qty: 1 }], stu.id);  // 30 + 50 = 80 เชื่อ
  const v = sell('cash', [{ product_id: pen.id, qty: 9 }]); env.call('sale.void', { id: v.data.id, reason: 'ผิด' }, env.token);
  const r = data().data;
  assert.equal(r.totals.bills, 3); assert.equal(r.totals.qty, 5 + 2 + 3 + 1 + 1); assert.equal(r.totals.amount, 220);
  assert.deepEqual(r.by_method, { cash: 110, transfer: 30, credit: 80 });
  assert.deepEqual(r.by_category.map(c => [c.category, c.qty, c.amount]), [['ไม่ระบุหมวด', 1, 50], ['สมุด/กระดาษ', 3, 90], ['เครื่องเขียน', 8, 80]].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  assert.equal(r.stock_totals.items, 2); assert.equal(r.stock_totals.qty, (50 - 8) + (20 - 3)); assert.equal(r.stock_totals.value, 42 * 10 + 17 * 30);
  assert.equal(r.stock_by_category.length, 2, 'บัตรไม่นับสต๊อกจึงไม่อยู่ในคงเหลือ');
  const pr = r.rows.find(x => x.name === 'ปากกา'); assert.deepEqual([pr.qty, pr.amount, pr.stock_end, pr.value_end], [8, 80, 42, 420]);
  const cr = r.rows.find(x => x.name === 'บัตร'); assert.equal(cr.qty, 1); assert.equal(cr.stock_end, 0);
});

test('รายงาน: กรองตามหมวด และช่วงวันที่นอกช่วงไม่มียอด แต่คงเหลือตามวันสิ้นสุด', () => {
  const { env, shop, pen, note, stationery, sell, data } = setup();
  sell('cash', [{ product_id: pen.id, qty: 5 }, { product_id: note.id, qty: 2 }]);
  const only = data({ category_ids: [stationery] }).data;
  assert.deepEqual(only.by_category.map(c => c.category), ['เครื่องเขียน']); assert.equal(only.totals.amount, 50); assert.equal(only.stock_totals.items, 1);
  const past = data({ from: '2020-01-01', to: '2020-01-31' }).data;
  assert.equal(past.totals.amount, 0); assert.equal(past.totals.bills, 0);
  assert.equal(past.stock_totals.qty, 0, 'ก่อนมีสินค้า/รับของเข้าจึงไม่มีคงเหลือ');
  assert.equal(data({ from: '2026-02-01', to: '2026-01-01' }).error.code, 'BAD_REQUEST');
  assert.equal(data({ from: 'x' }).error.code, 'BAD_REQUEST');
});

test('รายงาน: คงเหลือ ณ วันสิ้นสุด รวมการรับเข้าและปรับ', () => {
  const { env, shop, pen, data, today } = setup();
  env.call('stock.receive', { shop_id: shop, request_id: 'x', items: [{ product_id: pen.id, qty: 10 }] }, env.token);
  env.call('stock.adjust', { shop_id: shop, product_id: pen.id, qty: -4, reason: 'lost' }, env.token);
  assert.equal(data().data.rows.find(x => x.name === 'ปากกา').stock_end, 56);
});

test('ตั้งค่ารายงาน: ภาคเรียน (ผู้ดูแลเท่านั้น) และค่าเริ่มต้นของหน่วยงาน', () => {
  const { env, shop } = setup();
  const terms = { 2569: { 1: { from: '2026-05-15', to: '2026-10-10' }, 2: { from: '2026-11-01', to: '2027-03-31' } } };
  assert.equal(env.call('report.terms', { terms }, env.token).ok, true);
  assert.equal(env.call('report.terms', { terms: { 2569: { 1: { from: '2026-10-10', to: '2026-05-15' } } } }, env.token).error.code, 'BAD_REQUEST');
  assert.equal(env.call('report.terms', { terms: { abc: {} } }, env.token).error.code, 'BAD_REQUEST');
  const saved = env.call('report.defaults', { shop_id: shop, defaults: { doc_prefix: 'ศธ 04', reviewers: [{ label: 'หัวหน้างาน', name: 'นาย ก' }], evil: 'x' } }, env.token).data;
  assert.equal(saved.doc_prefix, 'ศธ 04'); assert.equal(saved.evil, undefined);
  const cfg = env.call('report.config', { shop_id: shop }, env.token).data;
  assert.equal(cfg.terms['2569']['1'].from, '2026-05-15'); assert.equal(cfg.defaults.reviewers[0].name, 'นาย ก');
  env.call('user.save', { name: 'แคชเชียร์', role: 'cashier', pin: '4321', shop_ids: [shop] }, env.token);
  const t = env.call('login', { pin: '4321' }).data.token;
  for (const a of ['report.config', 'report.data', 'report.defaults', 'report.terms']) assert.equal(env.call(a, { shop_id: shop, from: '2026-01-01', to: '2026-01-02' }, t).error.code, 'FORBIDDEN', a);
});

test('เลขที่หนังสืออัตโนมัติ บท. 01/69 รันต่อเนื่องต่อหน่วยงานต่อปีการศึกษา ตั้งเลขล่าสุดได้', () => {
  const { env, shop } = setup();
  const n = new Date(Date.now() + 7 * 3600e3), yy = String(n.getUTCFullYear() + 543 - (n.getUTCMonth() + 1 < 5 ? 1 : 0)).slice(-2);
  const cfg = () => env.call('report.config', { shop_id: shop }, env.token).data;
  assert.equal(cfg().next_doc_no, 'บท. 01/' + yy); assert.equal(cfg().last_no, 0);
  assert.equal(env.call('report.issue', { shop_id: shop }, env.token).data.doc_no, 'บท. 01/' + yy);
  assert.equal(env.call('report.issue', { shop_id: shop }, env.token).data.doc_no, 'บท. 02/' + yy);
  assert.equal(cfg().next_doc_no, 'บท. 03/' + yy, 'ดูเลขถัดไปโดยไม่ใช้เลข');
  assert.equal(cfg().next_doc_no, 'บท. 03/' + yy);
  assert.equal(env.call('report.setSeq', { shop_id: shop, last: 9 }, env.token).data.next_doc_no, 'บท. 10/' + yy);
  assert.equal(env.call('report.setSeq', { shop_id: shop, last: 100 }, env.token).error.code, 'BAD_REQUEST');
  env.call('report.setSeq', { shop_id: shop, last: 99 }, env.token);
  assert.equal(env.call('report.issue', { shop_id: shop }, env.token).error.code, 'BAD_REQUEST');
  env.call('report.setSeq', { shop_id: shop, last: 0 }, env.token);
  env.call('report.defaults', { shop_id: shop, defaults: { doc_prefix: 'ศธ' } }, env.token);
  assert.equal(env.call('report.issue', { shop_id: shop }, env.token).data.doc_no, 'ศธ 01/' + yy);
  env.call('report.defaults', { shop_id: shop, defaults: { doc_prefix: '' } }, env.token);
  assert.equal(env.call('report.issue', { shop_id: shop }, env.token).data.doc_no, '02/' + yy);
});

test('ตราครุฑ: อัปครั้งเดียว ทุกคนที่ออกรายงานเห็นเหมือนกัน ตรวจรูปแบบและขนาด ลบได้', () => {
  const { env, shop } = setup();
  const img = 'data:image/png;base64,' + Buffer.from('fakepng').toString('base64');
  assert.equal(env.call('report.crest', { image: img }, env.token).ok, true);
  assert.equal(env.call('report.config', { shop_id: shop }, env.token).data.crest, img);
  for (const bad of ['http://evil/x.png', 'data:text/html;base64,AAAA', 'data:image/png;base64,' + 'A'.repeat(48000), 'data:image/svg+xml;base64,AAAA'])
    assert.equal(env.call('report.crest', { image: bad }, env.token).error.code, 'BAD_REQUEST', bad.slice(0, 30));
  assert.equal(env.call('report.config', { shop_id: shop }, env.token).data.crest, img, 'ค่าเดิมไม่หาย');
  env.call('report.crest', { image: '' }, env.token);
  assert.equal(env.call('report.config', { shop_id: shop }, env.token).data.crest, '');
  env.call('user.save', { name: 'แคชเชียร์', role: 'cashier', pin: '4321', shop_ids: [shop] }, env.token);
  const t = env.call('login', { pin: '4321' }).data.token;
  for (const a of ['report.issue', 'report.setSeq', 'report.crest']) assert.equal(env.call(a, { shop_id: shop, image: img, last: 1 }, t).error.code, 'FORBIDDEN', a);
});

test('รายงาน: เลือกเฉพาะสินค้าที่จะรายงานได้ (ไม่เลือก = ทั้งหมด, ผสมกับประเภทได้)', () => {
  const { env, shop, pen, note, card, stationery, sell, data } = setup();
  sell('cash', [{ product_id: pen.id, qty: 2 }, { product_id: note.id, qty: 1 }, { product_id: card.id, qty: 1 }]); // 20 + 30 + 50
  assert.equal(data().data.totals.amount, 100);
  assert.equal(data({ product_ids: [] }).data.totals.amount, 100, 'ว่าง = ทั้งหมด');
  const one = data({ product_ids: [note.id] }).data;
  assert.equal(one.totals.amount, 30); assert.deepEqual(one.rows.map(r => r.name), ['สมุด']);
  assert.equal(one.stock_totals.items, 1); assert.equal(one.by_method.cash, 30);
  assert.equal(data({ product_ids: [pen.id, card.id] }).data.totals.amount, 70);
  assert.equal(data({ product_ids: [pen.id, note.id], category_ids: [stationery] }).data.totals.amount, 20, 'ต้องตรงทั้งประเภทและสินค้า');
  assert.equal(data({ product_ids: ['prd_ไม่มีจริง'] }).data.totals.amount, 0);
  assert.equal(data({ product_ids: Array(2001).fill('x') }).error.code, 'BAD_REQUEST');
});
