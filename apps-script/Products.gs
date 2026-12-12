/** POS gmBP - Products.gs : สินค้า, หมวดหมู่, รูป, นำเข้า CSV */

function stockMap_(shopId) {
  var m = {};
  readAll_('StockMovements').forEach(function (r) {
    if (r.shop_id !== shopId) return;
    m[r.product_id] = (m[r.product_id] || 0) + r.qty;
  });
  return m;
}

function withStock_(p, stock) {
  var q = stock[p.id] || 0;
  p.stock = q;
  p.low = !p.no_stock && q <= p.reorder_level;
  delete p._row;
  return p;
}

function productList_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var stock = stockMap_(d.shop_id);
  var q = String(d.q || '').trim().toLowerCase();
  return readAll_('Products').filter(function (p) {
    if (p.shop_id !== d.shop_id) return false;
    if (!d.include_inactive && !p.active) return false;
    if (d.category_id && p.category_id !== d.category_id) return false;
    if (q && p.name.toLowerCase().indexOf(q) < 0 && p.barcode.toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).map(function (p) { return withStock_(p, stock); })
    .sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
}

/** ค้นด้วยบาร์โค้ดตรงตัว (ใช้ตอนสแกน) */
function productByBarcode_(user, d) {
  requireShop_(user, d && d.shop_id);
  var code = String(d.barcode || '').trim();
  if (!code) throw ApiError_('BAD_REQUEST', 'ไม่มีบาร์โค้ด');
  var found = readAll_('Products').filter(function (p) {
    return p.shop_id === d.shop_id && p.active && p.barcode === code;
  })[0];
  if (!found) throw ApiError_('NOT_FOUND', 'ไม่พบสินค้าบาร์โค้ด ' + code);
  return withStock_(found, stockMap_(d.shop_id));
}

/** เลขตรวจ EAN-13 จากเลข 12 หลักแรก */
function ean13Check_(body12) {
  var sum = 0;
  for (var i = 0; i < 12; i++) sum += Number(body12.charAt(i)) * (i % 2 === 0 ? 1 : 3);
  return String((10 - (sum % 10)) % 10);
}

/**
 * บาร์โค้ดภายในร้าน: EAN-13 ขึ้นต้น 20 (ช่วงที่มาตรฐานกันไว้ให้ใช้ภายใน) + เลขรัน 10 หลัก + เลขตรวจ
 * เลขรันถัดไปดูจากทุกหน่วยงาน เพื่อไม่ให้ซ้ำกันเมื่อย้ายสินค้าหรือรวมข้อมูล
 */
function nextInternalBarcode_(products, skip) {
  var max = 0, re = /^20(\d{10})\d$/;
  products.forEach(function (p) {
    var m = re.exec(p.barcode);
    if (m && ean13Check_(p.barcode.slice(0, 12)) === p.barcode.charAt(12)) max = Math.max(max, Number(m[1]));
  });
  var n = Math.max(max, skip || 0) + 1, body = '20' + ('0000000000' + n).slice(-10);
  return body + ean13Check_(body);
}

/** ขอบาร์โค้ดภายในร้านอันถัดไป (ยังไม่จองจนกว่าจะบันทึกสินค้า ถ้าซ้ำตอนบันทึกระบบจะแจ้ง) */
function productNewBarcode_(user, d) {
  requireShop_(user, d && d.shop_id);
  return { barcode: nextInternalBarcode_(readAll_('Products')) };
}

function cleanMoney_(v, label) {
  var n = Number(v === '' || v === undefined || v === null ? 0 : v);
  if (isNaN(n) || n < 0) throw ApiError_('BAD_REQUEST', label + 'ต้องเป็นตัวเลขไม่ติดลบ');
  return Math.round(n * 100) / 100;
}

function cleanInt_(v, label) {
  var n = Number(v === '' || v === undefined || v === null ? 0 : v);
  if (isNaN(n) || n < 0 || Math.floor(n) !== n) throw ApiError_('BAD_REQUEST', label + 'ต้องเป็นจำนวนเต็มไม่ติดลบ');
  return n;
}

function normalizeProduct_(d) {
  var name = String(d.name || '').trim();
  if (!name) throw ApiError_('BAD_REQUEST', 'กรุณากรอกชื่อสินค้า');
  var barcode = String(d.barcode || '').trim();
  if (!barcode) throw ApiError_('BAD_REQUEST', 'กรุณากรอกบาร์โค้ด');
  var student = cleanMoney_(d.price_student, 'ราคานักเรียน');
  var teacher = d.price_teacher === '' || d.price_teacher === undefined || d.price_teacher === null
    ? student : cleanMoney_(d.price_teacher, 'ราคาครู');
  return {
    name: name, barcode: barcode, category_id: String(d.category_id || ''),
    unit: String(d.unit || 'ชิ้น').trim() || 'ชิ้น',
    cost: cleanMoney_(d.cost, 'ต้นทุน'), price_student: student, price_teacher: teacher,
    reorder_level: cleanInt_(d.reorder_level, 'จุดสั่งซื้อ')
  };
}

function checkCategory_(id) {
  if (id && !findById_('Categories', id)) throw ApiError_('BAD_REQUEST', 'หมวดหมู่ไม่ถูกต้อง');
}

function productSave_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  if (!String(d.barcode || '').trim()) {                       // ไม่กรอกบาร์โค้ด = ให้ระบบออกรหัสภายในร้านให้
    if (d.id) throw ApiError_('BAD_REQUEST', 'กรุณากรอกบาร์โค้ด');
    d.barcode = nextInternalBarcode_(readAll_('Products'));
  }
  var n = normalizeProduct_(d);
  checkCategory_(n.category_id);
  var all = readAll_('Products');
  var existing = d.id ? all.filter(function (p) { return p.id === d.id; })[0] : null;
  if (d.id && (!existing || existing.shop_id !== d.shop_id)) throw ApiError_('NOT_FOUND', 'ไม่พบสินค้า');
  var dup = all.filter(function (p) {
    return p.shop_id === d.shop_id && p.barcode === n.barcode && (!existing || p.id !== existing.id);
  })[0];
  if (dup) throw ApiError_('DUPLICATE_BARCODE', 'บาร์โค้ดนี้ใช้กับ "' + dup.name + '" แล้ว');

  var rec = existing || {
    id: newId_('prd'), shop_id: d.shop_id, image_url: '', active: true, no_stock: false,
    created_at: nowIso_(), created_by: user.id
  };
  for (var k in n) rec[k] = n[k];
  rec.updated_at = nowIso_();
  if (d.active !== undefined && existing) rec.active = !!d.active;
  if (d.no_stock !== undefined) rec.no_stock = !!d.no_stock;   // สินค้า/บริการที่ไม่นับสต๊อก เช่น บัตรนักเรียน

  if (existing) updateRow_('Products', rec); else appendRow_('Products', rec);

  if (!existing) {
    var init = cleanInt_(d.initial_stock, 'จำนวนตั้งต้น');
    if (init > 0 && !rec.no_stock) addMovement_(user, d.shop_id, rec.id, 'initial', init, '', 'สต๊อกตั้งต้น');
  }
  audit_(user, existing ? 'product.update' : 'product.create', rec.id, { name: rec.name, barcode: rec.barcode });
  return withStock_(rec, stockMap_(d.shop_id));
}

