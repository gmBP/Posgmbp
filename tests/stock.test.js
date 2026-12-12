'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { boot } = require('./harness');

function setup() {
  const env = boot();
  const shop = env.call('shop.list', {}, env.token).data[0].id;
  const mk = (b, n, st, extra) => env.call('product.save', Object.assign({ shop_id: shop, barcode: b, name: n, price_student: 10, cost: 5, reorder_level: 3, initial_stock: st }, extra), env.token).data;
  const a = mk('A1', 'สมุด', 10), b = mk('B1', 'ปากกา', 2), card = mk('CARD', 'บัตร', 0, { no_stock: true });
  const stock = id => env.call('product.list', { shop_id: shop }, env.token).data.find(x => x.id === id).stock;
  return { env, shop, a, b, card, stock };
}

test('รับสินค้าเข้า: เพิ่มสต๊อก อัปเดตต้นทุน กันซ้ำด้วย request_id', () => {
  const { env, shop, a, b, stock } = setup();
  const r = env.call('stock.receive', { shop_id: shop, request_id: 'r1', supplier: 'ร้านA', items: [{ product_id: a.id, qty: 5, cost: 7 }, { product_id: b.id, qty: 10 }] }, env.token);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.data.lines, 2);
  assert.equal(stock(a.id), 15); assert.equal(stock(b.id), 12);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data.find(x => x.id === a.id).cost, 7);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data.find(x => x.id === b.id).cost, 5, 'ไม่กรอกต้นทุน = ไม่เปลี่ยน');
  const again = env.call('stock.receive', { shop_id: shop, request_id: 'r1', items: [{ product_id: a.id, qty: 5 }] }, env.token);
  assert.equal(again.data.duplicate, true); assert.equal(stock(a.id), 15, 'ส่งซ้ำต้องไม่บวกซ้ำ');
});

test('รับสินค้าเข้า: ตรวจข้อมูล และคนขายทำไม่ได้', () => {
  const { env, shop, a, card } = setup();
  const rc = (items, rid) => env.call('stock.receive', { shop_id: shop, request_id: rid || 'x' + Math.random(), items }, env.token);
  assert.equal(rc([]).error.code, 'BAD_REQUEST');
  assert.equal(rc([{ product_id: a.id, qty: 0 }]).error.code, 'BAD_REQUEST');
  assert.equal(rc([{ product_id: a.id, qty: 1.5 }]).error.code, 'BAD_REQUEST');
  assert.equal(rc([{ product_id: a.id, qty: 1 }, { product_id: a.id, qty: 1 }]).error.code, 'BAD_REQUEST');
  assert.equal(rc([{ product_id: card.id, qty: 1 }]).error.code, 'BAD_REQUEST', 'สินค้าไม่นับสต๊อกรับเข้าไม่ได้');
  assert.equal(rc([{ product_id: 'nope', qty: 1 }]).error.code, 'NOT_FOUND');
  assert.equal(env.call('stock.receive', { shop_id: shop, items: [{ product_id: a.id, qty: 1 }] }, env.token).error.code, 'BAD_REQUEST', 'ต้องมี request_id');
});

test('ปรับสต๊อก: ลด/เพิ่มตามเหตุผล ห้ามติดลบ', () => {
  const { env, shop, a, stock } = setup();
  const adj = (qty, reason) => env.call('stock.adjust', { shop_id: shop, product_id: a.id, qty, reason, note: 'ทดสอบ' }, env.token);
  const r = adj(-3, 'damaged'); assert.equal(r.ok, true); assert.deepEqual([r.data.before, r.data.after], [10, 7]);
  assert.equal(stock(a.id), 7);
  assert.equal(adj(2, 'found').ok, true); assert.equal(stock(a.id), 9);
  assert.equal(adj(-20, 'lost').error.code, 'BAD_REQUEST'); assert.equal(stock(a.id), 9);
  assert.equal(adj(0, 'lost').error.code, 'BAD_REQUEST');
  assert.equal(adj(-1, 'xx').error.code, 'BAD_REQUEST');
});

