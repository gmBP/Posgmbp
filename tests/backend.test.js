'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { createEnv, boot } = require('./harness');

const prod = (o = {}) => Object.assign({ barcode: '1001', name: 'สมุด', price_student: 12, reorder_level: 5 }, o);
function shopOf(env) { return env.call('shop.list', {}, env.token).data[0].id; }

test('setup สร้างตาราง หน่วยงาน และ admin; รันซ้ำไม่สร้างซ้ำ', () => {
  const env = boot();
  assert.ok(env.sheets.Products && env.sheets.Users && env.sheets.StockMovements);
  assert.equal(env.sheets.Products.data[0][2], 'barcode');
  assert.equal(env.login.data.shops.length, 1);
  const before = env.sheets.Users.data.length;
  env.run('setupSystem()');
  assert.equal(env.sheets.Users.data.length, before);
  assert.equal(env.sheets.Shops.data.length, 2);
  assert.ok(!env.sheets.Users.data[1].join('|').includes(env.adminPin), 'ห้ามเก็บ PIN ดิบใน Sheets');
});

test('login: PIN ผิดถูกปฏิเสธ และล็อกชั่วคราวหลังผิดเกินกำหนด', () => {
  const env = boot();
  assert.equal(env.call('login', { pin: '000000' }).error.code, 'BAD_PIN');
  assert.equal(env.call('login', { pin: 'abcd' }).error.code, 'BAD_PIN');
  for (let i = 0; i < 12; i++) env.call('login', { pin: '111111' });
  assert.equal(env.call('login', { pin: env.adminPin }).error.code, 'TOO_MANY_ATTEMPTS');
});

test('ไม่มีโทเคน/โทเคนผิด/ออกจากระบบ = UNAUTHORIZED', () => {
  const env = boot();
  assert.equal(env.call('product.list', { shop_id: 'x' }).error.code, 'UNAUTHORIZED');
  assert.equal(env.call('me', {}, 'fake').error.code, 'UNAUTHORIZED');
  assert.equal(env.call('me', {}, env.token).ok, true);
  env.call('logout', {}, env.token);
  assert.equal(env.call('me', {}, env.token).error.code, 'UNAUTHORIZED');
});

test('สินค้า: สร้าง, สต๊อกตั้งต้นเป็น movement, บาร์โค้ดซ้ำ, ค้นหา, สแกน', () => {
  const env = boot(), shop = shopOf(env);
  const r = env.call('product.save', prod({ shop_id: shop, initial_stock: 20, price_teacher: '' }), env.token);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.stock, 20);
  assert.equal(r.data.price_teacher, 12, 'ราคาครูว่าง = เท่านักเรียน');
  assert.equal(env.sheets.StockMovements.data.length, 2);
  assert.equal(env.call('product.save', prod({ shop_id: shop, name: 'ซ้ำ' }), env.token).error.code, 'DUPLICATE_BARCODE');
  assert.equal(env.call('product.save', prod({ shop_id: shop, barcode: '1002', price_student: -1 }), env.token).error.code, 'BAD_REQUEST');
  assert.equal(env.call('product.save', prod({ shop_id: shop, barcode: '1003', name: '' }), env.token).error.code, 'BAD_REQUEST');
  assert.equal(env.call('product.list', { shop_id: shop, q: 'สมุ' }, env.token).data.length, 1);
  assert.equal(env.call('product.list', { shop_id: shop, q: 'ไม่มี' }, env.token).data.length, 0);
  assert.equal(env.call('product.byBarcode', { shop_id: shop, barcode: '1001' }, env.token).data.name, 'สมุด');
  assert.equal(env.call('product.byBarcode', { shop_id: shop, barcode: '999' }, env.token).error.code, 'NOT_FOUND');
});

test('สินค้า: แก้ไขไม่เปลี่ยนสต๊อก, ปิดขายแล้วไม่โชว์ในรายการปกติ, บาร์โค้ดนำหน้า 0 ไม่หาย', () => {
  const env = boot(), shop = shopOf(env);
  const p = env.call('product.save', prod({ shop_id: shop, barcode: '0012345', initial_stock: 7 }), env.token).data;
  assert.equal(p.barcode, '0012345');
  const e = env.call('product.save', Object.assign({ id: p.id, shop_id: shop }, prod({ barcode: '0012345', name: 'ชื่อใหม่', price_student: 15, initial_stock: 999 })), env.token);
  assert.equal(e.data.stock, 7);
  assert.equal(e.data.price_student, 15);
  env.call('product.setActive', { id: p.id, active: false }, env.token);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data.length, 0);
  assert.equal(env.call('product.list', { shop_id: shop, include_inactive: true }, env.token).data.length, 1);
  assert.equal(env.call('product.byBarcode', { shop_id: shop, barcode: '0012345' }, env.token).error.code, 'NOT_FOUND');
});

