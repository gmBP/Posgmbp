/** POS gmBP - Customers.gs : ลูกค้า (นักเรียน/ครู) ใช้ร่วมทั้งโรงเรียน ไม่แยกหน่วยงาน */

function balanceMap_() {
  var m = {};
  readAll_('CustomerLedger').forEach(function (r) { m[r.customer_id] = Math.round(((m[r.customer_id] || 0) + r.amount) * 100) / 100; });
  return m;
}

function customerView_(c, bal) {
  return { id: c.id, code: c.code, name: c.name, type: c.type, group_name: c.group_name, active: c.active, balance: bal[c.id] || 0 };
}

function customerList_(user, d) {
  d = d || {};
  var q = String(d.q || '').trim().toLowerCase(), bal = balanceMap_();
  return readAll_('Customers').filter(function (c) {
    if (c.purged_at) return false;
    if (!d.include_inactive && !c.active) return false;
    if (d.type && c.type !== d.type) return false;
    return !q || c.name.toLowerCase().indexOf(q) >= 0 || c.code.toLowerCase().indexOf(q) >= 0 || c.group_name.toLowerCase().indexOf(q) >= 0;
  }).map(function (c) { return customerView_(c, bal); })
    .sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
}

/** ค้นด้วยรหัสบัตร (สแกน) */
function customerByCode_(user, d) {
  var code = String(d && d.code || '').trim();
  if (!code) throw ApiError_('BAD_REQUEST', 'ไม่มีรหัสบัตร');
  var c = readAll_('Customers').filter(function (x) { return x.code === code && x.active; })[0];
  if (!c) throw ApiError_('NOT_FOUND', 'ไม่พบรหัส ' + code);
  return customerView_(c, balanceMap_());
}

function normalizeCustomer_(d) {
  var name = String(d.name || '').trim();
  var code = String(d.code || '').trim();
  if (!name) throw ApiError_('BAD_REQUEST', 'กรุณากรอกชื่อ');
  if (!code) throw ApiError_('BAD_REQUEST', 'กรุณากรอกรหัส (รหัสบัตรหรือรหัสประจำตัว)');
  var type = String(d.type || '').trim().toLowerCase();
  if (type === 'นักเรียน') type = 'student';
  if (type === 'ครู') type = 'teacher';
  if (CUSTOMER_TYPES.indexOf(type) < 0) throw ApiError_('BAD_REQUEST', 'ประเภทต้องเป็น นักเรียน หรือ ครู');
  return { name: name, code: code, type: type, group_name: String(d.group_name || '').trim() };
}

function customerSave_(user, d) {
  d = d || {};
  var n = normalizeCustomer_(d);
  var all = readAll_('Customers');
  var existing = d.id ? all.filter(function (c) { return c.id === d.id; })[0] : null;
  if (d.id && !existing) throw ApiError_('NOT_FOUND', 'ไม่พบรายชื่อ');
  if (existing && existing.purged_at) throw ApiError_('PURGED', 'รายชื่อนี้ถูกล้างข้อมูลแล้ว แก้ไขไม่ได้');
  var dup = all.filter(function (c) { return c.code === n.code && (!existing || c.id !== existing.id); })[0];
  if (dup) throw ApiError_('DUPLICATE', 'รหัสนี้ใช้กับ "' + dup.name + '" แล้ว');
  var rec = existing || { id: newId_('cus'), created_at: nowIso_(), created_by: user.id, active: true };
  for (var k in n) rec[k] = n[k];
  if (existing && d.active !== undefined) rec.active = !!d.active;
  if (existing) updateRow_('Customers', rec); else appendRow_('Customers', rec);
  audit_(user, existing ? 'customer.update' : 'customer.create', rec.id, { name: rec.name });
  return customerView_(rec, balanceMap_());
}

/** rows: [{code,name,type,group_name}] ตรวจทุกแถวก่อน มีผิดแถวเดียวไม่บันทึกเลย; รหัสที่มีอยู่แล้ว = อัปเดต */
function customerImport_(user, d) {
  d = d || {};
  var rows = d.rows;
  if (!Array.isArray(rows) || !rows.length) throw ApiError_('BAD_REQUEST', 'ไม่มีข้อมูลให้นำเข้า');
  if (rows.length > LIMITS.MAX_IMPORT_ROWS) throw ApiError_('TOO_LARGE', 'นำเข้าได้ครั้งละไม่เกิน ' + LIMITS.MAX_IMPORT_ROWS + ' แถว');
  var errors = [], seen = {}, clean = [];
  rows.forEach(function (r, i) {
    var line = i + 2;
    try {
      var n = normalizeCustomer_(r);
      if (seen[n.code]) throw ApiError_('DUPLICATE', 'รหัสซ้ำกับแถว ' + seen[n.code]);
      seen[n.code] = line; clean.push(n);
    } catch (e) {
      if (!e.isApiError) throw e;
      errors.push({ line: line, message: e.message });
    }
  });
  if (errors.length) throw withDetail_(ApiError_('IMPORT_INVALID', 'พบข้อมูลผิด ' + errors.length + ' แถว ไม่มีการบันทึก'), { errors: errors });
  var byCode = {}; readAll_('Customers').forEach(function (c) { byCode[c.code] = c; });
  var create = 0, update = 0, toAdd = [], now = nowIso_();
  clean.forEach(function (n) {
    var ex = byCode[n.code];
    if (ex) { update++; if (!d.dry_run) { ex.name = n.name; ex.type = n.type; ex.group_name = n.group_name; updateRow_('Customers', ex); } }
    else { create++; toAdd.push({ id: newId_('cus'), code: n.code, name: n.name, type: n.type, group_name: n.group_name, active: true, created_at: now, created_by: user.id }); }
  });
  if (d.dry_run) return { dry_run: true, create: create, update: update };
  appendRows_('Customers', toAdd);
  audit_(user, 'customer.import', '', { create: create, update: update });
  return { dry_run: false, create: create, update: update };
}

