/**
 * POS gmBP - Preorders.gs : พรีออเดอร์ (เช่น ทำบัตรนักเรียน)
 * ขั้นตอน: ordered (แจ้งความประสงค์) -> processing (กำลังดำเนินการ) -> ready (พร้อมรับ) -> done (รับแล้ว+ชำระเงิน)
 * ชำระเงินตอนรับของ: ตอนรับจะสร้างบิลขายปกติ (ใช้ราคาปัจจุบัน ตัดสต๊อกถ้าสินค้านับสต๊อก)
 * สถานะ cancelled ต้องมีเหตุผล ทุกการเปลี่ยนสถานะและการติดตามมีประวัติใน PreorderLog
 */
var PREORDER_NEXT = {
  ordered: ['processing', 'ready', 'cancelled'],
  processing: ['ordered', 'ready', 'cancelled'],
  ready: ['processing', 'cancelled'],
  done: [], cancelled: []
};

function preorderLog_(user, poId, type, note) {
  appendRow_('PreorderLog', { id: newId_('plg'), preorder_id: poId, at: nowIso_(), user_id: user.id, type: type, note: String(note || '').slice(0, 300) });
}

function preorderNo_(shop, now, all) {
  var prefix = (shop.code || 'POS') + '-P' + now.slice(2, 4) + now.slice(5, 7) + now.slice(8, 10) + '-';
  var n = all.filter(function (p) { return p.shop_id === shop.id && p.order_no.indexOf(prefix) === 0; }).length + 1;
  return prefix + ('000' + n).slice(-4);
}

/** เบอร์โทรไทย: รับ 0812345678 / 081-234-5678 / +66812345678 / 021234567 เก็บเป็นตัวเลขล้วน ว่างได้ */
function normalizePhone_(v) {
  var t = String(v === undefined || v === null ? '' : v).replace(/[\s\-().]/g, '');
  if (!t) return '';
  if (/^\+66/.test(t)) t = '0' + t.slice(3);
  if (!/^0\d{8,9}$/.test(t)) throw ApiError_('BAD_PHONE', 'เบอร์โทรไม่ถูกต้อง (ตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0)');
  return t;
}

function preorderView_(po, items, logs) {
  var o = {};
  for (var k in po) if (k !== '_row') o[k] = po[k];
  o.items = (items || readAll_('PreorderItems').filter(function (i) { return i.preorder_id === po.id; }))
    .map(function (i) { return { product_id: i.product_id, name: i.name, qty: i.qty }; });
  if (logs) o.log = logs.map(function (l) { return { at: l.at, user_id: l.user_id, type: l.type, note: l.note }; });
  return o;
}

function preorderCreate_(user, d) {
  d = d || {};
  var shop = requireShop_(user, d.shop_id);
  var reqId = String(d.request_id || '');
  if (!reqId || reqId.length > 64) throw ApiError_('BAD_REQUEST', 'ไม่มีรหัสคำขอ (request_id)');
  var all = readAll_('Preorders');
  var dup = all.filter(function (p) { return p.shop_id === shop.id && p.request_id === reqId; })[0];
  if (dup) return preorderView_(dup);

  var c = findById_('Customers', d.customer_id);
  if (!c || !c.active) throw ApiError_('NOT_FOUND', 'พรีออเดอร์ต้องระบุผู้ซื้อที่อยู่ในรายชื่อ');
  if (!Array.isArray(d.items) || !d.items.length) throw ApiError_('BAD_REQUEST', 'ยังไม่ได้เลือกสินค้า');
  var want = {}, order = [];
  d.items.forEach(function (it) {
    var q = Number(it && it.qty);
    if (!it || !it.product_id || isNaN(q) || q < 1 || Math.floor(q) !== q) throw ApiError_('BAD_REQUEST', 'จำนวนสินค้าไม่ถูกต้อง');
    if (!want[it.product_id]) { want[it.product_id] = 0; order.push(it.product_id); }
    want[it.product_id] += q;
  });
  if (order.length > 50) throw ApiError_('TOO_LARGE', 'เลือกสินค้าได้ไม่เกิน 50 รายการ');
  var prods = {};
  readAll_('Products').forEach(function (p) { if (p.shop_id === shop.id) prods[p.id] = p; });
  order.forEach(function (pid) { if (!prods[pid] || !prods[pid].active) throw ApiError_('NOT_FOUND', 'มีสินค้าที่ไม่พบหรือปิดขายแล้ว'); });

  var phone = normalizePhone_(d.contact_phone);
  var now = nowIso_(), id = newId_('pre');
  appendRows_('PreorderItems', order.map(function (pid) {
    return { id: newId_('pit'), preorder_id: id, shop_id: shop.id, product_id: pid, name: prods[pid].name, qty: want[pid] };
  }));
  var po = { id: id, shop_id: shop.id, order_no: preorderNo_(shop, now, all), request_id: reqId, customer_id: c.id, customer_name: c.name,
    customer_type: c.type, group_name: c.group_name, status: 'ordered', note: String(d.note || '').slice(0, 200), follow_count: 0, last_follow_at: '',
    created_at: now, created_by: user.id, updated_at: now, ready_at: '', done_at: '', sale_id: '', cancel_reason: '',
    reason: String(d.reason || '').trim().slice(0, 200), contact_phone: phone };
  appendRow_('Preorders', po);
  preorderLog_(user, id, 'create', po.note);
  return preorderView_(po);
}