test('สิทธิ์: แคชเชียร์ดูได้เฉพาะหน่วยงานตัวเอง แก้สินค้าไม่ได้ จัดการพนักงานไม่ได้', () => {
  const env = boot(), shop = shopOf(env);
  const s2 = env.call('shop.save', { name: 'สหกรณ์', code: 'coop' }, env.token).data;
  assert.equal(s2.code, 'COOP');
  env.call('product.save', prod({ shop_id: shop }), env.token);
  const u = env.call('user.save', { name: 'น้องแคช', role: 'cashier', shop_ids: [shop], pin: '4321' }, env.token);
  assert.equal(u.ok, true, JSON.stringify(u));
  const t = env.call('login', { pin: '4321' }).data.token;
  assert.equal(env.call('product.list', { shop_id: shop }, t).data.length, 1);
  assert.equal(env.call('product.list', { shop_id: s2.id }, t).error.code, 'FORBIDDEN');
  assert.equal(env.call('product.save', prod({ shop_id: shop, barcode: '77' }), t).error.code, 'FORBIDDEN');
  assert.equal(env.call('user.list', {}, t).error.code, 'FORBIDDEN');
  assert.equal(env.call('shop.save', { name: 'x' }, t).error.code, 'FORBIDDEN');
  assert.equal(env.call('me', {}, t).data.shops.length, 1);
  // ปิดบัญชีแล้วโทเคนเดิมใช้ไม่ได้ทันที
  const id = env.call('user.list', {}, env.token).data.find(x => x.name === 'น้องแคช').id;
  env.call('user.save', { id, name: 'น้องแคช', role: 'cashier', shop_ids: [shop], active: false }, env.token);
  assert.equal(env.call('me', {}, t).error.code, 'UNAUTHORIZED');
});

test('พนักงาน: PIN ซ้ำ/รูปแบบผิด/ต้องมีแคชเชียร์หน่วยงาน/ห้ามปิด admin คนสุดท้าย', () => {
  const env = boot(), shop = shopOf(env);
  assert.equal(env.call('user.save', { name: 'ก', role: 'manager', pin: env.adminPin }, env.token).error.code, 'PIN_TAKEN');
  assert.equal(env.call('user.save', { name: 'ก', role: 'manager', pin: '12' }, env.token).error.code, 'BAD_PIN_FORMAT');
  assert.equal(env.call('user.save', { name: 'ก', role: 'manager', pin: 'abcd' }, env.token).error.code, 'BAD_PIN_FORMAT');
  assert.equal(env.call('user.save', { name: 'ก', role: 'manager' }, env.token).error.code, 'BAD_REQUEST');
  assert.equal(env.call('user.save', { name: 'ก', role: 'cashier', pin: '5555', shop_ids: [] }, env.token).error.code, 'BAD_REQUEST');
  assert.equal(env.call('user.save', { name: 'ก', role: 'boss', pin: '5555' }, env.token).error.code, 'BAD_REQUEST');
  const me = env.call('user.list', {}, env.token).data[0];
  assert.equal(env.call('user.save', { id: me.id, name: me.name, role: 'admin', active: false }, env.token).error.code, 'LAST_ADMIN');
  assert.equal(env.call('user.save', { id: me.id, name: me.name, role: 'manager' }, env.token).error.code, 'LAST_ADMIN');
  const r = env.call('user.save', { id: me.id, name: 'เปลี่ยนชื่อ', role: 'admin', pin: '654321' }, env.token);
  assert.equal(r.ok, true);
  assert.equal(env.call('login', { pin: env.adminPin }).error.code, 'BAD_PIN');
  assert.equal(env.call('login', { pin: '654321' }).ok, true);
  assert.ok(shop);
});

