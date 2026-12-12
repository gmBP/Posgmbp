/** POS gmBP - Accounting.gs : รับชำระหนี้, รายรับ-รายจ่ายอื่น, สรุปบัญชี, รายชื่อลูกหนี้ */

var ENTRY_KINDS = ['income', 'expense'];
var ACCT_METHODS = ['cash', 'transfer'];
var EXPENSE_CATS = ['ซื้อสินค้า', 'ค่าขนส่ง', 'วัสดุอุปกรณ์', 'ค่าใช้จ่ายอื่น'];
var INCOME_CATS = ['เงินสนับสนุน', 'รายได้อื่น'];

function dateOk_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
function todayStr_() { return nowIso_().slice(0, 10); }

function seqNo_(shop, now, list, field, letter) {
  var prefix = (shop.code || 'POS') + '-' + letter + now.slice(2, 4) + now.slice(5, 7) + now.slice(8, 10) + '-';
  var n = list.filter(function (r) { return r.shop_id === shop.id && String(r[field]).indexOf(prefix) === 0; }).length + 1;
  return prefix + ('000' + n).slice(-4);
}

// ---------- รับชำระหนี้ ----------
function paymentView_(p, names) {
  delete p._row;
  p.customer_name = names[p.customer_id] || '';
  return p;
}
function customerNames_() {
  var m = {};
  readAll_('Customers').forEach(function (c) { m[c.id] = c.name; });
  return m;
}

/** d = { shop_id, request_id, customer_id, amount, method, note } ต้องไม่เกินยอดค้าง */
function paymentCreate_(user, d) {
  d = d || {};
  var shop = requireShop_(user, d.shop_id);
  var rid = String(d.request_id || '').trim();
  if (!rid) throw ApiError_('BAD_REQUEST', 'ไม่มี request_id');
  var all = readAll_('Payments');
  var dup = all.filter(function (p) { return p.request_id === rid && p.shop_id === shop.id; })[0];
  if (dup) return paymentView_(dup, customerNames_());
  var c = findById_('Customers', d.customer_id);
  if (!c) throw ApiError_('NOT_FOUND', 'ไม่พบผู้ซื้อ');
  if (c.purged_at) throw ApiError_('BAD_REQUEST', 'ข้อมูลผู้ซื้อนี้ถูกล้างแล้ว');
  var amount = Number(d.amount);
  if (isNaN(amount) || amount <= 0) throw ApiError_('BAD_REQUEST', 'ยอดชำระต้องมากกว่า 0');
  amount = round2_(amount);
  if (ACCT_METHODS.indexOf(d.method) < 0) throw ApiError_('BAD_REQUEST', 'เลือกวิธีชำระเงิน');
  var bal = balanceMap_()[c.id] || 0;
  if (bal <= 0) throw ApiError_('BAD_REQUEST', 'ผู้ซื้อนี้ไม่มียอดค้าง');
  if (amount > bal) throw ApiError_('BAD_REQUEST', 'ยอดชำระเกินยอดค้าง (ค้าง ' + bal + ')');
  var now = nowIso_();
  var rec = { id: newId_('pay'), shop_id: shop.id, customer_id: c.id, receipt_no: seqNo_(shop, now, all, 'receipt_no', 'R'),
    amount: amount, method: d.method, note: String(d.note || '').trim().slice(0, 200), request_id: rid,
    created_at: now, created_by: user.id, void_at: '', void_by: '', void_reason: '' };
  appendRow_('Payments', rec);
  appendRow_('CustomerLedger', { id: newId_('led'), shop_id: shop.id, customer_id: c.id, type: 'payment', ref: rec.id, amount: -amount, note: rec.receipt_no, created_at: now, created_by: user.id });
  audit_(user, 'payment.create', rec.id, { receipt_no: rec.receipt_no, amount: amount });
  var out = paymentView_(rec, customerNames_());
  out.balance_after = round2_(bal - amount);
  return out;
}

function paymentList_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var names = customerNames_();
  var from = dateOk_(d.from) ? d.from : '0000-00-00', to = dateOk_(d.to) ? d.to : '9999-99-99';
  return readAll_('Payments').filter(function (p) {
    var day = p.created_at.slice(0, 10);
    return p.shop_id === d.shop_id && day >= from && day <= to && (!d.customer_id || p.customer_id === d.customer_id);
  }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }).slice(0, 500).map(function (p) { return paymentView_(p, names); });
}

