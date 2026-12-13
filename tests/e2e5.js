// ทดสอบบาร์โค้ดภายในร้าน+ป้ายในเบราว์เซอร์: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e5.js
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
    window.BarcodeDetector = class { static getSupportedFormats() { return Promise.resolve(['ean_13', 'qr_code']); } detect() { return Promise.resolve(window.__codes && window.__codes.length ? [{ rawValue: window.__codes.shift() }] : []); } };
    window.__codes = [];
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text()) && errors.push(m.text()));
  await page.goto(base);
  for (const k of env.adminPin) await page.click(`.pad button[data-k="${k}"]`);
  await page.waitForSelector('#sq');

  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  // 1) เพิ่มสินค้าโดยไม่มีบาร์โค้ด: กดสร้างให้ แล้วเว้นว่างอีกชิ้นให้ระบบออกตอนบันทึก
  await page.locator('.navlist button[data-v="products"]').dispatchEvent('click'); await page.waitForSelector('#add'); await page.click('#add');
  await page.waitForSelector('#f_gen'); await page.click('#f_gen');
  await page.waitForFunction(() => /^20\d{11}$/.test(document.getElementById('f_barcode').value));
  const code1 = await page.inputValue('#f_barcode');
  await page.fill('#f_name', 'ขนมไม่มีบาร์โค้ด'); await page.fill('#f_ps', '15'); await page.click('#save');
  await page.waitForFunction(() => !document.getElementById('save'));
  await page.click('#add'); await page.waitForSelector('#f_gen');
  await page.fill('#f_name', 'ลูกอม'); await page.fill('#f_ps', '1'); await page.click('#save');
  await page.waitForFunction(() => !document.getElementById('save'));
  const all = env.call('product.list', { shop_id: shop }, env.token).data;
  const a = all.find(x => x.name === 'ขนมไม่มีบาร์โค้ด'), b = all.find(x => x.name === 'ลูกอม');
  assert.equal(a.barcode, code1); assert.match(b.barcode, /^20\d{11}$/); assert.notEqual(a.barcode, b.barcode);

  // 2) หน้าป้าย: เลือกสินค้า ใส่จำนวน พิมพ์
  await page.locator('.navlist button[data-v="stock"]').dispatchEvent('click'); await page.click('button[data-t="labels"]');
  await page.fill('#pk', 'ขนม'); await page.waitForSelector('#pkres button[data-id]'); await page.click('#pkres button[data-id]');
  await page.waitForSelector('input[data-n]'); await page.fill('input[data-n="0"]', '5');
  await page.click('#lall'); await page.waitForFunction(() => document.querySelectorAll('input[data-n]').length === 4);
  await page.click('#lprint');
  await page.waitForFunction(() => window.__printed === 1);
  assert.equal(await page.locator('#print-area .lbl').count(), 5 + 3);
  assert.equal(await page.locator('#print-area .lbl svg').count(), 8);
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => document.body.classList.add('print-labels'));
  await page.pdf({ path: '/tmp/labels.pdf', format: 'A4', margin: { top: '4mm', bottom: '4mm', left: '4mm', right: '4mm' } });
  await page.emulateMedia({ media: 'screen' });

  await browser.close(); srv.close();
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('e2e5 OK');
})().catch(e => { console.error(e); process.exit(1); });

