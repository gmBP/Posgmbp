/* POS gmBP - preorders.js : พรีออเดอร์ (เช่น บัตรนักเรียน) แจ้งความประสงค์ -> ดำเนินการ -> ตามมารับ -> รับของ+ชำระเงิน */
(function () {
  'use strict';
  window.PosViews = window.PosViews || {};
  function U() { return window.PosUI; }
  var V = { status: 'open', q: '', data: null };
  var REASONS = ['ทำบัตรครั้งแรก', 'บัตรหาย', 'บัตรชำรุด', 'เปลี่ยนชื่อ-สกุล/รูป', 'นักเรียนใหม่'];
  var ST = { ordered: 'รอดำเนินการ', processing: 'กำลังทำ', ready: 'พร้อมรับ', done: 'รับแล้ว', cancelled: 'ยกเลิก' };
  var FILTERS = [['open', 'ที่ยังค้าง'], ['ordered', 'รอดำเนินการ'], ['processing', 'กำลังทำ'], ['ready', 'พร้อมรับ'], ['done', 'รับแล้ว'], ['cancelled', 'ยกเลิก']];

  function tagCls(s) { return s === 'ready' ? 'tag low' : s === 'cancelled' ? 'tag out' : 'tag'; }
  function dayNum(iso) { return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function waitDays(po) { var from = po.ready_at || po.created_at; return Math.max(0, Math.round(dayNum(todayStr()) - dayNum(from))); }
  function itemsText(po) { return po.items.map(function (i) { return i.name + (i.qty > 1 ? ' ×' + i.qty : ''); }).join(', '); }
  function priceOf(p, type) { return type === 'teacher' ? p.price_teacher : p.price_student; }
  function estimate(po) {
    return po.items.reduce(function (t, i) { var p = U().S.products.filter(function (x) { return x.product_id === i.product_id || x.id === i.product_id; })[0]; return t + (p ? priceOf(p, po.customer_type) * i.qty : 0); }, 0);
  }

  PosViews.preorders = function () {
    var $ = U().$, esc = U().esc;
    if (!U().S.shopId) { $('#main').innerHTML = '<div class="warn">ยังไม่มีหน่วยงาน</div>'; return; }
    $('#main').innerHTML = '<div class="bar"><input class="grow" id="pq" type="search" placeholder="ค้นหาชื่อ ชั้น เบอร์โทร หรือเลขที่" value="' + esc(V.q) + '" autocomplete="off"><button class="btn" id="add">+ รับพรีออเดอร์</button><button class="btn line" id="prt">พิมพ์รายชื่อตามรับ</button></div>' +
      '<div class="chips" id="flt" style="margin-bottom:12px"></div><div id="pbody" class="muted">กำลังโหลด...</div>';
    var t; $('#pq').oninput = function (e) { V.q = e.target.value; clearTimeout(t); t = setTimeout(load, 250); };
    $('#add').onclick = function () { createForm(); };
    $('#prt').onclick = printList;
    load();
  };

  function load() {
    U().api('preorder.list', { shop_id: U().S.shopId, status: V.status, q: V.q }).then(function (r) {
      V.data = r; draw();
    }, U().fail);
  }

  function draw() {
    var esc = U().esc, $ = U().$, r = V.data, body = $('#pbody'); if (!body) return;
    $('#flt').innerHTML = FILTERS.map(function (f) {
      var n = f[0] === 'open' ? r.counts.ordered + r.counts.processing + r.counts.ready : r.counts[f[0]];
      return '<button data-s="' + f[0] + '" class="' + (V.status === f[0] ? 'on' : '') + '">' + f[1] + (n !== undefined ? ' (' + n + ')' : '') + '</button>';
    }).join('');
    $('#flt').querySelectorAll('button').forEach(function (b) { b.onclick = function () { V.status = b.dataset.s; load(); }; });
    body.className = '';
    body.innerHTML = r.preorders.length ? '<div class="tw"><table><tr><th>เลขที่</th><th>ผู้ซื้อ</th><th>รายการ</th><th>สถานะ</th></tr>' + r.preorders.map(function (po) {
      var wait = po.status === 'ready' ? '<div class="muted">รอมา ' + waitDays(po) + ' วัน' + (po.follow_count ? ' · ตามแล้ว ' + po.follow_count + ' ครั้ง' : '') + '</div>' : '';
      return '<tr class="click" data-id="' + esc(po.id) + '"><td>' + esc(po.order_no.split('-').slice(-2).join('-')) + '</td><td>' + esc(po.customer_name) + '<div class="muted">' + esc(po.group_name) + (po.contact_phone ? ' · โทร ' + esc(po.contact_phone) : '') + '</div></td><td>' + esc(itemsText(po)) + (po.reason ? '<div class="muted">เหตุผล: ' + esc(po.reason) + '</div>' : '') + '</td><td><span class="' + tagCls(po.status) + '">' + ST[po.status] + '</span>' + wait + '</td></tr>';
    }).join('') + '</table></div>' : '<div class="card muted">ไม่มีรายการ' + (V.status === 'open' && !V.q ? ' กด "+ รับพรีออเดอร์" เพื่อเริ่ม' : '') + '</div>';
    body.querySelectorAll('tr.click').forEach(function (tr) { tr.onclick = function () { detail(tr.dataset.id); }; });
  }

  // ---------- รับพรีออเดอร์ ----------
  function createForm(keep) {
    var esc = U().esc, S = U().S, cust = null, lines = keep ? keep.slice() : [], reqId = PosSale.uuid(), pq = '';
    var m = U().modal('<h2>รับพรีออเดอร์</h2>' +
      '<div class="bar"><span class="grow">ผู้ซื้อ: <b id="cn">ยังไม่เลือก</b></span><button class="btn line sm" id="pick">เลือกผู้ซื้อ</button></div>' +
      '<div class="fld"><label>เลือกสินค้า/บริการ</label><input id="ps" type="search" placeholder="ค้นหาชื่อ เช่น บัตร" autocomplete="off"></div><div id="res" class="chips" style="margin-bottom:10px"></div>' +
      '<div id="ln"></div>' +
      '<div class="fld" style="margin-top:10px"><label>เหตุผล (ถ้ามี)</label><div class="chips" id="rs" style="margin-bottom:6px">' + REASONS.map(function (r) { return '<button type="button">' + r + '</button>'; }).join('') + '</div><input id="rn" placeholder="เช่น บัตรหาย บัตรชำรุด นักเรียนใหม่" maxlength="200"></div>' +
      '<div class="fld"><label>เบอร์โทรติดต่อกลับ</label><input id="tel" type="tel" inputmode="tel" placeholder="เช่น 081-234-5678" autocomplete="off"></div>' +
      '<div class="fld"><label>หมายเหตุ</label><input id="nt" placeholder="เช่น ถ่ายรูปแล้ว ส่งรูปเอง"></div><div class="err" id="perr"></div>' +
      '<div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn line" id="saveNext">บันทึก + คนถัดไป</button><button class="btn" id="save">บันทึก</button></div>');
    var $ = function (s) { return U().$(s, m); };
    function pname(id) { var p = S.products.filter(function (x) { return x.id === id; })[0]; return p ? p.name : ''; }
    function drawRes() {
      var q = pq.toLowerCase();
      var list = S.products.filter(function (p) { return p.active && (!q || p.name.toLowerCase().indexOf(q) >= 0 || p.barcode.toLowerCase().indexOf(q) >= 0); })
        .sort(function (a, b) { return (b.no_stock ? 1 : 0) - (a.no_stock ? 1 : 0); }).slice(0, 8);
      $('#res').innerHTML = list.map(function (p) { return '<button data-id="' + esc(p.id) + '">' + esc(p.name) + '</button>'; }).join('') || '<span class="muted">ไม่พบสินค้า</span>';
      $('#res').querySelectorAll('button').forEach(function (b) { b.onclick = function () { var l = lines.filter(function (x) { return x.product_id === b.dataset.id; })[0]; if (l) l.qty++; else lines.push({ product_id: b.dataset.id, qty: 1 }); drawLines(); }; });
    }
    function drawLines() {
      $('#ln').innerHTML = lines.length ? lines.map(function (l) {
        return '<div class="line-i"><div>' + esc(pname(l.product_id)) + '</div><div class="qty"><button data-d="-1" data-id="' + esc(l.product_id) + '">−</button><b>' + l.qty + '</b><button data-d="1" data-id="' + esc(l.product_id) + '">+</button></div></div>';
      }).join('') : '<div class="muted">ยังไม่ได้เลือกสินค้า</div>';
      $('#ln').querySelectorAll('.qty button').forEach(function (b) {
        b.onclick = function () { var l = lines.filter(function (x) { return x.product_id === b.dataset.id; })[0]; l.qty += Number(b.dataset.d); if (l.qty < 1) lines = lines.filter(function (x) { return x !== l; }); drawLines(); };
      });
    }
    $('#ps').oninput = function (e) { pq = e.target.value; drawRes(); };
    m.querySelectorAll('#rs button').forEach(function (b) { b.onclick = function () { $('#rn').value = b.textContent; }; });
    $('#pick').onclick = function () { PosSale.pickCustomer(function (c) { cust = c; $('#cn').textContent = c ? c.name + (c.group_name ? ' (' + c.group_name + ')' : '') : 'ยังไม่เลือก'; }); };
    $('#cancel').onclick = function () { m.remove(); };
    function save(next) {
      $('#perr').textContent = '';
      if (!cust) { $('#perr').textContent = 'กรุณาเลือกผู้ซื้อ'; return; }
      var btns = m.querySelectorAll('.acts button'); btns.forEach(function (b) { b.disabled = true; });
      U().api('preorder.create', { shop_id: S.shopId, request_id: reqId, customer_id: cust.id, items: lines, note: $('#nt').value, reason: $('#rn').value, contact_phone: $('#tel').value }).then(function (po) {
        m.remove(); U().toast('รับพรีออเดอร์ ' + po.order_no + ' แล้ว'); load(); if (next) createForm(lines);
      }, function (e) { btns.forEach(function (b) { b.disabled = false; }); $('#perr').textContent = e.message; });
    }
    $('#save').onclick = function () { save(false); };
    $('#saveNext').onclick = function () { save(true); };
    drawRes(); drawLines();
  }

  // ---------- รายละเอียด / เปลี่ยนสถานะ / ตามรับ / รับของ ----------
  function detail(id) {
    U().api('preorder.get', { id: id }).then(function (po) {
      var esc = U().esc, open = po.status !== 'done' && po.status !== 'cancelled';
      var LOGT = { edit: 'แก้ไข', create: 'รับเรื่อง', status: 'เปลี่ยนสถานะ', follow: 'ติดตาม', done: 'รับของ', cancel: 'ยกเลิก' };
      var m = U().modal('<h2>' + esc(po.order_no) + '</h2><div class="muted">' + esc(po.customer_name) + (po.group_name ? ' · ' + esc(po.group_name) : '') + ' · <span class="' + tagCls(po.status) + '">' + ST[po.status] + '</span></div>' +
        '<div class="card" style="margin-top:10px">' + po.items.map(function (i) { return '<div class="rw" style="display:flex;justify-content:space-between"><span>' + esc(i.name) + '</span><b>× ' + i.qty + '</b></div>'; }).join('') +
        (open ? '<div class="muted" style="margin-top:6px">ประมาณ ฿' + U().baht(estimate(po)) + ' (ราคาปัจจุบัน ชำระตอนรับของ)</div>' : '') + (po.note ? '<div class="muted">หมายเหตุ: ' + esc(po.note) + '</div>' : '') + '</div>' +
        '<div class="card"><div>เหตุผล: <b>' + esc(po.reason || '-') + '</b></div><div>โทรกลับ: ' + (po.contact_phone ? '<a href="tel:' + esc(po.contact_phone) + '"><b>' + esc(po.contact_phone) + '</b></a>' : '<span class="neg">ยังไม่มีเบอร์ติดต่อ</span>') + '</div>' +
        (open ? '<div class="row2" style="margin-top:10px"><div class="fld"><label>แก้เหตุผล</label><input id="ereason" value="' + esc(po.reason) + '" maxlength="200"></div><div class="fld"><label>แก้เบอร์โทร</label><input id="ephone" type="tel" inputmode="tel" value="' + esc(po.contact_phone) + '"></div></div><button class="btn line sm" id="esave">บันทึกการแก้ไข</button>' : '') + '</div>' +
        (po.status === 'cancelled' ? '<div class="warn">ยกเลิก: ' + esc(po.cancel_reason) + '</div>' : '') +
        (open ? '<div class="fld"><label>บันทึกการติดตาม / เหตุผลที่ยกเลิก</label><input id="nt" placeholder="เช่น ฝากครูประจำชั้นแจ้งแล้ว"></div>' : '') +
        '<div class="err" id="derr"></div><div class="bar" id="acts"></div>' +
        '<div class="muted" style="margin:8px 0 4px">ประวัติ</div>' + po.log.slice().reverse().map(function (l) { return '<div class="muted">' + PosSale.fmtTime(l.at) + ' · ' + (LOGT[l.type] || l.type) + (l.note ? ': ' + esc(l.note) : '') + '</div>'; }).join('') +
        '<div class="acts"><button class="btn line" id="close">ปิด</button></div>');
      var $ = function (s) { return U().$(s, m); }, acts = $('#acts');
      function btn(label, cls, fn) { var b = document.createElement('button'); b.className = 'btn ' + cls + ' sm'; b.textContent = label; b.onclick = function () { b.disabled = true; $('#derr').textContent = ''; fn(b); }; acts.appendChild(b); }
      function done(msg) { m.remove(); if (msg) U().toast(msg); load(); }
      function err(b) { return function (e) { b.disabled = false; $('#derr').textContent = e.message; }; }
      function setStatus(status, label) { return function (b) { U().api('preorder.status', { id: po.id, status: status, reason: $('#nt') ? $('#nt').value : '' }).then(function () { done(label); }, err(b)); }; }
      if (po.status === 'ordered') { btn('เริ่มดำเนินการ', '', setStatus('processing', 'เริ่มดำเนินการแล้ว')); btn('พร้อมรับ', 'line', setStatus('ready', 'พร้อมรับแล้ว')); }
      if (po.status === 'processing') { btn('พร้อมรับ', '', setStatus('ready', 'พร้อมรับแล้ว')); btn('กลับเป็นรอดำเนินการ', 'line', setStatus('ordered', 'ปรับสถานะแล้ว')); }
      if (po.status === 'ready') {
        btn('รับสินค้า + ชำระเงิน', '', function (b) { b.disabled = false; m.remove(); pickup(po); });
        btn('กลับไปกำลังทำ', 'line', setStatus('processing', 'ปรับสถานะแล้ว'));
      }
      if (open) {
        btn('บันทึกการติดตาม', 'line', function (b) { U().api('preorder.follow', { id: po.id, note: $('#nt').value }).then(function () { done('บันทึกการติดตามแล้ว'); }, err(b)); });
        btn('ยกเลิก', 'red', setStatus('cancelled', 'ยกเลิกแล้ว'));
      }
      if (po.status === 'done' && po.sale_id) btn('ดูใบเสร็จ', 'line', function (b) { U().api('sale.get', { id: po.sale_id }).then(function (s) { m.remove(); PosSale.receipt(s, false); }, err(b)); });
      if ($('#esave')) $('#esave').onclick = function () {
        var b = this; b.disabled = true; $('#derr').textContent = '';
        U().api('preorder.update', { id: po.id, reason: $('#ereason').value, contact_phone: $('#ephone').value }).then(function () { done('บันทึกการแก้ไขแล้ว'); }, err(b));
      };
      $('#close').onclick = function () { m.remove(); };
    }, U().fail);
  }

  function pickup(po) {
    U().api('customer.list', { q: po.customer_name }).then(function (list) {
      var cust = list.filter(function (c) { return c.id === po.customer_id; })[0] || { name: po.customer_name, type: po.customer_type, balance: 0 };
      PosSale.payModal({
        total: estimate(po), cust: cust,
        submit: function (method, received) { return U().api('preorder.pickup', { id: po.id, method: method, received: received }).then(function (r) { return r.sale; }); },
        onDone: function (sale) { U().toast('รับสินค้าเรียบร้อย'); U().loadShopData().then(function () { PosSale.receipt(sale, true); load(); }); }
      });
    }, U().fail);
  }

  // ---------- พิมพ์รายชื่อตามรับ ----------
  function printList() {
    var esc = U().esc;
    U().api('preorder.list', { shop_id: U().S.shopId, status: 'ready' }).then(function (r) {
      if (!r.preorders.length) return U().toast('ยังไม่มีรายการที่พร้อมรับ');
      var rows = r.preorders.slice().sort(function (a, b) { return a.group_name < b.group_name ? -1 : a.group_name > b.group_name ? 1 : a.customer_name < b.customer_name ? -1 : 1; });
      var td = 'style="border:1px solid #000;padding:4px 6px;font-size:13px"';
      document.getElementById('print-area').innerHTML = '<div style="font-family:\'IBM Plex Sans Thai\',sans-serif;color:#000"><h3 style="text-align:center;margin:0">รายชื่อผู้ที่ต้องมารับสินค้า</h3><div style="text-align:center;margin-bottom:8px">' + esc(U().S.settings.school_name || '') + ' · ' + PosSale.fmtTime(new Date().toISOString().slice(0, 10) + 'T00:00').slice(0, 10) + '</div>' +
        '<table style="width:100%;border-collapse:collapse"><tr><th ' + td + '>ที่</th><th ' + td + '>ชื่อ</th><th ' + td + '>ชั้น/ฝ่าย</th><th ' + td + '>รายการ</th><th ' + td + '>โทร</th><th ' + td + '>รอมา (วัน)</th><th ' + td + '>ตามแล้ว</th><th ' + td + '>รับแล้ว</th></tr>' +
        rows.map(function (po, i) { return '<tr><td ' + td + '>' + (i + 1) + '</td><td ' + td + '>' + esc(po.customer_name) + '</td><td ' + td + '>' + esc(po.group_name) + '</td><td ' + td + '>' + esc(itemsText(po)) + (po.reason ? ' (' + esc(po.reason) + ')' : '') + '</td><td ' + td + '>' + esc(po.contact_phone) + '</td><td ' + td + '>' + waitDays(po) + '</td><td ' + td + '>' + po.follow_count + '</td><td ' + td + '>&nbsp;</td></tr>'; }).join('') + '</table></div>';
      window.print();
    }, U().fail);
  }
})();
