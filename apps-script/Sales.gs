/** POS gmBP - Sales.gs : ขาย, ยกเลิกบิล, พักบิล, ปิดกะ */

function round2_(n) { return Math.round(n * 100) / 100; }

function billNo_(shop, now, sales) {
  var prefix = (shopOpts_(shop).bill_prefix || shop.code || 'POS') + '-' + now.slice(2, 4) + now.slice(5, 7) + now.slice(8, 10) + '-';
  var n = sales.filter(function (s) { return s.shop_id === shop.id && s.bill_no.indexOf(prefix) === 0; }).length + 1;
  return prefix + ('000' + n).slice(-4);
}

function saleView_(sale, items) {
  var s = {};
  for (var k in sale) if (k !== '_row') s[k] = sale[k];
  s.items = (items || readAll_('SaleItems').filter(function (i) { return i.sale_id === sale.id; }))
    .map(function (i) { return { product_id: i.product_id, barcode: i.barcode, name: i.name, qty: i.qty, unit_price: i.unit_price, line_total: i.line_total }; });
  return s;
}

/**
 * d: { shop_id, request_id, items:[{product_id,qty}], customer_id?, method, received? }
 * ราคาคำนวณที่เซิร์ฟเวอร์เสมอ (ครู = ราคาครู, นอกนั้นราคานักเรียน)
 * ส่งซ้ำด้วย request_id เดิม จะได้บิลเดิมกลับ ไม่ตัดสต๊อกซ้ำ
 * ลำดับเขียน: รายการสินค้า -> ตัดสต๊อก -> ลูกหนี้ -> หัวบิลเป็นอย่างสุดท้าย (หัวบิลคือตัวยืนยันว่าบิลสมบูรณ์)
 */
function saleCreate_(user, d) {
  d = d || {};
  var shop = requireShop_(user, d.shop_id);
  var reqId = String(d.request_id || '');
  if (!reqId || reqId.length > 64) throw ApiError_('BAD_REQUEST', 'ไม่มีรหัสคำขอ (request_id)');
  var sales = readAll_('Sales');
  var dup = sales.filter(function (s) { return s.shop_id === shop.id && s.request_id === reqId; })[0];
  if (dup) return saleView_(dup);

  if (!Array.isArray(d.items) || !d.items.length) throw ApiError_('BAD_REQUEST', 'ตะกร้าว่าง');
  var want = {}, order = [];
  d.items.forEach(function (it) {
    var q = Number(it && it.qty);
    if (!it || !it.product_id || isNaN(q) || q < 1 || Math.floor(q) !== q) throw ApiError_('BAD_REQUEST', 'จำนวนสินค้าไม่ถูกต้อง');
    if (!want[it.product_id]) { want[it.product_id] = 0; order.push(it.product_id); }
    want[it.product_id] += q;
  });
  if (order.length > LIMITS.MAX_SALE_LINES) throw ApiError_('TOO_LARGE', 'สินค้าในบิลเกิน ' + LIMITS.MAX_SALE_LINES + ' รายการ');

  var method = String(d.method || '');
  if (PAY_METHODS.indexOf(method) < 0) throw ApiError_('BAD_REQUEST', 'วิธีชำระเงินไม่ถูกต้อง');

  var customer = null;
  if (d.customer_id) {
    customer = findById_('Customers', d.customer_id);
    if (!customer || !customer.active) throw ApiError_('NOT_FOUND', 'ไม่พบรายชื่อลูกค้า');
  }
  var opts = shopOpts_(shop);
  if (method === 'credit' && !opts.allow_credit) throw ApiError_('CREDIT_DISABLED', 'หน่วยงานนี้ไม่เปิดให้ขายเชื่อ');
  if (method === 'credit' && !customer) throw ApiError_('CUSTOMER_REQUIRED', 'ขายเชื่อต้องระบุผู้ซื้อ');

  var prodById = {};
  readAll_('Products').forEach(function (p) { if (p.shop_id === shop.id) prodById[p.id] = p; });
  var stock = stockMap_(shop.id), short = [], lines = [], total = 0;
  order.forEach(function (pid) {
    var p = prodById[pid];
    if (!p || !p.active) throw ApiError_('NOT_FOUND', 'มีสินค้าที่ไม่พบหรือปิดขายแล้วในตะกร้า');
    var have = stock[pid] || 0;
    if (!p.no_stock && !opts.allow_negative && want[pid] > have) short.push({ product_id: pid, name: p.name, have: have, want: want[pid] });
    var price = opts.split_prices && customer && customer.type === 'teacher' ? p.price_teacher : p.price_student;
    var lt = round2_(price * want[pid]);
    total = round2_(total + lt);
    lines.push({ p: p, qty: want[pid], price: price, line: lt });
  });
  if (short.length) throw withDetail_(ApiError_('INSUFFICIENT_STOCK', 'สต๊อกไม่พอ: ' + short.map(function (s) { return s.name + ' (เหลือ ' + s.have + ')'; }).join(', ')), { short: short });

  var received, change;
  if (method === 'cash') {
    received = Number(d.received);
    if (isNaN(received) || received < total) throw ApiError_('PAYMENT_SHORT', 'รับเงินไม่ถึงยอดที่ต้องชำระ');
    received = round2_(received); change = round2_(received - total);
  } else if (method === 'transfer') { received = total; change = 0; }
  else { received = 0; change = 0; }

  var now = nowIso_(), saleId = newId_('sal');
  appendRows_('SaleItems', lines.map(function (l) {
    return { id: newId_('itm'), sale_id: saleId, shop_id: shop.id, product_id: l.p.id, barcode: l.p.barcode, name: l.p.name,
      qty: l.qty, unit_price: l.price, cost: l.p.cost, line_total: l.line };
  }));
  appendRows_('StockMovements', lines.filter(function (l) { return !l.p.no_stock; }).map(function (l) {
    return { id: newId_('mov'), shop_id: shop.id, product_id: l.p.id, type: 'sale', qty: -l.qty, ref: saleId, note: '', created_at: now, created_by: user.id };
  }));
  if (method === 'credit') {
    appendRow_('CustomerLedger', { id: newId_('led'), shop_id: shop.id, customer_id: customer.id, type: 'sale', ref: saleId, amount: total, note: '', created_at: now, created_by: user.id });
  }
  var sale = {
    id: saleId, shop_id: shop.id, bill_no: billNo_(shop, now, sales), request_id: reqId,
    customer_id: customer ? customer.id : '', customer_name: customer ? customer.name : '', customer_type: customer ? customer.type : '',
    method: method, subtotal: total, total: total, received: received, change: change, status: method === 'credit' ? 'credit' : 'paid',
    note: String(d.note || '').slice(0, 200), created_at: now, created_by: user.id, void_at: '', void_by: '', void_reason: ''
  };
  appendRow_('Sales', sale);
  return saleView_(sale);
}

