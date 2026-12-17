/** POS gmBP - Reports.gs : ข้อมูลรายงานสรุปการจำหน่ายสินค้า (ใบปะหน้า + ตารางแนบ) */

function setSetting_(key, val) {
  var row = readAll_('Settings').filter(function (r) { return r.key === key; })[0];
  if (row) { row.value = val; row.updated_at = nowIso_(); updateRow_('Settings', row); }
  else appendRow_('Settings', { key: key, value: val, updated_at: nowIso_() });
}
function getJsonSetting_(key) {
  try { var v = JSON.parse(getSettings_()[key] || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}

/** ปีการศึกษา (พ.ศ.) ตามวันนี้ ปีการศึกษาเริ่มพฤษภาคม */
function acYear_() {
  var n = nowIso_();
  return Number(n.slice(0, 4)) + 543 - (Number(n.slice(5, 7)) < 5 ? 1 : 0);
}
function docNo_(prefix, n, year) {
  return (prefix ? prefix + ' ' : '') + ('0' + n).slice(-2) + '/' + String(year).slice(-2);
}
function lastSeq_(shopId, year) {
  var o = getJsonSetting_('report_seq');
  return Number((o[shopId] || {})[String(year)]) || 0;
}

/** ภาคเรียน ค่าเริ่มต้นของแบบรายงาน ตราครุฑ และเลขที่หนังสือถัดไป */
function reportConfig_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var defaults = getJsonSetting_('report_defaults')[d.shop_id] || null, year = acYear_();
  var prefix = defaults && defaults.doc_prefix !== undefined ? defaults.doc_prefix : 'บท.';
  return { terms: getJsonSetting_('term_dates'), defaults: defaults, crest: getSettings_().report_crest || '',
    ac_year: year, last_no: lastSeq_(d.shop_id, year), next_doc_no: docNo_(prefix, lastSeq_(d.shop_id, year) + 1, year) };
}

/** ออกเลขที่หนังสือถัดไปของหน่วยงานในปีการศึกษานี้ เช่น "บท. 01/69" (เรียกตอนพิมพ์จริง) */
function reportIssue_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var year = acYear_(), all = getJsonSetting_('report_seq');
  var defaults = getJsonSetting_('report_defaults')[d.shop_id] || {};
  var n = lastSeq_(d.shop_id, year) + 1;
  if (n > 99) throw ApiError_('BAD_REQUEST', 'เลขที่หนังสือเกิน 99 ในปีนี้ ตั้งเลขใหม่ได้ที่ "ตั้งเลขล่าสุด"');
  all[d.shop_id] = all[d.shop_id] || {}; all[d.shop_id][String(year)] = n;
  setSetting_('report_seq', JSON.stringify(all));
  audit_(user, 'report.issue', d.shop_id, { no: n, year: year });
  return { n: n, ac_year: year, doc_no: docNo_(defaults.doc_prefix !== undefined ? defaults.doc_prefix : 'บท.', n, year) };
}

/** ตั้งเลขล่าสุดที่ใช้ไปแล้ว (เช่น เริ่มใช้ระบบกลางปีที่เคยออกเลขไปแล้ว 5 ฉบับ ให้ใส่ 5) */
function reportSetSeq_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var last = Number(d.last);
  if (isNaN(last) || last < 0 || last > 99 || Math.floor(last) !== last) throw ApiError_('BAD_REQUEST', 'เลขล่าสุดต้องเป็นจำนวนเต็ม 0-99');
  var year = acYear_(), all = getJsonSetting_('report_seq');
  all[d.shop_id] = all[d.shop_id] || {}; all[d.shop_id][String(year)] = last;
  setSetting_('report_seq', JSON.stringify(all));
  audit_(user, 'report.setseq', d.shop_id, { last: last, year: year });
  return reportConfig_(user, d);
}

/** ตราครุฑ (อัปครั้งเดียว ใช้ร่วมกันทุกเครื่อง/ทุกหน่วยงาน) d = { image: "data:image/png;base64,..." | "" } */
function reportCrestSave_(user, d) {
  var img = String((d && d.image) || '');
  if (img && (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(img) || img.length > 48000)) throw ApiError_('BAD_REQUEST', 'รูปตราครุฑต้องเป็น PNG/JPEG ขนาดเล็ก');
  setSetting_('report_crest', img);
  audit_(user, 'report.crest', '', { size: img.length });
  return { crest: img };
}

/** d = { terms: { "2569": { "1": {from,to}, "2": {from,to} } } } (ผู้ดูแลระบบ) */
function reportTermsSave_(user, d) {
  var t = (d && d.terms) || {}, out = {};
  Object.keys(t).slice(0, 20).forEach(function (y) {
    if (!/^\d{4}$/.test(y)) throw ApiError_('BAD_REQUEST', 'ปีการศึกษาต้องเป็นตัวเลข 4 หลัก (พ.ศ.)');
    out[y] = {};
    ['1', '2'].forEach(function (n) {
      var r = t[y] && t[y][n];
      if (!r || (!r.from && !r.to)) return;
      if (!dateOk_(r.from) || !dateOk_(r.to) || r.from > r.to) throw ApiError_('BAD_REQUEST', 'วันที่ภาคเรียนที่ ' + n + ' ปี ' + y + ' ไม่ถูกต้อง');
      out[y][n] = { from: r.from, to: r.to };
    });
  });
  setSetting_('term_dates', JSON.stringify(out));
  audit_(user, 'report.terms', '', { years: Object.keys(out).length });
  return out;
}

var REPORT_TEXT_FIELDS = ['unit_line', 'doc_prefix', 'subject', 'to_line', 'reporter_name', 'reporter_label', 'approver_label', 'approver_name', 'approver_position'];

