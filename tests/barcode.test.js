// ตรวจภาพบาร์โค้ดโดยถอดรหัสกลับด้วย ZXing ในเบราว์เซอร์จริง: NODE_PATH=/opt/npm-tools/node_modules node tests/barcode.test.js
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const zx = '/tmp/zx/package/umd/index.min.js';
const bc = fs.readFileSync(path.join(__dirname, '..', 'docs', 'barcode.js'), 'utf8');
(async () => {
  assert.ok(fs.existsSync(zx), 'ต้อง npm pack @zxing/library@0.21.3 ไปแตกที่ /tmp/zx ก่อน');
  const b = await chromium.launch(), p = await b.newPage();
  await p.setContent('<body></body>'); await p.addScriptTag({ content: fs.readFileSync(zx, 'utf8') }); await p.addScriptTag({ content: bc });
  const ascii = []; for (let c = 32; c <= 126; c++) ascii.push('A' + String.fromCharCode(c) + 'B1');
  const cases = ascii.concat(['2000000000015', '4006381333931', '5901234123457', 'CARD', 'A1', 'สมุด'.length ? 'Pen-01 xyz' : '', '12345', '~!@#$%^&*()_+{}|:"<>?', 'abcdefghijklmnopqrstuvwxyz', ' ,./;\'[]\\=-`0123456789']);
  const out = await p.evaluate(async (cases) => {
    const res = [];
    for (const code of cases) {
      const s = PosBarcode.svg(code, { module: 3, height: 80, text: false });
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
      await img.decode();
      const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
      const d = cx.getImageData(0, 0, cv.width, cv.height), Z = ZXing;
      const gray = new Uint8ClampedArray(cv.width * cv.height); for (let i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (d.data[j] * 77 + d.data[j + 1] * 150 + d.data[j + 2] * 29) >> 8;
      try { const r = new Z.MultiFormatReader().decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(gray, cv.width, cv.height)))); res.push([code, r.getText(), PosBarcode.encode(code).type]); }
      catch (e) { res.push([code, 'ERR ' + e.message, PosBarcode.encode(code).type]); }
    }
    return res;
  }, cases);
  await b.close();
  for (const [c, got, t] of out) { if (got !== c) console.log(t.padEnd(8), JSON.stringify(c), 'FAIL -> ' + got); }
  assert.ok(out.every(([c, g]) => c === g), 'มีบาร์โค้ดที่ถอดรหัสกลับไม่ตรง');
  
  console.log('barcode OK');
})().catch(e => { console.error(e.message); process.exit(1); });