test('นับสต๊อก: dry_run ไม่บันทึก แล้วบันทึกเฉพาะที่ต่าง', () => {
  const { env, shop, a, b, stock } = setup();
  const body = { shop_id: shop, counts: [{ product_id: a.id, counted: 8 }, { product_id: b.id, counted: 2 }] };
  const dry = env.call('stock.count', Object.assign({ dry_run: true }, body), env.token);
  assert.equal(dry.data.changed, 1); assert.equal(dry.data.rows[0].diff, -2); assert.equal(stock(a.id), 10, 'dry_run ต้องไม่เปลี่ยนสต๊อก');
  const real = env.call('stock.count', body, env.token);
  assert.equal(real.data.changed, 1); assert.equal(stock(a.id), 8); assert.equal(stock(b.id), 2);
  assert.equal(env.call('stock.count', { shop_id: shop, counts: [{ product_id: a.id, counted: -1 }] }, env.token).error.code, 'BAD_REQUEST');
  const mv = env.call('stock.movements', { shop_id: shop, type: 'count' }, env.token).data;
  assert.equal(mv.length, 1); assert.equal(mv[0].qty, -2); assert.equal(mv[0].name, 'สมุด');
});

test('ประวัติเคลื่อนไหวและของใกล้หมด', () => {
  const { env, shop, a, b } = setup();
  env.call('stock.adjust', { shop_id: shop, product_id: a.id, qty: -8, reason: 'lost' }, env.token);
  const low = env.call('stock.low', { shop_id: shop }, env.token).data;
  
  assert.deepEqual(low.map(p => p.stock), [2, 2], 'สมุดเหลือ 2 ปากกา 2');
  assert.ok(low.every(p => p.low));
  const mv = env.call('stock.movements', { shop_id: shop, product_id: a.id }, env.token).data;
  assert.deepEqual(mv.map(m => m.type).sort(), ['adjust', 'initial']);
  assert.equal(env.call('stock.movements', { shop_id: shop, product_id: b.id, limit: 1 }, env.token).data.length, 1);
});

test('พนักงานขาย: ดูได้ แต่รับเข้า/ปรับ/นับไม่ได้', () => {
  const { env, shop, a } = setup();
  env.call('user.save', { name: 'แคชเชียร์', role: 'cashier', pin: '4321', shop_ids: [shop] }, env.token);
  const t = env.call('login', { pin: '4321' }).data.token;
  assert.equal(env.call('stock.low', { shop_id: shop }, t).ok, true);
  assert.equal(env.call('stock.movements', { shop_id: shop }, t).ok, true);
  for (const [act, d] of [['stock.receive', { request_id: 'q', items: [{ product_id: a.id, qty: 1 }] }], ['stock.adjust', { product_id: a.id, qty: 1, reason: 'found' }], ['stock.count', { counts: [{ product_id: a.id, counted: 1 }] }]])
    assert.equal(env.call(act, Object.assign({ shop_id: shop }, d), t).error.code, 'FORBIDDEN', act);
});

test('บาร์โค้ดภายในร้าน: ออกให้เอง EAN-13 ถูกต้อง รันต่อเนื่อง ไม่ซ้ำ', () => {
  const { env, shop } = setup();
  const ean = c => { let s = 0; for (let i = 0; i < 12; i++) s += +c[i] * (i % 2 ? 3 : 1); return String((10 - s % 10) % 10) === c[12]; };
  const first = env.call('product.newBarcode', { shop_id: shop }, env.token).data.barcode;
  assert.match(first, /^20\d{11}$/); assert.ok(ean(first)); assert.equal(first.slice(0, 12), '200000000001');
  const mk = (extra) => env.call('product.save', Object.assign({ shop_id: shop, name: 'ไม่มีบาร์โค้ด', price_student: 5 }, extra), env.token);
  const a = mk({}), b = mk({ name: 'อีกอัน' });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.data.barcode, first);
  assert.ok(ean(b.data.barcode)); assert.notEqual(a.data.barcode, b.data.barcode); assert.equal(b.data.barcode.slice(0, 12), '200000000002');
  assert.equal(env.call('product.newBarcode', { shop_id: shop }, env.token).data.barcode.slice(0, 12), '200000000003');
  assert.equal(mk({ id: a.data.id, barcode: '' }).error.code, 'BAD_REQUEST', 'แก้ไขสินค้าเดิมต้องมีบาร์โค้ด');
  assert.equal(env.call('product.byBarcode', { shop_id: shop, barcode: first }, env.token).data.id, a.data.id, 'สแกนรหัสที่ระบบออกให้แล้วเจอสินค้า');
});