function paymentVoid_(user, d) {
  d = d || {};
  var p = findById_('Payments', d.id);
  if (!p) throw ApiError_('NOT_FOUND', 'ไม่พบรายการ');
  requireShop_(user, p.shop_id);
  if (p.void_at) throw ApiError_('BAD_REQUEST', 'รายการนี้ยกเลิกไปแล้ว');
  var reason = String(d.reason || '').trim();
  if (!reason) throw ApiError_('BAD_REQUEST', 'กรุณาระบุเหตุผลที่ยกเลิก');
  var now = nowIso_();
  p.void_at = now; p.void_by = user.id; p.void_reason = reason.slice(0, 200);
  updateRow_('Payments', p);
  appendRow_('CustomerLedger', { id: newId_('led'), shop_id: p.shop_id, customer_id: p.customer_id, type: 'payment_void', ref: p.id, amount: p.amount, note: 'ยกเลิก ' + p.receipt_no, created_at: now, created_by: user.id });
  audit_(user, 'payment.void', p.id, { receipt_no: p.receipt_no, reason: p.void_reason });
  return paymentView_(p, customerNames_());
}

/** ลูกหนี้: ผู้ซื้อที่มียอดค้าง เรียงจากมากไปน้อย */
function debtorList_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var bal = balanceMap_(), q = String(d.q || '').trim().toLowerCase();
  var rows = readAll_('Customers').filter(function (c) {
    return (bal[c.id] || 0) > 0 && (!q || c.name.toLowerCase().indexOf(q) >= 0 || c.code.toLowerCase().indexOf(q) >= 0);
  }).map(function (c) { return { id: c.id, code: c.code, name: c.name, type: c.type, group_name: c.group_name, balance: bal[c.id] }; })
    .sort(function (a, b) { return b.balance - a.balance; });
  return { total: round2_(rows.reduce(function (t, r) { return t + r.balance; }, 0)), count: rows.length, rows: rows };
}

// ---------- รายรับ-รายจ่ายอื่น ----------
function entryView_(e) { delete e._row; return e; }

/** d = { shop_id, request_id, kind, category, amount, method, entry_date?, note } */
function entryCreate_(user, d) {
  d = d || {};
  var shop = requireShop_(user, d.shop_id);
  var rid = String(d.request_id || '').trim();
  if (!rid) throw ApiError_('BAD_REQUEST', 'ไม่มี request_id');
  var all = readAll_('Entries');
  var dup = all.filter(function (e) { return e.request_id === rid && e.shop_id === shop.id; })[0];
  if (dup) return entryView_(dup);
  if (ENTRY_KINDS.indexOf(d.kind) < 0) throw ApiError_('BAD_REQUEST', 'เลือกรายรับหรือรายจ่าย');
  if (ACCT_METHODS.indexOf(d.method) < 0) throw ApiError_('BAD_REQUEST', 'เลือกวิธีรับ/จ่ายเงิน');
  var amount = Number(d.amount);
  if (isNaN(amount) || amount <= 0) throw ApiError_('BAD_REQUEST', 'จำนวนเงินต้องมากกว่า 0');
  var category = String(d.category || '').trim().slice(0, 60);
  if (!category) throw ApiError_('BAD_REQUEST', 'กรุณาระบุหมวด');
  var day = d.entry_date ? String(d.entry_date) : todayStr_();
  if (!dateOk_(day)) throw ApiError_('BAD_REQUEST', 'วันที่ไม่ถูกต้อง');
  if (day > todayStr_()) throw ApiError_('BAD_REQUEST', 'วันที่เป็นอนาคตไม่ได้');
  var now = nowIso_();
  var rec = { id: newId_('ent'), shop_id: shop.id, entry_no: seqNo_(shop, now, all, 'entry_no', 'E'), kind: d.kind, category: category,
    amount: round2_(amount), method: d.method, entry_date: day, note: String(d.note || '').trim().slice(0, 200), request_id: rid,
    created_at: now, created_by: user.id, void_at: '', void_by: '', void_reason: '' };
  appendRow_('Entries', rec);
  audit_(user, 'entry.create', rec.id, { kind: rec.kind, category: category, amount: rec.amount });
  return entryView_(rec);
}

function entryList_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var from = dateOk_(d.from) ? d.from : '0000-00-00', to = dateOk_(d.to) ? d.to : '9999-99-99';
  return readAll_('Entries').filter(function (e) {
    return e.shop_id === d.shop_id && e.entry_date >= from && e.entry_date <= to && (!d.kind || e.kind === d.kind);
  }).sort(function (a, b) { return a.entry_date === b.entry_date ? (a.created_at < b.created_at ? 1 : -1) : (a.entry_date < b.entry_date ? 1 : -1); })
    .slice(0, 500).map(entryView_);
}

function entryVoid_(user, d) {
  d = d || {};
  var e = findById_('Entries', d.id);
  if (!e) throw ApiError_('NOT_FOUND', 'ไม่พบรายการ');
  requireShop_(user, e.shop_id);
  if (e.void_at) throw ApiError_('BAD_REQUEST', 'รายการนี้ยกเลิกไปแล้ว');
  var reason = String(d.reason || '').trim();
  if (!reason) throw ApiError_('BAD_REQUEST', 'กรุณาระบุเหตุผลที่ยกเลิก');
  e.void_at = nowIso_(); e.void_by = user.id; e.void_reason = reason.slice(0, 200);
  updateRow_('Entries', e);
  audit_(user, 'entry.void', e.id, { entry_no: e.entry_no, reason: e.void_reason });
  return entryView_(e);
}