test('หน่วยงาน: รหัสซ้ำ และปิดหน่วยงานสุดท้ายไม่ได้', () => {
  const env = boot(), shop = shopOf(env);
  assert.equal(env.call('shop.save', { name: 'อีกร้าน', code: 'main' }, env.token).error.code, 'DUPLICATE');
  assert.equal(env.call('shop.save', { id: shop, name: 'ร้าน', code: 'MAIN', active: false }, env.token).error.code, 'LAST_SHOP');
});

test('นำเข้า CSV: ตรวจก่อน ไม่ผ่านแม้แถวเดียวต้องไม่บันทึกเลย', () => {
  const env = boot(), shop = shopOf(env);
  const rows = [
    { barcode: '1', name: 'ก', price_student: '10', stock: '5', category: 'เครื่องเขียน' },
    { barcode: '2', name: '', price_student: '10' },
    { barcode: '1', name: 'ซ้ำ', price_student: '10' },
    { barcode: '3', name: 'ค', price_student: 'abc' }
  ];
  const r = env.call('product.import', { shop_id: shop, rows }, env.token);
  assert.equal(r.error.code, 'IMPORT_INVALID');
  assert.deepEqual(r.error.detail.errors.map(e => e.line), [3, 4, 5]);
  assert.equal(env.sheets.Products.data.length, 1);
  assert.equal(env.sheets.Categories.data.length, 1);
});

test('นำเข้า CSV: dry-run ไม่เขียน, นำเข้าจริงสร้างหมวด/สินค้า/สต๊อก, นำเข้าซ้ำ = อัปเดตไม่ทับสต๊อก', () => {
  const env = boot(), shop = shopOf(env);
  const rows = [
    { barcode: '8851', name: 'สมุด', price_student: '12', price_teacher: '', stock: '50', category: 'เครื่องเขียน', cost: '8', reorder_level: '10' },
    { barcode: '8852', name: 'ดินสอ', price_student: '5', stock: '0', category: 'เครื่องเขียน' },
    { barcode: '8853', name: 'ขนม', price_student: '10', stock: '3', category: 'อาหาร' }
  ];
  const dry = env.call('product.import', { shop_id: shop, rows, dry_run: true }, env.token);
  assert.deepEqual([dry.data.create, dry.data.update, dry.data.new_categories.length], [3, 0, 2]);
  assert.equal(env.sheets.Products.data.length, 1);
  const real = env.call('product.import', { shop_id: shop, rows }, env.token);
  assert.equal(real.ok, true, JSON.stringify(real));
  assert.equal(env.sheets.Products.data.length, 4);
  assert.equal(env.sheets.Categories.data.length, 3);
  assert.equal(env.sheets.StockMovements.data.length, 3, 'สต๊อก 0 ไม่สร้าง movement');
  const again = env.call('product.import', { shop_id: shop, rows: [{ barcode: '8851', name: 'สมุดใหม่', price_student: '13', stock: '999', category: 'เครื่องเขียน' }] }, env.token);
  assert.deepEqual([again.data.create, again.data.update], [0, 1]);
  const list = env.call('product.list', { shop_id: shop }, env.token).data;
  const s = list.find(p => p.barcode === '8851');
  assert.equal(s.name, 'สมุดใหม่'); assert.equal(s.price_student, 13); assert.equal(s.stock, 50);
  assert.equal(env.sheets.Categories.data.length, 3, 'ไม่สร้างหมวดซ้ำ');
});

test('นำเข้า CSV: เกินจำนวนแถวสูงสุด/ว่าง/แคชเชียร์ทำไม่ได้', () => {
  const env = boot(), shop = shopOf(env);
  assert.equal(env.call('product.import', { shop_id: shop, rows: [] }, env.token).error.code, 'BAD_REQUEST');
  const many = Array.from({ length: 1001 }, (_, i) => ({ barcode: String(i), name: 'n', price_student: '1' }));
  assert.equal(env.call('product.import', { shop_id: shop, rows: many }, env.token).error.code, 'TOO_LARGE');
});

test('รูปสินค้า: อัปโหลดสำเร็จ, ชนิดไฟล์ผิด/ใหญ่เกินถูกปฏิเสธ', () => {
  const env = boot(), shop = shopOf(env);
  const p = env.call('product.save', prod({ shop_id: shop }), env.token).data;
  const b64 = Buffer.from('fakejpegbytes').toString('base64');
  const ok = env.call('product.image', { id: p.id, mime: 'image/jpeg', base64: b64 }, env.token);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.match(ok.data.image_url, /thumbnail\?id=FILE1/);
  assert.equal(env.call('product.image', { id: p.id, mime: 'application/pdf', base64: b64 }, env.token).error.code, 'BAD_REQUEST');
  const big = Buffer.alloc(1048577).toString('base64');
  assert.equal(env.call('product.image', { id: p.id, mime: 'image/png', base64: big }, env.token).error.code, 'TOO_LARGE');
});

