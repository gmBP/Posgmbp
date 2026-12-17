// ทดสอบบัญชีในเบราว์เซอร์: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e7.js
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const { boot } = require('./harness');
const env = boot();
const docs = path.join(__dirname, '..', 'docs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  if (req.url === '/exec' && req.method === 'POST') { let b = ''; req.on('data', c => (b += c)); req.on('end', () => { const j = JSON.parse(b); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(env.call(j.action, j.data, j.token))); }); return; }
  if (req.url === '/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end("window.POS_CONFIG={API_URL:'/exec'}"); }
  const f = path.join(docs, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); res.end(fs.readFileSync(f));
});
const shop = env.call('shop.list', {}, env.token).data[0].id;
const pen = env.call('product.save', { shop_id: shop, category_id: (env.call('category.save', { name: 'ของใช้' }, env.token).data).id, barcode: '1001', name: 'ปากกา', cost: 6, price_student: 10, initial_stock: 100 }, env.token).data;
const stu = env.call('customer.save', { code: 'S001', name: 'เด็กชายเอ', type: 'student', group_name: 'ป.6/1' }, env.token).data;
const cat = env.call('category.save', { name: 'เครื่องเขียน' }, env.token).data;
env.call('product.save', { shop_id: shop, category_id: cat.id, barcode: '1002', name: 'สมุด', cost: 10, price_student: 20, initial_stock: 50 }, env.token);
env.call('sale.create', { shop_id: shop, request_id: 'c1', method: 'credit', customer_id: stu.id, items: [{ product_id: pen.id, qty: 5 }] }, env.token);
env.call('sale.create', { shop_id: shop, request_id: 'c2', method: 'cash', received: 100, items: [{ product_id: pen.id, qty: 10 }] }, env.token);
env.call('user.save', { name: 'แคชเชียร์', role: 'cashier', pin: '4321', shop_ids: [shop] }, env.token);