function addMovement_(user, shopId, productId, type, qty, ref, note) {
  appendRow_('StockMovements', {
    id: newId_('mov'), shop_id: shopId, product_id: productId, type: type, qty: qty,
    ref: ref || '', note: note || '', created_at: nowIso_(), created_by: user.id
  });
}

function productSetActive_(user, d) {
  var p = findById_('Products', d && d.id);
  if (!p) throw ApiError_('NOT_FOUND', 'ไม่พบสินค้า');
  requireShop_(user, p.shop_id);
  p.active = !!d.active;
  p.updated_at = nowIso_();
  updateRow_('Products', p);
  audit_(user, p.active ? 'product.enable' : 'product.disable', p.id);
  return { id: p.id, active: p.active };
}

// ---- รูปสินค้า ----
function productImage_(user, d) {
  d = d || {};
  var p = findById_('Products', d.id);
  if (!p) throw ApiError_('NOT_FOUND', 'ไม่พบสินค้า');
  requireShop_(user, p.shop_id);
  var mime = String(d.mime || '');
  if (['image/jpeg', 'image/png', 'image/webp'].indexOf(mime) < 0) throw ApiError_('BAD_REQUEST', 'รองรับเฉพาะ JPG, PNG, WebP');
  var step = 'อ่านข้อมูลรูป', file = null, shared = false;
  try {
    var bytes = Utilities.base64Decode(String(d.base64 || ''));
    if (!bytes.length) throw ApiError_('BAD_REQUEST', 'ไม่มีข้อมูลรูป');
    if (bytes.length > LIMITS.MAX_IMAGE_BYTES) throw ApiError_('TOO_LARGE', 'รูปใหญ่เกิน 1 MB');
    step = 'เปิดโฟลเดอร์รูปใน Drive';
    var folderId = getSettings_().image_folder_id;
    if (!folderId) throw ApiError_('BAD_REQUEST', 'ยังไม่ได้ตั้งโฟลเดอร์เก็บรูป (รัน setupSystem)');
    var folder = DriveApp.getFolderById(folderId);
    var ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    step = 'บันทึกไฟล์รูปลงโฟลเดอร์';
    file = folder.createFile(Utilities.newBlob(bytes, mime, p.id + '_' + Date.now() + '.' + ext));
    // ตั้งแชร์ระดับไฟล์ ถ้านโยบายโดเมนไม่ให้ตั้ง ก็ใช้ต่อได้ถ้าโฟลเดอร์รูปถูกแชร์เป็น "ทุกคนที่มีลิงก์" ไว้แล้ว (ไฟล์สืบทอดสิทธิ์จากโฟลเดอร์)
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); shared = true; }
    catch (shareErr) { console.warn('ตั้งแชร์ระดับไฟล์ไม่ได้ ใช้สิทธิ์จากโฟลเดอร์แทน: ' + shareErr.message); }
    step = 'บันทึกลิงก์รูปลงชีต';
    p.image_url = 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w400';
    p.updated_at = nowIso_();
    updateRow_('Products', p);
  } catch (err) {
    if (err && err.isApiError) throw err;
    if (file) { try { file.setTrashed(true); } catch (e2) { /* ลบไฟล์ที่ค้างไม่ได้ก็ข้าม */ } }   // ไม่ทิ้งไฟล์ค้างใน Drive
    console.error('product.image ล้มเหลวที่ขั้น ' + step + ': ' + (err && err.stack || err));
    throw ApiError_('IMAGE_FAILED', 'อัปโหลดรูปไม่สำเร็จ (ขั้น: ' + step + ') ' + String(err && err.message || err).slice(0, 200));
  }
  audit_(user, 'product.image', p.id);
  return { id: p.id, image_url: p.image_url, shared: shared };
}

