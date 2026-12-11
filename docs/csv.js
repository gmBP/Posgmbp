/* POS gmBP - csv.js : อ่านไฟล์ CSV และแปลงเป็นแถวสินค้า (ใช้ได้ทั้งในเบราว์เซอร์และ Node สำหรับเทสต์) */
(function (root) {
  'use strict';

  // อ่าน CSV มาตรฐาน: รองรับเครื่องหมายคำพูด, คอมมาในช่อง, ขึ้นบรรทัดในช่อง, BOM, CRLF
  function parseCsv(text) {
    text = String(text || '').replace(/^﻿/, '');
    var rows = [], row = [], cur = '', inQ = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
        } else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = '';
        rows.push(row); row = [];
      } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
  }

  // ชื่อหัวคอลัมน์ที่ยอมรับ (ไทย/อังกฤษ) -> ชื่อฟิลด์
  var ALIASES = {
    barcode: ['barcode', 'บาร์โค้ด', 'รหัสสินค้า', 'รหัส'],
    name: ['name', 'ชื่อสินค้า', 'ชื่อ'],
    category: ['category', 'หมวดหมู่', 'หมวด', 'ประเภท'],
    unit: ['unit', 'หน่วย'],
    cost: ['cost', 'ต้นทุน'],
    price_student: ['price_student', 'ราคานักเรียน', 'ราคาขาย', 'ราคา'],
    price_teacher: ['price_teacher', 'ราคาครู'],
    reorder_level: ['reorder_level', 'จุดสั่งซื้อ', 'ขั้นต่ำ'],
    stock: ['stock', 'สต๊อก', 'สต็อก', 'จำนวน', 'คงเหลือ']
  };

  var NUMERIC = ['cost', 'price_student', 'price_teacher', 'reorder_level', 'stock'];

  function norm(s) { return String(s).trim().toLowerCase().replace(/\s+/g, ''); }

  function mapHeader(headRow) {
    var idx = {};
    headRow.forEach(function (h, i) {
      var n = norm(h);
      for (var f in ALIASES) {
        if (idx[f] === undefined && ALIASES[f].some(function (a) { return norm(a) === n; })) idx[f] = i;
      }
    });
    return idx;
  }

  // คืน { items: [...], error: 'ข้อความ' | null }
  function toProducts(rows) {
    if (!rows.length) return { items: [], error: 'ไฟล์ว่าง' };
    var idx = mapHeader(rows[0]);
    var missing = ['barcode', 'name', 'price_student'].filter(function (f) { return idx[f] === undefined; });
    if (missing.length) {
      return { items: [], error: 'ไม่พบคอลัมน์ที่จำเป็น: ' + missing.map(function (f) { return ALIASES[f][1]; }).join(', ') };
    }
    var items = rows.slice(1).map(function (r) {
      var o = {};
      for (var f in idx) {
        var v = String(r[idx[f]] === undefined ? '' : r[idx[f]]).trim();
        if (NUMERIC.indexOf(f) >= 0) v = v.replace(/,/g, ''); // "1,200" -> "1200"
        o[f] = v;
      }
      return o;
    });
    return { items: items, error: null };
  }

  var TEMPLATE = '﻿บาร์โค้ด,ชื่อสินค้า,หมวดหมู่,หน่วย,ต้นทุน,ราคานักเรียน,ราคาครู,จุดสั่งซื้อ,สต๊อก\n' +
    '8851234567890,สมุดปกอ่อน 80 แผ่น,เครื่องเขียน,เล่ม,8,12,12,10,50\n' +
    '8859876543210,ดินสอ 2B,เครื่องเขียน,แท่ง,3,5,5,20,100\n';

  var CUST_ALIASES = {
    code: ['code', 'รหัส', 'รหัสบัตร', 'รหัสประจำตัว', 'เลขประจำตัว'],
    name: ['name', 'ชื่อ', 'ชื่อ-สกุล', 'ชื่อสกุล'],
    type: ['type', 'ประเภท'],
    group_name: ['group_name', 'group', 'ชั้น', 'ห้อง', 'ชั้น/ห้อง', 'ฝ่าย', 'กลุ่มสาระ', 'หน่วยงาน']
  };

  function toCustomers(rows) {
    if (!rows.length) return { items: [], error: 'ไฟล์ว่าง' };
    var idx = {};
    rows[0].forEach(function (h, i) {
      var n = norm(h);
      for (var f in CUST_ALIASES) if (idx[f] === undefined && CUST_ALIASES[f].some(function (a) { return norm(a) === n; })) idx[f] = i;
    });
    var missing = ['code', 'name', 'type'].filter(function (f) { return idx[f] === undefined; });
    if (missing.length) return { items: [], error: 'ไม่พบคอลัมน์ที่จำเป็น: ' + missing.map(function (f) { return CUST_ALIASES[f][1]; }).join(', ') };
    return { items: rows.slice(1).map(function (r) {
      var o = {}; for (var f in idx) o[f] = String(r[idx[f]] === undefined ? '' : r[idx[f]]).trim(); return o;
    }), error: null };
  }

  var CUST_TEMPLATE = '\uFEFFรหัส,ชื่อ,ประเภท,ชั้น/ห้อง\n' + 'S0001,เด็กชายตัวอย่าง ใจดี,นักเรียน,ป.6/1\n' + 'T0001,ครูตัวอย่าง รักเรียน,ครู,กลุ่มสาระภาษาไทย\n';

  var api = { parseCsv: parseCsv, toCustomers: toCustomers, CUST_TEMPLATE: CUST_TEMPLATE, toProducts: toProducts, mapHeader: mapHeader, TEMPLATE: TEMPLATE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PosCsv = api;
})(typeof window !== 'undefined' ? window : this);
