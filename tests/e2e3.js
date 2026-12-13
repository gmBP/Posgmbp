// ทดสอบพรีออเดอร์ในเบราว์เซอร์: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e3.js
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
env.call('product.save', { shop_id: shop, barcode: 'CARD', name: 'บัตรนักเรียน', price_student: 50, no_stock: true }, env.token);
for (const [c, n, g] of [['S001', 'เด็กชายเอ', 'ป.6/1'], ['S002', 'เด็กหญิงบี', 'ป.6/2']]) env.call('customer.save', { code: c, name: n, type: 'student', group_name: g }, env.token);

(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const browser = await chromium.launch();
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true })).newPage();
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text()) && errors.push(m.text()));
  await page.goto(base);
  for (const k of env.adminPin) await page.click(`.pad button[data-k="${k}"]`);
  await page.waitForSelector('#sq');
  // สินค้าไม่นับสต๊อกในหน้าขายต้องไม่ขึ้นหมด
  assert.doesNotMatch(await page.textContent('#plist'), /หมด/);

  await page.locator('.navlist button[data-v="preorders"]').dispatchEvent('click');
  await page.waitForSelector('#add');
  for (const [code, name] of [['S001', 'เด็กชายเอ'], ['S002', 'เด็กหญิงบี']]) {
    if (code === 'S001') {
      await page.click('#add');
      await page.click('#res button >> nth=0');         // บัตรนักเรียน (ไม่นับสต๊อกขึ้นก่อน)
    }
    await page.click('#pick'); await page.fill('#cq', code); await page.press('#cq', 'Enter');
    await page.waitForFunction(n => document.getElementById('cn').textContent.includes(n), name);
    if (code === 'S001') { await page.click('#rs button:has-text("บัตรหาย")'); await page.fill('#tel', '081-234-5678'); }
    else { await page.fill('#tel', '123'); await page.click('#save'); await page.waitForFunction(() => /เบอร์โทรไม่ถูกต้อง/.test(document.getElementById('perr').textContent)); await page.fill('#tel', ''); }
    await page.click(code === 'S001' ? '#saveNext' : '#save');
    if (code === 'S001') { await page.waitForSelector('#saveNext'); assert.match(await page.textContent('#ln'), /บัตรนักเรียน/); } // รายการคงอยู่สำหรับคนถัดไป
  }
  await page.waitForFunction(() => document.querySelectorAll('tr.click').length === 2);
  assert.match(await page.textContent('#pbody'), /โทร 0812345678/);
  assert.match(await page.textContent('#pbody'), /เหตุผล: บัตรหาย/);
  await page.screenshot({ path: '/tmp/s3-list.png' });

  // ทำให้พร้อมรับ -> ตามรับ -> รับของ
  await page.click('tr.click >> nth=0');
  await page.click('.modal #acts button:has-text("พร้อมรับ")');
  await page.waitForFunction(() => /พร้อมรับ \(1\)/.test(document.getElementById('flt').textContent));
  await page.click('#flt button[data-s="ready"]');
  await page.waitForFunction(() => /รอมา 0 วัน/.test(document.getElementById('pbody').textContent));
  await page.click('tr.click'); await page.fill('#nt', 'ฝากครูประจำชั้น'); await page.click('.modal #acts button:has-text("บันทึกการติดตาม")');
  await page.waitForFunction(() => /ตามแล้ว 1 ครั้ง/.test(document.getElementById('pbody').textContent));
  await page.screenshot({ path: '/tmp/s3-ready.png' });
  await page.evaluate(() => { window.print = () => { window.__p = document.getElementById('print-area').innerHTML; }; });
  await page.click('#prt'); await page.waitForFunction(() => window.__p && /เด็กชายเอ/.test(window.__p));
  await page.click('tr.click'); await page.fill('#ephone', '0899999999'); await page.click('#esave');
  await page.waitForFunction(() => /0899999999/.test(document.getElementById('pbody').textContent));
  await page.click('tr.click'); await page.click('.modal #acts button:has-text("รับสินค้า")');
  await page.click('#quick button >> nth=1');
  await page.click('#ok'); await page.waitForSelector('.rcpt');
  assert.match(await page.textContent('.modal'), /บัตรนักเรียน/);
  await page.click('#done');
  await page.click('#flt button[data-s="done"]');
  await page.waitForFunction(() => /รับแล้ว/.test(document.getElementById('pbody').textContent));
  // ล้างข้อมูลปลายปี: ต้องตรวจสอบและพิมพ์ยืนยันก่อน
  await page.locator('.navlist button[data-v="customers"]').dispatchEvent('click'); await page.waitForSelector('#purge'); await page.click('#purge');
  await page.waitForSelector('input[data-k]'); for (const b of await page.locator('input[data-k]').all()) await b.check();
  assert.equal(await page.isDisabled('#go'), true);
  await page.click('#chk'); await page.waitForFunction(() => /จะล้าง/.test(document.getElementById('pre').textContent));
  assert.equal(await page.isDisabled('#go'), true);
  await page.fill('#cf', 'ล้างข้อมูล'); assert.equal(await page.isDisabled('#go'), false);
  assert.match(await page.textContent('#pre'), /ข้าม \(มีพรีออเดอร์ที่ยังไม่จบ\) 1 คน/);   // เด็กหญิงบียังรอดำเนินการ
  await page.click('#go');
  await page.waitForFunction(() => /ล้างข้อมูลแล้ว 1 คน/.test(document.getElementById('toast').textContent));
  assert.deepEqual(errors, []);
  await browser.close(); srv.close(); console.log('E2E3 OK');
})().catch(e => { console.error(e); process.exit(1); });
