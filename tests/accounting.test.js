'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { boot } = require('./harness');

function setup() {
  const env = boot();
  const shop = env.call('shop.list', {}, env.token).data[0].id;
  const pen = env.call('product.save', { shop_id: shop, barcode: 'P1', name: 'ปากกา', cost: 6, price_student: 10, initial_stock: 100 }, env.token).data;
  const stu = env.call('customer.save', { code: 'S1', name: 'เด็กชายเอ', type: 'student', group_name: 'ป.6/1' }, env.token).data;
  let n = 0;
  const sell = (method, qty, over) => env.call('sale.create', Object.assign({ shop_id: shop, request_id: 's' + (++n), method, received: method === 'cash' ? qty * 10 : 0, customer_id: method === 'credit' ? stu.id : '', items: [{ product_id: pen.id, qty }] }, over), env.token);
  const pay = (amount, method, over) => env.call('payment.create', Object.assign({ shop_id: shop, request_id: 'p' + (++n), customer_id: stu.id, amount, method: method || 'cash' }, over), env.token);
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const sum = () => env.call('account.summary', { shop_id: shop, from: today, to: today }, env.token);
  const debt = () => env.call('customer.list', { q: 'S1' }, env.token).data[0].balance;
  return { env, shop, pen, stu, sell, pay, sum, debt, today, n: () => ++n };
}

test('รับชำระหนี้: ลดยอดค้าง ออกเลขที่ใบรับเงิน กันซ้ำ ห้ามเกินยอดค้าง', () => {
  const { env, sell, pay, debt, stu } = setup();
  assert.equal(pay(10).error.code, 'BAD_REQUEST', 'ไม่มียอดค้างต้องรับไม่ได้');
  assert.equal(sell('credit', 5).ok, true); assert.equal(debt(), 50);
  const a = pay(20, 'cash', { request_id: 'same' }), b = pay(20, 'cash', { request_id: 'same' });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.data.id, b.data.id); assert.match(a.data.receipt_no, /^MAIN-R\d{6}-0001$/);
  assert.equal(a.data.balance_after, 30); assert.equal(a.data.customer_name, 'เด็กชายเอ'); assert.equal(debt(), 30, 'ส่งซ้ำไม่หักซ้ำ');
  assert.equal(pay(31).error.code, 'BAD_REQUEST'); assert.equal(pay(0).error.code, 'BAD_REQUEST'); assert.equal(pay(-5).error.code, 'BAD_REQUEST');
  assert.equal(pay(10, 'credit').error.code, 'BAD_REQUEST'); assert.equal(pay(10, 'cash', { customer_id: 'x' }).error.code, 'NOT_FOUND');
  assert.match(pay(30, 'transfer').data.receipt_no, /-0002$/); assert.equal(debt(), 0);
  assert.equal(env.call('debtor.list', { shop_id: stu.shop_id || env.call('shop.list', {}, env.token).data[0].id }, env.token).data.count, 0);
});

test('ยกเลิกการรับชำระ: ยอดค้างกลับมา ต้องใส่เหตุผล ยกเลิกซ้ำไม่ได้ พนักงานขายยกเลิกไม่ได้', () => {
  const { env, sell, pay, debt } = setup();
  sell('credit', 4); const p = pay(15).data; assert.equal(debt(), 25);
  assert.equal(env.call('payment.void', { id: p.id }, env.token).error.code, 'BAD_REQUEST');
  assert.equal(env.call('payment.void', { id: p.id, reason: 'กรอกผิด' }, env.token).ok, true); assert.equal(debt(), 40);
  assert.equal(env.call('payment.void', { id: p.id, reason: 'อีก' }, env.token).error.code, 'BAD_REQUEST');
  env.call('user.save', { name: 'แคชเชียร์', role: 'cashier', pin: '4321', shop_ids: [env.call('shop.list', {}, env.token).data[0].id] }, env.token);
  const t = env.call('login', { pin: '4321' }).data.token, p2 = pay(5).data;
  assert.equal(env.call('payment.void', { id: p2.id, reason: 'x' }, t).error.code, 'FORBIDDEN');
});

