/** POS gmBP - Users.gs : พนักงาน, หน่วยงาน, ตั้งค่า */

function userList_(user) {
  return readAll_('Users').map(publicUser_);
}

function countActiveAdmins_(users, exceptId) {
  return users.filter(function (u) { return u.active && u.role === 'admin' && u.id !== exceptId; }).length;
}

function userSave_(user, d) {
  d = d || {};
  var name = String(d.name || '').trim();
  if (!name) throw ApiError_('BAD_REQUEST', 'กรุณากรอกชื่อพนักงาน');
  if (ROLES.indexOf(d.role) < 0) throw ApiError_('BAD_REQUEST', 'บทบาทไม่ถูกต้อง');
  var shopIds = Array.isArray(d.shop_ids) ? d.shop_ids : [];
  var shops = readAll_('Shops');
  shopIds.forEach(function (sid) {
    if (!shops.some(function (s) { return s.id === sid; })) throw ApiError_('BAD_REQUEST', 'หน่วยงานไม่ถูกต้อง');
  });
  if (d.role === 'cashier' && d.active !== false && !shopIds.length) {
    throw ApiError_('BAD_REQUEST', 'แคชเชียร์ต้องกำหนดหน่วยงานอย่างน้อย 1 แห่ง');
  }
  var users = readAll_('Users');
  var existing = d.id ? users.filter(function (u) { return u.id === d.id; })[0] : null;
  if (d.id && !existing) throw ApiError_('NOT_FOUND', 'ไม่พบพนักงาน');

  var active = d.active !== false;
  if (existing && existing.role === 'admin' && existing.active && (!active || d.role !== 'admin') &&
      countActiveAdmins_(users, existing.id) === 0) {
    throw ApiError_('LAST_ADMIN', 'ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 คน');
  }

  var rec = existing || { id: newId_('usr'), created_at: nowIso_(), created_by: user.id, pin_hash: '', salt: '' };
  rec.name = name; rec.role = d.role; rec.shop_ids = shopIds; rec.active = active;

  if (d.pin !== undefined && d.pin !== '') {
    if (!validPin_(String(d.pin))) throw ApiError_('BAD_PIN_FORMAT', 'PIN ต้องเป็นตัวเลข ' + LIMITS.PIN_MIN + '-' + LIMITS.PIN_MAX + ' หลัก');
    var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    var hash = hashPin_(String(d.pin), salt);
    // PIN ต้องไม่ซ้ำกับคนอื่น เพราะเข้าสู่ระบบด้วย PIN อย่างเดียว
    users.forEach(function (u) {
      if (u.id !== rec.id && u.pin_hash === hashPin_(String(d.pin), u.salt)) {
        throw ApiError_('PIN_TAKEN', 'PIN นี้มีคนใช้แล้ว กรุณาเลือกเลขอื่น');
      }
    });
    rec.salt = salt; rec.pin_hash = hash;
  } else if (!existing) {
    throw ApiError_('BAD_REQUEST', 'กรุณาตั้ง PIN ให้พนักงานใหม่');
  }
  if (existing) updateRow_('Users', rec); else appendRow_('Users', rec);
  audit_(user, existing ? 'user.update' : 'user.create', rec.id, { name: rec.name, role: rec.role, pin_changed: !!d.pin });
  return publicUser_(rec);
}

function shopList_(user, d) {
  if (user.role === 'admin' && d && d.all) return readAll_('Shops').map(shopView_);
  return shopsFor_(user);
}

function shopSave_(user, d) {
  d = d || {};
  var name = String(d.name || '').trim();
  if (!name) throw ApiError_('BAD_REQUEST', 'กรุณากรอกชื่อหน่วยงาน/ร้านค้า');
  var shops = readAll_('Shops');
  var existing = d.id ? shops.filter(function (s) { return s.id === d.id; })[0] : null;
  if (d.id && !existing) throw ApiError_('NOT_FOUND', 'ไม่พบหน่วยงาน');
  var code = String(d.code || '').trim().toUpperCase();
  if (code && shops.some(function (s) { return s.id !== (existing && existing.id) && s.code === code; })) {
    throw ApiError_('DUPLICATE', 'รหัสหน่วยงานซ้ำ');
  }
  var wasActive = !!(existing && existing.active);
  var rec = existing || { id: newId_('shop'), created_at: nowIso_(), created_by: user.id };
  rec.name = name; rec.code = code;
  rec.receipt_header = String(d.receipt_header || '');
  rec.receipt_footer = String(d.receipt_footer || '');
  rec.options = JSON.stringify(d.opts === undefined ? shopOpts_(existing || {}) : cleanShopOpts_(d.opts));
  rec.active = d.active !== false;
  if (wasActive && !rec.active && shops.filter(function (s) { return s.active && s.id !== rec.id; }).length === 0) {
    throw ApiError_('LAST_SHOP', 'ต้องมีหน่วยงานที่เปิดใช้งานอย่างน้อย 1 แห่ง');
  }
  if (existing) updateRow_('Shops', rec); else appendRow_('Shops', rec);
  audit_(user, existing ? 'shop.update' : 'shop.create', rec.id, { name: rec.name });
  return shopView_(rec);
}

var SETTING_KEYS = ['school_name', 'school_short'];

function settingsSave_(user, d) {
  d = d || {};
  var rows = readAll_('Settings');
  SETTING_KEYS.forEach(function (k) {
    if (d[k] === undefined) return;
    var val = String(d[k]).trim();
    var row = rows.filter(function (r) { return r.key === k; })[0];
    if (row) { row.value = val; row.updated_at = nowIso_(); updateRow_('Settings', row); }
    else appendRow_('Settings', { key: k, value: val, updated_at: nowIso_() });
  });
  audit_(user, 'settings.save', '', d);
  return publicSettings_();
}