// ---- หมวดหมู่ ----
function categoryList_(user, d) {
  return readAll_('Categories').filter(function (c) { return (d && d.include_inactive) || c.active; })
    .map(function (c) { delete c._row; return c; })
    .sort(function (a, b) { return a.sort - b.sort || (a.name < b.name ? -1 : 1); });
}

function categorySave_(user, d) {
  d = d || {};
  var name = String(d.name || '').trim();
  if (!name) throw ApiError_('BAD_REQUEST', 'กรุณากรอกชื่อหมวดหมู่');
  var all = readAll_('Categories');
  var existing = d.id ? all.filter(function (c) { return c.id === d.id; })[0] : null;
  if (d.id && !existing) throw ApiError_('NOT_FOUND', 'ไม่พบหมวดหมู่');
  if (all.some(function (c) { return c.name === name && (!existing || c.id !== existing.id); })) {
    throw ApiError_('DUPLICATE', 'มีหมวดหมู่ชื่อนี้แล้ว');
  }
  var rec = existing || { id: newId_('cat'), created_at: nowIso_(), created_by: user.id, sort: all.length + 1 };
  rec.name = name;
  if (d.sort !== undefined) rec.sort = cleanInt_(d.sort, 'ลำดับ');
  rec.active = d.active !== false;
  if (existing) updateRow_('Categories', rec); else appendRow_('Categories', rec);
  audit_(user, existing ? 'category.update' : 'category.create', rec.id, { name: name });
  delete rec._row;
  return rec;
}

