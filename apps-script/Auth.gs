/** POS gmBP - Auth.gs : เข้าสู่ระบบด้วย PIN, เซสชัน, สิทธิ์ */

function toHex_(bytes) {
  return bytes.map(function (b) { return ('0' + ((b < 0 ? b + 256 : b) & 0xff).toString(16)).slice(-2); }).join('');
}

function sha256Hex_(text) {
  return toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}

function hashPin_(pin, salt) {
  var h = salt + ':' + pin;
  for (var i = 0; i < LIMITS.PIN_HASH_ROUNDS; i++) h = sha256Hex_(h + salt);
  return h;
}

function validPin_(pin) {
  return typeof pin === 'string' && /^\d+$/.test(pin) &&
    pin.length >= LIMITS.PIN_MIN && pin.length <= LIMITS.PIN_MAX;
}

function findUserByPin_(pin, users) {
  for (var i = 0; i < users.length; i++) {
    if (users[i].pin_hash === hashPin_(pin, users[i].salt)) return users[i];
  }
  return null;
}

function publicUser_(u) {
  return { id: u.id, name: u.name, role: u.role, shop_ids: u.shop_ids, active: u.active };
}

function cache_() { return CacheService.getScriptCache(); }

function failCount_() { return Number(cache_().get('login_fails') || 0); }

function login_(data) {
  var c = cache_();
  if (failCount_() >= LIMITS.LOGIN_MAX_FAILS) {
    throw ApiError_('TOO_MANY_ATTEMPTS', 'ใส่ PIN ผิดหลายครั้ง กรุณารอ 5 นาทีแล้วลองใหม่');
  }
  var pin = String(data && data.pin || '');
  var users = readAll_('Users').filter(function (u) { return u.active; });
  var user = validPin_(pin) ? findUserByPin_(pin, users) : null;
  if (!user) {
    c.put('login_fails', String(failCount_() + 1), LIMITS.LOGIN_LOCK_SECONDS);
    throw ApiError_('BAD_PIN', 'PIN ไม่ถูกต้อง');
  }
  c.remove('login_fails');
  var token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  c.put('sess_' + token, JSON.stringify({ id: user.id }), LIMITS.SESSION_SECONDS);
  audit_(user, 'login', user.id);
  return {
    token: token,
    expires_in: LIMITS.SESSION_SECONDS,
    user: publicUser_(user),
    shops: shopsFor_(user),
    settings: publicSettings_()
  };
}

function logout_(token) {
  if (token) cache_().remove('sess_' + token);
  return { ok: true };
}

/** คืนผู้ใช้จากโทเคน หรือโยน UNAUTHORIZED (อ่านผู้ใช้ล่าสุดจาก Sheets ทุกครั้ง เพื่อให้การปิดสิทธิ์มีผลทันที) */
function authenticate_(token) {
  if (!token) throw ApiError_('UNAUTHORIZED', 'กรุณาเข้าสู่ระบบ');
  var raw = cache_().get('sess_' + token);
  if (!raw) throw ApiError_('UNAUTHORIZED', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  var sess = JSON.parse(raw);
  var user = findById_('Users', sess.id);
  if (!user || !user.active) {
    cache_().remove('sess_' + token);
    throw ApiError_('UNAUTHORIZED', 'บัญชีนี้ถูกปิดใช้งาน');
  }
  return user;
}

function requireRole_(user, roles) {
  if (roles && roles.indexOf(user.role) < 0) throw ApiError_('FORBIDDEN', 'ไม่มีสิทธิ์ทำรายการนี้');
}

/** admin/manager เข้าได้ทุกหน่วยงาน, cashier เฉพาะที่กำหนด */
function canAccessShop_(user, shopId) {
  if (user.role === 'admin' || user.role === 'manager') return true;
  return user.shop_ids.indexOf(shopId) >= 0;
}

function requireShop_(user, shopId) {
  if (!shopId) throw ApiError_('BAD_REQUEST', 'ต้องระบุหน่วยงาน (shop_id)');
  var shop = findById_('Shops', shopId);
  if (!shop || !shop.active) throw ApiError_('NOT_FOUND', 'ไม่พบหน่วยงานนี้');
  if (!canAccessShop_(user, shopId)) throw ApiError_('FORBIDDEN', 'ไม่มีสิทธิ์ในหน่วยงานนี้');
  return shop;
}

/** ตัวเลือกต่อหน่วยงาน (เก็บเป็น JSON ในคอลัมน์ options) ค่าเริ่มต้น = พฤติกรรมเดิมของระบบ */
var SHOP_OPT_DEFAULTS = { bill_prefix: '', auto_print: false, allow_credit: true, allow_negative: false, split_prices: true, color: '' };
function shopOpts_(shop) {
  var o = {}, saved = {};
  try { saved = JSON.parse((shop && shop.options) || '{}') || {}; } catch (e) { saved = {}; }
  Object.keys(SHOP_OPT_DEFAULTS).forEach(function (k) { o[k] = saved[k] === undefined ? SHOP_OPT_DEFAULTS[k] : saved[k]; });
  return o;
}
function cleanShopOpts_(d) {
  d = d || {};
  var prefix = String(d.bill_prefix === undefined ? '' : d.bill_prefix).trim();
  if (prefix.length > 8 || !/^[A-Za-z0-9\u0E00-\u0E7F._-]*$/.test(prefix)) throw ApiError_('BAD_REQUEST', 'ตัวอักษรนำหน้าเลขบิลยาวไม่เกิน 8 ตัว ใช้ได้เฉพาะตัวอักษร ตัวเลข . _ -');
  var color = String(d.color || '').trim();
  if (color && !/^#[0-9A-Fa-f]{6}$/.test(color)) throw ApiError_('BAD_REQUEST', 'สีต้องเป็นรหัส #RRGGBB');
  var o = { bill_prefix: prefix, color: color };
  ['auto_print', 'allow_credit', 'allow_negative', 'split_prices'].forEach(function (k) { o[k] = d[k] === undefined ? SHOP_OPT_DEFAULTS[k] : d[k] === true; });
  return o;
}
function shopView_(s) {
  return { id: s.id, name: s.name, code: s.code, receipt_header: s.receipt_header, receipt_footer: s.receipt_footer, active: s.active, opts: shopOpts_(s) };
}

function shopsFor_(user) {
  return readAll_('Shops').filter(function (s) { return s.active && canAccessShop_(user, s.id); }).map(shopView_);
}

function publicSettings_() {
  var s = getSettings_();
  return { school_name: s.school_name || '', school_short: s.school_short || '' };
}