/**
 * ล้างข้อมูลส่วนบุคคลปลายปี (เช่น นักเรียนที่จบ/ย้ายออก) เฉพาะผู้ดูแลระบบ
 * - ไม่ลบแถว: ชื่อ/รหัส/ชั้น ถูกแทนที่ด้วยข้อความกลาง ปิดใช้งาน เพื่อให้ยอดขายและบัญชีย้อนหลังยังครบ แต่ไม่ผูกกับตัวบุคคล
 * - ล้างชื่อในบิล, ประวัติการแก้ไขรายชื่อ (AuditLog), พรีออเดอร์ (ชื่อ ชั้น เบอร์โทร เหตุผล หมายเหตุ และบันทึกการติดตาม), และบิลที่พักไว้
 * - ข้ามคนที่ยังมียอดค้าง/ยอดเครดิต หรือมีพรีออเดอร์ที่ยังไม่จบ (ต้องเคลียร์ก่อน)
 * d: { ids:[customer id], dry_run?, confirm? } ต้องส่ง confirm: true ถึงจะลบจริง
 */
var PURGED_NAME = '(ล้างข้อมูลแล้ว)';

function customerPurge_(user, d) {
  d = d || {};
  if (!Array.isArray(d.ids) || !d.ids.length) throw ApiError_('BAD_REQUEST', 'ยังไม่ได้เลือกรายชื่อ');
  if (d.ids.length > 2000) throw ApiError_('TOO_LARGE', 'เลือกได้ครั้งละไม่เกิน 2,000 คน');
  var want = {}; d.ids.forEach(function (id) { want[id] = true; });
  var bal = balanceMap_(), open = {};
  readAll_('Preorders').forEach(function (p) { if (want[p.customer_id] && p.status !== 'done' && p.status !== 'cancelled') open[p.customer_id] = true; });
  var ok = [], skipBalance = [], skipOpen = [];
  readAll_('Customers').forEach(function (c) {
    if (!want[c.id] || c.purged_at) return;
    if (bal[c.id]) skipBalance.push({ id: c.id, name: c.name, balance: bal[c.id] });
    else if (open[c.id]) skipOpen.push({ id: c.id, name: c.name });
    else ok.push(c);
  });
  var summary = { purge: ok.length, skipped_balance: skipBalance, skipped_open_preorder: skipOpen };
  if (d.dry_run || d.confirm !== true) { summary.dry_run = true; return summary; }

  var now = nowIso_(), okIds = {};
  ok.forEach(function (c) {
    okIds[c.id] = true;
    c.name = PURGED_NAME; c.code = 'purged_' + c.id; c.group_name = ''; c.active = false; c.purged_at = now;
    updateRow_('Customers', c);
  });
  var poIds = {};
  readAll_('Sales').forEach(function (s) { if (okIds[s.customer_id]) { s.customer_name = PURGED_NAME; updateRow_('Sales', s); } });
  readAll_('Preorders').forEach(function (p) {
    if (!okIds[p.customer_id]) return;
    poIds[p.id] = true;
    p.customer_name = PURGED_NAME; p.group_name = ''; p.contact_phone = ''; p.reason = ''; p.note = ''; p.cancel_reason = '';
    updateRow_('Preorders', p);
  });
  readAll_('PreorderLog').forEach(function (l) { if (poIds[l.preorder_id] && l.note) { l.note = ''; updateRow_('PreorderLog', l); } });
  readAll_('Payments').forEach(function (p) { if (okIds[p.customer_id] && p.note) { p.note = ''; updateRow_('Payments', p); } });
  readAll_('AuditLog').forEach(function (a) { if (okIds[a.target] && a.detail) { a.detail = ''; updateRow_('AuditLog', a); } });   // ประวัติการสร้าง/แก้ไขเก็บชื่อไว้
  var holds = readAll_('Holds').filter(function (h) { return okIds[h.customer_id]; }).sort(function (a, b) { return b._row - a._row; });
  holds.forEach(function (h) { sheet_('Holds').deleteRow(h._row); });
  audit_(user, 'customer.purge', '', { count: ok.length });   // บันทึกแต่จำนวน ไม่บันทึกชื่อ
  summary.dry_run = false;
  return summary;
}
