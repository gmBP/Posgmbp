/* POS gmBP - app.js : หน้าเว็บเฟส 1 (ล็อกอิน PIN, สินค้า, นำเข้า CSV, พนักงาน, ตั้งค่า) */
(function () {
  'use strict';
  var $app = document.getElementById('app');
  var S = { user: null, shops: [], shopId: '', settings: {}, view: 'sale', cats: [], products: [], q: '', cat: '', showOff: false, users: [], allShops: [] };

  // ---------- ตัวช่วย ----------
  /** ไอคอนเส้นบางแบบมินิมอล (SVG ในตัว สีตามตัวอักษร) */
  var ICONS = {
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    cart: '<path d="M3 4h2.5l2.2 10.5h10.3L20 7H6.5"/><circle cx="9" cy="19" r="1.4"/><circle cx="17" cy="19" r="1.4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M21 5H9l-6 7 6 7h12z"/><path d="M13 9.5l5 5M18 9.5l-5 5"/>',
    down: '<path d="M6 9.5l6 6 6-6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>'
  };
  function ico(n) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[n] || '') + '</svg>'; }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function baht(n) { return Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
  var toastTimer;
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = ''; }, 3200); }
  function isManager() { return S.user && (S.user.role === 'admin' || S.user.role === 'manager'); }
  function isAdmin() { return S.user && S.user.role === 'admin'; }
  function roleName(r) { return { admin: 'ผู้ดูแลระบบ', manager: 'ผู้จัดการ', cashier: 'แคชเชียร์' }[r] || r; }
  function api(action, data) { return PosApi.call(action, data); }
  function fail(e) { toast(e && e.message ? e.message : 'เกิดข้อผิดพลาด'); }

  window.onSessionExpired = function () { S.user = null; render(); toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'); };

  // ---------- เข้าสู่ระบบ ----------
  var pin = '', busy = false;
  function renderLogin() {
    $app.innerHTML = '<div class="login"><h1>POS gmBP</h1><div class="muted">ร้านค้าโรงเรียน</div>' +
      '<div class="dots" id="dots"></div><div class="pad">' +
      [1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, '✓'].map(function (k) { return '<button data-k="' + k + '" aria-label="' + (k === '⌫' ? 'ลบ' : k === '✓' ? 'ตกลง' : k) + '">' + (k === '⌫' ? ico('back') : k === '✓' ? ico('check') : k) + '</button>'; }).join('') +
      '</div><div class="err" id="lerr"></div></div>';
    drawDots();
    $app.querySelectorAll('.pad button').forEach(function (b) { b.onclick = function () { key(b.dataset.k); }; });
  }
  function drawDots() { var d = $('#dots'); if (!d) return; var h = ''; for (var i = 0; i < Math.max(4, pin.length); i++) h += '<i class="' + (i < pin.length ? 'f' : '') + '"></i>'; d.innerHTML = h; }
  function key(k) {
    if (busy) return;
    if (k === '⌫') pin = pin.slice(0, -1);
    else if (k === '✓') return doLogin();
    else if (pin.length < 6) pin += k;
    drawDots();
    if (pin.length === 6) doLogin();
  }
  document.addEventListener('keydown', function (e) {
    if (S.user || !$('#dots')) return;
    if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('⌫'); else if (e.key === 'Enter') key('✓');
  });
  function doLogin() {
    if (pin.length < 4) return;
    busy = true; $('#lerr').textContent = 'กำลังตรวจสอบ...';
    api('login', { pin: pin }).then(function (r) {
      PosApi.setToken(r.token); S.user = r.user; S.shops = r.shops; S.settings = r.settings;
      S.shopId = (r.shops[0] || {}).id || ''; S.view = 'sale'; pin = '';
      return loadShopData();
    }).then(function () { busy = false; render(); }, function (e) {
      busy = false; pin = ''; drawDots(); var el = $('#lerr'); if (el) el.textContent = e.message;
    });
  }

  function logout() { api('logout').catch(function () {}); PosApi.setToken(null); S.user = null; render(); }

  // ---------- โหลดข้อมูล ----------
  /** ตัวเลือกของหน่วยงานที่เลือกอยู่ (ค่าเริ่มต้นเท่าพฤติกรรมเดิม) */
  function shopOpts() {
    var sh = S.shops.filter(function (x) { return x.id === S.shopId; })[0];
    return Object.assign({ bill_prefix: '', auto_print: false, allow_credit: true, allow_negative: false, split_prices: true, color: '' }, (sh && sh.opts) || {});
  }
  /** สีหลักของหน่วยงาน (เลือกในตั้งค่า) ใช้กับปุ่ม/แถบสีเหลืองทั้งหมด */
  function applyTheme() {
    var c = shopOpts().color, r = document.documentElement.style;
    if (/^#[0-9a-fA-F]{6}$/.test(c)) r.setProperty('--y', c); else r.removeProperty('--y');
    var tm = document.querySelector('meta[name="theme-color"]'); if (tm) tm.content = '#111827';
  }
  function loadShopData() {
    if (!S.shopId) return Promise.resolve();
    return Promise.all([api('product.list', { shop_id: S.shopId, include_inactive: true }), api('category.list', { include_inactive: true })])
      .then(function (r) { S.products = r[0]; S.cats = r[1]; });
  }

  // ---------- โครงหน้า ----------
  function render() {
    if (!S.user) { document.documentElement.style.removeProperty('--y'); return renderLogin(); }
    applyTheme();
    var tabs = [['sale', 'ขาย'], ['products', 'สินค้า']];
    if (isManager()) tabs.push(['customers', 'ลูกค้า']);
    if (isManager()) tabs.push(['stock', 'สต๊อก']);
    tabs.push(['preorders', 'พรีออเดอร์'], ['sales', 'ยอดขาย'], ['account', 'บัญชี']);
    if (isManager()) tabs.push(['reports', 'รายงาน']);
    if (isAdmin()) tabs.push(['users', 'พนักงาน'], ['settings', 'ตั้งค่า']);
    if (!tabs.some(function (t) { return t[0] === S.view; })) S.view = 'sale';
    $app.innerHTML = '<div class="hdr"><h1>' + esc(S.settings.school_name || 'POS gmBP') + '<br><small>' + esc(S.user.name) + ' · ' + roleName(S.user.role) + '</small></h1>' +
      (S.shops.length > 1 ? '<select id="shopSel" aria-label="หน่วยงาน">' + S.shops.map(function (s) { return '<option value="' + esc(s.id) + '"' + (s.id === S.shopId ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select>' :
        '<small>' + esc((S.shops[0] || {}).name || '') + '</small>') +
      '<button class="btn line sm" id="logout">ออก</button></div>' +
      '<div class="nav" id="nav"><button class="navcur" id="navcur" aria-expanded="false" aria-controls="navlist">' + ico('menu') + '<span>' + esc((tabs.filter(function (t) { return t[0] === S.view; })[0] || ['', ''])[1]) + '</span>' + ico('down') + '</button><div class="navlist" id="navlist">' + tabs.map(function (t) { return '<button data-v="' + t[0] + '" class="' + (S.view === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div></div><div class="navback" id="navback"></div><main id="main"></main>';
    $('#logout').onclick = logout;
    var sel = $('#shopSel');
    if (sel) sel.onchange = function () { S.shopId = sel.value; loadShopData().then(render, fail); };
    $app.querySelectorAll('.navlist button').forEach(function (b) { b.onclick = function () { S.view = b.dataset.v; render(); }; });
    function navToggle(open) { $('#nav').classList.toggle('open', open); $('#navcur').setAttribute('aria-expanded', open ? 'true' : 'false'); }
    $('#navcur').onclick = function () { navToggle(!$('#nav').classList.contains('open')); };
    $('#navback').onclick = function () { navToggle(false); };
    if (S.view === 'products') renderProducts();
    else if (S.view === 'users') renderUsers();
    else if (S.view === 'settings') renderSettings();
    else if (window.PosViews && PosViews[S.view]) PosViews[S.view]();
  }

  function catName(id) { var c = S.cats.filter(function (x) { return x.id === id; })[0]; return c ? c.name : ''; }

  // ---------- สินค้า ----------
  function renderProducts() {
    if (!S.shopId) { $('#main').innerHTML = '<div class="warn">ยังไม่มีหน่วยงานที่คุณใช้ได้ ให้ผู้ดูแลระบบกำหนดให้ก่อน</div>'; return; }
    $('#main').innerHTML = '<div class="bar"><input class="grow" id="q" type="search" placeholder="ค้นหาชื่อ หรือสแกนบาร์โค้ดแล้วกด Enter" value="' + esc(S.q) + '" autocomplete="off"><button class="btn line" id="cam" title="สแกนด้วยกล้อง">' + ico('camera') + '</button>' +
      '<select id="cat" style="width:auto"><option value="">ทุกหมวด</option>' + S.cats.filter(function (c) { return c.active; }).map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === S.cat ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' +
      (isManager() ? '<button class="btn" id="add">+ เพิ่มสินค้า</button><button class="btn line" id="imp">นำเข้า CSV</button>' : '') + '</div>' +
      '<label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="off" style="width:auto"' + (S.showOff ? ' checked' : '') + '> แสดงสินค้าที่ปิดขาย</label><div id="list" style="margin-top:10px"></div>';
    var q = $('#q');
    q.oninput = function () { S.q = q.value; drawList(); };
    q.onkeydown = function (e) { if (e.key === 'Enter') scanEnter(q.value.trim()); };
    $('#cam').onclick = function () { PosScan.open({ title: 'สแกนสินค้า', onCode: scanEnter }); };
    $('#cat').onchange = function (e) { S.cat = e.target.value; drawList(); };
    $('#off').onchange = function (e) { S.showOff = e.target.checked; drawList(); };
    if (isManager()) { $('#add').onclick = function () { productForm(null); }; $('#imp').onclick = importForm; }
    drawList();
  }

  function filtered() {
    var q = S.q.toLowerCase();
    return S.products.filter(function (p) {
      return (S.showOff || p.active) && (!S.cat || p.category_id === S.cat) && (!q || p.name.toLowerCase().indexOf(q) >= 0 || p.barcode.toLowerCase().indexOf(q) >= 0);
    });
  }

  function scanEnter(code) {
    if (!code) return;
    var hit = S.products.filter(function (p) { return p.barcode === code; })[0];
    if (hit) { if (isManager()) productForm(hit); else toast(hit.name + ' ฿' + baht(hit.price_student) + ' คงเหลือ ' + hit.stock); return; }
    if (/^\d{6,}$/.test(code) && isManager()) { toast('ไม่พบบาร์โค้ดนี้ เปิดฟอร์มเพิ่มสินค้าให้แล้ว'); productForm(null, code); } else toast('ไม่พบสินค้า');
  }

  function drawList() {
    var list = filtered(), el = $('#list'); if (!el) return;
    if (!list.length) { el.innerHTML = '<div class="card muted">' + (S.products.length ? 'ไม่พบสินค้าที่ค้นหา' : 'ยังไม่มีสินค้า เริ่มจากกด "+ เพิ่มสินค้า" หรือ "นำเข้า CSV"') + '</div>'; return; }
    el.innerHTML = '<div class="grid">' + list.map(function (p) {
      var st = p.no_stock ? '<span class="tag">ไม่นับสต๊อก</span>' : p.stock <= 0 ? '<span class="tag out">หมด</span>' : p.low ? '<span class="tag low">ใกล้หมด ' + p.stock + '</span>' : '<span class="tag">คงเหลือ ' + p.stock + '</span>';
      return '<button class="pt' + (p.active ? '' : ' off') + '" data-id="' + esc(p.id) + '"><div class="im">' + (p.image_url ? '<img loading="lazy" alt="" src="' + esc(p.image_url) + '">' : '▢') + '</div><div class="tx"><div class="nm">' + esc(p.name) + '</div>' +
        '<div class="pr">฿' + baht(p.price_student) + (p.price_teacher !== p.price_student ? ' <span class="muted">ครู ฿' + baht(p.price_teacher) + '</span>' : '') + '</div>' + st + (p.active ? '' : ' <span class="tag">ปิดขาย</span>') + '</div></button>';
    }).join('') + '</div>';
    el.querySelectorAll('.pt').forEach(function (b) {
      b.onclick = function () { var p = S.products.filter(function (x) { return x.id === b.dataset.id; })[0]; if (isManager()) productForm(p); };
    });
  }

  // ---------- ฟอร์มสินค้า ----------
  function modal(html) {
    var m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = '<div class="box">' + html + '</div>';
    m.onclick = function (e) { if (e.target === m) m.remove(); };
    document.body.appendChild(m); return m;
  }

  function productForm(p, barcode) {
    var isNew = !p; p = p || { barcode: barcode || '', name: '', category_id: S.cat, unit: 'ชิ้น', cost: 0, price_student: '', price_teacher: '', reorder_level: 5, image_url: '', active: true };
    var m = modal('<h2>' + (isNew ? 'เพิ่มสินค้าใหม่' : 'แก้ไขสินค้า') + '</h2>' +
      '<div class="bar"><div class="imgbox" id="pv">' + (p.image_url ? '<img alt="" src="' + esc(p.image_url) + '">' : '▢') + '</div><div><input type="file" id="file" accept="image/*"><div class="muted">ย่อรูปให้อัตโนมัติก่อนอัปโหลด</div></div></div>' +
      '<div class="fld"><label>บาร์โค้ด' + (isNew ? ' (ไม่มี? กดปุ่มให้ระบบสร้างให้ แล้วพิมพ์ป้ายไปติด)' : '') + '</label><div class="bar" style="margin:0"><input class="grow" id="f_barcode" value="' + esc(p.barcode) + '" autocomplete="off"' + (isNew ? ' placeholder="เว้นว่าง = ระบบสร้างให้ตอนบันทึก"' : '') + '>' +
        (isNew ? '<button type="button" class="btn line" id="f_gen">สร้างให้</button>' : '') + '</div></div>' +
      '<div class="fld"><label>ชื่อสินค้า</label><input id="f_name" value="' + esc(p.name) + '"></div>' +
      '<div class="row2"><div class="fld"><label>หมวดหมู่</label><select id="f_cat"><option value="">— ไม่ระบุ —</option>' + S.cats.filter(function (c) { return c.active; }).map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === p.category_id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fld"><label>หน่วย</label><input id="f_unit" value="' + esc(p.unit) + '"></div></div>' +
      '<div class="row3"><div class="fld"><label>ต้นทุน</label><input id="f_cost" type="number" min="0" step="0.01" inputmode="decimal" value="' + esc(p.cost) + '"></div>' +
      '<div class="fld"><label>ราคานักเรียน</label><input id="f_ps" type="number" min="0" step="0.01" inputmode="decimal" value="' + esc(p.price_student) + '"></div>' +
      '<div class="fld"><label>ราคาครู</label><input id="f_pt" type="number" min="0" step="0.01" inputmode="decimal" placeholder="เท่านักเรียน" value="' + (isNew || p.price_teacher === p.price_student ? '' : esc(p.price_teacher)) + '"></div></div>' +
      '<div class="row2"><div class="fld"><label>จุดสั่งซื้อ (เตือนเมื่อเหลือไม่เกิน)</label><input id="f_ro" type="number" min="0" step="1" inputmode="numeric" value="' + esc(p.reorder_level) + '"></div>' +
      (isNew ? '<div class="fld"><label>จำนวนตั้งต้น</label><input id="f_init" type="number" min="0" step="1" inputmode="numeric" value="0"></div>' : '<div class="fld"><label>คงเหลือ</label><input value="' + esc(p.stock) + '" disabled></div>') + '</div>' +
      '<label style="display:flex;gap:8px;align-items:center;color:inherit;font-size:15px;margin-bottom:8px"><input type="checkbox" id="f_ns" style="width:auto"' + (p.no_stock ? ' checked' : '') + '> ไม่นับสต๊อก (เช่น บัตรนักเรียน บริการ ขายได้เสมอ)</label>' +
      (isNew ? '' : '<div class="muted">การเพิ่ม/ลดสต๊อกทำในเมนูสต๊อก (เฟส 3) เพื่อให้มีประวัติทุกรายการ</div>') +
      '<div class="err" id="ferr"></div><div class="acts">' +
      (isNew ? '' : '<button class="btn red" id="toggle">' + (p.active ? 'ปิดขาย' : 'เปิดขาย') + '</button>') +
      '<button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="save">บันทึก</button></div>');
    var imgData = null;
    if ($('#f_gen', m)) $('#f_gen', m).onclick = function () {
      api('product.newBarcode', { shop_id: S.shopId }).then(function (r) { $('#f_barcode', m).value = r.barcode; }, function (e) { $('#ferr', m).textContent = e.message; });
    };
    $('#file', m).onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      shrink(f).then(function (r) { imgData = r; $('#pv', m).innerHTML = '<img alt="" src="data:image/jpeg;base64,' + r + '">'; }, function () { $('#ferr', m).textContent = 'อ่านรูปไม่ได้'; });
    };
    $('#cancel', m).onclick = function () { m.remove(); };
    if (!isNew) $('#toggle', m).onclick = function () {
      api('product.setActive', { id: p.id, active: !p.active }).then(function () { m.remove(); toast(p.active ? 'ปิดขายแล้ว' : 'เปิดขายแล้ว'); return reload(); }, fail);
    };
    $('#save', m).onclick = function () {
      var btn = this; btn.disabled = true; $('#ferr', m).textContent = '';
      var data = { id: p.id, shop_id: S.shopId, barcode: $('#f_barcode', m).value, name: $('#f_name', m).value, category_id: $('#f_cat', m).value, unit: $('#f_unit', m).value,
        cost: $('#f_cost', m).value, no_stock: $('#f_ns', m).checked, price_student: $('#f_ps', m).value, price_teacher: $('#f_pt', m).value, reorder_level: $('#f_ro', m).value };
      if (isNew) data.initial_stock = $('#f_init', m).value;
      var autoCode = isNew && !String(data.barcode).trim();
      api('product.save', data).then(function (saved) {
        if (autoCode) toast('ระบบสร้างบาร์โค้ด ' + saved.barcode + ' ให้แล้ว พิมพ์ป้ายได้ที่เมนูสต๊อก > ป้าย');
        return imgData ? api('product.image', { id: saved.id, mime: 'image/jpeg', base64: imgData }) : null;
      }).then(function (img) {
        if (img && img.shared === false) toast('บันทึกรูปแล้ว ถ้ารูปไม่ขึ้น ให้แชร์โฟลเดอร์รูปใน Drive เป็น "ทุกคนที่มีลิงก์"'); m.remove(); if (!autoCode) toast('บันทึกแล้ว'); return reload(); }, function (e) { btn.disabled = false; $('#ferr', m).textContent = e.message; });
    };
  }

  function reload() { return loadShopData().then(function () { if (S.view === 'products') drawList(); else render(); }, fail); }

  // ย่อรูปเป็นด้านยาวไม่เกิน 600px, JPEG
  function shrink(file) {
    return new Promise(function (ok, no) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, 600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', 0.82).split(',')[1]);
      };
      img.onerror = no; img.src = url;
    });
  }

  // ---------- นำเข้า CSV ----------
  function importForm() {
    var m = modal('<h2>นำเข้าสินค้าจาก CSV</h2><p class="muted">คอลัมน์ที่จำเป็น: บาร์โค้ด, ชื่อสินค้า, ราคานักเรียน บาร์โค้ดที่มีอยู่แล้วจะอัปเดตข้อมูล (ไม่เปลี่ยนสต๊อก) ที่ไม่มีจะเพิ่มใหม่ ถ้ามีแถวผิดจะไม่บันทึกเลย</p>' +
      '<div class="bar"><input type="file" id="csv" accept=".csv,text/csv"><button class="btn line sm" id="tpl">ดาวน์โหลดแม่แบบ</button></div><div id="pre"></div><div class="acts"><button class="btn line" id="cancel">ปิด</button><button class="btn" id="go" disabled>นำเข้า</button></div>');
    var rows = null;
    $('#cancel', m).onclick = function () { m.remove(); };
    $('#tpl', m).onclick = function () {
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([PosCsv.TEMPLATE], { type: 'text/csv' })); a.download = 'แม่แบบนำเข้าสินค้า.csv'; a.click();
    };
    $('#csv', m).onchange = function (e) {
      var f = e.target.files[0]; if (!f) return; var go = $('#go', m), pre = $('#pre', m);
      go.disabled = true; rows = null;
      f.text().then(function (txt) {
        var r = PosCsv.toProducts(PosCsv.parseCsv(txt));
        if (r.error) { pre.innerHTML = '<div class="warn">' + esc(r.error) + '</div>'; return; }
        rows = r.items; pre.innerHTML = '<div class="muted">กำลังตรวจ ' + rows.length + ' แถว...</div>';
        return api('product.import', { shop_id: S.shopId, rows: rows, dry_run: true }).then(function (d) {
          pre.innerHTML = '<div class="card">เพิ่มใหม่ <b>' + d.create + '</b> · อัปเดต <b>' + d.update + '</b>' + (d.new_categories.length ? '<br>หมวดใหม่ที่จะสร้าง: ' + esc(d.new_categories.join(', ')) : '') + '</div>';
          go.disabled = false;
        });
      }).catch(function (err) {
        var det = err && err.detail && err.detail.errors;
        pre.innerHTML = '<div class="warn">' + esc(err.message) + (det ? '<br>' + det.slice(0, 15).map(function (x) { return 'แถว ' + x.line + ': ' + esc(x.message); }).join('<br>') + (det.length > 15 ? '<br>…อีก ' + (det.length - 15) + ' แถว' : '') : '') + '</div>';
      });
    };
    $('#go', m).onclick = function () {
      var b = this; b.disabled = true;
      api('product.import', { shop_id: S.shopId, rows: rows }).then(function (d) { m.remove(); toast('นำเข้าแล้ว: เพิ่ม ' + d.create + ' อัปเดต ' + d.update); return reload(); }, function (e) { b.disabled = false; fail(e); });
    };
  }

  // ---------- พนักงาน ----------
  function renderUsers() {
    $('#main').innerHTML = '<div class="bar"><h2 class="grow">พนักงาน</h2><button class="btn" id="add">+ เพิ่มพนักงาน</button></div><div id="ul" class="muted">กำลังโหลด...</div>';
    $('#add').onclick = function () { userForm(null); };
    Promise.all([api('user.list'), api('shop.list', { all: true })]).then(function (r) {
      S.users = r[0]; S.allShops = r[1];
      $('#ul').outerHTML = '<div class="tw"><table><tr><th>ชื่อ</th><th>บทบาท</th><th>หน่วยงาน</th><th></th></tr>' + S.users.map(function (u) {
        var names = u.role === 'cashier' ? u.shop_ids.map(shopName).join(', ') : 'ทุกหน่วยงาน';
        return '<tr><td>' + esc(u.name) + (u.active ? '' : ' <span class="tag">ปิดใช้งาน</span>') + '</td><td>' + roleName(u.role) + '</td><td>' + esc(names) + '</td><td class="r"><button class="btn line sm" data-id="' + esc(u.id) + '">แก้ไข</button></td></tr>';
      }).join('') + '</table></div>';
      $app.querySelectorAll('td button[data-id]').forEach(function (b) { b.onclick = function () { userForm(S.users.filter(function (u) { return u.id === b.dataset.id; })[0]); }; });
    }, fail);
  }
  function shopName(id) { var s = S.allShops.filter(function (x) { return x.id === id; })[0]; return s ? s.name : id; }

  function userForm(u) {
    var isNew = !u; u = u || { name: '', role: 'cashier', shop_ids: [], active: true };
    var m = modal('<h2>' + (isNew ? 'เพิ่มพนักงาน' : 'แก้ไขพนักงาน') + '</h2>' +
      '<div class="fld"><label>ชื่อ</label><input id="u_name" value="' + esc(u.name) + '"></div>' +
      '<div class="fld"><label>บทบาท</label><select id="u_role">' + ['cashier', 'manager', 'admin'].map(function (r) { return '<option value="' + r + '"' + (r === u.role ? ' selected' : '') + '>' + roleName(r) + '</option>'; }).join('') + '</select></div>' +
      '<div class="fld" id="u_shops"><label>หน่วยงานที่ใช้ได้ (เฉพาะแคชเชียร์)</label>' + S.allShops.filter(function (s) { return s.active; }).map(function (s) { return '<label style="display:flex;gap:8px;align-items:center;color:inherit;font-size:15px"><input type="checkbox" style="width:auto" value="' + esc(s.id) + '"' + (u.shop_ids.indexOf(s.id) >= 0 ? ' checked' : '') + '> ' + esc(s.name) + '</label>'; }).join('') + '</div>' +
      '<div class="fld"><label>' + (isNew ? 'PIN (ตัวเลข 4-6 หลัก)' : 'PIN ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)') + '</label><input id="u_pin" inputmode="numeric" maxlength="6" autocomplete="new-password"></div>' +
      (isNew ? '' : '<label style="display:flex;gap:8px;align-items:center;color:inherit;font-size:15px"><input type="checkbox" id="u_act" style="width:auto"' + (u.active ? ' checked' : '') + '> ใช้งานอยู่</label>') +
      '<div class="err" id="uerr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="save">บันทึก</button></div>');
    function sync() { $('#u_shops', m).style.display = $('#u_role', m).value === 'cashier' ? '' : 'none'; }
    $('#u_role', m).onchange = sync; sync();
    $('#cancel', m).onclick = function () { m.remove(); };
    $('#save', m).onclick = function () {
      var b = this; b.disabled = true;
      var ids = [].map.call(m.querySelectorAll('#u_shops input:checked'), function (x) { return x.value; });
      api('user.save', { id: u.id, name: $('#u_name', m).value, role: $('#u_role', m).value, shop_ids: $('#u_role', m).value === 'cashier' ? ids : [], pin: $('#u_pin', m).value, active: isNew ? true : $('#u_act', m).checked })
        .then(function () { m.remove(); toast('บันทึกแล้ว'); renderUsers(); }, function (e) { b.disabled = false; $('#uerr', m).textContent = e.message; });
    };
  }

  // ---------- ตั้งค่า ----------
  function renderSettings() {
    $('#main').innerHTML = '<div class="card"><h3>ข้อมูลโรงเรียน</h3><div class="fld" style="margin-top:10px"><label>ชื่อโรงเรียน</label><input id="s_name" value="' + esc(S.settings.school_name) + '"></div>' +
      '<div class="fld"><label>ชื่อย่อ</label><input id="s_short" value="' + esc(S.settings.school_short) + '"></div><button class="btn" id="s_save">บันทึก</button></div>' +
      '<div class="card"><div class="bar"><h3 class="grow">หน่วยงาน / ร้านค้า</h3><button class="btn sm" id="shop_add">+ เพิ่ม</button></div><div id="shops" class="muted">กำลังโหลด...</div></div>' +
      '<div class="card"><div class="bar"><h3 class="grow">หมวดหมู่สินค้า</h3><button class="btn sm" id="cat_add">+ เพิ่ม</button></div><div id="cats"></div></div>';
    $('#s_save').onclick = function () {
      api('settings.save', { school_name: $('#s_name').value, school_short: $('#s_short').value }).then(function (s) { S.settings = s; toast('บันทึกแล้ว'); render(); }, fail);
    };
    $('#shop_add').onclick = function () { shopForm(null); };
    $('#cat_add').onclick = function () { catForm(null); };
    drawCats();
    api('shop.list', { all: true }).then(function (list) {
      S.allShops = list;
      $('#shops').innerHTML = '<div class="tw"><table><tr><th>ชื่อ</th><th>รหัส</th><th></th></tr>' + list.map(function (s) {
        return '<tr><td>' + esc(s.name) + (s.active ? '' : ' <span class="tag">ปิด</span>') + '</td><td>' + esc(s.code) + '</td><td class="r"><button class="btn line sm" data-id="' + esc(s.id) + '">แก้ไข</button></td></tr>';
      }).join('') + '</table></div>';
      $('#shops').className = '';
      $app.querySelectorAll('#shops button[data-id]').forEach(function (b) { b.onclick = function () { shopForm(list.filter(function (s) { return s.id === b.dataset.id; })[0]); }; });
    }, fail);
  }
  function drawCats() {
    $('#cats').innerHTML = S.cats.length ? '<div class="tw"><table>' + S.cats.map(function (c) {
      return '<tr><td>' + esc(c.name) + (c.active ? '' : ' <span class="tag">ซ่อน</span>') + '</td><td class="r"><button class="btn line sm" data-id="' + esc(c.id) + '">แก้ไข</button></td></tr>';
    }).join('') + '</table></div>' : '<div class="muted">ยังไม่มีหมวดหมู่</div>';
    $app.querySelectorAll('#cats button[data-id]').forEach(function (b) { b.onclick = function () { catForm(S.cats.filter(function (c) { return c.id === b.dataset.id; })[0]); }; });
  }
  function shopForm(s) {
    var isNew = !s; s = s || { name: '', code: '', receipt_header: '', receipt_footer: '', active: true };
    var o = Object.assign({ bill_prefix: '', auto_print: false, allow_credit: true, allow_negative: false, split_prices: true, color: '' }, s.opts || {});
    var chk = function (id, label, on, hint) { return '<label class="chk blk"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span>' + label + (hint ? '<br><small class="muted">' + hint + '</small>' : '') + '</span></label>'; };
    var m = modal('<h2>' + (isNew ? 'เพิ่มหน่วยงาน/ร้านค้า' : 'ตั้งค่าของ ' + esc(s.name)) + '</h2>' +
      '<div class="fld"><label>ชื่อหน่วยงาน</label><input id="h_name" value="' + esc(s.name) + '"></div><div class="fld"><label>รหัสย่อ (ไม่ซ้ำ)</label><input id="h_code" value="' + esc(s.code) + '"></div>' +
      '<h3 style="margin:14px 0 6px">ใบเสร็จและเลขบิล</h3>' +
      '<div class="fld"><label>หัวใบเสร็จ</label><input id="h_head" value="' + esc(s.receipt_header) + '"></div><div class="fld"><label>ท้ายใบเสร็จ</label><input id="h_foot" value="' + esc(s.receipt_footer) + '"></div>' +
      '<div class="fld"><label>ตัวอักษรนำหน้าเลขบิล (เว้นว่าง = ใช้รหัสย่อ)</label><input id="h_pre" maxlength="8" value="' + esc(o.bill_prefix) + '" placeholder="' + esc(s.code || 'POS') + '"></div>' +
      chk('h_auto', 'พิมพ์ใบเสร็จอัตโนมัติหลังขาย', o.auto_print, 'ถ้าปิด แคชเชียร์เลือกพิมพ์หรือไม่พิมพ์เป็นรายบิล') +
      '<h3 style="margin:14px 0 6px">การขาย</h3>' +
      chk('h_credit', 'อนุญาตขายเชื่อ (ครูและนักเรียน)', o.allow_credit) +
      chk('h_neg', 'อนุญาตขายเมื่อสต๊อกไม่พอ (ติดลบ)', o.allow_negative, 'ใช้เมื่อยังไม่ได้บันทึกสต๊อกครบ สต๊อกจะติดลบจนกว่าจะรับเข้า/นับสต๊อก') +
      chk('h_split', 'ใช้ราคาครูและราคานักเรียนแยกกัน', o.split_prices, 'ถ้าปิด ใช้ราคานักเรียนกับทุกคน') +
      '<h3 style="margin:14px 0 6px">สีหลักของหน่วยงาน</h3><div class="bar"><input type="color" id="h_color" value="' + esc(o.color || '#FACC15') + '" style="width:56px;height:40px;padding:2px"><span class="muted grow" id="h_ctxt">' + (o.color ? esc(o.color) : 'สีเหลืองมาตรฐาน') + '</span><button class="btn line sm" id="h_creset" type="button">ใช้สีมาตรฐาน</button></div>' +
      (isNew ? '' : '<label class="chk blk" style="margin-top:12px"><input type="checkbox" id="h_act"' + (s.active ? ' checked' : '') + '><span>เปิดใช้งาน</span></label>') +
      '<div class="err" id="herr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="save">บันทึก</button></div>');
    var color = o.color;
    $('#h_color', m).oninput = function () { color = this.value; $('#h_ctxt', m).textContent = color; };
    $('#h_creset', m).onclick = function () { color = ''; $('#h_ctxt', m).textContent = 'สีเหลืองมาตรฐาน'; $('#h_color', m).value = '#FACC15'; };
    $('#cancel', m).onclick = function () { m.remove(); };
    $('#save', m).onclick = function () {
      var b = this; b.disabled = true;
      var opts = { bill_prefix: $('#h_pre', m).value, auto_print: $('#h_auto', m).checked, allow_credit: $('#h_credit', m).checked, allow_negative: $('#h_neg', m).checked, split_prices: $('#h_split', m).checked, color: color };
      api('shop.save', { id: s.id, name: $('#h_name', m).value, code: $('#h_code', m).value, receipt_header: $('#h_head', m).value, receipt_footer: $('#h_foot', m).value, opts: opts, active: isNew ? true : $('#h_act', m).checked })
        .then(function () { return api('me'); }).then(function (me) { S.shops = me.shops; if (!S.shops.some(function (x) { return x.id === S.shopId; })) S.shopId = (S.shops[0] || {}).id || ''; m.remove(); toast('บันทึกแล้ว'); })
        .then(render, function (e) { b.disabled = false; $('#herr', m).textContent = e.message; });
    };
  }
  function catForm(c) {
    var isNew = !c; c = c || { name: '', active: true };
    var m = modal('<h2>' + (isNew ? 'เพิ่มหมวดหมู่' : 'แก้ไขหมวดหมู่') + '</h2><div class="fld"><label>ชื่อหมวดหมู่</label><input id="c_name" value="' + esc(c.name) + '"></div>' +
      (isNew ? '' : '<label style="display:flex;gap:8px;align-items:center;color:inherit;font-size:15px"><input type="checkbox" id="c_act" style="width:auto"' + (c.active ? ' checked' : '') + '> แสดงในรายการ</label>') +
      '<div class="err" id="cerr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="save">บันทึก</button></div>');
    $('#cancel', m).onclick = function () { m.remove(); };
    $('#save', m).onclick = function () {
      var b = this; b.disabled = true;
      api('category.save', { id: c.id, name: $('#c_name', m).value, active: isNew ? true : $('#c_act', m).checked })
        .then(function () { return api('category.list', { include_inactive: true }); }).then(function (list) { S.cats = list; m.remove(); toast('บันทึกแล้ว'); drawCats(); },
          function (e) { b.disabled = false; $('#cerr', m).textContent = e.message; });
    };
  }

  window.PosUI = { shopOpts: shopOpts, ico: ico, S: S, esc: esc, $: $, baht: baht, toast: toast, modal: modal, api: api, fail: fail, isManager: isManager, isAdmin: isAdmin,
    loadShopData: loadShopData, render: render, catName: catName };

  // ---------- เริ่มต้น ----------
  function boot() {
    if (!PosApi.hasToken()) return render();
    api('me').then(function (me) { S.user = me.user; S.shops = me.shops; S.settings = me.settings; S.shopId = (me.shops[0] || {}).id || ''; return loadShopData(); }).then(render, function () { PosApi.setToken(null); render(); });
  }
  boot();
})();
