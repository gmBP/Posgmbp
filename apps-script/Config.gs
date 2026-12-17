/**
 * POS gmBP - Config.gs
 * โครงสร้างตาราง (แท็บใน Google Sheets) และค่าคงที่ของระบบ
 * 1 ไฟล์ Sheets = 1 โรงเรียน, หน่วยงาน/ร้านค้าแยกด้วย shop_id
 */
var APP_VERSION = '0.7.2-reportpick';

var SCHEMA = {
  Settings: ['key', 'value', 'updated_at'],
  Shops: ['id', 'name', 'code', 'receipt_header', 'receipt_footer', 'options', 'active', 'created_at', 'created_by'],
  Users: ['id', 'name', 'role', 'pin_hash', 'salt', 'shop_ids', 'active', 'created_at', 'created_by'],
  Categories: ['id', 'name', 'sort', 'active', 'created_at', 'created_by'],
  Products: ['id', 'shop_id', 'barcode', 'name', 'category_id', 'unit', 'cost', 'price_student', 'price_teacher',
    'reorder_level', 'image_url', 'active', 'created_at', 'created_by', 'updated_at', 'no_stock'],
  StockMovements: ['id', 'shop_id', 'product_id', 'type', 'qty', 'ref', 'note', 'created_at', 'created_by'],
  AuditLog: ['id', 'at', 'user_id', 'action', 'target', 'detail'],
  // เฟส 2
  Customers: ['id', 'code', 'name', 'type', 'group_name', 'active', 'created_at', 'created_by', 'purged_at'],
  Sales: ['id', 'shop_id', 'bill_no', 'request_id', 'customer_id', 'customer_name', 'customer_type', 'method',
    'subtotal', 'total', 'received', 'change', 'status', 'note', 'created_at', 'created_by',
    'void_at', 'void_by', 'void_reason'],
  SaleItems: ['id', 'sale_id', 'shop_id', 'product_id', 'barcode', 'name', 'qty', 'unit_price', 'cost', 'line_total'],
  CustomerLedger: ['id', 'shop_id', 'customer_id', 'type', 'ref', 'amount', 'note', 'created_at', 'created_by'],
  Holds: ['id', 'shop_id', 'label', 'customer_id', 'items', 'created_at', 'created_by'],
  Shifts: ['id', 'shop_id', 'user_id', 'from_at', 'closed_at', 'bill_count', 'follow_count', 'cash_sales', 'transfer_sales',
    'credit_sales', 'expected_cash', 'counted_cash', 'diff', 'note', 'cash_payments', 'cash_other'],
  // เฟส 4 บัญชี: รับชำระหนี้ และรายรับ-รายจ่ายอื่น (เก็บเฉพาะรหัสผู้ซื้อ ไม่เก็บชื่อ)
  Payments: ['id', 'shop_id', 'customer_id', 'receipt_no', 'amount', 'method', 'note', 'request_id', 'created_at', 'created_by', 'void_at', 'void_by', 'void_reason'],
  Entries: ['id', 'shop_id', 'entry_no', 'kind', 'category', 'amount', 'method', 'entry_date', 'note', 'request_id', 'created_at', 'created_by', 'void_at', 'void_by', 'void_reason'],
  // พรีออเดอร์ (เช่น บัตรนักเรียน): แจ้งความประสงค์ -> เจ้าหน้าที่ดำเนินการ -> ตามมารับ -> ชำระเงินตอนรับ
  Preorders: ['id', 'shop_id', 'order_no', 'request_id', 'customer_id', 'customer_name', 'customer_type', 'group_name',
    'status', 'note', 'follow_count', 'last_follow_at', 'created_at', 'created_by', 'updated_at', 'ready_at', 'done_at',
    'sale_id', 'cancel_reason', 'reason', 'contact_phone'],
  PreorderItems: ['id', 'preorder_id', 'shop_id', 'product_id', 'name', 'qty'],
  PreorderLog: ['id', 'preorder_id', 'at', 'user_id', 'type', 'note']
};

// ชนิดของคอลัมน์ (ทุกเซลล์เก็บเป็นข้อความ แล้วแปลงตอนอ่าน)
var NUM_FIELDS = ['sort', 'cost', 'price_student', 'price_teacher', 'reorder_level', 'qty',
  'subtotal', 'total', 'received', 'change', 'unit_price', 'line_total', 'amount',
  'bill_count', 'follow_count', 'cash_sales', 'transfer_sales', 'credit_sales', 'expected_cash', 'counted_cash', 'diff', 'cash_payments', 'cash_other'];
var BOOL_FIELDS = ['active', 'no_stock'];
var LIST_FIELDS = ['shop_ids'];

var ROLES = ['admin', 'manager', 'cashier'];
var CUSTOMER_TYPES = ['student', 'teacher'];
var PREORDER_STATUS = ['ordered', 'processing', 'ready', 'done', 'cancelled'];
var PAY_METHODS = ['cash', 'transfer', 'credit'];

var LIMITS = {
  SESSION_SECONDS: 21600,      // CacheService เก็บได้สูงสุด 6 ชั่วโมง
  LOGIN_MAX_FAILS: 10,         // ผิดเกินนี้ใน 5 นาที จะล็อกการเข้าสู่ระบบชั่วคราว
  LOGIN_LOCK_SECONDS: 300,
  PIN_MIN: 4,
  PIN_MAX: 6,
  PIN_HASH_ROUNDS: 100,
  MAX_IMAGE_BYTES: 1048576,    // 1 MB (หน้าเว็บย่อรูปก่อนส่ง)
  MAX_IMPORT_ROWS: 1000,
  MAX_SALE_LINES: 100
};
