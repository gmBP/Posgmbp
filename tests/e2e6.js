// ทดสอบบัญชีในเบราว์เซอร์: NODE_PATH=/opt/npm-tools/node_modules node tests/e2e6.js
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
const pen = env.call('product.save', { shop_id: shop, barcode: '1001', name: 'ปากกา', cost: 6, price_student: 10, initial_stock: 100 }, env.token).data;
const stu = env.call('customer.save', { code: 'S001', name: 'เด็กชายเอ', type: 'student', group_name: 'ป.6/1' }, env.token).data;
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
  // ผู้จัดการ/ผู้ดูแล
  const page = await open(env.adminPin);
  await page.locator('.navlist button[data-v="account"]').dispatchEvent('click');
  assert.equal(await page.locator('button[data-t]').count(), 4);
  await page.click('button[data-t="debt"]'); await page.waitForSelector('#dl table');
  assert.match(await page.textContent('#dl'), /เด็กชายเอ/); assert.match(await page.textContent('#dl'), /50/);
  await page.click('#dl button[data-id]'); await page.waitForSelector('#pa');
  await page.fill('#pa', '999'); await page.click('#ok');
  await page.waitForFunction(() => /เกินยอดค้าง/.test(document.getElementById('perr').textContent));
  await page.fill('#pa', '20'); await page.click('#ok');
  await page.waitForSelector('#prt'); assert.match(await page.textContent('.modal'), /ใบรับชำระหนี้/); assert.match(await page.textContent('.modal'), /30/);
  await page.click('#prt'); assert.equal(await page.evaluate(() => window.__printed), 1);
  await page.click('#done');
  await page.waitForFunction(() => /ค้างรวม/.test(document.getElementById('dl').textContent) && /฿30/.test(document.getElementById('dl').textContent));

  await page.click('button[data-t="entry"]'); await page.click('#ex'); await page.fill('#ea', '40'); await page.click('button[data-c="ซื้อสินค้า"]'); await page.click('#ok');
  await page.waitForSelector('#el table'); assert.match(await page.textContent('#el'), /ซื้อสินค้า/);

  await page.click('button[data-t="sum"]'); await page.waitForSelector('#sres .stat');
  const txt = await page.textContent('#sres');
  assert.match(txt, /2 บิล/); assert.match(txt, /150/);          // ยอดขาย 50 เชื่อ + 100 เงินสด
  assert.match(txt, /สุทธิ/); assert.match(txt, /80/);           // เงินสด 100 + รับหนี้ 20 - จ่าย 40 = 80
  await page.screenshot({ path: '/tmp/account.png' });

  await page.click('button[data-t="pay"]'); await page.waitForSelector('#pl table');
  await page.click('#pl button[data-i="0"]'); await page.click('#vd'); await page.fill('#vr', 'ทดสอบ'); await page.click('.modal:last-child #ok');
  await page.waitForFunction(() => /ไม่มีรายการ|ยกเลิก/.test(document.getElementById('pl').textContent));
  await page.click('button[data-t="debt"]'); await page.waitForSelector('#dl table');
  assert.match(await page.textContent('#dl'), /฿50/, 'ยกเลิกใบรับชำระแล้วยอดค้างกลับมา');

  // พนักงานขาย: เห็นแค่ลูกหนี้กับประวัติรับชำระ
  const cp = await open('4321');
  await cp.locator('.navlist button[data-v="account"]').dispatchEvent('click');
  assert.equal(await cp.locator('button[data-t]').count(), 2);
  await cp.waitForSelector('#dl table'); await cp.click('#dl button[data-id]'); await cp.fill('#pa', '10'); await cp.click('button[data-m="transfer"]'); await cp.click('#ok');
  await cp.waitForSelector('#prt'); await cp.click('#done');
  await cp.locator('.navlist button[data-v="sale"]').dispatchEvent('click'); await cp.waitForSelector('#sq');

  await browser.close(); srv.close();
  assert.deepEqual(errors, [], errors.join('\n'));
  console.log('e2e6 OK');
})().catch(e => { console.error(e); process.exit(1); });