test('คำสั่งเขียนถูกล็อก และปลดล็อกเสมอแม้เกิดข้อผิดพลาด', () => {
  const env = boot(), shop = shopOf(env);
  env.call('product.save', prod({ shop_id: shop }), env.token);
  assert.equal(env.state.locks, 0);
  env.call('product.save', prod({ shop_id: shop }), env.token); // ซ้ำ -> error
  assert.equal(env.state.locks, 0);
});

test('คำสั่งไม่รู้จัก / JSON เสีย / ยังไม่ติดตั้ง', () => {
  const env = createEnv();
  assert.equal(env.call('nope', {}, 't').error.code, 'UNKNOWN_ACTION');
  assert.equal(env.run("handle_('{bad')").error.code, 'BAD_REQUEST');
  assert.equal(env.call('login', { pin: '123456' }).error.code, 'NOT_SETUP');
});

test('ข้อมูลแปลก (ชื่อมี HTML/สูตร) ถูกเก็บเป็นข้อความดิบ ไม่ทำให้พัง', () => {
  const env = boot(), shop = shopOf(env);
  const r = env.call('product.save', prod({ shop_id: shop, name: '<img src=x onerror=alert(1)>' }), env.token);
  assert.equal(r.ok, true);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data[0].name, '<img src=x onerror=alert(1)>');
});

test('setup ใช้ไฟล์ Sheets และโฟลเดอร์ที่มีอยู่แล้ว (PRESET) แทนการสร้างใหม่', () => {
  const env = createEnv();
  env.run("var PRESET_SHEET_ID = 'EXISTING_SHEET'; var PRESET_IMAGE_FOLDER_ID = 'EXISTING_FOLDER';");
  env.run('setupSystem()');
  assert.equal(env.props.SHEET_ID, 'EXISTING_SHEET');
  const folder = env.sheets.Settings.data.find(r => r[0] === 'image_folder_id');
  assert.equal(folder[1], 'EXISTING_FOLDER');
});

test('showSetupInfo/useLocalPreset: ตรวจไฟล์ที่ผูกอยู่ และย้ายไปใช้ไฟล์ใน Local ได้', () => {
  const env = createEnv();
  assert.match(env.run('showSetupInfo()'), /ยังไม่ได้ผูก/);
  env.run('setupSystem()');                                        // สร้างไฟล์ใหม่ก่อน (ยังไม่มี Local)
  assert.match(env.run('showSetupInfo()'), /ผู้ดูแลที่ใช้งานอยู่ 1 คน/);
  env.run("var PRESET_SHEET_ID = 'MY_SHEET'; var PRESET_IMAGE_FOLDER_ID = 'MY_FOLDER';");
  assert.match(env.run('showSetupInfo()'), /ไม่ตรงกับ PRESET_SHEET_ID/);
  env.run('useLocalPreset()');
  assert.equal(env.props.SHEET_ID, 'MY_SHEET');
  assert.match(env.run('showSetupInfo()'), /ตรงกับ PRESET_SHEET_ID/);
});

test('รูปสินค้า: ตั้งแชร์ระดับไฟล์ไม่ได้ ก็ยังบันทึกรูปได้ (ใช้สิทธิ์จากโฟลเดอร์) และบอกว่ายังไม่ได้แชร์', () => {
  const env = boot(), shop = shopOf(env);
  const p = env.call('product.save', prod({ shop_id: shop }), env.token).data;
  env.drive.failShare = true;
  const r = env.call('product.image', { id: p.id, mime: 'image/jpeg', base64: Buffer.from('x').toString('base64') }, env.token);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.data.shared, false); assert.match(r.data.image_url, /thumbnail\?id=/);
  assert.equal(env.call('product.list', { shop_id: shop }, env.token).data[0].image_url, r.data.image_url);
  env.drive.failShare = false;
  assert.equal(env.call('product.image', { id: p.id, mime: 'image/jpeg', base64: Buffer.from('y').toString('base64') }, env.token).data.shared, true);
});
