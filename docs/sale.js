/* POS gmBP - sale.js : หน้าขาย, ใบเสร็จ, ยอดขาย/ยกเลิกบิล, ปิดกะ */
(function () {
  'use strict';
  window.PosViews = window.PosViews || {};
  var C = { lines: [], cust: null, q: '', cat: '', open: false, holds: [] };
  function U() { return window.PosUI; }

  function uuid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'r' + Date.now() + Math.random().toString(16).slice(2); }
  function money(n) { return U().baht(n); }
  var METHOD = { cash: 'เงินสด', transfer: 'โอนเงิน', credit: 'ขายเชื่อ' };
  // "2026-12-11T21:50:00+07:00" -> "11/12/2569 21:50" (ตัดสตริงตรงๆ ไม่ผ่าน Date เพื่อไม่ให้เขตเวลาเพี้ยน)
  function fmtTime(iso) { iso = String(iso || ''); return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + (Number(iso.slice(0, 4)) + 543) + ' ' + iso.slice(11, 16); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  function opts() { return U().shopOpts(); }
  function priceOf(p) { return opts().split_prices && C.cust && C.cust.type === 'teacher' ? p.price_teacher : p.price_student; }
  function prod(id) { return U().S.products.filter(function (p) { return p.id === id; })[0]; }
  function total() { return C.lines.reduce(function (t, l) { var p = prod(l.product_id); return t + (p ? priceOf(p) * l.qty : 0); }, 0); }
  function count() { return C.lines.reduce(function (t, l) { return t + l.qty; }, 0); }

  // ---------- หน้าขาย ----------
  PosViews.sale = function () {
    var S = U().S, esc = U().esc, $ = U().$;
    if (!S.shopId) { $('#main').innerHTML = '<div class="warn">ยังไม่มีหน่วยงานที่คุณใช้ได้ ให้ผู้ดูแลระบบกำหนดให้ก่อน</div>'; return; }
    $('#main').innerHTML = '<div class="sale"><div><div class="bar"><input class="grow" id="sq" type="search" placeholder="สแกนบาร์โค้ด/บัตร หรือพิมพ์ชื่อสินค้า" autocomplete="off"><button class="btn" id="cam" title="สแกนด้วยกล้อง">' + U().ico('camera') + ' สแกน</button>' +
      '<select id="scat" style="width:auto"><option value="">ทุกหมวด</option>' + S.cats.filter(function (c) { return c.active; }).map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === C.cat ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select></div><div id="plist"></div></div>' +
      '<div class="card cartpane" id="cartpane"></div></div><div id="cartbar"></div>';
    var q = $('#sq'); q.value = C.q;
    q.oninput = function () { C.q = q.value; drawProducts(); };
    q.onkeydown = function (e) { if (e.key === 'Enter') scan(q.value.trim()); };
    $('#cam').onclick = function () { PosScan.open({ title: 'สแกนสินค้า/บัตรผู้ซื้อ', continuous: true, onCode: scanCam }); };
    $('#scat').onchange = function (e) { C.cat = e.target.value; drawProducts(); };
    $('#cartbar').onclick = function () { C.open = true; drawCart(); };
    drawProducts(); drawCart();
    U().api('hold.list', { shop_id: S.shopId }).then(function (h) { C.holds = h; drawCart(); }, function () {});
    if (window.matchMedia('(hover:hover)').matches) q.focus();
  };

  function drawProducts() {
    var S = U().S, esc = U().esc, el = U().$('#plist'); if (!el) return;
    var q = C.q.toLowerCase();
    var list = S.products.filter(function (p) {
      return p.active && (!C.cat || p.category_id === C.cat) && (!q || p.name.toLowerCase().indexOf(q) >= 0 || p.barcode.toLowerCase().indexOf(q) >= 0);
    });
    if (!list.length) { el.innerHTML = '<div class="card muted">' + (S.products.length ? 'ไม่พบสินค้า' : 'ยังไม่มีสินค้า ให้เพิ่มในเมนูสินค้าก่อน') + '</div>'; return; }
    el.innerHTML = '<div class="grid">' + list.map(function (p) {
      var inCart = C.lines.filter(function (l) { return l.product_id === p.id; })[0];
      var out = !p.no_stock && !opts().allow_negative && p.stock <= 0;
      return '<button class="pt' + (out ? ' off' : '') + '" data-id="' + esc(p.id) + '"' + (out ? ' disabled' : '') + '><div class="im" style="aspect-ratio:4/3">' + (p.image_url ? '<img loading="lazy" alt="" src="' + esc(p.image_url) + '">' : '▢') + '</div><div class="tx"><div class="nm">' + esc(p.name) + '</div>' +
        '<div class="pr">฿' + money(priceOf(p)) + '</div>' + (out ? '<span class="tag out">หมด</span>' : p.no_stock ? '' : '<span class="tag' + (p.low ? ' low' : '') + '">เหลือ ' + p.stock + '</span>') + (inCart ? ' <span class="tag" style="background:var(--y);color:var(--ink)">× ' + inCart.qty + '</span>' : '') + '</div></button>';
    }).join('') + '</div>';
    el.querySelectorAll('.pt').forEach(function (b) { b.onclick = function () { add(b.dataset.id); }; });
  }

  function add(id, qty) {
    var p = prod(id); if (!p) return;
    var l = C.lines.filter(function (x) { return x.product_id === id; })[0];
    var next = (l ? l.qty : 0) + (qty || 1);
    if (!p.no_stock && !opts().allow_negative && next > p.stock) { U().toast('สต๊อก "' + p.name + '" เหลือ ' + p.stock); return; }
    if (l) l.qty = next; else C.lines.push({ product_id: id, qty: next });
    drawCart(); drawProducts();
  }

  function scan(code) {
    var $ = U().$;
    if (!code) return;
    var hit = U().S.products.filter(function (p) { return p.active && p.barcode === code; })[0];
    if (hit) { add(hit.id); C.q = ''; $('#sq').value = ''; drawProducts(); return; }
    // ไม่ใช่สินค้า: ลองเป็นรหัสบัตรผู้ซื้อ
    U().api('customer.byCode', { code: code }).then(function (c) {
      setCust(c); C.q = ''; $('#sq').value = ''; drawProducts(); U().toast('ผู้ซื้อ: ' + c.name);
    }, function () {
      var shown = U().S.products.filter(function (p) { return p.active && p.name.toLowerCase().indexOf(code.toLowerCase()) >= 0; });
      if (shown.length === 1) { add(shown[0].id); C.q = ''; $('#sq').value = ''; drawProducts(); } else if (!shown.length) U().toast('ไม่พบสินค้าหรือรหัสบัตร ' + code);
    });
  }

  /** สแกนจากกล้อง: คืนข้อความสั้นๆ แสดงใต้กล้อง (กล้องเปิดค้างไว้สแกนต่อได้) */
  function scanCam(code) {
    var hit = U().S.products.filter(function (p) { return p.active && p.barcode === code; })[0];
    if (hit) { add(hit.id); drawProducts(); var ln = C.lines.filter(function (x) { return x.product_id === hit.id; })[0]; return hit.name + ' (ในตะกร้า ' + (ln ? ln.qty : 1) + ' ชิ้น)'; }
    return U().api('customer.byCode', { code: code }).then(function (c) {
      setCust(c); return 'ผู้ซื้อ: ' + c.name;
    }, function () { return 'ไม่พบสินค้าหรือบัตร ' + code; });
  }

  function setCust(c) { C.cust = c; drawCart(); drawProducts(); }

  var lastN = 0;
  function drawCart() {
    var esc = U().esc, $ = U().$, pane = $('#cartpane'), bar = $('#cartbar'); if (!pane) return;
    var t = total(), n = count();
    pane.className = 'card cartpane' + (C.open ? ' open' : '');
    bar.className = n ? 'has' : ''; bar.setAttribute('aria-label', 'ตะกร้า ' + n + ' ชิ้น');
    bar.innerHTML = U().ico('cart') + (n ? '<i class="cnt">' + n + '</i><span class="tot">฿' + money(t) + '</span>' : '');
    if (n !== lastN) { if (n > lastN) { bar.classList.add('pop'); } lastN = n; }
    pane.innerHTML = '<div class="bar"><h3 class="grow">ตะกร้า</h3><button class="btn line sm" id="holds">บิลที่พัก' + (C.holds.length ? ' (' + C.holds.length + ')' : '') + '</button>' +
      '<button class="btn line sm" id="closeCart" style="display:' + (C.open ? '' : 'none') + '">ย่อ ' + U().ico('down') + '</button></div>' +
      '<div class="bar"><span class="muted grow">ผู้ซื้อ: <b style="color:var(--ink)">' + (C.cust ? esc(C.cust.name) + ' (' + (C.cust.type === 'teacher' ? 'ครู' : 'นักเรียน') + ')' : 'ไม่ระบุ') + '</b></span><button class="btn line sm" id="pickCust">เลือก</button></div>' +
      (C.cust && C.cust.balance > 0 ? '<div class="warn">มียอดค้างชำระ ฿' + money(C.cust.balance) + '</div>' : '') +
      (C.lines.length ? C.lines.map(function (l) {
        var p = prod(l.product_id); if (!p) return '';
        return '<div class="line-i"><div><div>' + esc(p.name) + '</div><div class="muted">฿' + money(priceOf(p)) + ' × ' + l.qty + ' = ฿' + money(priceOf(p) * l.qty) + '</div></div>' +
          '<div class="qty"><button data-d="-1" data-id="' + esc(l.product_id) + '" aria-label="ลด">−</button><b>' + l.qty + '</b><button data-d="1" data-id="' + esc(l.product_id) + '" aria-label="เพิ่ม">+</button><button data-d="x" data-id="' + esc(l.product_id) + '" aria-label="ลบ">' + U().ico('x') + '</button></div></div>';
      }).join('') : '<div class="muted" style="padding:16px 0">ยังไม่มีสินค้า สแกนหรือแตะสินค้าเพื่อเพิ่ม</div>') +
      '<div class="total"><span>รวม</span><span>฿' + money(t) + '</span></div>' +
      '<div class="bar"><button class="btn line" id="hold"' + (C.lines.length ? '' : ' disabled') + '>พักบิล</button><button class="btn line" id="clear"' + (C.lines.length ? '' : ' disabled') + '>ล้าง</button><button class="btn grow" id="pay"' + (C.lines.length ? '' : ' disabled') + '>ชำระเงิน</button></div>';
    pane.querySelectorAll('.qty button').forEach(function (b) {
      b.onclick = function () {
        var id = b.dataset.id, l = C.lines.filter(function (x) { return x.product_id === id; })[0]; if (!l) return;
        if (b.dataset.d === 'x') C.lines = C.lines.filter(function (x) { return x !== l; });
        else if (b.dataset.d === '1') return add(id);
        else { l.qty--; if (l.qty < 1) C.lines = C.lines.filter(function (x) { return x !== l; }); }
        drawCart(); drawProducts();
      };
    });
    $('#pickCust').onclick = function () { pickCustomer(); };
    $('#holds').onclick = showHolds;
    $('#closeCart').onclick = function () { C.open = false; drawCart(); };
    $('#clear').onclick = function () { C.lines = []; C.cust = null; C.open = false; drawCart(); drawProducts(); };
    $('#hold').onclick = holdBill;
    $('#pay').onclick = payForm;
  }

  // ---------- เลือกผู้ซื้อ ----------
  function pickCustomer(cb) {
    cb = cb || setCust;
    var esc = U().esc, m = U().modal('<h2>เลือกผู้ซื้อ</h2><div class="bar"><input class="grow" id="cq" placeholder="ค้นหาชื่อ รหัส หรือชั้น หรือสแกนบัตร" autocomplete="off"></div><div id="cl" class="muted">พิมพ์เพื่อค้นหา</div><div class="acts"><button class="btn line" id="none">ไม่ระบุผู้ซื้อ</button><button class="btn line" id="cancel">ปิด</button></div>');
    var cq = U().$('#cq', m), cl = U().$('#cl', m), timer;
    function find() {
      var q = cq.value.trim(); if (!q) { cl.innerHTML = 'พิมพ์เพื่อค้นหา'; return; }
      U().api('customer.list', { q: q }).then(function (list) {
        cl.innerHTML = list.length ? '<div class="tw"><table>' + list.slice(0, 30).map(function (c) {
          return '<tr class="click" data-id="' + esc(c.id) + '"><td>' + esc(c.name) + '<div class="muted">' + esc(c.code) + (c.group_name ? ' · ' + esc(c.group_name) : '') + '</div></td><td>' + (c.type === 'teacher' ? 'ครู' : 'นักเรียน') + '</td><td class="r' + (c.balance > 0 ? ' neg' : '') + '">' + (c.balance > 0 ? 'ค้าง ฿' + money(c.balance) : '') + '</td></tr>';
        }).join('') + '</table></div>' : 'ไม่พบรายชื่อ';
        cl.querySelectorAll('tr').forEach(function (tr) { tr.onclick = function () { cb(list.filter(function (c) { return c.id === tr.dataset.id; })[0]); m.remove(); }; });
      }, U().fail);
    }
    cq.oninput = function () { clearTimeout(timer); timer = setTimeout(find, 250); };
    cq.onkeydown = function (e) {
      if (e.key !== 'Enter') return; var code = cq.value.trim(); if (!code) return;
      U().api('customer.byCode', { code: code }).then(function (c) { cb(c); m.remove(); }, function () { find(); });
    };
    U().$('#none', m).onclick = function () { cb(null); m.remove(); };
    U().$('#cancel', m).onclick = function () { m.remove(); };
    cq.focus();
  }

  // ---------- พักบิล ----------
  function holdBill() {
    var label = C.cust ? C.cust.name : '';
    U().api('hold.save', { shop_id: U().S.shopId, label: label, customer_id: C.cust ? C.cust.id : '', items: C.lines }).then(function () {
      C.lines = []; C.cust = null; C.open = false; U().toast('พักบิลแล้ว');
      return U().api('hold.list', { shop_id: U().S.shopId });
    }).then(function (h) { C.holds = h; drawCart(); drawProducts(); }, U().fail);
  }
  function showHolds() {
    var esc = U().esc;
    if (!C.holds.length) return U().toast('ไม่มีบิลที่พักไว้');
    var m = U().modal('<h2>บิลที่พักไว้</h2><div class="tw"><table>' + C.holds.map(function (h) {
      var n = h.items.reduce(function (t, i) { return t + i.qty; }, 0);
      return '<tr><td>' + esc(h.label || 'ไม่ระบุชื่อ') + '<div class="muted">' + fmtTime(h.created_at) + ' · ' + n + ' ชิ้น</div></td><td class="r"><button class="btn sm" data-a="open" data-id="' + esc(h.id) + '">เรียกคืน</button> <button class="btn red sm" data-a="del" data-id="' + esc(h.id) + '">ลบ</button></td></tr>';
    }).join('') + '</table></div><div class="acts"><button class="btn line" id="cancel">ปิด</button></div>');
    U().$('#cancel', m).onclick = function () { m.remove(); };
    m.querySelectorAll('button[data-a]').forEach(function (b) {
      b.onclick = function () {
        var h = C.holds.filter(function (x) { return x.id === b.dataset.id; })[0];
        if (b.dataset.a === 'open') {
          if (C.lines.length) return U().toast('มีสินค้าในตะกร้าอยู่ ให้พักหรือล้างก่อน');
          var missing = 0; C.lines = [];
          h.items.forEach(function (i) { var p = prod(i.product_id); if (!p || !p.active || (!p.no_stock && p.stock < 1)) { missing++; return; } C.lines.push({ product_id: i.product_id, qty: p.no_stock ? i.qty : Math.min(i.qty, p.stock) }); });
          var go = function (c) { C.cust = c; C.open = true; if (missing) U().toast('สินค้าบางรายการหมดหรือปิดขาย ' + missing + ' รายการ'); U().api('hold.delete', { id: h.id }).then(function () { return U().api('hold.list', { shop_id: U().S.shopId }); }).then(function (l) { C.holds = l; m.remove(); drawCart(); drawProducts(); }, U().fail); };
          if (h.customer_id) U().api('customer.list', { q: '' }).then(function (all) { go(all.filter(function (c) { return c.id === h.customer_id; })[0] || null); }, U().fail); else go(null);
        } else U().api('hold.delete', { id: h.id }).then(function () { return U().api('hold.list', { shop_id: U().S.shopId }); }).then(function (l) { C.holds = l; m.remove(); drawCart(); if (l.length) showHolds(); }, U().fail);
      };
    });
  }

  // ---------- ชำระเงิน ----------
  function payForm() {
    var reqId = uuid();
    payModal({
      total: total(), cust: C.cust,
      submit: function (method, received) {
        return U().api('sale.create', { shop_id: U().S.shopId, request_id: reqId, method: method, received: received, customer_id: C.cust ? C.cust.id : '', items: C.lines });
      },
      onDone: function (sale) {
        C.lines = []; C.cust = null; C.open = false;
        return U().loadShopData().then(function () { drawCart(); drawProducts(); receipt(sale, true); });
      },
      onError: function (e) { if (e.code === 'INSUFFICIENT_STOCK') U().loadShopData().then(function () { drawProducts(); }); }
    });
  }

  /** หน้าต่างชำระเงินที่ใช้ร่วมกัน: opts = { total, cust, submit(method, received) -> Promise<sale>, onDone(sale), onError(e) } */
  function payModal(opts) {
    var esc = U().esc, T = Math.round(opts.total * 100) / 100, cust = opts.cust, method = 'cash', received = '';
    var m = U().modal('<h2>ชำระเงิน</h2><div class="big" style="text-align:center">฿' + money(T) + '</div>' +
      '<div class="muted" style="text-align:center;margin-bottom:10px">ผู้ซื้อ: ' + (cust ? esc(cust.name) : 'ไม่ระบุ') + '</div>' +
      '<div class="chips" id="meth">' + ['cash', 'transfer', 'credit'].map(function (k) { return '<button data-m="' + k + '"' + (k === 'credit' && !cust ? ' disabled title="ต้องระบุผู้ซื้อ"' : k === 'credit' && !U().shopOpts().allow_credit ? ' disabled title="หน่วยงานนี้ไม่เปิดขายเชื่อ"' : '') + '>' + METHOD[k] + '</button>'; }).join('') + '</div>' +
      '<div id="mbody" style="margin-top:12px"></div><div class="err" id="perr"></div>' +
      '<div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="ok">ยืนยันการขาย</button></div>');
    var $ = function (s) { return U().$(s, m); };
    function draw() {
      m.querySelectorAll('#meth button').forEach(function (b) { b.className = b.dataset.m === method ? 'on' : ''; });
      var h = '';
      if (method === 'cash') {
        h = '<div class="fld"><label>รับเงิน</label><input id="rec" type="number" inputmode="decimal" min="0" value="' + esc(received) + '"></div><div class="chips" id="quick">' +
          '<button data-v="' + T + '">พอดี</button>' + [20, 50, 100, 500, 1000].filter(function (v) { return v > T; }).slice(0, 3).map(function (v) { return '<button data-v="' + v + '">' + v + '</button>'; }).join('') + '</div>' +
          '<div class="total"><span>เงินทอน</span><span id="chg"></span></div>';
      } else if (method === 'transfer') h = '<div class="warn">ตรวจสอบว่าเงินโอนเข้าบัญชีแล้วก่อนกดยืนยัน (ยอด ฿' + money(T) + ')</div>';
      else h = '<div class="warn">บันทึกเป็นยอดค้างชำระของ ' + esc(cust ? cust.name : '') + ' ฿' + money(T) + (cust && cust.balance > 0 ? ' (ค้างเดิม ฿' + money(cust.balance) + ')' : '') + '</div>';
      $('#mbody').innerHTML = h; check();
      var rec = $('#rec');
      if (rec) { rec.oninput = function () { received = rec.value; check(); }; rec.onkeydown = function (e) { if (e.key === 'Enter') $('#ok').click(); }; if (window.matchMedia('(hover:hover)').matches) rec.focus(); }
      m.querySelectorAll('#quick button').forEach(function (b) { b.onclick = function () { received = b.dataset.v; rec.value = received; check(); }; });
    }
    function check() {
      var ok = true;
      if (method === 'cash') { var r = Number(received); ok = received !== '' && !isNaN(r) && r >= T; var chg = $('#chg'); if (chg) chg.textContent = ok ? '฿' + money(r - T) : '—'; }
      $('#ok').disabled = !ok;
    }
    m.querySelectorAll('#meth button').forEach(function (b) { b.onclick = function () { method = b.dataset.m; draw(); }; });
    $('#cancel').onclick = function () { m.remove(); };
    $('#ok').onclick = function () {
      var b = this; b.disabled = true; $('#perr').textContent = '';
      opts.submit(method, received).then(function (sale) { m.remove(); return opts.onDone(sale); }, function (e) {
        b.disabled = false; $('#perr').textContent = e.message; if (opts.onError) opts.onError(e);
      });
    };
    draw();
  }

  // ---------- ใบเสร็จ ----------
  function receiptHtml(sale) {
    var esc = U().esc, S = U().S, shop = S.shops.filter(function (s) { return s.id === sale.shop_id; })[0] || {};
    return '<div class="rcpt"><h4>' + esc(S.settings.school_name || '') + '</h4><div class="c">' + esc(shop.name || '') + '</div>' + (shop.receipt_header ? '<div class="c">' + esc(shop.receipt_header) + '</div>' : '') + '<hr>' +
      (sale.status === 'void' ? '<div class="void">ยกเลิกแล้ว</div>' : '') +
      '<div class="rw"><span>เลขที่ ' + esc(sale.bill_no) + '</span><span>' + fmtTime(sale.created_at) + '</span></div>' +
      '<div>ผู้ซื้อ: ' + esc(sale.customer_name || 'ไม่ระบุ') + '</div><hr>' +
      sale.items.map(function (i) { return '<div>' + esc(i.name) + '</div><div class="rw"><span>&nbsp;&nbsp;' + i.qty + ' × ' + money(i.unit_price) + '</span><span>' + money(i.line_total) + '</span></div>'; }).join('') + '<hr>' +
      '<div class="rw"><b>รวม</b><b>฿' + money(sale.total) + '</b></div><div class="rw"><span>' + METHOD[sale.method] + '</span><span></span></div>' +
      (sale.method === 'cash' ? '<div class="rw"><span>รับเงิน</span><span>' + money(sale.received) + '</span></div><div class="rw"><span>เงินทอน</span><span>' + money(sale.change) + '</span></div>' : '') +
      (sale.method === 'credit' ? '<div class="c">ค้างชำระ</div>' : '') + '<hr><div class="c">' + esc(shop.receipt_footer || 'ขอบคุณที่อุดหนุน') + '</div></div>';
  }
  function printReceipt(sale) {
    document.getElementById('print-area').innerHTML = receiptHtml(sale);
    window.print();
  }
  function receipt(sale, fresh) {
    var m = U().modal('<h2>' + (fresh ? 'ขายสำเร็จ' : 'ใบเสร็จ') + '</h2>' + (sale.method === 'cash' && fresh ? '<div class="card" style="text-align:center">เงินทอน<div class="big">฿' + money(sale.change) + '</div></div>' : '') +
      '<div class="card">' + receiptHtml(sale) + '</div><div class="acts"><button class="btn line" id="done">' + (fresh ? 'เสร็จสิ้น (ไม่พิมพ์)' : 'ปิด') + '</button><button class="btn" id="prt">พิมพ์ใบเสร็จ</button></div>');
    U().$('#done', m).onclick = function () { m.remove(); var q = U().$('#sq'); if (q) q.focus(); };
    U().$('#prt', m).onclick = function () { printReceipt(sale); };
    if (fresh && U().shopOpts().auto_print) printReceipt(sale);
  }

  window.PosSale = { payModal: payModal, receipt: receipt, pickCustomer: pickCustomer, fmtTime: fmtTime, uuid: uuid, METHOD: METHOD };

  // ---------- ยอดขาย / ยกเลิกบิล / ปิดกะ ----------
  var H = { date: '' };
  PosViews.sales = function () {
    var S = U().S, esc = U().esc, $ = U().$;
    if (!S.shopId) { $('#main').innerHTML = '<div class="warn">ยังไม่มีหน่วยงาน</div>'; return; }
    H.date = H.date || today();
    $('#main').innerHTML = '<div class="bar"><input type="date" id="hd" value="' + H.date + '" style="width:auto"><button class="btn line" id="shift">ปิดกะของฉัน</button></div><div id="hbody" class="muted">กำลังโหลด...</div>';
    $('#hd').onchange = function (e) { H.date = e.target.value || today(); PosViews.sales(); };
    $('#shift').onclick = shiftForm;
    U().api('sale.list', { shop_id: S.shopId, date: H.date }).then(function (r) {
      var t = r.totals;
      $('#hbody').outerHTML = '<div class="stat"><div>ยอดรวม<b>฿' + money(t.total) + '</b></div><div>เงินสด<b>฿' + money(t.cash) + '</b></div><div>โอน<b>฿' + money(t.transfer) + '</b></div><div>ขายเชื่อ<b>฿' + money(t.credit) + '</b></div><div>จำนวนบิล<b>' + t.count + (t.void_count ? ' <span class="muted">(ยกเลิก ' + t.void_count + ')</span>' : '') + '</b></div></div>' +
        (r.sales.length ? '<div class="tw"><table><tr><th>เวลา</th><th>เลขที่บิล</th><th>ผู้ซื้อ</th><th>ชำระ</th><th class="r">ยอด</th></tr>' + r.sales.map(function (s) {
          return '<tr class="click" data-id="' + esc(s.id) + '"' + (s.status === 'void' ? ' style="opacity:.5;text-decoration:line-through"' : '') + '><td>' + esc(s.created_at.slice(11, 16)) + '</td><td>' + esc(s.bill_no) + '</td><td>' + esc(s.customer_name || '-') + '</td><td>' + METHOD[s.method] + '</td><td class="r">' + money(s.total) + '</td></tr>';
        }).join('') + '</table></div>' : '<div class="card muted">ไม่มีรายการขายในวันนี้</div>');
      document.querySelectorAll('tr.click').forEach(function (tr) { tr.onclick = function () { U().api('sale.get', { id: tr.dataset.id }).then(billDetail, U().fail); }; });
    }, U().fail);
  };

  function billDetail(sale) {
    var esc = U().esc;
    var m = U().modal('<h2>บิล ' + esc(sale.bill_no) + '</h2><div class="card">' + receiptHtml(sale) + '</div>' +
      (sale.status === 'void' ? '<div class="warn">ยกเลิกเมื่อ ' + fmtTime(sale.void_at) + ' เหตุผล: ' + esc(sale.void_reason) + '</div>' : '') +
      (sale.status !== 'void' && U().isManager() ? '<div class="fld"><label>เหตุผลที่ยกเลิกบิล</label><input id="vr" placeholder="เช่น ลูกค้าคืนสินค้า กดผิด"></div><div class="err" id="verr"></div>' : '') +
      '<div class="acts"><button class="btn line" id="cancel">ปิด</button>' + (sale.status !== 'void' && U().isManager() ? '<button class="btn red" id="void">ยกเลิกบิล</button>' : '') + '<button class="btn" id="prt">พิมพ์ซ้ำ</button></div>');
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#prt', m).onclick = function () { printReceipt(sale); };
    var v = U().$('#void', m);
    if (v) v.onclick = function () {
      v.disabled = true;
      U().api('sale.void', { id: sale.id, reason: U().$('#vr', m).value }).then(function () { m.remove(); U().toast('ยกเลิกบิลแล้ว คืนสต๊อกเรียบร้อย'); return U().loadShopData(); }).then(PosViews.sales, function (e) { v.disabled = false; U().$('#verr', m).textContent = e.message; });
    };
  }

  function shiftForm() {
    U().api('shift.summary', { shop_id: U().S.shopId }).then(function (t) {
      var m = U().modal('<h2>ปิดกะ</h2><div class="muted">เฉพาะบิลของคุณ' + (t.from_at ? ' ตั้งแต่ ' + fmtTime(t.from_at) : ' (ยังไม่เคยปิดกะ)') + '</div>' +
        '<div class="stat" style="margin-top:10px"><div>จำนวนบิล<b>' + t.bill_count + '</b></div><div>เงินสด<b>฿' + money(t.cash_sales) + '</b></div><div>โอน<b>฿' + money(t.transfer_sales) + '</b></div><div>ขายเชื่อ<b>฿' + money(t.credit_sales) + '</b></div></div>' +
        '<div class="fld"><label>เงินสดที่ควรมี (ขายเงินสด' + (t.cash_payments ? ' + รับชำระหนี้ ฿' + money(t.cash_payments) : '') + (t.cash_other ? ' ' + (t.cash_other > 0 ? '+' : '−') + ' รายรับ/จ่ายอื่น ฿' + money(Math.abs(t.cash_other)) : '') + ')</label><input value="' + money(t.expected_cash) + '" disabled></div>' +
        '<div class="fld"><label>เงินสดที่นับได้จริง</label><input id="cc" type="number" min="0" step="0.01" inputmode="decimal"></div><div class="total"><span>ส่วนต่าง</span><span id="df">—</span></div>' +
        '<div class="fld"><label>หมายเหตุ</label><input id="sn"></div><div class="err" id="serr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="ok">ปิดกะ</button></div>');
      var cc = U().$('#cc', m);
      cc.oninput = function () { var d = U().$('#df', m); if (cc.value === '') { d.textContent = '—'; d.className = ''; return; } var x = Number(cc.value) - t.expected_cash; d.textContent = (x > 0 ? '+' : '') + money(x); d.className = x < 0 ? 'neg' : ''; };
      U().$('#cancel', m).onclick = function () { m.remove(); };
      U().$('#ok', m).onclick = function () {
        var b = this; b.disabled = true;
        U().api('shift.close', { shop_id: U().S.shopId, counted_cash: cc.value, note: U().$('#sn', m).value }).then(function (r) { m.remove(); U().toast('ปิดกะแล้ว ส่วนต่าง ' + money(r.diff) + ' บาท'); }, function (e) { b.disabled = false; U().$('#serr', m).textContent = e.message; });
      };
    }, U().fail);
  }
})();
