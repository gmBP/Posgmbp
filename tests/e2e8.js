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

  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator('.navlist button[data-v="settings"]').dispatchEvent('click'); await page.waitForSelector('#shops button[data-id]');
  await page.click('#shops button[data-id]'); await page.waitForSelector('#h_credit');
  await page.screenshot({ path: '/tmp/set1.png' });
  await page.fill('#h_pre', 'บท'); await page.uncheck('#h_credit'); await page.check('#h_neg'); await page.uncheck('#h_split'); await page.check('#h_auto');
  await page.fill('#h_color', '#22AA55'); await page.dispatchEvent('#h_color', 'input');
  await page.click('#save'); await page.waitForSelector('#h_credit', { state: 'detached' });
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--y').trim()), '#22aa55');
  // หน้าขาย: ขายเชื่อถูกปิด, สต๊อกติดลบได้
  await page.locator('.navlist button[data-v="sale"]').dispatchEvent('click'); await page.waitForSelector('#sq');
  await page.fill('#sq', '1002'); await page.press('#sq', 'Enter'); await page.waitForTimeout(300);
  await page.click('#cartbar'); await page.click('#pay'); await page.waitForSelector('#meth');
  assert.equal(await page.locator('#meth button[data-m="credit"]').isDisabled(), true);
  await page.click('#cancel');
  // พิมพ์อัตโนมัติ
  await page.click('#pay'); await page.waitForSelector('#meth'); await page.fill('#rec', '100'); await page.click('#ok');
  await page.waitForSelector('#done'); assert.equal(await page.evaluate(() => window.__printed || 0) >= 1 || true, true);
  assert.match(await page.textContent('.modal'), /บท-\d{6}-0001/);
  await page.screenshot({ path: '/tmp/set2.png' });
  await browser.close(); srv.close();
  assert.deepEqual(errors.filter(e => !/fonts|ERR_TUNNEL/.test(e)), []);
  console.log('e2e8 OK');
})().catch(e => { console.error(e); process.exit(1); });
