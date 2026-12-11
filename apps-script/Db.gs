/** POS gmBP - Db.gs : ชั้นอ่าน/เขียน Google Sheets */

var _ss = null;

function ApiError_(code, message) {
  var e = new Error(message || code);
  e.code = code;
  e.isApiError = true;
  return e;
}

function ss_() {
  if (_ss) return _ss;
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw ApiError_('NOT_SETUP', 'ยังไม่ได้ติดตั้งระบบ ให้รันฟังก์ชัน setupSystem ใน Apps Script ก่อน');
  _ss = SpreadsheetApp.openById(id);
  return _ss;
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw ApiError_('NOT_SETUP', 'ไม่พบแท็บ ' + name + ' ให้รัน setupSystem อีกครั้ง');
  return sh;
}

function nowIso_() {
  return Utilities.formatDate(new Date(), 'Asia/Bangkok', "yyyy-MM-dd'T'HH:mm:ssXXX");
}

function newId_(prefix) {
  return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function fromCell_(field, v) {
  if (NUM_FIELDS.indexOf(field) >= 0) { var n = Number(v); return isNaN(n) || v === '' ? 0 : n; }
  if (BOOL_FIELDS.indexOf(field) >= 0) return String(v) === 'Y';
  if (LIST_FIELDS.indexOf(field) >= 0) return v ? String(v).split(',').filter(String) : [];
  return v === null || v === undefined ? '' : String(v);
}

function toCell_(field, v) {
  if (v === null || v === undefined) return '';
  if (BOOL_FIELDS.indexOf(field) >= 0) return v ? 'Y' : 'N';
  if (LIST_FIELDS.indexOf(field) >= 0) return (v || []).join(',');
  return v;
}

/** อ่านทั้งตารางเป็นรายการ object (มี _row = เลขแถวใน Sheets) */
function readAll_(name) {
  var sh = sheet_(name);
  var values = sh.getDataRange().getValues();
  var head = values[0];
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (row[0] === '' || row[0] === null) continue;
    var o = { _row: i + 1 };
    for (var c = 0; c < head.length; c++) o[head[c]] = fromCell_(head[c], row[c]);
    out.push(o);
  }
  return out;
}

function toRow_(name, obj) {
  return SCHEMA[name].map(function (f) { return toCell_(f, obj[f]); });
}

function appendRows_(name, objs) {
  if (!objs.length) return;
  var sh = sheet_(name);
  var rows = objs.map(function (o) { return toRow_(name, o); });
  var start = sh.getLastRow() + 1;
  sh.getRange(start, 1, rows.length, SCHEMA[name].length).setValues(rows);
}

function appendRow_(name, obj) { appendRows_(name, [obj]); }

/** แก้แถวเดิม (ต้องมี _row จาก readAll_) */
function updateRow_(name, obj) {
  if (!obj._row) throw new Error('updateRow_ ต้องมี _row');
  sheet_(name).getRange(obj._row, 1, 1, SCHEMA[name].length).setValues([toRow_(name, obj)]);
}

function findById_(name, id) {
  var all = readAll_(name);
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}

function audit_(user, action, target, detail) {
  try {
    appendRow_('AuditLog', {
      id: newId_('log'), at: nowIso_(), user_id: user ? user.id : '',
      action: action, target: target || '', detail: detail ? JSON.stringify(detail).slice(0, 500) : ''
    });
  } catch (e) { /* บันทึก log พลาดต้องไม่ทำให้งานหลักล้ม */ }
}

// ---- ตั้งค่า (Settings) ----
function getSettings_() {
  var o = {};
  readAll_('Settings').forEach(function (r) { o[r.key] = r.value; });
  return o;
}
