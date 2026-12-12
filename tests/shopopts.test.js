'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { boot } = require('./harness');

function setup() {
  const env = boot();
  const shop = env.call('shop.list', {}, env.token).data[0];
  const p = env.call('product.save', { shop_id: shop.id, barcode: 'A1', name: 'สมุด', price_student: 10, price_teacher: 15, cost: 5, initial_stock: 10 }, env.token).data;
  const t = env.call('customer.save', { shop_id: shop.id, type: 'teacher', name: 'ครู', code: 'T1' }, env.token);
  const teacher = t.data || t;
  let n = 0;
  const sell = (over) => env.call('sale.create', Object.assign({ shop_id: shop.id, request_id: 'r' + (++n), method: 'cash', received: 1000, items: [{ product_id: p.id, qty: 1 }] }, over), env.token);
  const save = (opts) => env.call('shop.save', { id: shop.id, name: shop.name, code: shop.code, opts }, env.token);
  return { env, shop, p, teacher, sell, save };
}

test('ตัวเลือกหน่วยงาน: ค่าเริ่มต้นเท่าพฤติกรรมเดิม และบันทึกได้', () => {
  const { env, shop, save } = setup();
  assert.deepEqual(shop.opts, { bill_prefix: '', auto_print: false, allow_credit: true, allow_negative: false, split_prices: true, color: '' });
  const r = save({ bill_prefix: 'บท', auto_print: true, allow_credit: false, allow_negative: true, split_prices: false, color: '#FACC15' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const got = env.call('shop.list', {}, env.token).data[0].opts;
  assert.deepEqual(got, { bill_prefix: 'บท', auto_print: true, allow_credit: false, allow_negative: true, split_prices: false, color: '#FACC15' });
  assert.equal(env.call('me', {}, env.token).data.shops[0].opts.bill_prefix, 'บท');
  // แก้ชื่ออย่างเดียว ไม่ส่ง opts = ตัวเลือกเดิมอยู่
  env.call('shop.save', { id: shop.id, name: 'ชื่อใหม่', code: shop.code }, env.token);
  assert.equal(env.call('shop.list', {}, env.token).data[0].opts.bill_prefix, 'บท');
});

test('ตัวเลือกหน่วยงาน: ตรวจรูปแบบ', () => {
  const { save } = setup();
  for (const bad of [{ bill_prefix: 'ยาวเกินแปดตัวอักษรแน่' }, { bill_prefix: 'a b' }, { bill_prefix: '<x>' }, { color: 'red' }, { color: '#12345' }])
    assert.equal(save(bad).error.code, 'BAD_REQUEST', JSON.stringify(bad));
  assert.equal(save({ bill_prefix: 'BP-1', color: '#abcdef' }).ok, true);
});

test('เลขบิลใช้ตัวอักษรนำหน้าที่ตั้งไว้', () => {
  const { sell, save, shop } = setup();
  const yy = n => ('0' + n).slice(-2);
  const f = sell(); assert.equal(f.ok, true, JSON.stringify(f)); assert.match(f.data.bill_no, new RegExp('^' + shop.code + '-\\d{6}-0001$'));
  save({ bill_prefix: 'บท' });
  assert.match(sell().data.bill_no, /^บท-\d{6}-0001$/);
  assert.match(sell().data.bill_no, /^บท-\d{6}-0002$/);
});

test('ปิดขายเชื่อ: ขายเชื่อไม่ได้ แต่เงินสดยังได้', () => {
  const { sell, save, teacher } = setup();
  assert.equal(sell({ method: 'credit', customer_id: teacher.id }).ok, true);
  save({ allow_credit: false });
  assert.equal(sell({ method: 'credit', customer_id: teacher.id }).error.code, 'CREDIT_DISABLED');
  assert.equal(sell({ customer_id: teacher.id }).ok, true);
});

test('อนุญาตขายเมื่อสต๊อกไม่พอ (ติดลบ)', () => {
  const { sell, save, p, env, shop } = setup();
  assert.equal(sell({ items: [{ product_id: p.id, qty: 15 }] }).error.code, 'INSUFFICIENT_STOCK');
  save({ allow_negative: true });
  assert.equal(sell({ items: [{ product_id: p.id, qty: 15 }] }).ok, true);
  assert.equal(env.call('product.list', { shop_id: shop.id }, env.token).data[0].stock, -5);
});

test('ไม่แยกราคาครู/นักเรียน: ใช้ราคานักเรียนทุกคน', () => {
  const { sell, save, p, teacher } = setup();
  assert.equal(sell({ customer_id: teacher.id }).data.total, 15);
  save({ split_prices: false });
  assert.equal(sell({ customer_id: teacher.id }).data.total, 10);
});

test('setupSystem: คอลัมน์ใหม่แทรกกลางตาราง ข้อมูลเดิมต้องไม่เลื่อน (ย้ายตามชื่อคอลัมน์)', () => {
  const { env, shop } = setup();
  const sh = env.sheets.Shops;
  // จำลองชีตเก่า: ยังไม่มีคอลัมน์ options และมีคอลัมน์ที่ผู้ใช้เพิ่มเองต่อท้าย
  const old = ['id', 'name', 'code', 'receipt_header', 'receipt_footer', 'active', 'created_at', 'created_by', 'หมายเหตุของฉัน'];
  sh.data = [old, [shop.id, 'ร้านเก่า', 'OLD', 'หัว', 'ท้าย', 'Y', '2026-01-02T03:04:05+07:00', 'setup', 'โน้ต']];
  env.run('setupSystem()');
  const s = env.call('shop.list', {}, env.token).data[0];
  assert.equal(s.name, 'ร้านเก่า'); assert.equal(s.receipt_footer, 'ท้าย'); assert.equal(s.active, true);
  assert.deepEqual(sh.data[0].slice(0, 9), ['id', 'name', 'code', 'receipt_header', 'receipt_footer', 'options', 'active', 'created_at', 'created_by']);
  assert.equal(sh.data[0][9], 'หมายเหตุของฉัน');
  assert.equal(sh.data[1][6], 'Y'); assert.equal(sh.data[1][7], '2026-01-02T03:04:05+07:00'); assert.equal(sh.data[1][9], 'โน้ต');
  // รันซ้ำ ไม่เปลี่ยนอะไร
  const before = JSON.stringify(sh.data); env.run('setupSystem()'); assert.equal(JSON.stringify(sh.data), before);
});