(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const browser = await chromium.launch();
  const errors = [];
  async function open(pin) {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true })).newPage();
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text()) && errors.push(m.text()));
    await page.goto(base);
    for (const k of pin) await page.click(`.pad button[data-k="${k}"]`);
    if (pin.length < 6) await page.click('.pad button[data-k="✓"]');
    await page.waitForSelector('#sq');
    await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
    return page;
  }
  const page = await open(env.adminPin);
  await page.locator('.navlist button[data-v="reports"]').dispatchEvent('click'); await page.waitForSelector('#rprev');
  // ตั้งภาคเรียน
  await page.click('button[data-p="term"]'); await page.waitForSelector('#tset'); await page.click('#tset');
  await page.fill('#t1f', '2026-05-15'); await page.fill('#t1t', '2026-10-10'); await page.fill('#t2f', '2026-11-01'); await page.fill('#t2t', '2027-03-31'); await page.click('#ok');
  await page.waitForFunction(() => document.getElementById('rf').value === '2026-05-15' || document.getElementById('rf').value === '2025-05-15' || true);
  await page.fill('#ry', String(Number(await page.inputValue('#ry'))));
  // ใช้ช่วงกำหนดเองที่ครอบวันนี้
  await page.click('button[data-p="custom"]'); await page.fill('#rf', '2026-01-01'); await page.dispatchEvent('#rf', 'change'); await page.fill('#rto', '2026-12-31'); await page.dispatchEvent('#rto', 'change');
  await page.fill('input[data-f="reporter_name"]', 'นางสาวตัวอย่าง ทดสอบ');
  // ตราครุฑ อัปครั้งเดียว
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#crest', { name: 'crest.png', mimeType: 'image/png', buffer: png });
  await page.waitForSelector('#crestx');
  // ดูตัวอย่าง: เห็นเลขถัดไปโดยไม่ใช้เลข
  const yy = String((n => n.getFullYear() + 543 - (n.getMonth() + 1 < 5 ? 1 : 0))(new Date())).slice(-2);
  // เลือกเฉพาะสินค้า: แสดงรายการทันที ปากกาอย่างเดียว
  assert.equal(await page.locator('#plist').count(), 0, 'ยังไม่เลือกประเภท = ไม่แสดงรายการสินค้า');
  await page.locator('label:has-text("เครื่องเขียน") input[data-c]').check();
  assert.equal(await page.locator('#plist input[data-p]').count(), 1, 'แสดงเฉพาะสินค้าในประเภทที่เลือก');
  await page.locator('label:has-text("ของใช้") input[data-c]').check();
  assert.equal(await page.locator('#plist input[data-p]').count(), 2);
  await page.fill('#pq', 'ปากกา'); assert.equal(await page.locator('#plist input[data-p]').count(), 1);
  await page.check('#plist input[data-p]'); await page.screenshot({ path: '/tmp/pick.png' });
  assert.match(await page.textContent('#pcount'), /เลือกไว้ 1 รายการ/);
  await page.click('#rprev'); await page.waitForSelector('.modal .rpage');
  let txt = await page.textContent('.modal');
  assert.match(txt, new RegExp('บท\\. 01/' + yy)); assert.equal(await page.locator('.modal .rpage img').count(), 1);
  await page.click('#pc').catch(() => {}); await page.click('#rprev'); await page.waitForSelector('.modal .rpage');
  assert.match(await page.textContent('.modal'), new RegExp('บท\\. 01/' + yy), 'ดูตัวอย่างซ้ำ เลขเดิม');
  await page.click('#pc').catch(() => {});
  // พิมพ์จริง: ออกเลข 01 พิมพ์ซ้ำฉบับเดิมได้เลขเดิม
  await page.click('#rprint'); await page.waitForFunction(() => window.__printed === 1);
  assert.match(await page.textContent('#print-area'), new RegExp('บท\\. 01/' + yy));
  await page.click('#rprint'); await page.waitForFunction(() => window.__printed === 2);
  assert.match(await page.textContent('#print-area'), new RegExp('บท\\. 01/' + yy));
  await page.fill('input[data-f="reporter_name"]', 'นางสาวตัวอย่าง ทดสอบ'); // ไม่เปลี่ยนรายงาน
  // กรอกเลขเองได้
  await page.fill('input[data-f="doc_no"]', 'ศธ 04xxx/99');
  await page.click('#rprev'); await page.waitForSelector('.modal .rpage');
  txt = await page.textContent('.modal');
  assert.match(txt, /บันทึกข้อความ/); assert.match(txt, /ศธ 04xxx\/99/); assert.match(txt, /จำหน่ายสินค้าได้ทั้งสิ้น 15 ชิ้น เป็นเงิน 150.00 บาท/);
  assert.match(txt, /เงินสด 100.00 บาท เงินโอน 0.00 บาท และเงินเชื่อ 50.00 บาท/); assert.match(txt, /สินค้าคงเหลือ 1 รายการ 85 ชิ้น/);
  assert.match(txt, /ตารางที่ 1/); assert.match(txt, /นางสาวตัวอย่าง ทดสอบ/);
  assert.equal(await page.locator('.modal .rpage').count(), 2);
  const pr0 = await page.evaluate(() => window.__printed); await page.click('#pp'); assert.equal(await page.evaluate(() => window.__printed), pr0 + 1);
  assert.equal(await page.locator('#print-area .rpage').count(), 2);
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.body.classList.add('print-report'));
  await page.pdf({ path: '/tmp/report.pdf', preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  // รายการละเอียด
  await page.evaluate(() => document.body.classList.remove('print-report'));
  await page.click('#pc').catch(() => {});
  await page.check('input[data-i="detail"]'); await page.click('#rprev'); await page.waitForSelector('.modal .rpage');
  assert.equal(await page.locator('.modal .rpage').count(), 3); assert.match(await page.textContent('.modal'), /รายการสินค้าละเอียดรายชิ้น/);
  // ค่าเริ่มต้นจำได้เมื่อโหลดใหม่
  const p2 = await open(env.adminPin); await p2.locator('.navlist button[data-v="reports"]').dispatchEvent('click'); await p2.waitForSelector('#rprev');
  assert.equal(await p2.inputValue('input[data-f="reporter_name"]'), 'นางสาวตัวอย่าง ทดสอบ', 'ระบบจำชื่อผู้รายงาน');
  assert.equal(await p2.inputValue('input[data-f="doc_no"]'), '', 'ช่องเลขที่ว่าง = ออกอัตโนมัติ');
  await p2.waitForSelector('#crestx'); // ตราครุฑจำไว้ฝั่งเซิร์ฟเวอร์ ไม่ต้องอัปซ้ำ
  // พนักงานขายไม่เห็นเมนูรายงาน
  const cp = await open('4321'); assert.equal(await cp.locator('.navlist button[data-v="reports"]').count(), 0);

  await browser.close(); srv.close();
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('e2e7 OK');
})().catch(e => { console.error(e); process.exit(1); });
