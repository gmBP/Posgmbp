// ทดสอบหน้าเว็บจริงด้วยเบราว์เซอร์: เซิร์ฟเวอร์จำลองใช้โค้ด Apps Script จริงผ่าน harness
// รัน: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e.js
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const { boot } = require('./harness');

const env = boot();
const docs = path.join(__dirname, '..', 'docs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  if (req.url === '/exec' && req.method === 'POST') {
    let b = ''; req.on('data', c => (b += c)); req.on('end', () => {
      const j = JSON.parse(b); const out = env.call(j.action, j.data, j.token);
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    }); return;
  }
  const f = path.join(docs, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (req.url === '/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end("window.POS_CONFIG={API_URL:'/exec'}"); }
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); res.end(fs.readFileSync(f));
});

(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text()) && errors.push(m.text()));
  await page.goto(base);

  // PIN ผิด
  for (const k of '000000') await page.click(`.pad button[data-k="${k}"]`);
  await page.waitForFunction(() => /ไม่ถูกต้อง/.test(document.getElementById('lerr').textContent));
  // PIN ถูก
  for (const k of env.adminPin) await page.click(`.pad button[data-k="${k}"]`);
  await page.waitForSelector('#main');
  await page.locator('.navlist button[data-v="products"]').dispatchEvent('click');
  assert.match(await page.textContent('.hdr'), /ผู้ดูแลระบบ/);
  await page.screenshot({ path: '/tmp/e2e-empty.png' });

  // เพิ่มสินค้า
  await page.click('#add');
  await page.fill('#f_barcode', '8851111');
  await page.fill('#f_name', 'สมุดทดสอบ');
  await page.fill('#f_ps', '12'); await page.fill('#f_init', '30');
  await page.click('#save');
  await page.waitForSelector('.pt');
  assert.match(await page.textContent('.pt'), /สมุดทดสอบ[\s\S]*฿12[\s\S]*คงเหลือ 30/);

  // บาร์โค้ดซ้ำต้องมีข้อความผิดพลาดและฟอร์มยังเปิดอยู่
  await page.click('#add'); await page.fill('#f_barcode', '8851111'); await page.fill('#f_name', 'ซ้ำ'); await page.fill('#f_ps', '1');
  await page.click('#save');
  await page.waitForFunction(() => /ใช้กับ/.test(document.getElementById('ferr').textContent));
  await page.click('#cancel');

  // สแกน (พิมพ์แล้ว Enter) บาร์โค้ดที่ไม่มี -> เปิดฟอร์มเพิ่มพร้อมบาร์โค้ด
  await page.fill('#q', '9990001234'); await page.press('#q', 'Enter');
  assert.equal(await page.inputValue('#f_barcode'), '9990001234');
  await page.click('#cancel'); await page.fill('#q', '');

  // นำเข้า CSV
  await page.click('#imp');
  const csv = fs.readFileSync(path.join(__dirname, '..', 'docs', 'csv.js'), 'utf8') && require('../docs/csv.js').TEMPLATE;
  await page.setInputFiles('#csv', { name: 't.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForFunction(() => !document.getElementById('go').disabled);
  assert.match(await page.textContent('#pre'), /เพิ่มใหม่\s*2/);
  await page.click('#go');
  await page.waitForFunction(() => document.querySelectorAll('.pt').length === 3);
  await page.screenshot({ path: '/tmp/e2e-products.png' });

  // CSV ผิด -> แจ้งแถวที่ผิด
  await page.click('#imp');
  await page.setInputFiles('#csv', { name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('บาร์โค้ด,ชื่อสินค้า,ราคานักเรียน\n1,,5\n') });
  await page.waitForFunction(() => /แถว 2/.test(document.getElementById('pre').textContent));
  await page.click('#cancel');

  // พนักงาน: เพิ่มแคชเชียร์
  await page.locator('.navlist button[data-v="users"]').dispatchEvent('click');
  await page.click('#add');
  await page.fill('#u_name', 'น้องแคช'); await page.fill('#u_pin', '2468');
  await page.check('#u_shops input'); await page.click('#save');
  await page.waitForFunction(() => /น้องแคช/.test(document.getElementById('main').textContent));

  // ตั้งค่า
  await page.locator('.navlist button[data-v="settings"]').dispatchEvent('click');
  await page.waitForSelector('#shops table');
  await page.screenshot({ path: '/tmp/e2e-settings.png' });

  // ออก แล้วเข้าด้วยแคชเชียร์: ต้องไม่เห็นปุ่มเพิ่ม/แท็บพนักงาน
  await page.click('#logout');
  for (const k of '2468') await page.click(`.pad button[data-k="${k}"]`);
  await page.click('.pad button[data-k="✓"]');
  await page.waitForSelector('.pt');
  assert.equal(await page.locator('#add').count(), 0);
  assert.equal(await page.locator('.navlist button[data-v="users"]').count(), 0);
  // XSS: ชื่อสินค้าอันตรายต้องไม่ถูกรันเป็น HTML
  assert.deepEqual(errors, []);
  await browser.close(); srv.close();
  console.log('E2E OK');
})().catch(async e => { console.error(e); process.exit(1); });