function saleGet_(user, d) {
  var s = findById_('Sales', d && d.id);
  if (!s) throw ApiError_('NOT_FOUND', 'ไม่พบบิล');
  requireShop_(user, s.shop_id);
  return saleView_(s);
}

/** รายการขายของวันหนึ่ง (date = yyyy-MM-dd, ค่าเริ่มต้นวันนี้) พร้อมยอดรวมแยกวิธีชำระ */
function saleList_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var date = String(d.date || nowIso_().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw ApiError_('BAD_REQUEST', 'รูปแบบวันที่ไม่ถูกต้อง');
  var list = readAll_('Sales').filter(function (s) { return s.shop_id === d.shop_id && s.created_at.slice(0, 10) === date; })
    .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
  var t = { count: 0, void_count: 0, cash: 0, transfer: 0, credit: 0, total: 0 };
  list.forEach(function (s) {
    if (s.status === 'void') { t.void_count++; return; }
    t.count++; t[s.method] = round2_(t[s.method] + s.total); t.total = round2_(t.total + s.total);
  });
  return { date: date, totals: t, sales: list.map(function (s) { delete s._row; return s; }) };
}

function saleVoid_(user, d) {
  d = d || {};
  var s = findById_('Sales', d.id);
  if (!s) throw ApiError_('NOT_FOUND', 'ไม่พบบิล');
  requireShop_(user, s.shop_id);
  if (s.status === 'void') throw ApiError_('ALREADY_VOID', 'บิลนี้ถูกยกเลิกไปแล้ว');
  var reason = String(d.reason || '').trim();
  if (!reason) throw ApiError_('BAD_REQUEST', 'กรุณาระบุเหตุผลที่ยกเลิก');
  var now = nowIso_();
  var tracked = {};
  readAll_('Products').forEach(function (p) { if (!p.no_stock) tracked[p.id] = true; });
  appendRows_('StockMovements', readAll_('SaleItems').filter(function (i) { return i.sale_id === s.id && tracked[i.product_id]; }).map(function (i) {
    return { id: newId_('mov'), shop_id: s.shop_id, product_id: i.product_id, type: 'void', qty: i.qty, ref: s.id, note: 'ยกเลิกบิล ' + s.bill_no, created_at: now, created_by: user.id };
  }));
  if (s.method === 'credit') {
    appendRow_('CustomerLedger', { id: newId_('led'), shop_id: s.shop_id, customer_id: s.customer_id, type: 'void', ref: s.id, amount: -s.total, note: 'ยกเลิกบิล ' + s.bill_no, created_at: now, created_by: user.id });
  }
  var wasStatus = s.status;
  s.status = 'void'; s.void_at = now; s.void_by = user.id; s.void_reason = reason.slice(0, 200);
  updateRow_('Sales', s);
  audit_(user, 'sale.void', s.id, { bill_no: s.bill_no, was: wasStatus, reason: s.void_reason });
  return saleView_(s);
}

