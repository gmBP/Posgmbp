/* POS gmBP - scanner.js : สแกนบาร์โค้ด/QR ด้วยกล้องมือถือ
   ใช้ BarcodeDetector ของเบราว์เซอร์ถ้ามี (Chrome/Android) ไม่มีก็โหลด ZXing มาใช้แทน (iPhone/Safari) */
(function () {
  'use strict';
  var ZX_URL = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
  var ZX_SRI = 'sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB';
  var FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];

  function loadZxing() {
    if (window.ZXing) return Promise.resolve();
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = ZX_URL; s.integrity = ZX_SRI; s.crossOrigin = 'anonymous';
      s.onload = ok; s.onerror = function () { no(new Error('โหลดตัวอ่านบาร์โค้ดไม่ได้ (ต้องใช้อินเทอร์เน็ต)')); };
      document.head.appendChild(s);
    });
  }

  /** สร้างตัวตรวจ: คืนฟังก์ชัน detect(video) -> Promise<string|null> */
  function makeDetector() {
    if (window.BarcodeDetector) {
      return Promise.resolve(window.BarcodeDetector.getSupportedFormats ? window.BarcodeDetector.getSupportedFormats() : FORMATS).then(function (sup) {
        var fm = FORMATS.filter(function (f) { return sup.indexOf(f) >= 0; });
        var det = new window.BarcodeDetector({ formats: fm.length ? fm : undefined });
        return function (video) { return det.detect(video).then(function (r) { return r.length ? r[0].rawValue : null; }); };
      });
    }
    return loadZxing().then(function () {
      var Z = window.ZXing, hints = new Map();
      hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.CODE_39, Z.BarcodeFormat.ITF, Z.BarcodeFormat.QR_CODE]);
      var reader = new Z.MultiFormatReader(); reader.setHints(hints);
      var cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
      return function (video) {
        var w = video.videoWidth, h = video.videoHeight; if (!w) return Promise.resolve(null);
        cv.width = w; cv.height = h; cx.drawImage(video, 0, 0, w, h);
        try {
          var d = cx.getImageData(0, 0, w, h).data, gray = new Uint8ClampedArray(w * h);
          for (var i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;   // ความสว่างของแต่ละจุด
          var src = new Z.RGBLuminanceSource(gray, w, h);
          return Promise.resolve(reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(src))).getText());
        } catch (e) { return Promise.resolve(null); }   // ไม่พบรหัสในเฟรมนี้
      };
    });
  }

  function beep() {
    try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) { /* ข้าม */ }
    try {
      var C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      var a = new C(), o = a.createOscillator(); o.frequency.value = 1000; o.connect(a.destination); o.start(); setTimeout(function () { o.stop(); a.close(); }, 90);
    } catch (e) { /* ข้าม */ }
  }

  /**
   * เปิดกล้องสแกน
   * opts: { title, continuous: ค้างกล้องไว้สแกนต่อเนื่อง, onCode(code) -> ข้อความตอบกลับสั้นๆ (แสดงใต้กล้อง) }
   * คืน { close }
   */
  function open(opts) {
    opts = opts || {};
    var U = window.PosUI, stream = null, stopped = false, last = '', lastAt = 0, timer = null;
    var m = U.modal('<h2>' + U.esc(opts.title || 'สแกนด้วยกล้อง') + '</h2>' +
      '<div class="scanbox"><video id="scv" playsinline muted autoplay></video><div class="scanline"></div></div>' +
      '<div id="scmsg" class="muted" style="margin-top:8px;min-height:22px">กำลังเปิดกล้อง...</div>' +
      '<div class="fld" style="margin-top:8px"><label>หรือพิมพ์รหัสเอง</label><input id="scman" inputmode="numeric" autocomplete="off" placeholder="พิมพ์แล้วกด Enter"></div>' +
      '<div class="acts"><button class="btn line" id="scx">ปิดกล้อง</button></div>');
    var msg = U.$('#scmsg'), video = U.$('#scv');
    function close() {
      stopped = true; clearTimeout(timer);
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      m.remove();
    }
    function handle(code) {
      var now = Date.now();
      if (code === last && now - lastAt < 2500) return;        // กันอ่านซ้ำรหัสเดิมรัวๆ
      last = code; lastAt = now; beep();
      var r = opts.onCode ? opts.onCode(code) : '';
      Promise.resolve(r).then(function (t) { if (t) msg.textContent = t; });
      if (!opts.continuous) close();
    }
    U.$('#scx').onclick = close;
    U.$('#scman').onkeydown = function (e) { if (e.key === 'Enter' && e.target.value.trim()) { var v = e.target.value.trim(); e.target.value = ''; handle(v); } };
    new MutationObserver(function (_, ob) { if (!document.body.contains(m)) { ob.disconnect(); if (!stopped) close(); } }).observe(document.body, { childList: true });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.textContent = 'เบราว์เซอร์นี้เปิดกล้องไม่ได้ (ต้องเปิดผ่าน https) พิมพ์รหัสเองแทนได้';
      return { close: close };
    }
    Promise.all([
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false }),
      makeDetector()
    ]).then(function (r) {
      if (stopped) { r[0].getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = r[0]; video.srcObject = stream; msg.textContent = 'เล็งบาร์โค้ดหรือ QR ให้อยู่ในกรอบ';
      var detect = r[1];
      (function loop() {
        if (stopped) return;
        detect(video).then(function (code) { if (code && !stopped) handle(code); }, function () { /* เฟรมนี้อ่านไม่ได้ */ })
          .then(function () { if (!stopped) timer = setTimeout(loop, 150); });
      })();
    }, function (e) {
      msg.textContent = e && e.name === 'NotAllowedError' ? 'ไม่ได้อนุญาตให้ใช้กล้อง เปิดสิทธิ์กล้องให้เว็บนี้ในการตั้งค่าเบราว์เซอร์ แล้วลองใหม่ หรือพิมพ์รหัสเองแทน' : (e && e.message) || 'เปิดกล้องไม่ได้ พิมพ์รหัสเองแทนได้';
    });
    return { close: close };
  }

  window.PosScan = { open: open };
})();
