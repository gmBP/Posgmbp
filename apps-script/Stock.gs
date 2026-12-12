/** POS gmBP - Stock.gs : รับสินค้าเข้า, ปรับสต๊อก, นับสต๊อก, ประวัติ, ของใกล้หมด */

var ADJUST_REASONS = ['damaged', 'lost', 'expired', 'found', 'other'];
var MAX_STOCK_LINES = 300;

function stockTrackedProduct_(shopId, id) {
  var p = findById_('Products', id);
  if (!p || p.shop_id !== shopId) throw ApiError_('NOT_FOUND', 'ไม่พบสินค้า');
  if (p.no_stock) throw ApiError_('BAD_REQUEST', p.name + ' เป็นสินค้าที่ไม่นับสต๊อก');
  return p;
}

function posInt_(v, label) {
  var n = Number(v);
  if (isNaN(n) || n <= 0 || Math.floor(n) !== n) throw ApiError_('BAD_REQUEST', label + 'ต้องเป็นจำนวนเต็มมากกว่า 0');
  return n;
}

/** รับสินค้าเข้า: d = { shop_id, request_id, supplier, note, items:[{product_id, qty, cost?}] } กันซ้ำด้วย request_id */
function stockReceive_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var rid = String(d.request_id || '').trim();
  if (!rid) throw ApiError_('BAD_REQUEST', 'ไม่มี request_id');
  var ref = 'rcv_' + rid;
  var dup = readAll_('StockMovements').filter(function (m) { return m.ref === ref && m.shop_id === d.shop_id; });
  if (dup.length) return { duplicate: true, lines: dup.length };
  var items = d.items || [];
  if (!items.length) throw ApiError_('BAD_REQUEST', 'ยังไม่มีรายการรับเข้า');
  if (items.length > MAX_STOCK_LINES) throw ApiError_('BAD_REQUEST', 'รายการมากเกินไป');
  var seen = {}, lines = items.map(function (it) {
    var p = stockTrackedProduct_(d.shop_id, it.product_id);
    if (seen[p.id]) throw ApiError_('BAD_REQUEST', 'สินค้า ' + p.name + ' ซ้ำในรายการ');
    seen[p.id] = true;
    return { p: p, qty: posInt_(it.qty, 'จำนวนของ ' + p.name), cost: it.cost === '' || it.cost === undefined || it.cost === null ? null : cleanMoney_(it.cost, 'ต้นทุนของ ' + p.name) };
  });
  var supplier = String(d.supplier || '').trim().slice(0, 100), note = String(d.note || '').trim().slice(0, 200);
  var now = nowIso_();
  appendRows_('StockMovements', lines.map(function (l) {
    return { id: newId_('mov'), shop_id: d.shop_id, product_id: l.p.id, type: 'receive', qty: l.qty, ref: ref,
      note: [supplier, note].filter(String).join(' · '), created_at: now, created_by: user.id };
  }));
  lines.forEach(function (l) {                       // อัปเดตต้นทุนล่าสุดถ้ากรอกมา
    if (l.cost !== null && l.cost !== l.p.cost) { l.p.cost = l.cost; l.p.updated_at = now; updateRow_('Products', l.p); }
  });
  audit_(user, 'stock.receive', d.shop_id, { lines: lines.length, units: lines.reduce(function (a, l) { return a + l.qty; }, 0), supplier: supplier });
  var st = stockMap_(d.shop_id);
  return { duplicate: false, lines: lines.length, items: lines.map(function (l) { return { product_id: l.p.id, name: l.p.name, qty: l.qty, stock: st[l.p.id] || 0 }; }) };
}