// ---- พักบิล ----
function holdList_(user, d) {
  requireShop_(user, d && d.shop_id);
  return readAll_('Holds').filter(function (h) { return h.shop_id === d.shop_id; }).map(function (h) {
    var items = []; try { items = JSON.parse(h.items); } catch (e) { /* ข้อมูลเสียให้ข้าม */ }
    return { id: h.id, label: h.label, customer_id: h.customer_id, items: items, created_at: h.created_at };
  }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
}

function holdSave_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  if (!Array.isArray(d.items) || !d.items.length) throw ApiError_('BAD_REQUEST', 'ตะกร้าว่าง');
  var items = d.items.slice(0, LIMITS.MAX_SALE_LINES).map(function (i) { return { product_id: String(i.product_id), qty: Number(i.qty) || 1 }; });
  var h = { id: newId_('hld'), shop_id: d.shop_id, label: String(d.label || '').slice(0, 60), customer_id: String(d.customer_id || ''),
    items: JSON.stringify(items), created_at: nowIso_(), created_by: user.id };
  appendRow_('Holds', h);
  return { id: h.id };
}

function holdDelete_(user, d) {
  var h = findById_('Holds', d && d.id);
  if (!h) return { deleted: false };
  requireShop_(user, h.shop_id);
  sheet_('Holds').deleteRow(h._row);
  return { deleted: true };
}

// ---- ปิดกะ ----
function shiftSummary_(user, d) {
  requireShop_(user, d && d.shop_id);
  var mine = readAll_('Shifts').filter(function (s) { return s.shop_id === d.shop_id && s.user_id === user.id; });
  var since = mine.reduce(function (m, s) { return s.closed_at > m ? s.closed_at : m; }, '');
  var t = { from_at: since, bill_count: 0, cash_sales: 0, transfer_sales: 0, credit_sales: 0 };
  readAll_('Sales').forEach(function (s) {
    if (s.shop_id !== d.shop_id || s.created_by !== user.id || s.status === 'void' || s.created_at <= since) return;
    t.bill_count++; t[s.method + '_sales'] = round2_(t[s.method + '_sales'] + s.total);
  });
  // เงินสดที่ผู้ใช้คนนี้รับจากการชำระหนี้ และรายรับ/รายจ่ายเงินสดที่ลงบันทึกเอง (นับรวมในลิ้นชัก)
  t.cash_payments = 0; t.cash_other = 0;
  readAll_('Payments').forEach(function (p) {
    if (p.shop_id === d.shop_id && p.created_by === user.id && !p.void_at && p.created_at > since && p.method === 'cash') t.cash_payments = round2_(t.cash_payments + p.amount);
  });
  readAll_('Entries').forEach(function (e) {
    if (e.shop_id === d.shop_id && e.created_by === user.id && !e.void_at && e.created_at > since && e.method === 'cash') t.cash_other = round2_(t.cash_other + (e.kind === 'income' ? e.amount : -e.amount));
  });
  t.expected_cash = round2_(t.cash_sales + t.cash_payments + t.cash_other);
  return t;
}

function shiftClose_(user, d) {
  d = d || {};
  var t = shiftSummary_(user, d);
  var counted = Number(d.counted_cash);
  if (d.counted_cash === '' || d.counted_cash === undefined || isNaN(counted) || counted < 0) throw ApiError_('BAD_REQUEST', 'กรุณากรอกเงินสดที่นับได้');
  var rec = { id: newId_('shf'), shop_id: d.shop_id, user_id: user.id, from_at: t.from_at, closed_at: nowIso_(), bill_count: t.bill_count,
    cash_sales: t.cash_sales, transfer_sales: t.transfer_sales, credit_sales: t.credit_sales, expected_cash: t.expected_cash, cash_payments: t.cash_payments, cash_other: t.cash_other,
    counted_cash: round2_(counted), diff: round2_(counted - t.expected_cash), note: String(d.note || '').slice(0, 200) };
  appendRow_('Shifts', rec);
  audit_(user, 'shift.close', rec.id, { diff: rec.diff });
  return rec;
}
