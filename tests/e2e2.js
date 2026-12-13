// ทดสอบหน้าขายจริงในเบราว์เซอร์ (เฟส 2): NODE_PATH=/opt/npm-tools/node_modules node tests/e2e2.js
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const { chromium } = require('playwright');
const { boot } = require('./harness');
const env = boot();
const docs = path.join(__dirname, '..', 'docs');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((req, res) => {
  if (req.url === '/exec' && req.method === 'POST') {
    let b = ''; req.on('data', c => (b += c)); req.on('end', () => { const j = JSON.parse(b); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(env.call(j.action, j.data, j.token))); }); return;
  }
  if (req.url === '/config.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end("window.POS_CONFIG={API_URL:'/exec'}"); }
  const f = path.join(docs, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'text/plain' }); res.end(fs.readFileSync(f));
});
const shop = env.call('shop.list', {}, env.token).data[0].id;
const mk = (barcode, name, ps, pt, stock) => env.call('product.save', { shop_id: shop, barcode, name, price_student: ps, price_teacher: pt, initial_stock: stock }, env.token);
mk('1001', 'สมุด', 12, 10, 10); mk('1002', 'ปากกา', 5, 5, 1);
env.call('customer.save', { code: 'T001', name: 'ครูบี', type: 'teacher' }, env.token);
env.call('customer.save', { code: 'S001', name: 'เด็กชายเอ', type: 'student' }, env.token);

(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port;
  const browser = await chromium.launch();
  const login = async page => { for (const k of env.adminPin) await page.click(`.pad button[data-k="${k}"]`); await page.waitForSelector('#sq'); };
  const errors = [];
  const track = page => { page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text()) && errors.push(m.text())); };

  // ---- เดสก์ท็อป ----
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 760 } })).newPage(); track(page);
  await page.goto(base); await login(page);
  await page.fill('#sq', '1001'); await page.press('#sq', 'Enter');   // สแกนสินค้า
  await page.fill('#sq', '1001'); await page.press('#sq', 'Enter');
  assert.match(await page.textContent('#cartpane'), /฿24/);
  await page.fill('#sq', 'T001'); await page.press('#sq', 'Enter');   // สแกนบัตรครู -> ราคาครู
  await page.waitForFunction(() => /ครูบี/.test(document.getElementById('cartpane').textContent));
  assert.match(await page.textContent('#cartpane'), /฿20/);
  await page.screenshot({ path: '/tmp/s2-desktop.png' });
  await page.click('#pay');
  assert.equal(await page.isDisabled('#ok'), true);
  await page.click('#quick button:nth-child(2)');
  assert.match(await page.textContent('#chg'), /฿30/);       // 50 - 20
  await page.click('#ok');
  await page.waitForSelector('.rcpt');
  assert.match(await page.textContent('.modal'), /ขายสำเร็จ[\s\S]*เงินทอน[\s\S]*฿30/);
  await page.screenshot({ path: '/tmp/s2-receipt.png' });
  await page.click('#done');
  assert.match(await page.textContent('.pt >> nth=1'), /สมุด[\s\S]*เหลือ 8/);

  // ปากกาเหลือ 1: เพิ่มครั้งที่ 2 ต้องถูกกัน
  await page.fill('#sq', '1002'); await page.press('#sq', 'Enter'); await page.fill('#sq', '1002'); await page.press('#sq', 'Enter');
  assert.match(await page.textContent('#toast'), /เหลือ 1/);
  // พักบิล แล้วเรียกคืน
  await page.click('#hold');
  await page.waitForFunction(() => /ไม่มีสินค้า|ยังไม่มีสินค้า/.test(document.getElementById('cartpane').textContent));
  await page.click('#holds'); await page.click('button[data-a="open"]');
  await page.waitForFunction(() => /ปากกา/.test(document.getElementById('cartpane').textContent));
  // ขายเชื่อโดยไม่ระบุผู้ซื้อไม่ได้
  await page.click('#pay');
  assert.equal(await page.isDisabled('#meth button[data-m="credit"]'), true);
  await page.click('#cancel');
  await page.click('#pickCust'); await page.fill('#cq', 'เด็กชาย');
  await page.click('tr[data-id]');
  await page.click('#pay'); await page.click('#meth button[data-m="credit"]'); await page.click('#ok');
  await page.waitForSelector('.rcpt'); await page.click('#done');

  // ยอดขาย: เห็นบิล ยกเลิกบิลได้ สต๊อกคืน
  await page.locator('.navlist button[data-v="sales"]').dispatchEvent('click');
  await page.waitForSelector('tr.click');
  assert.equal(await page.locator('tr.click').count(), 2);
  await page.click('tr.click >> nth=0');
  await page.fill('#vr', 'ทดสอบ'); await page.click('#void');
  await page.waitForFunction(() => /ยกเลิก 1/.test(document.getElementById('main').textContent));
  // ปิดกะ
  await page.click('#shift'); await page.fill('#cc', '20'); await page.click('#ok');
  await page.waitForFunction(() => /ปิดกะแล้ว/.test(document.getElementById('toast').textContent));
  // ลูกค้า
  await page.locator('.navlist button[data-v="customers"]').dispatchEvent('click');
  await page.waitForSelector('#cbody table');
  assert.equal(await page.locator('#cbody tr').count(), 3);
  await page.screenshot({ path: '/tmp/s2-customers.png' });

  // ---- มือถือ ----
  const mob = await (await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true })).newPage(); track(mob);
  await mob.goto(base); await login(mob);
  await mob.click('.pt >> nth=0');
  assert.equal(await mob.isVisible('#cartbar'), true);
  await mob.screenshot({ path: '/tmp/s2-mobile.png' });
  await mob.click('#cartbar');
  await mob.waitForSelector('#cartpane.open');
  await mob.screenshot({ path: '/tmp/s2-mobile-cart.png' });

  // พิมพ์: พื้นที่พิมพ์มีใบเสร็จ
  await page.locator('.navlist button[data-v="sales"]').dispatchEvent('click'); await page.waitForSelector('tr.click');
  await page.evaluate(() => { window.print = () => { window.__printed = document.getElementById('print-area').innerHTML; }; });
  await page.click('tr.click >> nth=1'); await page.click('#prt');
  assert.match(await page.evaluate(() => window.__printed), /rcpt/);
  assert.deepEqual(errors, []);
  await browser.close(); srv.close(); console.log('E2E2 OK');
})().catch(e => { console.error(e); process.exit(1); });
