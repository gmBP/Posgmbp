/* POS gmBP - account.js : บัญชี (สรุป, ลูกหนี้/รับชำระหนี้, ประวัติรับชำระ, รายรับ-รายจ่ายอื่น) */
(function () {
  'use strict';
  window.PosViews = window.PosViews || {};
  function U() { return window.PosUI; }
  var V = { tab: 'debt', from: '', to: '', q: '', pfrom: '', pto: '' };
  var METHOD = { cash: 'เงินสด', transfer: 'โอน' };
  var EXP = ['ซื้อสินค้า', 'ค่าขนส่ง', 'วัสดุอุปกรณ์', 'ค่าใช้จ่ายอื่น'], INC = ['เงินสนับสนุน', 'รายได้อื่น'];

  function today() { var d = new Date(Date.now() + 7 * 3600e3); return d.toISOString().slice(0, 10); }
  function monthStart() { return today().slice(0, 8) + '01'; }
  function money(n) { return U().baht(n); }
  function thDate(d) { return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + (Number(d.slice(0, 4)) + 543); }
  function shopId() { return U().S.shopId; }

  PosViews.account = function () {
    var $ = U().$, tabs = [['debt', 'ลูกหนี้'], ['pay', 'ประวัติรับชำระ']];
    if (U().isManager()) tabs.unshift(['sum', 'สรุป']), tabs.push(['entry', 'รายรับ-จ่ายอื่น']);
    if (!tabs.some(function (t) { return t[0] === V.tab; })) V.tab = tabs[0][0];
    if (!V.from) { V.from = monthStart(); V.to = today(); V.pfrom = today(); V.pto = today(); }
    $('#main').innerHTML = '<div class="bar">' + tabs.map(function (t) { return '<button class="btn ' + (V.tab === t[0] ? '' : 'line') + ' sm" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div id="abody"></div>';
    $('#main').querySelectorAll('button[data-t]').forEach(function (b) { b.onclick = function () { V.tab = b.dataset.t; PosViews.account(); }; });
    ({ sum: drawSum, debt: drawDebt, pay: drawPay, entry: drawEntry })[V.tab]();
  };

  // ---------- สรุป ----------
  function drawSum() {
    var $ = U().$;
    $('#abody').innerHTML = '<div class="bar"><input type="date" id="f" value="' + V.from + '" style="width:auto"><span>ถึง</span><input type="date" id="t" value="' + V.to + '" style="width:auto">' +
      '<button class="btn line sm" id="d1">วันนี้</button><button class="btn line sm" id="d2">เดือนนี้</button></div><div id="sres" class="muted">กำลังโหลด...</div>';
    function go() { V.from = $('#f').value; V.to = $('#t').value; load(); }
    $('#f').onchange = go; $('#t').onchange = go;
    $('#d1').onclick = function () { V.from = V.to = today(); drawSum(); };
    $('#d2').onclick = function () { V.from = monthStart(); V.to = today(); drawSum(); };
    load();
    function load() {
      if (!V.from || !V.to || V.from > V.to) { $('#sres').textContent = 'เลือกช่วงวันที่ให้ถูกต้อง'; return; }
      U().api('account.summary', { shop_id: shopId(), from: V.from, to: V.to }).then(function (r) {
        var el = $('#sres'); if (!el) return; el.className = '';
        var t = r.totals, esc = U().esc;
        el.innerHTML = '<div class="stat"><div>ยอดขาย (' + t.bills + ' บิล)<b>฿' + money(t.sales) + '</b></div><div>กำไรขั้นต้น<b>฿' + money(t.gross_profit) + '</b></div><div>ลูกหนี้ค้างทั้งหมด<b class="neg">฿' + money(r.outstanding_debt) + '</b><small class="muted">' + r.debtor_count + ' ราย</small></div></div>' +
          '<div class="card"><b>เงินที่ได้รับจริง (ขายเชื่อยังไม่นับ)</b><table><tr><th></th><th class="r">เงินสด</th><th class="r">โอน</th></tr>' +
          '<tr><td>ขาย</td><td class="r">' + money(t.cash_sales) + '</td><td class="r">' + money(t.transfer_sales) + '</td></tr>' +
          '<tr><td>รับชำระหนี้</td><td class="r">' + money(t.pay_cash) + '</td><td class="r">' + money(t.pay_transfer) + '</td></tr>' +
          '<tr><td>รายรับอื่น</td><td class="r">' + money(t.income_cash) + '</td><td class="r">' + money(t.income_transfer) + '</td></tr>' +
          '<tr><td>รายจ่ายอื่น</td><td class="r neg">−' + money(t.expense_cash) + '</td><td class="r neg">−' + money(t.expense_transfer) + '</td></tr>' +
          '<tr><td><b>สุทธิ</b></td><td class="r"><b>' + money(t.net_cash) + '</b></td><td class="r"><b>' + money(t.net_transfer) + '</b></td></tr></table>' +
          '<div class="total"><span>รวมสุทธิ</span><span>฿' + money(t.net_total) + '</span></div></div>' +
          (r.expense_by_category.length ? '<div class="card"><b>รายจ่ายอื่นแยกหมวด</b><table>' + r.expense_by_category.map(function (c) { return '<tr><td>' + esc(c.category) + '</td><td class="r">' + money(c.amount) + '</td></tr>'; }).join('') + '</table></div>' : '') +
          (r.days.length ? '<div class="tw"><table><tr><th>วันที่</th><th class="r">บิล</th><th class="r">ขาย</th><th class="r">เชื่อ</th><th class="r">รับหนี้</th></tr>' + r.days.map(function (d) {
            return '<tr><td>' + thDate(d.date) + '</td><td class="r">' + d.bills + '</td><td class="r">' + money(d.sales) + '</td><td class="r">' + money(d.credit_sales) + '</td><td class="r">' + money(d.pay_cash + d.pay_transfer) + '</td></tr>';
          }).join('') + '</table></div>' : '<div class="card muted">ไม่มีรายการในช่วงนี้</div>') +
          (t.void_bills ? '<div class="muted">บิลที่ยกเลิก ' + t.void_bills + ' ใบ ไม่นับรวม</div>' : '');
      }, U().fail);
    }
  }

  // ---------- ลูกหนี้ ----------
  function drawDebt() {
    var $ = U().$, esc = U().esc, timer;
    $('#abody').innerHTML = '<div class="bar"><input class="grow" id="dq" type="search" placeholder="ค้นหาชื่อหรือรหัส" value="' + esc(V.q) + '" autocomplete="off"></div><div id="dl" class="muted">กำลังโหลด...</div>';
    $('#dq').oninput = function (e) { V.q = e.target.value; clearTimeout(timer); timer = setTimeout(load, 250); };
    load();
    function load() {
      U().api('debtor.list', { shop_id: shopId(), q: V.q }).then(function (r) {
        var el = $('#dl'); if (!el) return; el.className = '';
        el.innerHTML = '<div class="stat"><div>ลูกหนี้<b>' + r.count + ' ราย</b></div><div>ยอดค้างรวม<b class="neg">฿' + money(r.total) + '</b></div></div>' +
          (r.rows.length ? '<div class="tw"><table><tr><th>ชื่อ</th><th>ชั้น/ฝ่าย</th><th class="r">ค้าง</th><th></th></tr>' + r.rows.slice(0, 300).map(function (c) {
            return '<tr><td>' + esc(c.name) + '<div class="muted">' + esc(c.code) + '</div></td><td>' + esc(c.group_name) + '</td><td class="r neg">' + money(c.balance) + '</td><td class="r"><button class="btn sm" data-id="' + esc(c.id) + '">รับชำระ</button></td></tr>';
          }).join('') + '</table></div>' : '<div class="card muted">ไม่มียอดค้าง</div>');
        el.querySelectorAll('button[data-id]').forEach(function (b) { b.onclick = function () { payForm(r.rows.filter(function (c) { return c.id === b.dataset.id; })[0]); }; });
      }, U().fail);
    }
  }

  function payForm(c) {
    var esc = U().esc, rid = PosSale.uuid(), method = 'cash';
    var m = U().modal('<h2>รับชำระหนี้</h2><div><b>' + esc(c.name) + '</b> <span class="muted">' + esc(c.group_name) + '</span></div><div class="total"><span>ยอดค้าง</span><span class="neg">฿' + money(c.balance) + '</span></div>' +
      '<div class="fld"><label>จำนวนเงินที่ชำระ</label><input id="pa" type="number" min="0.01" step="0.01" inputmode="decimal" value="' + c.balance + '"></div>' +
      '<div class="bar"><button class="btn" data-m="cash">เงินสด</button><button class="btn line" data-m="transfer">โอน</button></div>' +
      '<div class="fld"><label>หมายเหตุ (ถ้ามี)</label><input id="pn"></div><div class="err" id="perr"></div>' +
      '<div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="ok">บันทึกรับชำระ</button></div>');
    m.querySelectorAll('button[data-m]').forEach(function (b) { b.onclick = function () { method = b.dataset.m; m.querySelectorAll('button[data-m]').forEach(function (x) { x.className = 'btn' + (x === b ? '' : ' line'); }); }; });
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#ok', m).onclick = function () {
      var b = this; b.disabled = true;
      U().api('payment.create', { shop_id: shopId(), request_id: rid, customer_id: c.id, amount: U().$('#pa', m).value, method: method, note: U().$('#pn', m).value }).then(function (p) {
        m.remove(); receipt(p, true); drawDebt();
      }, function (e) { b.disabled = false; U().$('#perr', m).textContent = e.message; });
    };
  }

  function receiptHtml(p) {
    var esc = U().esc, S = U().S, shop = S.shops.filter(function (s) { return s.id === p.shop_id; })[0] || {};
    return '<div class="rcpt"><h4>' + esc(S.settings.school_name || '') + '</h4><div class="c">' + esc(shop.name || '') + '</div><div class="c"><b>ใบรับชำระหนี้</b></div>' +
      (p.void_at ? '<div class="void">ยกเลิกแล้ว</div>' : '') + '<hr>' +
      '<div class="rw"><span>เลขที่ ' + esc(p.receipt_no) + '</span><span>' + PosSale.fmtTime(p.created_at) + '</span></div>' +
      '<div>ผู้ชำระ: ' + esc(p.customer_name || '') + '</div><div class="rw"><b>ชำระ (' + METHOD[p.method] + ')</b><b>฿' + money(p.amount) + '</b></div>' +
      (p.balance_after !== undefined ? '<div class="rw"><span>ยอดค้างคงเหลือ</span><span>' + money(p.balance_after) + '</span></div>' : '') +
      '<hr><div class="c">ขอบคุณครับ/ค่ะ</div></div>';
  }
  function receipt(p, fresh) {
    var m = U().modal('<h2>' + (fresh ? 'บันทึกแล้ว' : 'ใบรับชำระหนี้') + '</h2><div class="card">' + receiptHtml(p) + '</div><div class="acts"><button class="btn line" id="done">' + (fresh ? 'เสร็จสิ้น (ไม่พิมพ์)' : 'ปิด') + '</button><button class="btn" id="prt">พิมพ์ใบเสร็จ</button></div>');
    U().$('#done', m).onclick = function () { m.remove(); };
    U().$('#prt', m).onclick = function () { document.getElementById('print-area').innerHTML = receiptHtml(p); window.print(); };
  }

  // ---------- ประวัติรับชำระ ----------
  function drawPay() {
    var $ = U().$, esc = U().esc;
    $('#abody').innerHTML = '<div class="bar"><input type="date" id="pf" value="' + V.pfrom + '" style="width:auto"><span>ถึง</span><input type="date" id="pt" value="' + V.pto + '" style="width:auto"></div><div id="pl" class="muted">กำลังโหลด...</div>';
    function go() { V.pfrom = $('#pf').value; V.pto = $('#pt').value; load(); }
    $('#pf').onchange = go; $('#pt').onchange = go;
    load();
    function load() {
      U().api('payment.list', { shop_id: shopId(), from: V.pfrom, to: V.pto }).then(function (l) {
        var el = $('#pl'); if (!el) return; el.className = '';
        var tot = l.filter(function (p) { return !p.void_at; }).reduce(function (t, p) { return t + p.amount; }, 0);
        el.innerHTML = '<div class="muted">รับชำระรวม ฿' + money(tot) + ' (ไม่รวมที่ยกเลิก)</div>' + (l.length ? '<div class="tw"><table><tr><th>เวลา/เลขที่</th><th>ผู้ชำระ</th><th class="r">ยอด</th><th></th></tr>' + l.map(function (p, i) {
          return '<tr' + (p.void_at ? ' style="opacity:.5"' : '') + '><td>' + PosSale.fmtTime(p.created_at) + '<div class="muted">' + esc(p.receipt_no) + ' · ' + METHOD[p.method] + (p.void_at ? ' · ยกเลิก' : '') + '</div></td><td>' + esc(p.customer_name) + '</td><td class="r">' + money(p.amount) + '</td><td class="r"><button class="btn line sm" data-i="' + i + '">ดู</button></td></tr>';
        }).join('') + '</table></div>' : '<div class="card muted">ไม่มีรายการ</div>');
        el.querySelectorAll('button[data-i]').forEach(function (b) { b.onclick = function () { detail(l[b.dataset.i]); }; });
      }, U().fail);
    }
  }
  function detail(p) {
    var m = U().modal('<h2>ใบรับชำระหนี้</h2><div class="card">' + receiptHtml(p) + '</div>' + (p.void_reason ? '<div class="muted">เหตุผลที่ยกเลิก: ' + U().esc(p.void_reason) + '</div>' : '') +
      '<div class="acts"><button class="btn line" id="done">ปิด</button><button class="btn line" id="prt">พิมพ์</button>' + (!p.void_at && U().isManager() ? '<button class="btn red" id="vd">ยกเลิกรายการ</button>' : '') + '</div>');
    U().$('#done', m).onclick = function () { m.remove(); };
    U().$('#prt', m).onclick = function () { document.getElementById('print-area').innerHTML = receiptHtml(p); window.print(); };
    if (U().$('#vd', m)) U().$('#vd', m).onclick = function () { voidForm('payment.void', p.id, 'ยกเลิกใบรับชำระ (ยอดค้างของผู้ชำระจะกลับมา)', function () { m.remove(); drawPay(); }); };
  }
  function voidForm(action, id, title, done) {
    var m = U().modal('<h2>' + U().esc(title) + '</h2><div class="fld"><label>เหตุผล</label><input id="vr"></div><div class="err" id="verr"></div><div class="acts"><button class="btn line" id="cancel">กลับ</button><button class="btn red" id="ok">ยืนยันยกเลิก</button></div>');
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#ok', m).onclick = function () {
      var b = this; b.disabled = true;
      U().api(action, { id: id, reason: U().$('#vr', m).value }).then(function () { m.remove(); U().toast('ยกเลิกแล้ว'); done(); }, function (e) { b.disabled = false; U().$('#verr', m).textContent = e.message; });
    };
  }

  // ---------- รายรับ-จ่ายอื่น ----------
  function drawEntry() {
    var $ = U().$, esc = U().esc;
    $('#abody').innerHTML = '<div class="bar"><button class="btn" id="ex">− บันทึกรายจ่าย</button><button class="btn line" id="in">+ บันทึกรายรับ</button></div>' +
      '<div class="bar"><input type="date" id="ef" value="' + V.from + '" style="width:auto"><span>ถึง</span><input type="date" id="et" value="' + V.to + '" style="width:auto"></div><div id="el" class="muted">กำลังโหลด...</div>';
    $('#ex').onclick = function () { entryForm('expense'); }; $('#in').onclick = function () { entryForm('income'); };
    function go() { V.from = $('#ef').value; V.to = $('#et').value; load(); }
    $('#ef').onchange = go; $('#et').onchange = go;
    load();
    function load() {
      U().api('entry.list', { shop_id: shopId(), from: V.from, to: V.to }).then(function (l) {
        var el = $('#el'); if (!el) return; el.className = '';
        el.innerHTML = l.length ? '<div class="tw"><table><tr><th>วันที่</th><th>รายการ</th><th class="r">จำนวน</th><th></th></tr>' + l.map(function (e, i) {
          return '<tr' + (e.void_at ? ' style="opacity:.5"' : '') + '><td>' + thDate(e.entry_date) + '</td><td>' + esc(e.category) + '<div class="muted">' + METHOD[e.method] + (e.note ? ' · ' + esc(e.note) : '') + (e.void_at ? ' · ยกเลิก: ' + esc(e.void_reason) : '') + '</div></td>' +
            '<td class="r ' + (e.kind === 'expense' ? 'neg' : '') + '">' + (e.kind === 'expense' ? '−' : '+') + money(e.amount) + '</td><td class="r">' + (e.void_at ? '' : '<button class="btn line sm" data-i="' + i + '">ยกเลิก</button>') + '</td></tr>';
        }).join('') + '</table></div>' : '<div class="card muted">ไม่มีรายการในช่วงนี้</div>';
        el.querySelectorAll('button[data-i]').forEach(function (b) { b.onclick = function () { voidForm('entry.void', l[b.dataset.i].id, 'ยกเลิกรายการ ' + l[b.dataset.i].category, drawEntry); }; });
      }, U().fail);
    }
  }
  function entryForm(kind) {
    var esc = U().esc, rid = PosSale.uuid(), method = 'cash', cats = kind === 'expense' ? EXP : INC;
    var m = U().modal('<h2>' + (kind === 'expense' ? 'บันทึกรายจ่าย' : 'บันทึกรายรับ') + '</h2>' +
      '<div class="fld"><label>หมวด</label><input id="ec" value="' + esc(cats[0]) + '"><div class="bar" style="margin-top:6px">' + cats.map(function (c) { return '<button type="button" class="btn line sm" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div></div>' +
      '<div class="row2"><div class="fld"><label>จำนวนเงิน</label><input id="ea" type="number" min="0.01" step="0.01" inputmode="decimal"></div><div class="fld"><label>วันที่</label><input id="ed" type="date" value="' + today() + '" max="' + today() + '"></div></div>' +
      '<div class="bar"><button class="btn" data-m="cash">เงินสด</button><button class="btn line" data-m="transfer">โอน</button></div>' +
      '<div class="fld"><label>หมายเหตุ (ถ้ามี)</label><input id="en"></div><div class="err" id="eerr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="ok">บันทึก</button></div>');
    m.querySelectorAll('button[data-c]').forEach(function (b) { b.onclick = function () { U().$('#ec', m).value = b.dataset.c; }; });
    m.querySelectorAll('button[data-m]').forEach(function (b) { b.onclick = function () { method = b.dataset.m; m.querySelectorAll('button[data-m]').forEach(function (x) { x.className = 'btn' + (x === b ? '' : ' line'); }); }; });
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#ok', m).onclick = function () {
      var b = this; b.disabled = true;
      U().api('entry.create', { shop_id: shopId(), request_id: rid, kind: kind, category: U().$('#ec', m).value, amount: U().$('#ea', m).value, method: method, entry_date: U().$('#ed', m).value, note: U().$('#en', m).value }).then(function () {
        m.remove(); U().toast('บันทึกแล้ว'); drawEntry();
      }, function (e) { b.disabled = false; U().$('#eerr', m).textContent = e.message; });
    };
  }
})();
