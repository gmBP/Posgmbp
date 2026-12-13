// ทดสอบสต๊อก+สแกนกล้องในเบราว์เซอร์: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e4.js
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
const mk = (b, n, st) => env.call('product.save', { shop_id: shop, barcode: b, name: n, price_student: 10, cost: 5, reorder_level: 3, initial_stock: st }, env.token).data;
const book = mk('1001', 'สมุด', 2), pen = mk('1002', 'ปากกา', 10);
const stock = id => env.call('product.list', { shop_id: shop }, env.token).data.find(x => x.id === id).stock;

(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, permissions: ['camera'] });
  // จำลอง BarcodeDetector: อ่านได้ '1002' ครั้งเดียว แล้วไม่พบอะไร
  await ctx.addInitScript(() => {
    let served = 0;
    window.BarcodeDetector = class { static getSupportedFormats() { return Promise.resolve(['ean_13', 'qr_code']); } detect() { if (window.__hold) return Promise.resolve([{ rawValue: window.__hold }]); return Promise.resolve(window.__codes && window.__codes.length ? [{ rawValue: window.__codes.shift() }] : []); } };
    window.__codes = [];
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text()) && errors.push(m.text()));
  await page.goto(base);
  for (const k of env.adminPin) await page.click(`.pad button[data-k="${k}"]`);
  await page.waitForSelector('#sq');

  // 1) สแกนด้วยกล้องในหน้าขาย: ใส่ตะกร้าต่อเนื่อง
  await page.click('#cam'); await page.waitForSelector('#scv');
  await page.waitForFunction(() => document.getElementById('scmsg').textContent.includes('เล็ง'));
  await page.evaluate(() => { window.__codes.push('1002'); });
  await page.waitForFunction(() => document.getElementById('scmsg').textContent.includes('ปากกา (ในตะกร้า 1 ชิ้น)'));
  assert.ok(await page.locator('#scok.show.good').count(), 'มีแถบแจ้งสแกนติดบนภาพกล้อง');
  // ถือรหัสค้างหน้ากล้อง = นับครั้งเดียว ต้องเลื่อนออกก่อนถึงนับชิ้นต่อไป
  await page.evaluate(() => { window.__hold = '1002'; }); await page.waitForTimeout(1500);
  assert.match(await page.textContent('#scmsg'), /ในตะกร้า 1 ชิ้น/);
  await page.evaluate(() => { window.__hold = ''; }); await page.waitForTimeout(1300);
  await page.evaluate(() => { window.__codes.push('1002'); });
  await page.waitForFunction(() => document.getElementById('scmsg').textContent.includes('ในตะกร้า 2 ชิ้น'));
  await page.fill('#scman', '9999'); await page.press('#scman', 'Enter');
  await page.waitForFunction(() => document.getElementById('scmsg').textContent.includes('ไม่พบ'));
  await page.click('#scx'); await page.waitForFunction(() => !document.getElementById('scv'));
  assert.match(await page.textContent('#cartpane'), /ปากกา/);

  // 2) รับเข้า: ของใกล้หมดขึ้นก่อน แล้วกดรับเข้า
  await page.locator('.navlist button[data-v="stock"]').dispatchEvent('click');
  await page.waitForSelector('#sbody table');
  assert.match(await page.textContent('#sbody'), /สมุด/); assert.doesNotMatch(await page.textContent('#sbody'), /ปากกา/);
  await page.click('#sbody button[data-id]');
  await page.waitForSelector('input[data-q]');
  await page.fill('input[data-q="0"]', '20'); await page.fill('input[data-c="0"]', '6');
  await page.fill('#pk', '1002'); await page.press('#pk', 'Enter');
  await page.waitForSelector('input[data-q="1"]');
  await page.click('#rsave');
  await page.waitForFunction(() => document.querySelector('#rl') && /ยังไม่มีรายการ/.test(document.querySelector('#rl').textContent));
  assert.equal(stock(book.id), 22); assert.equal(stock(pen.id), 11);

  // 3) นับสต๊อก: ตรวจผลต่างก่อนบันทึก
  await page.click('button[data-t="count"]');
  await page.fill('#pk', '1001'); await page.press('#pk', 'Enter');
  await page.waitForSelector('input[data-n]'); await page.fill('input[data-n="0"]', '20');
  await page.click('#cchk'); await page.waitForSelector('#cy');
  assert.match(await page.textContent('.modal'), /-2/); assert.equal(stock(book.id), 22, 'ยังไม่บันทึกจนกว่าจะยืนยัน');
  await page.click('#cy'); await page.waitForFunction(() => !document.getElementById('cy'));
  await page.waitForFunction(() => document.querySelector('#cl'));
  assert.equal(stock(book.id), 20);

  // 4) ปรับสต๊อก
  await page.click('button[data-t="adjust"]');
  await page.fill('#pk', '1002'); await page.press('#pk', 'Enter');
  await page.waitForSelector('#aq'); await page.fill('#aq', '-1'); await page.selectOption('#ar', 'damaged'); await page.click('#ay');
  await page.waitForFunction(() => !document.getElementById('aq'));
  assert.equal(stock(pen.id), 10);

  // 5) ประวัติ
  await page.click('button[data-t="history"]'); await page.waitForSelector('#mv table');
  const h = await page.textContent('#mv'); assert.match(h, /รับเข้า/); assert.match(h, /นับสต๊อก/); assert.match(h, /ปรับ/);
  await page.screenshot({ path: '/tmp/stock.png' });

  await browser.close(); srv.close();
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('e2e4 OK');
})().catch(e => { console.error(e); process.exit(1); });
