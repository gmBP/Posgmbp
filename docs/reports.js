/* POS gmBP - reports.js : รายงานสรุปการจำหน่ายสินค้า ใบปะหน้า (บันทึกข้อความ) + ตารางแนบ ตามแบบในต้นแบบ */
(function () {
  'use strict';
  window.PosViews = window.PosViews || {};
  function U() { return window.PosUI; }
  var MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  var R = null;   // สถานะฟอร์มรายงาน (เก็บไว้ระหว่างสลับเมนู)

  function today() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }
  function addDays(d, n) { var x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function thDate(d) { return d ? Number(d.slice(8, 10)) + ' ' + MONTHS[Number(d.slice(5, 7)) - 1] + ' ' + (Number(d.slice(0, 4)) + 543) : '[วันที่]'; }
  function money(n) { return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function int(n) { return Number(n || 0).toLocaleString('en-US'); }
  function esc(s) { return U().esc(s); }
  function acYear() { var d = today(); return Number(d.slice(0, 4)) + 543 - (Number(d.slice(5, 7)) < 5 ? 1 : 0); }   // ปีการศึกษาเริ่มพฤษภาคม

  function init() {
    var S = U().S, shop = S.shops.filter(function (s) { return s.id === S.shopId; })[0] || {};
    return {
      shopId: S.shopId, period: 'month', year: acYear(), term: '1', from: today().slice(0, 8) + '01', to: today(), cats: {}, prods: {},
      incl: { cover: true, tables: true, stock: true, detail: false },
      f: { doc_prefix: 'บท.', unit_line: ((S.settings.school_name || '') + ' ' + (shop.name || '')).trim(), doc_no: '', subject: 'รายงานสรุปผลการจำหน่ายสินค้าและสินค้าคงเหลือ',
        to_line: 'ผู้อำนวยการโรงเรียน' + (S.settings.school_name ? S.settings.school_name.replace(/^โรงเรียน/, '') : ''), reporter_name: '', approver_label: 'ความเห็นผู้อำนวยการ', approver_name: '',
        approver_position: 'ผู้อำนวยการโรงเรียน' + (S.settings.school_name ? S.settings.school_name.replace(/^โรงเรียน/, '') : '') },
      reviewers: [{ label: 'ความเห็นหัวหน้างานสำนักงาน', name: '' }, { label: 'ความเห็นรองผู้อำนวยการกลุ่มบริหารทั่วไป', name: '' }, { label: 'ความเห็นหัวหน้างานการเงิน', name: '' }, { label: 'ความเห็นรองผู้อำนวยการกลุ่มบริหารงบประมาณ', name: '' }],
      terms: {}, loaded: false, crest: '', lastNo: 0, acYear: 0, issued: null
    };
  }

  PosViews.reports = function () {
    var $ = U().$, S = U().S;
    if (!R || R.shopId !== S.shopId) R = init();
    $('#main').innerHTML = '<div class="muted">กำลังโหลด...</div>';
    if (R.loaded) return draw();
    U().api('report.config', { shop_id: S.shopId }).then(function (c) {
      R.terms = c.terms || {}; R.loaded = true; R.crest = c.crest || ''; R.lastNo = c.last_no || 0; R.acYear = c.ac_year || acYear();
      if (c.defaults) {
        Object.keys(c.defaults).forEach(function (k) { if (k !== 'reviewers' && k !== 'doc_no') R.f[k] = c.defaults[k]; });
        if (c.defaults.reviewers && c.defaults.reviewers.length) R.reviewers = c.defaults.reviewers;
      }
      draw();
    }, U().fail);
  };

  function applyPeriod() {
    var t = today();
    if (R.period === 'day') { R.from = R.to = t; }
    else if (R.period === 'week') { var d = new Date(t + 'T00:00:00Z'), wd = (d.getUTCDay() + 6) % 7; R.from = addDays(t, -wd); R.to = t; }
    else if (R.period === 'month') { R.from = t.slice(0, 8) + '01'; R.to = t; }
    else if (R.period === 'term' || R.period === 'year') {
      var y = R.terms[String(R.year)] || {};
      if (R.period === 'term' && y[R.term]) { R.from = y[R.term].from; R.to = y[R.term].to; }
      else if (R.period === 'year') {
        var a = y['1'], b = y['2'];
        if (a && b) { R.from = a.from; R.to = b.to; } else if (a || b) { R.from = (a || b).from; R.to = (a || b).to; }
      }
    }
  }

  function draw() {
    var $ = U().$, S = U().S, P = [['day', 'วัน'], ['week', 'สัปดาห์'], ['month', 'เดือน'], ['term', 'ภาคเรียน'], ['year', 'ปีการศึกษา'], ['custom', 'กำหนดเอง']];
    var hasTerm = !!(R.terms[String(R.year)] && (R.terms[String(R.year)]['1'] || R.terms[String(R.year)]['2']));
    function fld(k, label, ph) { return '<div class="fld"><label>' + label + '</label><input data-f="' + k + '" value="' + esc(R.f[k]) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '></div>'; }
    $('#main').innerHTML = '<div class="card"><h3>ออกรายงานแบบใบปะหน้า (เอกสารราชการ)</h3>' +
      '<div class="muted" style="margin-bottom:8px">1. ช่วงเวลาและสินค้า</div><div class="bar">' + P.map(function (p) { return '<button class="btn sm ' + (R.period === p[0] ? '' : 'line') + '" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      ((R.period === 'term' || R.period === 'year') ? '<div class="row2"><div class="fld"><label>ปีการศึกษา (พ.ศ.)</label><input id="ry" type="number" value="' + R.year + '"></div>' +
        (R.period === 'term' ? '<div class="fld"><label>ภาคเรียน</label><select id="rt"><option value="1"' + (R.term === '1' ? ' selected' : '') + '>ภาคเรียนที่ 1</option><option value="2"' + (R.term === '2' ? ' selected' : '') + '>ภาคเรียนที่ 2</option></select></div>' : '<div></div>') + '</div>' +
        (hasTerm ? '' : '<div class="muted">ยังไม่ได้ตั้งวันเริ่ม-สิ้นสุดภาคเรียนของปี ' + R.year + (U().isAdmin() ? ' <button class="btn line sm" id="tset">ตั้งภาคเรียน</button>' : ' ให้ผู้ดูแลระบบตั้งที่เมนู "ข้อมูลโรงเรียน"') + '</div>') : '') +
      '<div class="row2"><div class="fld"><label>ตั้งแต่วันที่</label><input type="date" id="rf" value="' + R.from + '"></div><div class="fld"><label>ถึงวันที่</label><input type="date" id="rto" value="' + R.to + '"></div></div>' +
      '<div class="fld"><label>ประเภทสินค้า (ไม่เลือก = ทั้งหมด)</label><div class="bar">' + S.cats.filter(function (c) { return c.active; }).map(function (c) { return '<label class="chk"><input type="checkbox" data-c="' + esc(c.id) + '"' + (R.cats[c.id] ? ' checked' : '') + '> ' + esc(c.name) + '</label>'; }).join('') + '</div></div>' +
      '<div class="fld"><label>สินค้าที่จะรายงาน</label><div class="bar" style="flex-wrap:nowrap"><span class="grow" id="pcount">' + prodSummary() + '</span><button class="btn line sm" id="pick" type="button">เลือกสินค้า</button></div></div>' +
      '<div class="muted" style="margin:10px 0 6px">2. ข้อความในหนังสือ</div>' + fld('unit_line', 'ส่วนราชการ') + '<div class="row2">' + fld('doc_prefix', 'อักษรนำเลขที่', 'เช่น บท.') + '<div class="fld"><label>เลขที่ล่าสุดที่ใช้แล้ว</label><div class="bar" style="margin:0;flex-wrap:nowrap"><input style="min-width:0" value="' + R.lastNo + '" disabled><button class="btn line sm" id="seqset">ตั้งเลข</button></div></div></div>' + fld('doc_no', 'ที่ (เลขที่หนังสือ)', 'เว้นว่าง = ออกเลขให้อัตโนมัติ ฉบับนี้จะเป็น ' + docNoLocal()) + fld('subject', 'เรื่อง') + fld('to_line', 'เรียน') +
      '<div class="muted" style="margin:10px 0 6px">3. สิ่งที่ใส่ในรายงาน</div><div class="bar">' + [['cover', 'ใบปะหน้า (บันทึกข้อความ)'], ['tables', 'ตารางสรุปจำนวนและยอดเงิน'], ['stock', 'สินค้าคงเหลือ'], ['detail', 'รายการสินค้าละเอียดรายชิ้น']].map(function (x) {
        return '<label class="chk"><input type="checkbox" data-i="' + x[0] + '"' + (R.incl[x[0]] ? ' checked' : '') + '> ' + x[1] + '</label>'; }).join('') + '</div>' +
      '<div class="muted" style="margin:10px 0 6px">4. ผู้รายงานและผู้ลงนาม</div>' + fld('reporter_name', 'ผู้รายงาน (ชื่อ-สกุล)') +
      '<div id="rv"></div><button class="btn line sm" id="radd">+ เพิ่มผู้ให้ความเห็น</button>' +
      '<div class="row2" style="margin-top:8px">' + fld('approver_label', 'ช่องความเห็นสุดท้าย') + fld('approver_name', 'ผู้อนุมัติ/รับทราบ (ชื่อ-สกุล)') + '</div>' + fld('approver_position', 'ตำแหน่งผู้อนุมัติ') +
      '<div class="muted">ระบบจำข้อความและชื่อผู้ลงนามไว้ให้อัตโนมัติทุกครั้งที่ดูตัวอย่างหรือพิมพ์ ครั้งหน้าไม่ต้องกรอกใหม่</div>' +
      '<div class="bar" style="margin-top:8px">' + (R.crest ? '<img src="' + R.crest + '" style="height:48px;border:1px solid var(--line);border-radius:6px;background:#fff">' : '<span class="muted">ยังไม่มีตราครุฑ</span>') +
      '<label class="btn line sm" style="cursor:pointer">' + (R.crest ? 'เปลี่ยนตราครุฑ' : 'อัปโหลดตราครุฑ') + '<input type="file" id="crest" accept="image/png,image/jpeg" hidden></label>' + (R.crest ? '<button class="btn line sm" id="crestx">ลบ</button>' : '') + '</div>' +
      '<div class="muted">อัปโหลดครั้งเดียว ใช้ร่วมกันทุกเครื่อง</div>' +
      '<div class="err" id="rerr"></div><div class="acts"><button class="btn line" id="rprev">ดูตัวอย่าง</button><button class="btn" id="rprint">พิมพ์ / บันทึกเป็น PDF</button></div></div>';
    $('#main').querySelectorAll('button[data-p]').forEach(function (b) { b.onclick = function () { R.period = b.dataset.p; applyPeriod(); draw(); }; });
    if ($('#ry')) $('#ry').onchange = function (e) { R.year = Number(e.target.value) || R.year; applyPeriod(); draw(); };
    if ($('#rt')) $('#rt').onchange = function (e) { R.term = e.target.value; applyPeriod(); draw(); };
    if ($('#tset')) $('#tset').onclick = termsForm;
    $('#rf').onchange = function (e) { R.from = e.target.value; R.period = 'custom'; };
    $('#rto').onchange = function (e) { R.to = e.target.value; R.period = 'custom'; };
    $('#main').querySelectorAll('input[data-f]').forEach(function (i) { i.oninput = function () { R.f[i.dataset.f] = i.value; }; });
    $('#main').querySelectorAll('input[data-c]').forEach(function (i) { i.onchange = function () { R.cats[i.dataset.c] = i.checked; $('#pcount').textContent = prodSummary(); }; });
    $('#pick').onclick = pickProducts;
    $('#main').querySelectorAll('input[data-i]').forEach(function (i) { i.onchange = function () { R.incl[i.dataset.i] = i.checked; }; });
    drawReviewers();
    $('#radd').onclick = function () { if (R.reviewers.length < 6) { R.reviewers.push({ label: 'ความเห็น', name: '' }); drawReviewers(); } };
    $('#seqset').onclick = seqForm;
    $('#crest').onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      shrink(f, function (err, url) {
        if (err) return U().toast(err);
        U().api('report.crest', { image: url }).then(function (r) { R.crest = r.crest; U().toast('ตั้งตราครุฑแล้ว ใช้ร่วมกันทุกเครื่อง'); draw(); }, U().fail);
      });
    };
    if ($('#crestx')) $('#crestx').onclick = function () { U().api('report.crest', { image: '' }).then(function () { R.crest = ''; draw(); }, U().fail); };
    $('#rprev').onclick = function () { run(false, function (html) { preview(html); }); };
    $('#rprint').onclick = function () { run(true, function (html) { printHtml(html); }); };
  }

  function drawReviewers() {
    var el = U().$('#rv'); if (!el) return;
    el.innerHTML = R.reviewers.map(function (r, i) {
      return '<div class="row2 rv"><div class="fld"><label>ช่องความเห็นที่ ' + (i + 1) + '</label><input data-rl="' + i + '" value="' + esc(r.label) + '"></div><div class="fld"><label>ชื่อ-สกุล</label><div class="bar" style="margin:0;flex-wrap:nowrap"><input class="grow" style="min-width:0" data-rn="' + i + '" value="' + esc(r.name) + '"><button class="btn line sm" data-rx="' + i + '">ลบ</button></div></div></div>';
    }).join('');
    el.querySelectorAll('input[data-rl]').forEach(function (i) { i.oninput = function () { R.reviewers[i.dataset.rl].label = i.value; }; });
    el.querySelectorAll('input[data-rn]').forEach(function (i) { i.oninput = function () { R.reviewers[i.dataset.rn].name = i.value; }; });
    el.querySelectorAll('button[data-rx]').forEach(function (b) { b.onclick = function () { R.reviewers.splice(b.dataset.rx, 1); drawReviewers(); }; });
  }

  function termsForm() {
    var y = String(R.year), t = R.terms[y] || {}, g = function (n, k) { return (t[n] && t[n][k]) || ''; };
    var m = U().modal('<h2>ภาคเรียน ปีการศึกษา ' + y + '</h2>' + ['1', '2'].map(function (n) {
      return '<div class="muted">ภาคเรียนที่ ' + n + '</div><div class="row2"><div class="fld"><label>เริ่ม</label><input type="date" id="t' + n + 'f" value="' + g(n, 'from') + '"></div><div class="fld"><label>สิ้นสุด</label><input type="date" id="t' + n + 't" value="' + g(n, 'to') + '"></div></div>'; }).join('') +
      '<div class="err" id="terr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="ok">บันทึก</button></div>');
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#ok', m).onclick = function () {
      var all = JSON.parse(JSON.stringify(R.terms)); all[y] = {};
      ['1', '2'].forEach(function (n) { var f = U().$('#t' + n + 'f', m).value, to = U().$('#t' + n + 't', m).value; if (f || to) all[y][n] = { from: f, to: to }; });
      U().api('report.terms', { terms: all }).then(function (saved) { R.terms = saved; m.remove(); applyPeriod(); draw(); }, function (e) { U().$('#terr', m).textContent = e.message; });
    };
  }

  function selectedProds() { return Object.keys(R.prods).filter(function (k) { return R.prods[k]; }); }
  function prodSummary() {
    var n = selectedProds().length, c = Object.keys(R.cats).filter(function (k) { return R.cats[k]; }).length;
    return n ? 'เลือกไว้ ' + n + ' รายการ' : (c ? 'ทุกรายการในประเภทที่เลือก' : 'ทุกรายการ');
  }
  /** เลือกเฉพาะสินค้าที่จะใส่ในรายงาน (ค้นหา/กรองตามประเภท/เลือกทั้งหมด/ล้าง) */
  function pickProducts() {
    var cats = Object.keys(R.cats).filter(function (k) { return R.cats[k]; });
    var all = U().S.products.filter(function (p) { return !cats.length || cats.indexOf(p.category_id) >= 0; })
      .sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    var sel = Object.assign({}, R.prods), q = '';
    var m = U().modal('<h2>เลือกสินค้าที่จะรายงาน</h2><div class="muted">ไม่เลือกเลย = รายงานทุกรายการ' + (cats.length ? ' ในประเภทที่เลือก' : '') + '</div>' +
      '<div class="bar" style="margin:10px 0"><input class="grow" id="pq" type="search" placeholder="ค้นหาชื่อหรือบาร์โค้ด" style="min-width:0"></div>' +
      '<div class="bar" style="margin:0 0 8px"><button class="btn line sm" id="pall" type="button">เลือกที่แสดงทั้งหมด</button><button class="btn line sm" id="pnone" type="button">ล้างที่เลือก</button><span class="muted" id="pn"></span></div>' +
      '<div id="plist" class="plist"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="ok">ตกลง</button></div>');
    function shown() { return all.filter(function (p) { return !q || (p.name + ' ' + p.barcode).toLowerCase().indexOf(q) >= 0; }); }
    function draw() {
      var list = shown(), n = Object.keys(sel).filter(function (k) { return sel[k]; }).length;
      U().$('#pn', m).textContent = 'เลือกแล้ว ' + n + ' / ' + all.length;
      U().$('#plist', m).innerHTML = list.length ? list.map(function (p) {
        return '<label><input type="checkbox" data-p="' + U().esc(p.id) + '"' + (sel[p.id] ? ' checked' : '') + '><span>' + U().esc(p.name) + (p.active ? '' : ' <small class="muted">(เลิกขาย)</small>') + '<br><small class="muted">' + U().esc(p.barcode || '') + '</small></span></label>';
      }).join('') : '<div class="muted" style="padding:12px">ไม่พบสินค้า</div>';
      m.querySelectorAll('input[data-p]').forEach(function (i) { i.onchange = function () { sel[i.dataset.p] = i.checked; draw2(); }; });
    }
    function draw2() { var n = Object.keys(sel).filter(function (k) { return sel[k]; }).length; U().$('#pn', m).textContent = 'เลือกแล้ว ' + n + ' / ' + all.length; }
    U().$('#pq', m).oninput = function () { q = this.value.trim().toLowerCase(); draw(); };
    U().$('#pall', m).onclick = function () { shown().forEach(function (p) { sel[p.id] = true; }); draw(); };
    U().$('#pnone', m).onclick = function () { sel = {}; draw(); };
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#ok', m).onclick = function () { R.prods = sel; m.remove(); U().$('#pcount').textContent = prodSummary(); };
    draw();
  }
  function docNoLocal(n) {
    var yr = R.acYear || acYear(), p = R.f.doc_prefix;
    return (p ? p + ' ' : '') + ('0' + (n || R.lastNo + 1)).slice(-2) + '/' + String(yr).slice(-2);
  }
  /** ย่อรูปตราครุฑให้เล็กพอเก็บในชีต (สูงไม่เกิน 128 พิกเซล ไม่เกิน ~45,000 ตัวอักษร) */
  function shrink(file, cb) {
    var rd = new FileReader();
    rd.onerror = function () { cb('อ่านรูปไม่ได้'); };
    rd.onload = function () {
      var img = new Image();
      img.onerror = function () { cb('ไฟล์นี้ไม่ใช่รูปภาพ'); };
      img.onload = function () {
        var sizes = [128, 96, 72, 56];
        for (var i = 0; i < sizes.length; i++) {
          var sc = Math.min(1, sizes[i] / img.height, sizes[i] / img.width), cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(img.width * sc)); cv.height = Math.max(1, Math.round(img.height * sc));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          var url = cv.toDataURL('image/png');
          if (url.length <= 45000) return cb(null, url);
        }
        cb('รูปซับซ้อนเกินไป ลองรูปตราครุฑที่เรียบกว่านี้');
      };
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }
  function seqForm() {
    var m = U().modal('<h2>ตั้งเลขที่หนังสือล่าสุด</h2><div class="muted">ใส่เลขล่าสุดที่ออกไปแล้วในปีการศึกษา ' + (R.acYear || acYear()) + ' (เช่น เคยออกไป 5 ฉบับ ให้ใส่ 5 ฉบับต่อไปจะเป็น ' + docNoLocal(6) + ')</div>' +
      '<div class="fld"><input id="sq0" type="number" min="0" max="99" value="' + R.lastNo + '"></div><div class="err" id="serr"></div><div class="acts"><button class="btn line" id="cancel">ยกเลิก</button><button class="btn" id="ok">บันทึก</button></div>');
    U().$('#cancel', m).onclick = function () { m.remove(); };
    U().$('#ok', m).onclick = function () {
      U().api('report.setSeq', { shop_id: R.shopId, last: U().$('#sq0', m).value }).then(function (c) { R.lastNo = c.last_no; R.issued = null; m.remove(); draw(); }, function (e) { U().$('#serr', m).textContent = e.message; });
    };
  }
  function saveDefaults() {
    var d = {}; Object.keys(R.f).forEach(function (k) { if (k !== 'doc_no') d[k] = R.f[k]; }); d.reviewers = R.reviewers;
    return U().api('report.defaults', { shop_id: R.shopId, defaults: d });
  }
  function signature(ids) { return JSON.stringify([R.from, R.to, ids, Object.keys(R.prods).filter(function (k) { return R.prods[k]; }).sort(), R.incl, R.f, R.reviewers]); }

  /** ดูตัวอย่าง: แสดงเลขถัดไปโดยไม่ใช้เลข / พิมพ์จริง: ออกเลขอัตโนมัติ (ถ้าไม่ได้พิมพ์เลขเอง) แล้วใช้เลขเดิมซ้ำถ้าพิมพ์ฉบับเดิมอีกครั้ง */
  function run(forPrint, cb) {
    var ids = Object.keys(R.cats).filter(function (k) { return R.cats[k]; });
    if (!R.from || !R.to || R.from > R.to) return U().toast('เลือกช่วงวันที่ให้ถูกต้อง');
    if (!R.incl.cover && !R.incl.tables && !R.incl.stock && !R.incl.detail) return U().toast('เลือกอย่างน้อย 1 อย่างที่จะใส่ในรายงาน');
    var manual = String(R.f.doc_no || '').trim(), sig = signature(ids);
    saveDefaults().then(function () {                        // จำข้อความและชื่อไว้ก่อน (รวมอักษรนำเลขที่ ให้ออกเลขตรงกับที่เห็น)
      if (manual) return manual;
      if (!forPrint) return docNoLocal();
      if (R.issued && R.issued.sig === sig) return R.issued.no;
      return U().api('report.issue', { shop_id: R.shopId }).then(function (r) { R.issued = { sig: sig, no: r.doc_no }; R.lastNo = r.n; U().toast('ออกเลขที่ ' + r.doc_no); return r.doc_no; });
    }).then(function (no) {
      R.docNo = no;
      return U().api('report.data', { shop_id: R.shopId, from: R.from, to: R.to, category_ids: ids, product_ids: Object.keys(R.prods).filter(function (k) { return R.prods[k]; }) });
    }).then(function (d) { cb(build(d)); }, U().fail);
  }

  // ---------- สร้างหน้ากระดาษ A4 ----------
  var PAGE = 'width:794px;height:1123px;box-sizing:border-box;background:#fff;color:#000;font-family:Sarabun,\'IBM Plex Sans Thai\',system-ui,sans-serif;font-size:21px;line-height:1.35;padding:72px 76px 56px 113px;display:flex;flex-direction:column;gap:10px;overflow:hidden;position:relative;page:report;break-after:page';
  function sign(label, name, role, w) {
    return '<div style="' + (w ? 'margin-left:auto;width:' + w + 'px;' : '') + 'text-align:center;display:flex;flex-direction:column;gap:2px"><div style="margin-top:10px;font-size:12px">ลงชื่อ ......................................</div>' +
      '<div style="font-size:12px">( ' + (name ? esc(name) : '&nbsp;'.repeat(18)) + ' )</div>' + (role ? '<div style="font-size:12px">' + esc(role) + '</div>' : '') + '</div>';
  }
  function cover(d) {
    var f = R.f, t = d.totals, m = d.by_method, st = d.stock_totals, crest = R.crest || '';
    var li = ['1. จำหน่ายสินค้าได้ทั้งสิ้น ' + int(t.qty) + ' ชิ้น เป็นเงิน ' + money(t.amount) + ' บาท',
      '2. รับชำระเป็นเงินสด ' + money(m.cash) + ' บาท เงินโอน ' + money(m.transfer) + ' บาท และเงินเชื่อ ' + money(m.credit) + ' บาท'];
    if (R.incl.stock) li.push('3. สินค้าคงเหลือ ' + int(st.items) + ' รายการ ' + int(st.qty) + ' ชิ้น มูลค่าตามราคาขาย ' + money(st.value) + ' บาท');
    var unit = (U().S.shops.filter(function (s) { return s.id === R.shopId; })[0] || {}).name || 'หน่วยงาน';
    var rows = [];
    for (var i = 0; i < R.reviewers.length; i += 2) rows.push(R.reviewers.slice(i, i + 2));
    var box = function (r) {
      return '<div style="flex:1;min-width:0;text-align:center;display:flex;flex-direction:column;gap:2px"><div style="text-align:left;font-weight:700;font-size:12px">' + esc(r.label) + '</div><div style="text-align:left;font-size:12px;overflow:hidden;white-space:nowrap">' + '.'.repeat(130) + '</div>' +
        '<div style="margin-top:10px;font-size:12px">ลงชื่อ ......................................</div><div style="font-size:12px">( ' + (r.name ? esc(r.name) : '&nbsp;'.repeat(18)) + ' )</div><div style="font-size:12px">วันที่.................................................</div></div>';
    };
    return '<div class="rpage" style="' + PAGE + '"><div style="display:flex;align-items:center;justify-content:space-between">' +
      (crest ? '<img src="' + crest + '" style="width:64px;height:64px;object-fit:contain">' : '<div style="width:64px;height:64px"></div>') + '<div style="font-size:18px;font-weight:700">บันทึกข้อความ</div><div style="width:64px"></div></div>' +
      '<div style="font-size:12px"><b>ส่วนราชการ</b> ' + esc(f.unit_line) + '</div>' +
      '<div style="display:flex;justify-content:space-between;font-size:12px"><span><b>ที่</b> ' + esc(R.docNo || '') + '</span><span><b>วันที่</b> ' + thDate(today()) + '</span></div>' +
      '<div style="border-bottom:1px solid #000;padding-bottom:8px;font-size:12px"><b>เรื่อง</b> ' + esc(f.subject) + '</div><div style="font-size:12px"><b>เรียน</b> ' + esc(f.to_line) + '</div>' +
      '<p style="margin:6px 0 0;text-indent:56px;text-align:justify;font-size:12px">ตามที่ ' + esc(unit) + ' ได้ดำเนินการจำหน่ายสินค้าให้แก่ครูและนักเรียน ข้าพเจ้าขอรายงานสรุปผลการดำเนินงานระหว่างวันที่ ' + thDate(d.from) + ' ถึงวันที่ ' + thDate(d.to) + (R.incl.tables ? ' ดังรายละเอียดตามตารางแนบ' : '') + ' โดยสรุปได้ดังนี้</p>' +
      li.map(function (x) { return '<div style="padding-left:56px;font-size:12px">' + x + '</div>'; }).join('') +
      '<p style="margin:6px 0 0;text-indent:56px;font-size:12px">จึงเรียนมาเพื่อโปรดทราบ</p>' +
      '<div style="margin-top:28px;margin-left:300px;display:flex;flex-direction:column;gap:2px;text-align:center"><div style="font-size:12px">ลงชื่อ ..............................................</div><div style="font-size:12px">( ' + (f.reporter_name ? esc(f.reporter_name) : '&nbsp;'.repeat(18)) + ' )</div><div style="font-size:12px">ผู้รายงาน</div></div>' +
      rows.map(function (r) { return '<div style="margin-top:auto;display:flex;gap:24px;padding-top:16px">' + r.map(box).join('') + (r.length === 1 ? '<div style="flex:1"></div>' : '') + '</div>'; }).join('') +
      '<div style="margin-top:auto;display:flex;flex-direction:column;gap:2px;padding-top:16px"><div style="font-weight:700;font-size:12px">' + esc(f.approver_label) + '</div><div style="font-size:12px;overflow:hidden;white-space:nowrap">' + '.'.repeat(230) + '</div>' +
      sign('', f.approver_name, f.approver_position, 299) + '</div></div>';
  }
  var TH = 'padding:6px 10px;border:1px solid #000;background:#F2F2F2;font-weight:700', TD = 'padding:6px 10px;border:1px solid #000';
  function table(title, head, rows, total, rightFrom) {
    var cell = function (v, i, tag) { return '<' + tag + ' style="' + (tag === 'th' ? TH : TD) + (i >= rightFrom ? ';text-align:right' : '') + '">' + v + '</' + tag + '>'; };
    return '<div style="margin-top:6px"><div style="font-weight:700;font-size:20px;padding-bottom:6px">' + esc(title) + '</div><table style="width:100%;border-collapse:collapse;font-size:19px;line-height:1.3"><tr>' + head.map(function (h, i) { return cell(esc(h), i, 'th'); }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr>' + r.map(function (v, i) { return cell(i === 0 ? esc(v) : v, i, 'td'); }).join('') + '</tr>'; }).join('') +
      (total ? '<tr style="font-weight:700">' + total.map(function (v, i) { return cell(i === 0 ? esc(v) : v, i, 'td'); }).join('') + '</tr>' : '') + '</table></div>';
  }
  function head(d) {
    return '<div style="text-align:center"><div style="font-size:22px;font-weight:700">ตารางแนบ รายงานสรุปผลการจำหน่ายสินค้า</div><div style="font-size:17px">' + esc(R.f.unit_line) + ' · ระหว่างวันที่ ' + thDate(d.from) + ' ถึงวันที่ ' + thDate(d.to) + '</div></div>';
  }
  function foot() { return '<div style="margin-top:auto;font-size:16px">หมายเหตุ: มูลค่าสินค้าคงเหลือคิดตามราคาขาย (ราคานักเรียน) ยอดขายไม่รวมบิลที่ยกเลิก</div>'; }
  function tablesPage(d) {
    var t = d.totals, m = d.by_method, tot = m.cash + m.transfer + m.credit || 1, parts = [];
    parts.push(table('ตารางที่ 1 การจำหน่ายสินค้าแยกตามประเภท', ['ประเภทสินค้า', 'จำนวน (ชิ้น)', 'ยอดเงิน (บาท)'], d.by_category.map(function (c) { return [c.category, int(c.qty), money(c.amount)]; }), ['รวม', int(t.qty), money(t.amount)], 1));
    parts.push(table('ตารางที่ 2 รายรับแยกตามวิธีชำระเงิน', ['วิธีชำระเงิน', 'สัดส่วน (%)', 'ยอดเงิน (บาท)'], [['เงินสด', (m.cash / tot * 100).toFixed(1), money(m.cash)], ['เงินโอน / QR', (m.transfer / tot * 100).toFixed(1), money(m.transfer)], ['เงินเชื่อ (ค้างชำระ)', (m.credit / tot * 100).toFixed(1), money(m.credit)]], ['รวม', t.amount ? '100.0' : '0.0', money(m.cash + m.transfer + m.credit)], 1));
    if (R.incl.stock) parts.push(table('ตารางที่ 3 สินค้าคงเหลือ ณ วันที่ ' + thDate(d.to), ['ประเภทสินค้า', 'รายการ', 'คงเหลือ (ชิ้น)', 'มูลค่า (บาท)'], d.stock_by_category.map(function (c) { return [c.category, int(c.items), int(c.qty), money(c.value)]; }), ['รวม', int(d.stock_totals.items), int(d.stock_totals.qty), money(d.stock_totals.value)], 1));
    return '<div class="rpage" style="' + PAGE + '">' + head(d) + parts.join('') + foot() + '</div>';
  }
  function detailPages(d) {
    var per = 28, pages = [], rows = d.rows;
    for (var i = 0; i < Math.max(rows.length, 1); i += per) {
      var chunk = rows.slice(i, i + per).map(function (r, k) { return [String(i + k + 1), r.name, r.category, int(r.qty), money(r.amount), int(r.stock_end)]; });
      var last = i + per >= rows.length;
      var tot = last ? ['', 'รวม', '', int(d.totals.qty), money(d.totals.amount), int(d.stock_totals.qty)] : null;
      var tb = table('รายการสินค้าละเอียดรายชิ้น' + (rows.length > per ? ' (หน้า ' + (pages.length + 1) + ')' : ''), ['ที่', 'รายการ', 'ประเภท', 'ขาย (ชิ้น)', 'ยอดเงิน (บาท)', 'คงเหลือ (ชิ้น)'], chunk, tot, 3).replace('font-size:19px', 'font-size:15px');
      pages.push('<div class="rpage" style="' + PAGE + '">' + head(d) + tb + (last ? foot() : '') + '</div>');
    }
    return pages.join('');
  }
  function build(d) {
    var h = '';
    if (R.incl.cover) h += cover(d);
    if (R.incl.tables) h += tablesPage(d);
    else if (R.incl.stock && !R.incl.cover) h += tablesPage(d);
    if (R.incl.detail) h += detailPages(d);
    return h;
  }

  function preview(html) {
    var zoom = Math.min(1, (window.innerWidth - 40) / 794);
    var m = U().modal('<h2>ตัวอย่างรายงาน</h2><div style="overflow:auto;max-height:68vh;background:#ddd;padding:8px"><div style="zoom:' + zoom + ';display:flex;flex-direction:column;gap:12px;align-items:center">' + html.replace(/break-after:page/g, '') + '</div></div>' +
      '<div class="acts"><button class="btn line" id="pc">ปิด</button><button class="btn" id="pp">พิมพ์ / บันทึกเป็น PDF</button></div>');
    m.querySelector('.box').style.maxWidth = '96vw';
    U().$('#pc', m).onclick = function () { m.remove(); };
    U().$('#pp', m).onclick = function () { printHtml(html); };
  }
  function printHtml(html) {
    document.getElementById('print-area').innerHTML = html;
    document.body.classList.add('print-report');
    var done = function () { document.body.classList.remove('print-report'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }
})();