/** d: { shop_id, status: 'open' (ค่าเริ่มต้น = ยังไม่เสร็จ) | 'all' | สถานะใดสถานะหนึ่ง, q } */
function preorderList_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var st = d.status || 'open', q = String(d.q || '').trim().toLowerCase();
  var itemsBy = {};
  readAll_('PreorderItems').forEach(function (i) { if (i.shop_id === d.shop_id) (itemsBy[i.preorder_id] = itemsBy[i.preorder_id] || []).push(i); });
  var list = readAll_('Preorders').filter(function (p) {
    if (p.shop_id !== d.shop_id) return false;
    if (st === 'open' && (p.status === 'done' || p.status === 'cancelled')) return false;
    if (st !== 'open' && st !== 'all' && p.status !== st) return false;
    return !q || p.contact_phone.indexOf(q) >= 0 || p.customer_name.toLowerCase().indexOf(q) >= 0 || p.order_no.toLowerCase().indexOf(q) >= 0 || p.group_name.toLowerCase().indexOf(q) >= 0;
  }).sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
  var counts = { ordered: 0, processing: 0, ready: 0 };
  readAll_('Preorders').forEach(function (p) { if (p.shop_id === d.shop_id && counts[p.status] !== undefined) counts[p.status]++; });
  return { counts: counts, preorders: list.slice(0, 500).map(function (p) { return preorderView_(p, itemsBy[p.id] || []); }) };
}

function preorderGet_(user, d) {
  var po = findById_('Preorders', d && d.id);
  if (!po) throw ApiError_('NOT_FOUND', 'ไม่พบพรีออเดอร์');
  requireShop_(user, po.shop_id);
  var logs = readAll_('PreorderLog').filter(function (l) { return l.preorder_id === po.id; }).sort(function (a, b) { return a.at < b.at ? -1 : 1; });
  return preorderView_(po, null, logs);
}

function preorderStatus_(user, d) {
  d = d || {};
  var po = findById_('Preorders', d.id);
  if (!po) throw ApiError_('NOT_FOUND', 'ไม่พบพรีออเดอร์');
  requireShop_(user, po.shop_id);
  var to = String(d.status || '');
  if (PREORDER_STATUS.indexOf(to) < 0 || to === 'done') throw ApiError_('BAD_REQUEST', 'สถานะไม่ถูกต้อง (การรับของใช้คำสั่งรับสินค้า)');
  if (PREORDER_NEXT[po.status].indexOf(to) < 0) throw ApiError_('BAD_TRANSITION', 'เปลี่ยนจากสถานะนี้เป็นสถานะที่เลือกไม่ได้');
  var reason = String(d.reason || '').trim();
  if (to === 'cancelled' && !reason) throw ApiError_('BAD_REQUEST', 'กรุณาระบุเหตุผลที่ยกเลิก');
  var from = po.status, now = nowIso_();
  po.status = to; po.updated_at = now;
  if (to === 'ready') po.ready_at = now; else if (from === 'ready') po.ready_at = '';
  if (to === 'cancelled') po.cancel_reason = reason.slice(0, 200);
  updateRow_('Preorders', po);
  preorderLog_(user, po.id, to === 'cancelled' ? 'cancel' : 'status', from + ' -> ' + to + (reason ? ': ' + reason : ''));
  return preorderView_(po);
}

