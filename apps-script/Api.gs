/** POS gmBP - Api.gs : จุดรับคำขอ (Web App) */

var ADMIN = ['admin'];
var STAFF_ALL = ['admin', 'manager', 'cashier'];
var MANAGERS = ['admin', 'manager'];

/**
 * ตารางคำสั่ง: roles = บทบาทที่ใช้ได้, write = true จะล็อกทีละคำขอ (LockService)
 * public = true ไม่ต้องล็อกอิน
 */
var ACTIONS = {
  'login':           { public: true, fn: function (u, d) { return login_(d); } },
  'logout':          { public: true, fn: function (u, d, req) { return logout_(req.token); } },
  'me':              { roles: STAFF_ALL, fn: function (u) { return { user: publicUser_(u), shops: shopsFor_(u), settings: publicSettings_() }; } },
  'product.list':    { roles: STAFF_ALL, fn: productList_ },
  'product.byBarcode': { roles: STAFF_ALL, fn: productByBarcode_ },
  'product.newBarcode': { roles: MANAGERS, fn: productNewBarcode_ },
  'product.save':    { roles: MANAGERS, write: true, fn: productSave_ },
  'product.setActive': { roles: MANAGERS, write: true, fn: productSetActive_ },
  'product.image':   { roles: MANAGERS, write: true, fn: productImage_ },
  'product.import':  { roles: MANAGERS, write: true, fn: productImport_ },
  'stock.receive':   { roles: MANAGERS, write: true, fn: stockReceive_ },
  'stock.adjust':    { roles: MANAGERS, write: true, fn: stockAdjust_ },
  'stock.count':     { roles: MANAGERS, write: true, fn: stockCount_ },
  'stock.movements': { roles: STAFF_ALL, fn: stockMovements_ },
  'stock.low':       { roles: STAFF_ALL, fn: stockLow_ },
  'payment.create':  { roles: STAFF_ALL, write: true, fn: paymentCreate_ },
  'payment.list':    { roles: STAFF_ALL, fn: paymentList_ },
  'payment.void':    { roles: MANAGERS, write: true, fn: paymentVoid_ },
  'debtor.list':     { roles: STAFF_ALL, fn: debtorList_ },
  'entry.create':    { roles: MANAGERS, write: true, fn: entryCreate_ },
  'entry.list':      { roles: MANAGERS, fn: entryList_ },
  'entry.void':      { roles: MANAGERS, write: true, fn: entryVoid_ },
  'account.summary': { roles: MANAGERS, fn: accountSummary_ },
  'report.config':   { roles: MANAGERS, fn: reportConfig_ },
  'report.data':     { roles: MANAGERS, fn: reportData_ },
  'report.defaults': { roles: MANAGERS, write: true, fn: reportDefaultsSave_ },
  'report.issue':    { roles: MANAGERS, write: true, fn: reportIssue_ },
  'report.setSeq':   { roles: MANAGERS, write: true, fn: reportSetSeq_ },
  'report.crest':    { roles: MANAGERS, write: true, fn: reportCrestSave_ },
  'report.terms':    { roles: ADMIN, write: true, fn: reportTermsSave_ },
  'customer.list':   { roles: STAFF_ALL, fn: customerList_ },
  'customer.byCode': { roles: STAFF_ALL, fn: customerByCode_ },
  'customer.save':   { roles: MANAGERS, write: true, fn: customerSave_ },
  'customer.import': { roles: MANAGERS, write: true, fn: customerImport_ },
  'customer.purge':  { roles: ADMIN, write: true, fn: customerPurge_ },
  'sale.create':     { roles: STAFF_ALL, write: true, fn: saleCreate_ },
  'sale.get':        { roles: STAFF_ALL, fn: saleGet_ },
  'sale.list':       { roles: STAFF_ALL, fn: saleList_ },
  'sale.void':       { roles: MANAGERS, write: true, fn: saleVoid_ },
  'hold.list':       { roles: STAFF_ALL, fn: holdList_ },
  'hold.save':       { roles: STAFF_ALL, write: true, fn: holdSave_ },
  'hold.delete':     { roles: STAFF_ALL, write: true, fn: holdDelete_ },
  'shift.summary':   { roles: STAFF_ALL, fn: shiftSummary_ },
  'shift.close':     { roles: STAFF_ALL, write: true, fn: shiftClose_ },
  'preorder.list':   { roles: STAFF_ALL, fn: preorderList_ },
  'preorder.get':    { roles: STAFF_ALL, fn: preorderGet_ },
  'preorder.create': { roles: STAFF_ALL, write: true, fn: preorderCreate_ },
  'preorder.status': { roles: STAFF_ALL, write: true, fn: preorderStatus_ },
  'preorder.update': { roles: STAFF_ALL, write: true, fn: preorderUpdate_ },
  'preorder.follow': { roles: STAFF_ALL, write: true, fn: preorderFollow_ },
  'preorder.pickup': { roles: STAFF_ALL, write: true, fn: preorderPickup_ },
  'category.list':   { roles: STAFF_ALL, fn: categoryList_ },
  'category.save':   { roles: MANAGERS, write: true, fn: categorySave_ },
  'shop.list':       { roles: STAFF_ALL, fn: shopList_ },
  'shop.save':       { roles: ADMIN, write: true, fn: shopSave_ },
  'user.list':       { roles: ADMIN, fn: userList_ },
  'user.save':       { roles: ADMIN, write: true, fn: userSave_ },
  'settings.save':   { roles: ADMIN, write: true, fn: settingsSave_ }
};

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return json_({ ok: true, service: 'POS gmBP', version: APP_VERSION });
}

/** รับคำขอเป็น JSON: { action, token, data } */
function doPost(e) {
  return json_(handle_(e && e.postData && e.postData.contents));
}

function handle_(body) {
  var locked = false, lock = null;
  try {
    var req;
    try { req = JSON.parse(body || ''); } catch (err) { throw ApiError_('BAD_REQUEST', 'รูปแบบคำขอไม่ถูกต้อง'); }
    var def = ACTIONS[req && req.action];
    if (!def) throw ApiError_('UNKNOWN_ACTION', 'ไม่รู้จักคำสั่ง');
    if (def.public) return { ok: true, data: def.fn(null, req.data, req) };

    var user = authenticate_(req.token);
    requireRole_(user, def.roles);
    if (def.write) {
      lock = LockService.getScriptLock();
      lock.waitLock(20000);
      locked = true;
    }
    return { ok: true, data: def.fn(user, req.data) };
  } catch (err) {
    if (err && err.isApiError) {
      var out = { ok: false, error: { code: err.code, message: err.message } };
      if (err.detail) out.error.detail = err.detail;
      return out;
    }
    console.error(err && err.stack || err);
    var timeout = /Lock/i.test(String(err && err.message));
    return { ok: false, error: { code: timeout ? 'BUSY' : 'SERVER_ERROR',
      message: timeout ? 'ระบบกำลังบันทึกรายการอื่นอยู่ กรุณาลองใหม่' : 'เกิดข้อผิดพลาดในระบบ' } };
  } finally {
    if (locked) lock.releaseLock();
  }
}
