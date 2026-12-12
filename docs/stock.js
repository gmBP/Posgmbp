/* POS gmBP - stock.js : รับสินค้าเข้า, นับสต๊อก, ปรับสต๊อก, ใกล้หมด, ประวัติ (ผู้จัดการ/ผู้ดูแล) */
(function () {
  'use strict';
  window.PosViews = window.PosViews || {};
  function U() { return window.PosUI; }
  var TYPE = { initial: 'ตั้งต้น', receive: 'รับเข้า', sale: 'ขาย', void: 'ยกเลิกบิล', adjust: 'ปรับ', count: 'นับสต๊อก', return: 'รับคืน' };
  var REASON = [['damaged', 'ชำรุด/เสียหาย'], ['lost', 'สูญหาย'], ['expired', 'หมดอายุ'], ['found', 'พบเพิ่ม'], ['other', 'อื่นๆ']];
  var V = { tab: 'low', rcv: [], rid: '', supplier: '', note: '', cnt: [], lab: [], cq: '', mtype: '', mv: [], aq: '' };

  PosViews.stock = function () {
    var $ = U().$, tabs = [['low', 'ใกล้หมด'], ['receive', 'รับเข้า'], ['count', 'นับสต๊อก'], ['adjust', 'ปรับ'], ['history', 'ประวัติ'], ['labels', 'ป้าย']];
    $('#main').innerHTML = '<div class="bar">' + tabs.map(function (t) { return '<button class="btn ' + (V.tab === t[0] ? '' : 'line') + ' sm" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="sbody"></div>';
    $('#main').querySelectorAll('button[data-t]').forEach(function (b) { b.onclick = function () { V.tab = b.dataset.t; PosViews.stock(); }; });
    ({ low: drawLow, receive: drawReceive, count: drawCount, adjust: drawAdjust, history: drawHistory, labels: drawLabels })[V.tab]();
  };

  function tracked() { return U().S.products.filter(function (p) { return p.active && !p.no_stock; }); }
  function byId(id) { return U().S.products.filter(function (p) { return p.id === id; })[0]; }
  function refresh() { return U().loadShopData(); }

  /** ช่องค้นหา/สแกนเลือกสินค้า: onPick(product) */
  function picker(el, onPick, hint, allItems) {
    var pool = function () { return allItems ? U().S.products.filter(function (p) { return p.active; }) : tracked(); };
    var esc = U().esc;
    el.innerHTML = '<div class="bar"><input class="grow" id="pk" type="search" placeholder="' + esc(hint || 'สแกน/พิมพ์ชื่อหรือบาร์โค้ด แล้วกด Enter') + '" autocomplete="off"><button class="btn" id="pkcam">' + U().ico('camera') + '</button></div><div id="pkres"></div>';
    var q = U().$('#pk'), res = U().$('#pkres');
    function find(text) {
      text = text.toLowerCase();
      return pool().filter(function (p) { return p.barcode.toLowerCase() === text; }).concat(
        pool().filter(function (p) { return p.barcode.toLowerCase() !== text && (p.name.toLowerCase().indexOf(text) >= 0 || p.barcode.toLowerCase().indexOf(text) >= 0); })).slice(0, 8);
    }
    q.oninput = function () {
      var t = q.value.trim(); if (!t) { res.innerHTML = ''; return; }
      var l = find(t);
      res.innerHTML = l.length ? '<div class="card" style="padding:6px">' + l.map(function (p) { return '<button class="btn line" style="width:100%;text-align:left;margin:3px 0" data-id="' + esc(p.id) + '">' + esc(p.name) + ' <span class="muted">คงเหลือ ' + p.stock + '</span></button>'; }).join('') + '</div>' : '<div class="muted">ไม่พบสินค้า</div>';
      res.querySelectorAll('button[data-id]').forEach(function (b) { b.onclick = function () { q.value = ''; res.innerHTML = ''; onPick(byId(b.dataset.id)); }; });
    };
    q.onkeydown = function (e) {
      if (e.key !== 'Enter') return;
      var t = q.value.trim(), l = find(t); if (!t) return;
      if (l.length === 1 || (l[0] && l[0].barcode.toLowerCase() === t.toLowerCase())) { q.value = ''; res.innerHTML = ''; onPick(l[0]); } else if (!l.length) U().toast('ไม่พบสินค้า ' + t);
    };
    U().$('#pkcam').onclick = function () {
      PosScan.open({ title: 'สแกนสินค้า', continuous: true, onCode: function (code) {
        var p = pool().filter(function (x) { return x.barcode === code; })[0];
        if (!p) return 'ไม่พบสินค้า ' + code;
        onPick(p); return p.name;
      } });
    };
    if (window.matchMedia('(hover:hover)').matches) q.focus();
  }

  // ---------- ใกล้หมด ----------
  function drawLow() {
    var $ = U().$, esc = U().esc;
    $('#sbody').innerHTML = '<div class="muted">กำลังโหลด...</div>';
    U().api('stock.low', { shop_id: U().S.shopId }).then(function (l) {
      if (!$('#sbody')) return;
      $('#sbody').innerHTML = l.length ? '<div class="tw"><table><tr><th>สินค้า</th><th class="r">เหลือ</th><th class="r">จุดสั่งซื้อ</th><th></th></tr>' + l.map(function (p) {
        return '<tr><td>' + esc(p.name) + '</td><td class="r"><span class="tag ' + (p.stock <= 0 ? 'out' : 'low') + '">' + p.stock + '</span></td><td class="r">' + p.reorder_level + '</td><td class="r"><button class="btn sm" data-id="' + esc(p.id) + '">รับเข้า</button></td></tr>';
      }).join('') + '</table></div>' : '<div class="card muted">ไม่มีสินค้าใกล้หมด</div>';
      $('#sbody').querySelectorAll('button[data-id]').forEach(function (b) { b.onclick = function () { addRcv(byId(b.dataset.id)); V.tab = 'receive'; PosViews.stock(); }; });
    }, U().fail);
  }

  // ---------- รับเข้า ----------
  function addRcv(p) {
    if (!p) return;
    var l = V.rcv.filter(function (x) { return x.id === p.id; })[0];
    if (l) l.qty++; else V.rcv.push({ id: p.id, qty: 1, cost: '' });
  }
  function drawReceive() {
    var $ = U().$, esc = U().esc;
    if (!V.rid) V.rid = PosSale.uuid();
    $('#sbody').innerHTML = '<div id="pkbox"></div><div id="rl"></div>' +
      '<div class="row2"><div class="fld"><label>ผู้จัดจำหน่าย/ที่มา (ถ้ามี)</label><input id="sup" value="' + esc(V.supplier) + '"></div><div class="fld"><label>หมายเหตุ/เลขใบส่งของ</label><input id="snote" value="' + esc(V.note) + '"></div></div>' +
      '<div class="acts"><button class="btn line" id="rclr">ล้างรายการ</button><button class="btn" id="rsave">บันทึกรับเข้า</button></div>';
    picker($('#pkbox'), function (p) { addRcv(p); lines(); });
    function lines() {
      var el = $('#rl'); if (!el) return;
      el.innerHTML = V.rcv.length ? '<div class="tw"><table><tr><th>สินค้า</th><th>จำนวน</th><th>ต้นทุน/หน่วย</th><th></th></tr>' + V.rcv.map(function (l, i) {
        var p = byId(l.id) || { name: '?', cost: 0 };
        return '<tr><td>' + esc(p.name) + '<div class="muted">มี ' + (p.stock || 0) + ' · ต้นทุนเดิม ' + U().baht(p.cost) + '</div></td><td><input type="number" min="1" step="1" inputmode="numeric" style="width:76px" data-q="' + i + '" value="' + l.qty + '"></td>' +
          '<td><input type="number" min="0" step="0.01" inputmode="decimal" style="width:84px" placeholder="ไม่เปลี่ยน" data-c="' + i + '" value="' + esc(l.cost) + '"></td><td><button class="btn line sm" data-x="' + i + '">ลบ</button></td></tr>';
      }).join('') + '</table></div>' : '<div class="card muted">ยังไม่มีรายการ สแกนหรือค้นหาสินค้าที่รับเข้า</div>';
      el.querySelectorAll('input[data-q]').forEach(function (i) { i.oninput = function () { V.rcv[i.dataset.q].qty = i.value; }; });
      el.querySelectorAll('input[data-c]').forEach(function (i) { i.oninput = function () { V.rcv[i.dataset.c].cost = i.value; }; });
      el.querySelectorAll('button[data-x]').forEach(function (b) { b.onclick = function () { V.rcv.splice(b.dataset.x, 1); lines(); }; });
    }
    lines();
    $('#sup').oninput = function (e) { V.supplier = e.target.value; };
    $('#snote').oninput = function (e) { V.note = e.target.value; };
    $('#rclr').onclick = function () { V.rcv = []; V.rid = ''; V.supplier = V.note = ''; PosViews.stock(); };
    $('#rsave').onclick = function () {
      if (!V.rcv.length) return U().toast('ยังไม่มีรายการ');
      var b = $('#rsave'); b.disabled = true;
      U().api('stock.receive', { shop_id: U().S.shopId, request_id: V.rid, supplier: V.supplier, note: V.note,
        items: V.rcv.map(function (l) { return { product_id: l.id, qty: Number(l.qty), cost: l.cost === '' ? '' : Number(l.cost) }; }) }).then(function (r) {
        U().toast(r.duplicate ? 'บันทึกไปแล้ว (ไม่บวกซ้ำ)' : 'รับเข้าแล้ว ' + r.lines + ' รายการ');
        V.rcv = []; V.rid = ''; V.supplier = V.note = '';
        return refresh();
      }).then(function () { PosViews.stock(); }, function (e) { b.disabled = false; U().fail(e); });
    };
  }

  // ---------- นับสต๊อก ----------
  function drawCount() {
    var $ = U().$, esc = U().esc;
    $('#sbody').innerHTML = '<div class="muted" style="margin-bottom:6px">สแกน/ค้นหาสินค้าแล้วกรอกจำนวนที่นับได้จริง หรือกด "เพิ่มทั้งหมด" ระบบจะแสดงผลต่างให้ตรวจก่อนบันทึก</div><div id="pkbox"></div><div id="cl"></div>' +
      '<div class="acts"><button class="btn line" id="call">เพิ่มทั้งหมด</button><button class="btn line" id="cclr">ล้าง</button><button class="btn" id="cchk">ตรวจผลต่าง</button></div>';
    picker($('#pkbox'), function (p) { if (!V.cnt.some(function (x) { return x.id === p.id; })) V.cnt.push({ id: p.id, counted: '' }); lines(true, p.id); });
    function lines(focusNew, fid) {
      var el = $('#cl'); if (!el) return;
      el.innerHTML = V.cnt.length ? '<div class="tw"><table><tr><th>สินค้า</th><th class="r">ในระบบ</th><th>นับได้</th><th></th></tr>' + V.cnt.map(function (l, i) {
        var p = byId(l.id) || { name: '?', stock: 0 };
        return '<tr><td>' + esc(p.name) + '</td><td class="r">' + p.stock + '</td><td><input type="number" min="0" step="1" inputmode="numeric" style="width:84px" data-n="' + i + '" data-id="' + esc(l.id) + '" value="' + esc(l.counted) + '"></td><td><button class="btn line sm" data-x="' + i + '">ลบ</button></td></tr>';
      }).join('') + '</table></div>' : '<div class="card muted">ยังไม่มีรายการ</div>';
      el.querySelectorAll('input[data-n]').forEach(function (i) { i.oninput = function () { V.cnt[i.dataset.n].counted = i.value; }; });
      el.querySelectorAll('button[data-x]').forEach(function (b) { b.onclick = function () { V.cnt.splice(b.dataset.x, 1); lines(); }; });
      if (focusNew) { var f = el.querySelector('input[data-id="' + fid + '"]'); if (f) f.focus(); }
    }
    lines();
    $('#call').onclick = function () { tracked().forEach(function (p) { if (!V.cnt.some(function (x) { return x.id === p.id; })) V.cnt.push({ id: p.id, counted: '' }); }); lines(); };
    $('#cclr').onclick = function () { V.cnt = []; lines(); };
    $('#cchk').onclick = function () {
      var items = V.cnt.filter(function (l) { return l.counted !== ''; }).map(function (l) { return { product_id: l.id, counted: Number(l.counted) }; });
      if (!items.length) return U().toast('ยังไม่ได้กรอกจำนวนที่นับ');
      U().api('stock.count', { shop_id: U().S.shopId, counts: items, dry_run: true }).then(function (r) { confirmCount(items, r); }, U().fail);
    };
  }

  function confirmCount(items, r) {
    var esc = U().esc, diffs = r.rows.filter(function (x) { return x.diff !== 0; });
    var m = U().modal('<h2>ผลการนับสต๊อก</h2><div class="muted">นับ ' + r.rows.length + ' รายการ · ไม่ตรงกับระบบ ' + diffs.length + ' รายการ</div>' +
      (diffs.length ? '<div class="tw"><table><tr><th>สินค้า</th><th class="r">ระบบ</th><th class="r">นับได้</th><th class="r">ผลต่าง</th></tr>' + diffs.map(function (x) {
        return '<tr><td>' + esc(x.name) + '</td><td class="r">' + x.system + '</td><td class="r">' + x.counted + '</td><td class="r ' + (x.diff < 0 ? 'neg' : '') + '">' + (x.diff > 0 ? '+' : '') + x.diff + '</td></tr>';
      }).join('') + '</table></div>' : '<div class="card">ตรงกับระบบทุกรายการ</div>') +
      '<div class="fld"><label>หมายเหตุ (ถ้ามี)</label><input id="cnote" placeholder="เช่น นับสิ้นเดือน"></div>' +
      '<div class="acts"><button class="btn line" id="cn">กลับไปแก้</button><button class="btn" id="cy">' + (diffs.length ? 'ยืนยัน ปรับตามที่นับ' : 'เสร็จสิ้น') + '</button></div>');
    m.querySelector('#cn').onclick = function () { m.remove(); };
    m.querySelector('#cy').onclick = function () {
      if (!diffs.length) { m.remove(); V.cnt = []; PosViews.stock(); return; }
      this.disabled = true;
      U().api('stock.count', { shop_id: U().S.shopId, counts: items, note: m.querySelector('#cnote').value }).then(function (x) {
        m.remove(); U().toast('ปรับสต๊อก ' + x.changed + ' รายการแล้ว'); V.cnt = []; return refresh();
      }).then(function () { PosViews.stock(); }, function (e) { m.remove(); U().fail(e); });
    };
  }

  // ---------- ปรับสต๊อก ----------
  function drawAdjust() {
    var $ = U().$;
    $('#sbody').innerHTML = '<div class="muted" style="margin-bottom:6px">ใช้เมื่อของชำรุด สูญหาย หมดอายุ หรือพบของเพิ่ม (ต้องระบุเหตุผล)</div><div id="pkbox"></div>';
    picker($('#pkbox'), adjustForm);
  }
  function adjustForm(p) {
    var esc = U().esc;
    var m = U().modal('<h2>ปรับสต๊อก: ' + esc(p.name) + '</h2><div class="muted">ตอนนี้มี ' + p.stock + ' ' + esc(p.unit) + '</div>' +
      '<div class="row2"><div class="fld"><label>ปรับเพิ่ม (+) / ลด (−)</label><input id="aq" type="number" step="1" inputmode="numeric" placeholder="เช่น -2"></div>' +
      '<div class="fld"><label>เหตุผล</label><select id="ar">' + REASON.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join('') + '</select></div></div>' +
      '<div class="fld"><label>หมายเหตุ</label><input id="an"></div><div class="acts"><button class="btn line" id="ax">ยกเลิก</button><button class="btn" id="ay">บันทึก</button></div>');
    m.querySelector('#ax').onclick = function () { m.remove(); };
    m.querySelector('#ay').onclick = function () {
      var q = Number(m.querySelector('#aq').value); if (!q) return U().toast('กรอกจำนวนที่ปรับ');
      this.disabled = true;
      U().api('stock.adjust', { shop_id: U().S.shopId, product_id: p.id, qty: q, reason: m.querySelector('#ar').value, note: m.querySelector('#an').value }).then(function (r) {
        m.remove(); U().toast(r.name + ' ' + r.before + ' → ' + r.after); return refresh();
      }).then(function () { PosViews.stock(); }, function (e) { m.querySelector('#ay').disabled = false; U().fail(e); });
    };
  }

  // ---------- ป้ายบาร์โค้ด (พิมพ์ A4 ตัดเอง) ----------
  function drawLabels() {
    var $ = U().$, esc = U().esc;
    $('#sbody').innerHTML = '<div class="muted" style="margin-bottom:6px">เลือกสินค้าที่จะพิมพ์ป้ายพร้อมจำนวนดวง พิมพ์ลงกระดาษ A4 ธรรมดา 24 ดวง/แผ่น (3 คอลัมน์ x 8 แถว) แล้วตัดตามเส้นประ</div><div id="pkbox"></div><div id="ll"></div>' +
      '<div class="acts"><button class="btn line" id="lall">เพิ่มทั้งหมด</button><button class="btn line" id="lclr">ล้าง</button><button class="btn" id="lprint">พิมพ์ป้าย</button></div>';
    picker($('#pkbox'), function (p) { var l = V.lab.filter(function (x) { return x.id === p.id; })[0]; if (l) l.n++; else V.lab.push({ id: p.id, n: 1 }); lines(); }, 'สแกน/พิมพ์ชื่อหรือบาร์โค้ดของสินค้า', true);
    function lines() {
      var el = $('#ll'); if (!el) return;
      var total = V.lab.reduce(function (t, l) { return t + (Number(l.n) || 0); }, 0);
      el.innerHTML = V.lab.length ? '<div class="tw"><table><tr><th>สินค้า</th><th>จำนวนดวง</th><th></th></tr>' + V.lab.map(function (l, i) {
        var p = byId(l.id) || { name: '?', barcode: '' };
        return '<tr><td>' + esc(p.name) + '<div class="muted">' + esc(p.barcode) + '</div></td><td><input type="number" min="1" max="200" step="1" inputmode="numeric" style="width:76px" data-n="' + i + '" value="' + l.n + '"></td><td><button class="btn line sm" data-x="' + i + '">ลบ</button></td></tr>';
      }).join('') + '</table></div><div class="muted">รวม ' + total + ' ดวง ประมาณ ' + Math.ceil(total / 24) + ' แผ่น</div>' : '<div class="card muted">ยังไม่มีรายการ</div>';
      el.querySelectorAll('input[data-n]').forEach(function (i) { i.oninput = function () { V.lab[i.dataset.n].n = i.value; }; });
      el.querySelectorAll('button[data-x]').forEach(function (b) { b.onclick = function () { V.lab.splice(b.dataset.x, 1); lines(); }; });
    }
    lines();
    $('#lall').onclick = function () { U().S.products.filter(function (p) { return p.active; }).forEach(function (p) { if (!V.lab.some(function (x) { return x.id === p.id; })) V.lab.push({ id: p.id, n: 1 }); }); lines(); };
    $('#lclr').onclick = function () { V.lab = []; lines(); };
    $('#lprint').onclick = function () {
      var cells = [];
      V.lab.forEach(function (l) { var p = byId(l.id); var n = Math.min(Math.max(Math.floor(Number(l.n)) || 0, 0), 200); for (var k = 0; k < n; k++) if (p) cells.push(p); });
      if (!cells.length) return U().toast('ยังไม่มีป้ายที่จะพิมพ์');
      var bad = cells.filter(function (p) { try { PosBarcode.encode(p.barcode); return false; } catch (e) { return true; } })[0];
      if (bad) return U().toast('บาร์โค้ดของ "' + bad.name + '" มีอักขระที่พิมพ์เป็นแท่งไม่ได้ แก้ที่หน้าสินค้าก่อน');
      document.getElementById('print-area').innerHTML = '<div class="lblpage">' + cells.map(function (p) {
        return '<div class="lbl"><div class="ln">' + esc(p.name) + '</div>' + PosBarcode.svg(p.barcode, { module: 2, height: 46 }) + '<div class="lp">฿' + U().baht(p.price_student) + '</div></div>';
      }).join('') + '</div>';
      document.body.classList.add('print-labels');
      var done = function () { document.body.classList.remove('print-labels'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); window.print();
    };
  }

  // ---------- ประวัติ ----------
  function drawHistory() {
    var $ = U().$, esc = U().esc;
    $('#sbody').innerHTML = '<div class="bar"><select id="mt" style="width:auto"><option value="">ทุกประเภท</option>' + Object.keys(TYPE).map(function (k) { return '<option value="' + k + '"' + (V.mtype === k ? ' selected' : '') + '>' + TYPE[k] + '</option>'; }).join('') + '</select></div><div id="mv" class="muted">กำลังโหลด...</div>';
    $('#mt').onchange = function (e) { V.mtype = e.target.value; drawHistory(); };
    U().api('stock.movements', { shop_id: U().S.shopId, type: V.mtype, limit: 200 }).then(function (l) {
      var el = $('#mv'); if (!el) return; el.className = '';
      el.innerHTML = l.length ? '<div class="tw"><table><tr><th>เวลา</th><th>สินค้า</th><th>ประเภท</th><th class="r">จำนวน</th></tr>' + l.map(function (m) {
        return '<tr><td>' + esc(PosSale.fmtTime(m.created_at)) + '</td><td>' + esc(m.name) + (m.note ? '<div class="muted">' + esc(m.note) + '</div>' : '') + '</td><td>' + (TYPE[m.type] || esc(m.type)) + '</td><td class="r ' + (m.qty < 0 ? 'neg' : '') + '">' + (m.qty > 0 ? '+' : '') + m.qty + '</td></tr>';
      }).join('') + '</table></div>' : '<div class="card muted">ยังไม่มีรายการ</div>';
    }, U().fail);
  }
})();
