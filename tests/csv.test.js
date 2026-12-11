'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { parseCsv, toProducts, TEMPLATE } = require('../docs/csv.js');

test('parseCsv: คอมมา/เครื่องหมายคำพูด/ขึ้นบรรทัดในช่อง/CRLF/BOM', () => {
  const rows = parseCsv('﻿a,b,c\r\n1,"x, y",3\r\n"he said ""hi""","l1\nl2",z\r\n\r\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['1', 'x, y', '3'], ['he said "hi"', 'l1\nl2', 'z']]);
});

test('parseCsv: ไฟล์ไม่มีบรรทัดท้าย และช่องว่างท้ายแถว', () => {
  assert.deepEqual(parseCsv('a,b\n1,'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(parseCsv(''), []);
});

test('toProducts: แม่แบบภาษาไทยอ่านได้ครบ', () => {
  const r = toProducts(parseCsv(TEMPLATE));
  assert.equal(r.error, null);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0], { barcode: '8851234567890', name: 'สมุดปกอ่อน 80 แผ่น', category: 'เครื่องเขียน', unit: 'เล่ม', cost: '8', price_student: '12', price_teacher: '12', reorder_level: '10', stock: '50' });
});

test('toProducts: หัวคอลัมน์อังกฤษ, ลำดับสลับ, ตัวเลขมีคอมมาคั่นหลักพัน, บาร์โค้ดนำหน้า 0', () => {
  const r = toProducts(parseCsv('price_student,name,barcode\n"1,200",ตู้,00123\n'));
  assert.equal(r.error, null);
  assert.deepEqual(r.items[0], { price_student: '1200', name: 'ตู้', barcode: '00123' });
});

test('toProducts: ขาดคอลัมน์จำเป็นแจ้งชื่อที่ขาด', () => {
  const r = toProducts(parseCsv('ชื่อสินค้า,ราคา\nก,1'));
  assert.match(r.error, /บาร์โค้ด/);
  assert.equal(toProducts([]).error, 'ไฟล์ว่าง');
});

test('toCustomers: แม่แบบอ่านได้ และขาดคอลัมน์แจ้งชัด', () => {
  const { toCustomers, CUST_TEMPLATE } = require('../docs/csv.js');
  const r = toCustomers(parseCsv(CUST_TEMPLATE));
  assert.equal(r.error, null);
  assert.deepEqual(r.items[1], { code: 'T0001', name: 'ครูตัวอย่าง รักเรียน', type: 'ครู', group_name: 'กลุ่มสาระภาษาไทย' });
  assert.match(toCustomers(parseCsv('รหัส,ชื่อ\n1,ก')).error, /ประเภท/);
});
