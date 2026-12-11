/**
 * POS gmBP - Setup.gs
 * รัน setupSystem() จากเมนูของ Apps Script ครั้งแรกครั้งเดียว (รันซ้ำได้ ไม่ทับข้อมูลเดิม)
 * จะสร้างไฟล์ Sheets + โฟลเดอร์รูปใน Drive + หน่วยงานแรก + ผู้ดูแลระบบคนแรก
 * PIN เริ่มต้นแสดงในหน้า Logs เท่านั้น ไม่เก็บไว้ที่ใดและไม่อยู่ในรีโป
 */
function setupSystem() {
  var props = PropertiesService.getScriptProperties();
  // ใช้ไฟล์/โฟลเดอร์ที่มีอยู่แล้วได้: ใส่ค่าในไฟล์ Local.gs (ดู Local.gs.example) ถ้าไม่ใส่ ระบบจะสร้างใหม่ให้
  var id = props.getProperty('SHEET_ID') || (typeof PRESET_SHEET_ID !== 'undefined' ? PRESET_SHEET_ID : '');
  var created = false;
  if (id && !props.getProperty('SHEET_ID')) props.setProperty('SHEET_ID', id);
  if (!id) {
    var ss = SpreadsheetApp.create('POS gmBP - ข้อมูลระบบ');
    id = ss.getId();
    props.setProperty('SHEET_ID', id);
    created = true;
  }
  _ss = SpreadsheetApp.openById(id);
  ensureSchema_();

  var settings = getSettings_();
  if (!settings.image_folder_id) {
    var presetFolder = typeof PRESET_IMAGE_FOLDER_ID !== 'undefined' ? PRESET_IMAGE_FOLDER_ID : '';
    var folder = presetFolder ? DriveApp.getFolderById(presetFolder) : DriveApp.createFolder('POS gmBP - รูปสินค้า');
    appendRow_('Settings', { key: 'image_folder_id', value: folder.getId(), updated_at: nowIso_() });
  }
  if (!settings.school_name) appendRow_('Settings', { key: 'school_name', value: 'โรงเรียนตัวอย่าง', updated_at: nowIso_() });

  if (!readAll_('Shops').length) {
    appendRow_('Shops', { id: newId_('shop'), name: 'ร้านค้าโรงเรียน', code: 'MAIN', receipt_header: '', receipt_footer: 'ขอบคุณที่อุดหนุน', active: true, created_at: nowIso_(), created_by: 'setup' });
  }
  var msg = 'ติดตั้งแล้ว ไฟล์ข้อมูล: ' + _ss.getUrl();
  if (!readAll_('Users').length) {
    var pin = randomPin_();
    var salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    appendRow_('Users', { id: newId_('usr'), name: 'ผู้ดูแลระบบ', role: 'admin', pin_hash: hashPin_(pin, salt), salt: salt, shop_ids: [], active: true, created_at: nowIso_(), created_by: 'setup' });
    msg += '\nPIN ผู้ดูแลระบบเริ่มต้น: ' + pin + '  (เข้าระบบแล้วให้เปลี่ยนทันที)';
  }
  console.log(msg);
  return msg;
}

/** ลืม PIN ผู้ดูแล: รันฟังก์ชันนี้เพื่อตั้ง PIN ใหม่ให้ admin คนแรกที่ใช้งานอยู่ */
function resetAdminPin() {
  var admin = readAll_('Users').filter(function (u) { return u.role === 'admin' && u.active; })[0];
  if (!admin) throw new Error('ไม่พบผู้ดูแลระบบที่ใช้งานอยู่');
  var pin = randomPin_();
  admin.salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  admin.pin_hash = hashPin_(pin, admin.salt);
  updateRow_('Users', admin);
  console.log('PIN ใหม่ของ ' + admin.name + ': ' + pin);
  return pin;
}

function randomPin_() {
  var n = 0;
  while (n < 100000) n = Math.floor(Math.random() * 900000) + 100000;
  return String(n);
}

/** สร้างแท็บ/หัวคอลัมน์ที่ยังไม่มี และตั้งทุกคอลัมน์เป็นข้อความ (กัน Sheets แปลงบาร์โค้ด/วันที่เอง) */
function ensureSchema_() {
  var ss = ss_();
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var cols = SCHEMA[name];
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#FACC15');
    sh.setFrozenRows(1);
  });
  var blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
  if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);
}