/** ปรับสต๊อก (เพิ่ม/ลด) พร้อมเหตุผล: d = { shop_id, product_id, qty (+/-), reason, note } */
function stockAdjust_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var p = stockTrackedProduct_(d.shop_id, d.product_id);
  var qty = Number(d.qty);
  if (isNaN(qty) || qty === 0 || Math.floor(qty) !== qty) throw ApiError_('BAD_REQUEST', 'จำนวนที่ปรับต้องเป็นจำนวนเต็มและไม่เป็น 0');
  if (ADJUST_REASONS.indexOf(d.reason) < 0) throw ApiError_('BAD_REQUEST', 'กรุณาเลือกเหตุผล');
  var cur = stockMap_(d.shop_id)[p.id] || 0;
  if (cur + qty < 0) throw ApiError_('BAD_REQUEST', 'ปรับแล้วสต๊อกจะติดลบ (ตอนนี้มี ' + cur + ')');
  addMovement_(user, d.shop_id, p.id, 'adjust', qty, 'adj_' + d.reason, String(d.note || '').trim().slice(0, 200));
  audit_(user, 'stock.adjust', p.id, { qty: qty, reason: d.reason });
  return { product_id: p.id, name: p.name, before: cur, after: cur + qty };
}

/**
 * นับสต๊อก: d = { shop_id, counts:[{product_id, counted}], note, dry_run }
 * เทียบกับยอดในระบบ แล้วบันทึกผลต่างเป็นรายการ type 'count' (dry_run = ดูผลต่างก่อน ยังไม่บันทึก)
 */
function stockCount_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var counts = d.counts || [];
  if (!counts.length) throw ApiError_('BAD_REQUEST', 'ยังไม่มีรายการที่นับ');
  if (counts.length > MAX_STOCK_LINES) throw ApiError_('BAD_REQUEST', 'รายการมากเกินไป');
  var st = stockMap_(d.shop_id), seen = {};
  var rows = counts.map(function (c) {
    var p = stockTrackedProduct_(d.shop_id, c.product_id);
    if (seen[p.id]) throw ApiError_('BAD_REQUEST', 'สินค้า ' + p.name + ' ซ้ำในรายการ');
    seen[p.id] = true;
    var counted = cleanInt_(c.counted, 'จำนวนที่นับของ ' + p.name);
    var sys = st[p.id] || 0;
    return { product_id: p.id, name: p.name, barcode: p.barcode, system: sys, counted: counted, diff: counted - sys };
  });
  var changed = rows.filter(function (r) { return r.diff !== 0; });
  if (d.dry_run) return { dry_run: true, rows: rows, changed: changed.length };
  var now = nowIso_(), ref = 'cnt_' + now.slice(0, 10), note = String(d.note || '').trim().slice(0, 200);
  appendRows_('StockMovements', changed.map(function (r) {
    return { id: newId_('mov'), shop_id: d.shop_id, product_id: r.product_id, type: 'count', qty: r.diff, ref: ref,
      note: note || ('นับได้ ' + r.counted + ' ระบบ ' + r.system), created_at: now, created_by: user.id };
  }));
  audit_(user, 'stock.count', d.shop_id, { counted: rows.length, changed: changed.length });
  return { dry_run: false, rows: rows, changed: changed.length };
}

/** ประวัติเคลื่อนไหว: d = { shop_id, product_id?, type?, limit? } ใหม่สุดก่อน */
function stockMovements_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var names = {};
  readAll_('Products').forEach(function (p) { if (p.shop_id === d.shop_id) names[p.id] = p.name; });
  var users = {};
  readAll_('Users').forEach(function (u) { users[u.id] = u.name; });
  var limit = Math.min(Math.max(Number(d.limit) || 100, 1), 500);
  return readAll_('StockMovements').filter(function (m) {
    return m.shop_id === d.shop_id && (!d.product_id || m.product_id === d.product_id) && (!d.type || m.type === d.type);
  }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0; })
    .slice(0, limit).map(function (m) {
      return { id: m.id, product_id: m.product_id, name: names[m.product_id] || '(ไม่พบสินค้า)', type: m.type, qty: m.qty,
        note: m.note, ref: m.ref, created_at: m.created_at, by: users[m.created_by] || '' };
    });
}

/** สินค้าใกล้หมด/หมด เรียงจากน้อยไปมาก */
function stockLow_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var st = stockMap_(d.shop_id);
  return readAll_('Products').filter(function (p) {
    return p.shop_id === d.shop_id && p.active && !p.no_stock && (st[p.id] || 0) <= p.reorder_level;
  }).map(function (p) { return withStock_(p, st); })
    .sort(function (a, b) { return a.stock - b.stock || (a.name < b.name ? -1 : 1); });
}
