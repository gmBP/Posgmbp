/**
 * POS gmBP - Config.gs
 * โครงสร้างตาราง (แท็บใน Google Sheets) และค่าคงที่ของระบบ
 * 1 ไฟล์ Sheets = 1 โรงเรียน, หน่วยงาน/ร้านค้าแยกด้วย shop_id
 */
var APP_VERSION = '0.1.0-phase1';

var SCHEMA = {
  Settings: ['key', 'value', 'updated_at'],
  Shops: ['id', 'name', 'code', 'receipt_header', 'receipt_footer', 'active', 'created_at', 'created_by'],
  Users: ['id', 'name', 'role', 'pin_hash', 'salt', 'shop_ids', 'active', 'created_at', 'created_by'],
  Categories: ['id', 'name', 'sort', 'active', 'created_at', 'created_by'],
  Products: ['id', 'shop_id', 'barcode', 'name', 'category_id', 'unit', 'cost', 'price_student', 'price_teacher',
    'reorder_level', 'image_url', 'active', 'created_at', 'created_by', 'updated_at'],
  StockMovements: ['id', 'shop_id', 'product_id', 'type', 'qty', 'ref', 'note', 'created_at', 'created_by'],
  AuditLog: ['id', 'at', 'user_id', 'action', 'target', 'detail']
};

// ชนิดของคอลัมน์ (ทุกเซลล์เก็บเป็นข้อความ แล้วแปลงตอนอ่าน)
var NUM_FIELDS = ['sort', 'cost', 'price_student', 'price_teacher', 'reorder_level', 'qty'];
var BOOL_FIELDS = ['active'];
var LIST_FIELDS = ['shop_ids'];

var ROLES = ['admin', 'manager', 'cashier'];

var LIMITS = {
  SESSION_SECONDS: 21600,      // CacheService เก็บได้สูงสุด 6 ชั่วโมง
  LOGIN_MAX_FAILS: 10,         // ผิดเกินนี้ใน 5 นาที จะล็อกการเข้าสู่ระบบชั่วคราว
  LOGIN_LOCK_SECONDS: 300,
  PIN_MIN: 4,
  PIN_MAX: 6,
  PIN_HASH_ROUNDS: 100,
  MAX_IMAGE_BYTES: 1048576,    // 1 MB (หน้าเว็บย่อรูปก่อนส่ง)
  MAX_IMPORT_ROWS: 1000
};
