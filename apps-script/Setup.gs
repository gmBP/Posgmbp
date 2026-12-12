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
    migrateColumns_(sh, cols);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#FACC15');
    sh.setFrozenRows(1);
  });
  var blank = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
  if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);
}

/**
 * ถ้าแท็บเดิมมีหัวคอลัมน์ไม่ตรงลำดับกับ SCHEMA (เช่น เพิ่มคอลัมน์ใหม่แทรกกลางตาราง)
 * ให้ย้ายข้อมูลตามชื่อคอลัมน์ให้ตรงลำดับใหม่ก่อน ไม่ให้ข้อมูลเลื่อนไปอยู่ใต้หัวผิดช่อง
 * คอลัมน์ที่ไม่อยู่ใน SCHEMA (ผู้ใช้เพิ่มเอง) จะเก็บไว้ต่อท้าย ไม่ลบ
 */
function migrateColumns_(sh, cols) {
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn ? sh.getLastColumn() : 0;
  if (lastRow < 1 || lastCol < 1) return;
  var old = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h); });
  if (!old.some(function (h) { return h; })) return;
  if (cols.every(function (c, i) { return old[i] === c; })) return;           // ลำดับตรงอยู่แล้ว (อาจมีคอลัมน์เกินต่อท้าย)
  var idx = {}; old.forEach(function (h, i) { if (h && idx[h] === undefined) idx[h] = i; });
  var extras = old.filter(function (h, i) { return h && cols.indexOf(h) < 0 && idx[h] === i; });
  var data = lastRow > 1 ? sh.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
  var width = cols.length + extras.length;
  var out = data.map(function (r) {
    return cols.map(function (c) { return idx[c] === undefined ? '' : r[idx[c]]; })
      .concat(extras.map(function (h) { return r[idx[h]]; }));
  });
  if (data.length) sh.getRange(2, 1, data.length, Math.max(lastCol, width)).clearContent();
  sh.getRange(1, 1, 1, width).setValues([cols.concat(extras)]);
  if (out.length) sh.getRange(2, 1, out.length, width).setValues(out);
}

/**
 * ตรวจว่าระบบนี้ผูกกับไฟล์ Sheets ไหน มีผู้ใช้กี่คน (รันแล้วดูที่ Execution log) ไม่แก้ไขอะไร
 */
function showSetupInfo() {
  var lines = [];
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  lines.push('เวอร์ชันโค้ด: ' + APP_VERSION);
  if (!id) { lines.push('ยังไม่ได้ผูกกับไฟล์ Sheets (ยังไม่เคยรัน setupSystem)'); console.log(lines.join('\n')); return lines.join('\n'); }
  _ss = SpreadsheetApp.openById(id);
  lines.push('ไฟล์ที่ผูกอยู่: ' + _ss.getUrl());
  var preset = typeof PRESET_SHEET_ID !== 'undefined' ? PRESET_SHEET_ID : '';
  lines.push(preset ? (preset === id ? 'ตรงกับ PRESET_SHEET_ID ในไฟล์ Local' : 'ไม่ตรงกับ PRESET_SHEET_ID ในไฟล์ Local (ถ้าต้องการใช้ไฟล์ใน Local ให้รัน useLocalPreset)') : 'ไม่มีไฟล์ Local หรือไม่ได้ตั้ง PRESET_SHEET_ID');
  lines.push('แท็บ: ' + _ss.getSheets().map(function (s) { return s.getName(); }).join(', '));
  try {
    var users = readAll_('Users');
    lines.push('ผู้ใช้ทั้งหมด ' + users.length + ' คน, ผู้ดูแลที่ใช้งานอยู่ ' + users.filter(function (u) { return u.role === 'admin' && u.active; }).length + ' คน');
  } catch (e) { lines.push('อ่านตารางผู้ใช้ไม่ได้: ' + e.message); }
  console.log(lines.join('\n'));
  return lines.join('\n');
}

/**
 * ย้ายไปใช้ไฟล์/โฟลเดอร์ใน Local.gs (PRESET_*) แล้วติดตั้งใหม่ในไฟล์นั้น
 * ใช้เมื่อ setupSystem เคยสร้างไฟล์ใหม่ไปก่อนที่จะใส่ Local.gs (ข้อมูลในไฟล์เก่าไม่ถูกย้าย ถ้าไฟล์เก่าเพิ่งตั้งค่าใหม่ๆ ไม่มีอะไรสูญเสีย)
 * ผลคือได้ PIN ผู้ดูแลระบบใหม่ใน Execution log
 */
function useLocalPreset() {
  if (typeof PRESET_SHEET_ID === 'undefined' || !PRESET_SHEET_ID) throw new Error('ยังไม่ได้ตั้ง PRESET_SHEET_ID ในไฟล์ Local');
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', PRESET_SHEET_ID);
  _ss = null;
  return setupSystem();
}