// ---------- สรุปบัญชี ----------
/**
 * d = { shop_id, from, to } (วันที่ yyyy-mm-dd รวมทั้งสองวัน)
 * ฐานเงินสด: เงินสด/โอนที่ได้รับจริง = ขายเงินสด/โอน + รับชำระหนี้ + รายรับอื่น − รายจ่าย (ขายเชื่อยังไม่นับจนกว่าจะรับชำระ)
 * กำไรขั้นต้น = ยอดขายทุกวิธี (รวมขายเชื่อ) − ต้นทุนสินค้าที่ขาย (ตามต้นทุนที่บันทึกในบิล)
 */
function accountSummary_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  if (!dateOk_(d.from) || !dateOk_(d.to) || d.from > d.to) throw ApiError_('BAD_REQUEST', 'ช่วงวันที่ไม่ถูกต้อง');
  var days = {};
  function day_(k) {
    return days[k] || (days[k] = { date: k, bills: 0, sales: 0, cash_sales: 0, transfer_sales: 0, credit_sales: 0, cogs: 0,
      pay_cash: 0, pay_transfer: 0, income_cash: 0, income_transfer: 0, expense_cash: 0, expense_transfer: 0 });
  }
  var billDay = {}, voided = 0;
  readAll_('Sales').forEach(function (s) {
    var k = s.created_at.slice(0, 10);
    if (s.shop_id !== d.shop_id || k < d.from || k > d.to) return;
    if (s.status === 'void') { voided++; return; }
    var r = day_(k); billDay[s.id] = k;
    r.bills++; r.sales = round2_(r.sales + s.total); r[s.method + '_sales'] = round2_(r[s.method + '_sales'] + s.total);
  });
  readAll_('SaleItems').forEach(function (i) {
    var k = billDay[i.sale_id]; if (!k) return;
    day_(k).cogs = round2_(day_(k).cogs + i.cost * i.qty);
  });
  var payCount = 0;
  readAll_('Payments').forEach(function (p) {
    var k = p.created_at.slice(0, 10);
    if (p.shop_id !== d.shop_id || p.void_at || k < d.from || k > d.to) return;
    payCount++; var r = day_(k); r['pay_' + p.method] = round2_(r['pay_' + p.method] + p.amount);
  });
  var expByCat = {}, incByCat = {};
  readAll_('Entries').forEach(function (e) {
    if (e.shop_id !== d.shop_id || e.void_at || e.entry_date < d.from || e.entry_date > d.to) return;
    var r = day_(e.entry_date), key = e.kind + '_' + e.method;
    r[key] = round2_(r[key] + e.amount);
    var bucket = e.kind === 'expense' ? expByCat : incByCat;
    bucket[e.category] = round2_((bucket[e.category] || 0) + e.amount);
  });
  var keys = Object.keys(days).sort();
  var T = { bills: 0, sales: 0, cash_sales: 0, transfer_sales: 0, credit_sales: 0, cogs: 0, pay_cash: 0, pay_transfer: 0, income_cash: 0, income_transfer: 0, expense_cash: 0, expense_transfer: 0 };
  keys.forEach(function (k) { for (var f in T) T[f] = round2_(T[f] + days[k][f]); });
  T.gross_profit = round2_(T.sales - T.cogs);
  T.cash_in = round2_(T.cash_sales + T.pay_cash + T.income_cash);
  T.transfer_in = round2_(T.transfer_sales + T.pay_transfer + T.income_transfer);
  T.net_cash = round2_(T.cash_in - T.expense_cash);
  T.net_transfer = round2_(T.transfer_in - T.expense_transfer);
  T.net_total = round2_(T.net_cash + T.net_transfer);
  T.other_expense = round2_(T.expense_cash + T.expense_transfer);
  T.other_income = round2_(T.income_cash + T.income_transfer);
  T.debt_collected = round2_(T.pay_cash + T.pay_transfer);
  T.void_bills = voided; T.payments = payCount;
  var debt = debtorList_(user, { shop_id: d.shop_id });
  return {
    from: d.from, to: d.to, totals: T, days: keys.map(function (k) { return days[k]; }),
    expense_by_category: Object.keys(expByCat).map(function (k) { return { category: k, amount: expByCat[k] }; }).sort(function (a, b) { return b.amount - a.amount; }),
    income_by_category: Object.keys(incByCat).map(function (k) { return { category: k, amount: incByCat[k] }; }).sort(function (a, b) { return b.amount - a.amount; }),
    outstanding_debt: debt.total, debtor_count: debt.count
  };
}
