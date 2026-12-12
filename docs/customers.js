/* POS gmBP - customers.js : รายชื่อผู้ซื้อ (นักเรียน/ครู) */
(function () {
  'use strict';
  window.PosViews = window.PosViews || {};
  function U() { return window.PosUI; }
  var V = { q: '', type: '', list: [] };
  var TYPE = { student: 'นักเรียน', teacher: 'ครู' };

  PosViews.customers = function () {
    var $ = U().$;
    $('#main').innerHTML = '<div class="bar"><input class="grow" id="cq" type="search" placeholder="ค้นหาชื่อ รหัส ชั้น" value="' + U().esc(V.q) + '" autocomplete="off">' +
      '<select id="ct" style="width:auto"><option value="">ทุกประเภท</option><option value="student"' + (V.type === 'student' ? ' selected' : '') + '>นักเรียน</option><option value="teacher"' + (V.type === 'teacher' ? ' selected' : '') + '>ครู</option></select>' +
      '<button class="btn" id="add">+ เพิ่ม</button><button class="btn line" id="imp">นำเข้า CSV</button>' + (U().isAdmin() ? '<button class="btn line" id="purge">ล้างข้อมูลปลายปี</button>' : '') + '</div><div id="cbody" class="muted">กำลังโหลด...</div>';
    var t;
    $('#cq').oninput = function (e) { V.q = e.target.value; clearTimeout(t); t = setTimeout(load, 250); };
    $('#ct').onchange = function (e) { V.type = e.target.value; load(); };
    $('#add').onclick = function () { form(null); };
    $('#imp').onclick = importForm;
    if ($('#purge')) $('#purge').onclick = purgeForm;
    load();
  };

  function load() {
    U().api('customer.list', { q: V.q, type: V.type, include_inactive: true }).then(function (list) {
      V.list = list; var esc = U().esc, el = U().$('#cbody'); if (!el) return;
      el.className = '';
      el.innerHTML = list.length ? '<div class="tw"><table><tr><th>รหัส</th><th>ชื่อ</th><th>ประเภท</th><th>ชั้น/ฝ่าย</th><th class="r">ยอดค้าง</th><th></th></tr>' + list.slice(0, 300).map(function (c) {
        return '<tr><td>' + esc(c.code) + '</td><td>' + esc(c.name) + (c.active ? '' : ' <span class="tag">ปิด</span>') + '</td><td>' + TYPE[c.type] + '</td><td>' + esc(c.group_name) + '</td><td class="r' + (c.balance > 0 ? ' neg' : '') + '">' + (c.balance ? U().baht(c.balance) : '-') + '</td><td class="r"><button class="btn line sm" data-id="' + esc(c.id) + '">แก้ไข</button></td></tr>';
      }).join('') + '</table></div>' + (list.length > 300 ? '<div class="muted">แสดง 300 รายการแรก ใช้ช่องค้นหาเพื่อกรอง</div>' : '') : '<div class="card muted">ยังไม่มีรายชื่อ กด "+ เพิ่ม" หรือ "นำเข้า CSV"</div>';
      el.querySelectorAll('button[data-id]').forEach(function (b) { b.onclick = function () { form(V.list.filter(function (c) { return c.id === b.dataset.id; })[0]); }; });
    }, U().fail);
  }

  function form(c) {
    var esc = U().esc, isNew = !c; c = c || { code: '', name: '', type: 'student', group_name: '', active: true };
    var m = U().modal('<h2>' + (isNew ? 'เพิ่มรายชื่อ' : 'แก้ไขรายชื่อ') + '</h2>' +
      '<div class="fld"><label>รหัส (รหัสบัตร/รหัสประจำตัว ใช้สแกน)</label><input id="k_code" value="' + esc(c.code) + '" autocomplete="off"></div>' +
      '<div class="fld"><label>ชื่อ-สกุล</label><input id="k_name" value="' + esc(c.name) + '"></div>' +
      '<div class="row2"><div class="fld"><label>ประเภท</label><select id="k_type"><option value="student"' + (c.type === 'student' ? ' selected' : '') + '>นักเรียน</option><option value="teacher"' + (c.type === 'teacher' ? ' selected' : '') + '>ครู</option></select></div>' +
      '<div class="fld"><label>ชั้น/ห้อง หรือ ฝ่าย</label><input id="k_grp" value="' + esc(c.group_name) + '"></div></div>' +
      (isNew ? '' : '<label style="display:flex;gap:8px;align-items:center;color:inherit;font-size:15px"><input type="checkbox" id="k_act" style="width:auto"' + (c.active ? ' checked' : '') + '> ใช้งานอยู่</label>' + (c.balance > 0 ? '<div class="warn" style="margin-top:8px">มียอดค้างชำระ ฿' + U().baht(c.balance) + '</div>' : '')) +
      '<div class="err" id="kerr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="save">บันทึก</button></div>');
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#save', m).onclick = function () {
      var b = this; b.disabled = true;
      U().api('customer.save', { id: c.id, code: U().$('#k_code', m).value, name: U().$('#k_name', m).value, type: U().$('#k_type', m).value, group_name: U().$('#k_grp', m).value, active: isNew ? true : U().$('#k_act', m).checked })
        .then(function () { m.remove(); U().toast('บันทึกแล้ว'); load(); }, function (e) { b.disabled = false; U().$('#kerr', m).textContent = e.message; });
    };
  }

  // ---------- ล้างข้อมูลปลายปี (ผู้ดูแลระบบ) ----------
  function purgeForm() {
    var esc = U().esc;
    U().api('customer.list', { include_inactive: true }).then(function (all) {
      var groups = {};
      all.forEach(function (c) { var k = (c.type === 'teacher' ? 'ครู' : 'นักเรียน') + ' · ' + (c.group_name || 'ไม่ระบุชั้น/ฝ่าย'); (groups[k] = groups[k] || []).push(c.id); });
      var keys = Object.keys(groups).sort();
      var m = U().modal('<h2>ล้างข้อมูลปลายปี</h2><div class="warn">ใช้กับนักเรียนที่จบหรือย้ายออก ชื่อ รหัส ชั้น เบอร์โทร เหตุผล และหมายเหตุในพรีออเดอร์จะถูกลบถาวร ย้อนกลับไม่ได้ ส่วนยอดขายและบัญชียังอยู่ครบแต่ไม่ผูกกับตัวบุคคล ผู้ที่ยังมียอดค้างหรือพรีออเดอร์ที่ยังไม่จบจะถูกข้ามให้เคลียร์ก่อน</div>' +
        (keys.length ? '<div class="fld"><label>เลือกกลุ่มที่จะล้าง</label>' + keys.map(function (k, i) { return '<label style="display:flex;gap:8px;align-items:center;color:inherit;font-size:15px"><input type="checkbox" style="width:auto" data-k="' + i + '"> ' + esc(k) + ' (' + groups[k].length + ' คน)</label>'; }).join('') + '</div>' : '<div class="muted">ไม่มีรายชื่อ</div>') +
        '<div id="pre"></div><div class="fld"><label>พิมพ์คำว่า ล้างข้อมูล เพื่อยืนยัน</label><input id="cf" autocomplete="off"></div><div class="err" id="perr"></div>' +
        '<div class="acts"><button class="btn line" id="cancel">ปิด</button><button class="btn line" id="chk">ตรวจสอบก่อน</button><button class="btn red" id="go" disabled>ล้างข้อมูล</button></div>');
      var $ = function (s) { return U().$(s, m); };
      function ids() { var out = []; m.querySelectorAll('input[data-k]:checked').forEach(function (b) { out = out.concat(groups[keys[b.dataset.k]]); }); return out; }
      function sync() { $('#go').disabled = !(ids().length && $('#cf').value.trim() === 'ล้างข้อมูล' && m.dataset.checked === '1'); }
      m.querySelectorAll('input[data-k]').forEach(function (b) { b.onchange = function () { m.dataset.checked = ''; $('#pre').innerHTML = ''; sync(); }; });
      $('#cf').oninput = sync;
      $('#cancel').onclick = function () { m.remove(); };
      $('#chk').onclick = function () {
        var sel = ids(); if (!sel.length) { $('#perr').textContent = 'ยังไม่ได้เลือกกลุ่ม'; return; } $('#perr').textContent = '';
        U().api('customer.purge', { ids: sel }).then(function (r) {
          m.dataset.checked = '1';
          $('#pre').innerHTML = '<div class="card">จะล้าง <b>' + r.purge + '</b> คน' +
            (r.skipped_balance.length ? '<div class="neg" style="margin-top:6px">ข้าม (ยังมียอดค้าง/เครดิต) ' + r.skipped_balance.length + ' คน: ' + esc(r.skipped_balance.slice(0, 10).map(function (x) { return x.name + ' ฿' + U().baht(x.balance); }).join(', ')) + (r.skipped_balance.length > 10 ? ' …' : '') + '</div>' : '') +
            (r.skipped_open_preorder.length ? '<div class="neg" style="margin-top:6px">ข้าม (มีพรีออเดอร์ที่ยังไม่จบ) ' + r.skipped_open_preorder.length + ' คน: ' + esc(r.skipped_open_preorder.slice(0, 10).map(function (x) { return x.name; }).join(', ')) + '</div>' : '') + '</div>';
          sync();
        }, function (e) { $('#perr').textContent = e.message; });
      };
      $('#go').onclick = function () {
        var b = this; b.disabled = true;
        U().api('customer.purge', { ids: ids(), confirm: true }).then(function (r) { m.remove(); U().toast('ล้างข้อมูลแล้ว ' + r.purge + ' คน'); load(); }, function (e) { b.disabled = false; $('#perr').textContent = e.message; });
      };
    }, U().fail);
  }

  function importForm() {
    var esc = U().esc;
    var m = U().modal('<h2>นำเข้ารายชื่อจาก CSV</h2><p class="muted">คอลัมน์ที่จำเป็น: รหัส, ชื่อ, ประเภท (นักเรียน/ครู) รหัสที่มีอยู่แล้วจะอัปเดตชื่อ/ประเภท/ชั้น ถ้ามีแถวผิดจะไม่บันทึกเลย</p>' +
      '<div class="bar"><input type="file" id="csv" accept=".csv,text/csv"><button class="btn line sm" id="tpl">ดาวน์โหลดแม่แบบ</button></div><div id="pre"></div><div class="acts"><button class="btn line" id="cancel">ปิด</button><button class="btn" id="go" disabled>นำเข้า</button></div>');
    var rows = null, $ = function (s) { return U().$(s, m); };
    $('#cancel').onclick = function () { m.remove(); };
    $('#tpl').onclick = function () { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([PosCsv.CUST_TEMPLATE], { type: 'text/csv' })); a.download = 'แม่แบบรายชื่อ.csv'; a.click(); };
    $('#csv').onchange = function (e) {
      var f = e.target.files[0]; if (!f) return; $('#go').disabled = true; rows = null;
      f.text().then(function (txt) {
        var r = PosCsv.toCustomers(PosCsv.parseCsv(txt));
        if (r.error) { $('#pre').innerHTML = '<div class="warn">' + esc(r.error) + '</div>'; return; }
        rows = r.items;
        return U().api('customer.import', { rows: rows, dry_run: true }).then(function (d) { $('#pre').innerHTML = '<div class="card">เพิ่มใหม่ <b>' + d.create + '</b> · อัปเดต <b>' + d.update + '</b></div>'; $('#go').disabled = false; });
      }).catch(function (err) {
        var det = err && err.detail && err.detail.errors;
        $('#pre').innerHTML = '<div class="warn">' + esc(err.message) + (det ? '<br>' + det.slice(0, 15).map(function (x) { return 'แถว ' + x.line + ': ' + esc(x.message); }).join('<br>') : '') + '</div>';
      });
    };
    $('#go').onclick = function () {
      var b = this; b.disabled = true;
      U().api('customer.import', { rows: rows }).then(function (d) { m.remove(); U().toast('นำเข้าแล้ว: เพิ่ม ' + d.create + ' อัปเดต ' + d.update); load(); }, function (e) { b.disabled = false; U().fail(e); });
    };
  }
})();