test('รายรับ-รายจ่ายอื่น: บันทึก ตรวจข้อมูล กันซ้ำ ยกเลิก', () => {
  const { env, shop, today, n } = setup();
  const ent = (o) => env.call('entry.create', Object.assign({ shop_id: shop, request_id: 'e' + n(), kind: 'expense', category: 'ค่าขนส่ง', amount: 100, method: 'cash' }, o), env.token);
  const a = ent({ request_id: 'dup' }), b = ent({ request_id: 'dup' });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(a.data.id, b.data.id); assert.match(a.data.entry_no, /^MAIN-E\d{6}-0001$/); assert.equal(a.data.entry_date, today);
  assert.equal(ent({ kind: 'x' }).error.code, 'BAD_REQUEST'); assert.equal(ent({ amount: 0 }).error.code, 'BAD_REQUEST');
  assert.equal(ent({ category: '' }).error.code, 'BAD_REQUEST'); assert.equal(ent({ method: 'credit' }).error.code, 'BAD_REQUEST');
  assert.equal(ent({ entry_date: '2999-01-01' }).error.code, 'BAD_REQUEST'); assert.equal(ent({ entry_date: '1/1/2569' }).error.code, 'BAD_REQUEST');
  assert.equal(env.call('entry.list', { shop_id: shop }, env.token).data.length, 1);
  assert.equal(env.call('entry.void', { id: a.data.id, reason: 'บันทึกซ้ำ' }, env.token).ok, true);
  assert.equal(env.call('entry.void', { id: a.data.id, reason: 'อีก' }, env.token).error.code, 'BAD_REQUEST');
});

test('สรุปบัญชี: เงินสด/โอนที่ได้รับจริง กำไรขั้นต้น ขายเชื่อไม่นับเป็นเงินจนกว่ารับชำระ ยกเลิกไม่นับ', () => {
  const { env, shop, sell, pay, sum, n } = setup();
  sell('cash', 10);                                   // 100 เงินสด ต้นทุน 60
  sell('transfer', 5);                                // 50 โอน ต้นทุน 30
  sell('credit', 8);                                  // 80 เชื่อ ต้นทุน 48
  const v = sell('cash', 3); env.call('sale.void', { id: v.data.id, reason: 'ผิด' }, env.token);   // ยกเลิก ไม่นับ
  pay(30, 'cash'); pay(20, 'transfer');
  const e = (o) => env.call('entry.create', Object.assign({ shop_id: shop, request_id: 'e' + n(), amount: 10, method: 'cash', category: 'x' }, o), env.token);
  e({ kind: 'expense', category: 'ซื้อสินค้า', amount: 40 }); e({ kind: 'expense', category: 'ค่าขนส่ง', amount: 15, method: 'transfer' }); e({ kind: 'income', category: 'เงินสนับสนุน', amount: 200 });
  const gone = e({ kind: 'expense', category: 'ซื้อสินค้า', amount: 999 }).data; env.call('entry.void', { id: gone.id, reason: 'ผิด' }, env.token);
  const r = sum().data, t = r.totals;
  assert.equal(t.bills, 3); assert.equal(t.void_bills, 1); assert.equal(t.sales, 230);
  assert.deepEqual([t.cash_sales, t.transfer_sales, t.credit_sales], [100, 50, 80]);
  assert.equal(t.cogs, 138); assert.equal(t.gross_profit, 92);
  assert.deepEqual([t.pay_cash, t.pay_transfer, t.debt_collected], [30, 20, 50]);
  assert.equal(t.cash_in, 100 + 30 + 200); assert.equal(t.net_cash, 330 - 40);
  assert.equal(t.transfer_in, 50 + 20); assert.equal(t.net_transfer, 70 - 15);
  assert.equal(t.net_total, 290 + 55); assert.equal(t.other_expense, 55); assert.equal(t.other_income, 200);
  assert.equal(r.outstanding_debt, 30); assert.equal(r.debtor_count, 1);
  assert.deepEqual(r.expense_by_category.map(x => [x.category, x.amount]), [['ซื้อสินค้า', 40], ['ค่าขนส่ง', 15]]);
  assert.equal(r.days.length, 1);
  assert.equal(env.call('account.summary', { shop_id: shop, from: '2020-01-01', to: '2020-01-31' }, env.token).data.totals.sales, 0);
  assert.equal(env.call('account.summary', { shop_id: shop, from: '2026-02-01', to: '2026-01-01' }, env.token).error.code, 'BAD_REQUEST');
});