/** บันทึกว่าตามนักเรียนแล้ว (เช่น เรียกผ่านครูประจำชั้น/โทรแล้ว) */
function preorderFollow_(user, d) {
  d = d || {};
  var po = findById_('Preorders', d.id);
  if (!po) throw ApiError_('NOT_FOUND', 'ไม่พบพรีออเดอร์');
  requireShop_(user, po.shop_id);
  if (po.status === 'done' || po.status === 'cancelled') throw ApiError_('BAD_TRANSITION', 'พรีออเดอร์นี้จบแล้ว');
  var now = nowIso_();
  po.follow_count += 1; po.last_follow_at = now; po.updated_at = now;
  updateRow_('Preorders', po);
  preorderLog_(user, po.id, 'follow', d.note || 'ติดตามแล้ว');
  return preorderView_(po);
}

/**
 * รับสินค้า + ชำระเงิน: ต้องอยู่สถานะ ready
 * d: { id, method, received? } ใช้ request_id จากรหัสพรีออเดอร์ ทำซ้ำกี่ครั้งก็ได้บิลเดียว
 */
function preorderPickup_(user, d) {
  d = d || {};
  var po = findById_('Preorders', d.id);
  if (!po) throw ApiError_('NOT_FOUND', 'ไม่พบพรีออเดอร์');
  requireShop_(user, po.shop_id);
  if (po.status === 'done') return { preorder: preorderView_(po), sale: saleGet_(user, { id: po.sale_id }) };
  if (po.status !== 'ready') throw ApiError_('NOT_READY', 'ยังไม่อยู่ในสถานะพร้อมรับ');
  var items = readAll_('PreorderItems').filter(function (i) { return i.preorder_id === po.id; })
    .map(function (i) { return { product_id: i.product_id, qty: i.qty }; });
  var sale = saleCreate_(user, { shop_id: po.shop_id, request_id: 'pre_' + po.id, items: items, customer_id: po.customer_id,
    method: d.method, received: d.received, note: 'พรีออเดอร์ ' + po.order_no });
  var now = nowIso_();
  po.status = 'done'; po.done_at = now; po.updated_at = now; po.sale_id = sale.id;
  updateRow_('Preorders', po);
  preorderLog_(user, po.id, 'done', 'รับของ บิล ' + sale.bill_no);
  return { preorder: preorderView_(po), sale: sale };
}

/** แก้รายละเอียดที่ยังไม่จบ: เหตุผล เบอร์โทร หมายเหตุ (ส่งเฉพาะช่องที่ต้องการแก้) */
function preorderUpdate_(user, d) {
  d = d || {};
  var po = findById_('Preorders', d.id);
  if (!po) throw ApiError_('NOT_FOUND', 'ไม่พบพรีออเดอร์');
  requireShop_(user, po.shop_id);
  if (po.status === 'done' || po.status === 'cancelled') throw ApiError_('BAD_TRANSITION', 'พรีออเดอร์นี้จบแล้ว แก้ไขไม่ได้');
  var changed = [];
  if (d.contact_phone !== undefined) { po.contact_phone = normalizePhone_(d.contact_phone); changed.push('เบอร์โทร'); }
  if (d.reason !== undefined) { po.reason = String(d.reason).trim().slice(0, 200); changed.push('เหตุผล'); }
  if (d.note !== undefined) { po.note = String(d.note).trim().slice(0, 200); changed.push('หมายเหตุ'); }
  if (!changed.length) throw ApiError_('BAD_REQUEST', 'ไม่มีข้อมูลที่แก้ไข');
  po.updated_at = nowIso_();
  updateRow_('Preorders', po);
  preorderLog_(user, po.id, 'edit', 'แก้ไข: ' + changed.join(', '));
  return preorderView_(po);
}