// ---- นำเข้า CSV (หน้าเว็บแปลงเป็นแถวแล้วส่งมา) ----
/**
 * rows: [{barcode,name,category,unit,cost,price_student,price_teacher,reorder_level,stock}]
 * - ตรวจทุกแถวก่อน ถ้ามีแถวผิดจะไม่บันทึกเลย (dry_run = true คือตรวจอย่างเดียว)
 * - บาร์โค้ดที่มีอยู่แล้ว = อัปเดตข้อมูลสินค้า (ไม่แตะสต๊อก), ไม่มี = สร้างใหม่พร้อมสต๊อกตั้งต้น
 * - ชื่อหมวดหมู่ที่ยังไม่มีจะสร้างให้อัตโนมัติ
 */
function productImport_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var rows = d.rows;
  if (!Array.isArray(rows) || !rows.length) throw ApiError_('BAD_REQUEST', 'ไม่มีข้อมูลให้นำเข้า');
  if (rows.length > LIMITS.MAX_IMPORT_ROWS) throw ApiError_('TOO_LARGE', 'นำเข้าได้ครั้งละไม่เกิน ' + LIMITS.MAX_IMPORT_ROWS + ' แถว');

  var errors = [], seen = {}, clean = [];
  rows.forEach(function (r, i) {
    var line = i + 2; // แถวที่ 1 คือหัวตาราง
    try {
      var n = normalizeProduct_(r);
      n.stock = cleanInt_(r.stock, 'สต๊อก');
      n.category_name = String(r.category || '').trim();
      if (seen[n.barcode]) throw ApiError_('DUPLICATE', 'บาร์โค้ดซ้ำกับแถว ' + seen[n.barcode]);
      seen[n.barcode] = line;
      n.line = line;
      clean.push(n);
    } catch (e) {
      if (!e.isApiError) throw e;
      errors.push({ line: line, message: e.message });
    }
  });
  if (errors.length) throw withDetail_(ApiError_('IMPORT_INVALID', 'พบข้อมูลผิด ' + errors.length + ' แถว ไม่มีการบันทึก'), { errors: errors });

  var products = readAll_('Products').filter(function (p) { return p.shop_id === d.shop_id; });
  var byCode = {}; products.forEach(function (p) { byCode[p.barcode] = p; });
  var cats = readAll_('Categories');
  var willCreate = 0, willUpdate = 0, newCats = [];
  clean.forEach(function (n) {
    if (byCode[n.barcode]) willUpdate++; else willCreate++;
    if (n.category_name && !cats.some(function (c) { return c.name === n.category_name; }) && newCats.indexOf(n.category_name) < 0) newCats.push(n.category_name);
  });
  if (d.dry_run) return { dry_run: true, create: willCreate, update: willUpdate, new_categories: newCats };

  var catId = {}; cats.forEach(function (c) { catId[c.name] = c.id; });
  var order = cats.length;
  newCats.forEach(function (name) {
    var c = { id: newId_('cat'), name: name, sort: ++order, active: true, created_at: nowIso_(), created_by: user.id };
    appendRow_('Categories', c); catId[name] = c.id;
  });

  var toAdd = [], moves = [], now = nowIso_();
  clean.forEach(function (n) {
    var cid = n.category_name ? catId[n.category_name] : '';
    var ex = byCode[n.barcode];
    if (ex) {
      ex.name = n.name; ex.unit = n.unit; ex.cost = n.cost; ex.price_student = n.price_student;
      ex.price_teacher = n.price_teacher; ex.reorder_level = n.reorder_level;
      if (cid) ex.category_id = cid;
      ex.updated_at = now;
      updateRow_('Products', ex);
    } else {
      var rec = {
        id: newId_('prd'), shop_id: d.shop_id, barcode: n.barcode, name: n.name, category_id: cid || '',
        unit: n.unit, cost: n.cost, price_student: n.price_student, price_teacher: n.price_teacher,
        reorder_level: n.reorder_level, image_url: '', active: true, created_at: now, created_by: user.id, updated_at: now
      };
      toAdd.push(rec);
      if (n.stock > 0) moves.push({
        id: newId_('mov'), shop_id: d.shop_id, product_id: rec.id, type: 'initial', qty: n.stock,
        ref: 'import', note: 'นำเข้า CSV', created_at: now, created_by: user.id
      });
    }
  });
  appendRows_('Products', toAdd);
  appendRows_('StockMovements', moves);
  audit_(user, 'product.import', d.shop_id, { create: willCreate, update: willUpdate });
  return { dry_run: false, create: willCreate, update: willUpdate, new_categories: newCats };
}

function withDetail_(err, detail) { err.detail = detail; return err; }