test('ปิดกะ: เงินสดที่ควรมีรวมรับชำระหนี้เงินสด และรายรับ/จ่ายเงินสดที่ลงเอง', () => {
  const { env, shop, sell, pay, n } = setup();
  sell('cash', 10); sell('credit', 5); pay(20, 'cash'); pay(10, 'transfer');
  env.call('entry.create', { shop_id: shop, request_id: 'x' + n(), kind: 'expense', category: 'ค่าขนส่ง', amount: 15, method: 'cash' }, env.token);
  const s = env.call('shift.summary', { shop_id: shop }, env.token).data;
  assert.equal(s.cash_sales, 100); assert.equal(s.cash_payments, 20); assert.equal(s.cash_other, -15); assert.equal(s.expected_cash, 105);
  const c = env.call('shift.close', { shop_id: shop, counted_cash: 105 }, env.token).data;
  assert.equal(c.diff, 0); assert.equal(c.cash_payments, 20);
  assert.equal(env.call('shift.summary', { shop_id: shop }, env.token).data.expected_cash, 0, 'กะใหม่เริ่มนับจากศูนย์');
});

test('พนักงานขาย: รับชำระหนี้/ดูลูกหนี้ได้ แต่ดูสรุปบัญชีและลงรายจ่ายไม่ได้', () => {
  const { env, shop, sell, pay } = setup();
  sell('credit', 3);
  env.call('user.save', { name: 'แคชเชียร์', role: 'cashier', pin: '4321', shop_ids: [shop] }, env.token);
  const t = env.call('login', { pin: '4321' }).data.token;
  assert.equal(env.call('debtor.list', { shop_id: shop }, t).data.count, 1);
  assert.equal(env.call('payment.list', { shop_id: shop }, t).ok, true);
  assert.equal(env.call('account.summary', { shop_id: shop, from: '2026-01-01', to: '2026-12-31' }, t).error.code, 'FORBIDDEN');
  assert.equal(env.call('entry.create', { shop_id: shop, request_id: 'q', kind: 'expense', category: 'x', amount: 1, method: 'cash' }, t).error.code, 'FORBIDDEN');
  assert.equal(env.call('entry.list', { shop_id: shop }, t).error.code, 'FORBIDDEN');
  assert.equal(pay(10).ok, true);
});

test('ล้างข้อมูลปลายปี: ล้างหมายเหตุใบรับชำระของผู้ที่ถูกล้าง และไม่ทิ้งชื่อใน payment.list', () => {
  const { env, sell, pay, debt, stu } = setup();
  sell('credit', 3); pay(30, 'cash', { note: 'แม่เด็กชายเอ มาจ่าย' });
  assert.equal(debt(), 0);
  const r = env.call('customer.purge', { ids: [stu.id], confirm: true }, env.token);
  assert.equal(r.ok, true, JSON.stringify(r));
  const shop = env.call('shop.list', {}, env.token).data[0].id;
  const l = env.call('payment.list', { shop_id: shop }, env.token).data;
  assert.equal(l.length, 1); assert.equal(l[0].note, ''); assert.ok(!JSON.stringify(l).includes('เด็กชายเอ'));
});