/** บันทึกค่าเริ่มต้นของหน่วยงาน (ข้อความหัวหนังสือและผู้ลงนาม) ครั้งหน้าไม่ต้องกรอกใหม่ */
function reportDefaultsSave_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  var src = d.defaults || {}, out = {};
  REPORT_TEXT_FIELDS.forEach(function (k) { if (src[k] !== undefined) out[k] = String(src[k]).slice(0, 200); });
  out.reviewers = (src.reviewers || []).slice(0, 6).map(function (r) { return { label: String(r.label || '').slice(0, 120), name: String(r.name || '').slice(0, 120) }; });
  var all = getJsonSetting_('report_defaults');
  all[d.shop_id] = out;
  var json = JSON.stringify(all);
  if (json.length > 20000) throw ApiError_('BAD_REQUEST', 'ข้อมูลค่าเริ่มต้นมากเกินไป');
  setSetting_('report_defaults', json);
  audit_(user, 'report.defaults', d.shop_id, {});
  return out;
}

/**
 * d = { shop_id, from, to, category_ids?, product_ids? }  (เลือกทั้งสองอย่าง = ต้องตรงทั้งคู่ ไม่เลือก = ทั้งหมด)
 * ขาย: นับเฉพาะบิลที่ไม่ยกเลิก คงเหลือ: ยอดตามประวัติเคลื่อนไหวถึงสิ้นวันที่ to มูลค่าตามราคาขาย (นักเรียน)
 */
function reportData_(user, d) {
  d = d || {};
  requireShop_(user, d.shop_id);
  if (!dateOk_(d.from) || !dateOk_(d.to) || d.from > d.to) throw ApiError_('BAD_REQUEST', 'ช่วงวันที่ไม่ถูกต้อง');
  var catName = {};
  readAll_('Categories').forEach(function (c) { catName[c.id] = c.name; });
  var want = null;
  if (d.category_ids && d.category_ids.length) { want = {}; d.category_ids.forEach(function (id) { want[id] = true; }); }
  var wantP = null;
  if (d.product_ids && d.product_ids.length) {
    if (d.product_ids.length > 2000) throw ApiError_('BAD_REQUEST', 'เลือกสินค้ามากเกินไป');
    wantP = {}; d.product_ids.forEach(function (id) { wantP[String(id)] = true; });
  }
  var prods = {};
  readAll_('Products').forEach(function (p) {
    if (p.shop_id !== d.shop_id) return;
    if (want && !want[p.category_id]) return;
    if (wantP && !wantP[p.id]) return;
    prods[p.id] = p;
  });
  function cat_(p) { return catName[p.category_id] || 'ไม่ระบุหมวด'; }

  var bills = {};
  readAll_('Sales').forEach(function (s) {
    var k = s.created_at.slice(0, 10);
    if (s.shop_id === d.shop_id && s.status !== 'void' && k >= d.from && k <= d.to) bills[s.id] = s;
  });
  var rows = {}, byMethod = { cash: 0, transfer: 0, credit: 0 };
  readAll_('SaleItems').forEach(function (i) {
    var s = bills[i.sale_id], p = prods[i.product_id];
    if (!s || !p) return;
    var r = rows[p.id] || (rows[p.id] = { product_id: p.id, name: p.name, barcode: p.barcode, category: cat_(p), qty: 0, amount: 0, stock_end: 0, price: p.price_student, value_end: 0 });
    r.qty += i.qty; r.amount = round2_(r.amount + i.line_total);
    byMethod[s.method] = round2_(byMethod[s.method] + i.line_total);
  });
  var stock = {};
  readAll_('StockMovements').forEach(function (m) {
    if (m.shop_id === d.shop_id && prods[m.product_id] && m.created_at.slice(0, 10) <= d.to) stock[m.product_id] = (stock[m.product_id] || 0) + m.qty;
  });
  var stockCat = {};
  Object.keys(prods).forEach(function (id) {
    var p = prods[id];
    if (p.no_stock) return;
    var q = stock[id] || 0;
    if (q > 0 || rows[id]) {
      var r = rows[id] || (rows[id] = { product_id: id, name: p.name, barcode: p.barcode, category: cat_(p), qty: 0, amount: 0, stock_end: 0, price: p.price_student, value_end: 0 });
      r.stock_end = Math.max(q, 0); r.value_end = round2_(r.stock_end * p.price_student);
    }
    if (q > 0) {
      var c = stockCat[cat_(p)] || (stockCat[cat_(p)] = { category: cat_(p), items: 0, qty: 0, value: 0 });
      c.items++; c.qty += q; c.value = round2_(c.value + q * p.price_student);
    }
  });
  var list = Object.keys(rows).map(function (k) { return rows[k]; })
    .sort(function (a, b) { return a.category === b.category ? (a.name < b.name ? -1 : 1) : (a.category < b.category ? -1 : 1); });
  var byCat = {};
  list.forEach(function (r) {
    if (!r.qty) return;
    var c = byCat[r.category] || (byCat[r.category] = { category: r.category, qty: 0, amount: 0 });
    c.qty += r.qty; c.amount = round2_(c.amount + r.amount);
  });
  var sum = function (arr, f) { return arr.reduce(function (t, x) { return round2_(t + x[f]); }, 0); };
  var catList = Object.keys(byCat).sort().map(function (k) { return byCat[k]; });
  var stockList = Object.keys(stockCat).sort().map(function (k) { return stockCat[k]; });
  return {
    from: d.from, to: d.to, rows: list, by_category: catList, by_method: byMethod,
    totals: { qty: sum(catList, 'qty'), amount: sum(catList, 'amount'), bills: Object.keys(bills).length },
    stock_by_category: stockList, stock_totals: { items: sum(stockList, 'items'), qty: sum(stockList, 'qty'), value: sum(stockList, 'value') }
  };
}
