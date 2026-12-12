/* POS gmBP - barcode.js : สร้างภาพบาร์โค้ด SVG (EAN-13 และ Code 128) ไม่ต้องใช้ไลบรารีภายนอก */
(function (root) {
  'use strict';
  var L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  var G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
  var R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
  var PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

  var C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
    '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
    '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
    '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
    '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
    '114131 311141 411131 211412 211214 211232').split(' ');
  var C128_STOP = '2331112';

  function isEan13(s) {
    if (!/^\d{13}$/.test(s)) return false;
    var sum = 0; for (var i = 0; i < 12; i++) sum += Number(s.charAt(i)) * (i % 2 ? 3 : 1);
    return String((10 - (sum % 10)) % 10) === s.charAt(12);
  }

  /** คืนสายบิต '1'/'0' ของบาร์โค้ด และชนิด */
  function encode(code) {
    code = String(code);
    if (isEan13(code)) {
      var par = PARITY[Number(code.charAt(0))], bits = '101';
      for (var i = 1; i <= 6; i++) bits += (par.charAt(i - 1) === 'L' ? L : G)[Number(code.charAt(i))];
      bits += '01010';
      for (var j = 7; j <= 12; j++) bits += R[Number(code.charAt(j))];
      return { type: 'ean13', bits: bits + '101' };
    }
    var vals = [104], sum = 104;                     // Code 128 ชุด B (ตัวอักษร ASCII 32-126)
    for (var k = 0; k < code.length; k++) {
      var c = code.charCodeAt(k);
      if (c < 32 || c > 126) throw new Error('บาร์โค้ดมีอักขระที่พิมพ์ไม่ได้: ' + code);
      vals.push(c - 32); sum += (c - 32) * (k + 1);
    }
    vals.push(sum % 103);
    var pat = vals.map(function (v) { return C128[v]; }).join('') + C128_STOP, out = '', bar = true;
    for (var m = 0; m < pat.length; m++) { out += (bar ? '1' : '0').repeat(Number(pat.charAt(m))); bar = !bar; }
    return { type: 'code128', bits: out };
  }

  /** SVG ของบาร์โค้ด: opts = { module (px ต่อแท่งบาง), height, text (แสดงตัวเลขใต้บาร์) } */
  function svg(code, opts) {
    opts = opts || {};
    var e = encode(code), mod = opts.module || 2, h = opts.height || 50, quiet = 10 * mod, w = e.bits.length * mod + quiet * 2;
    var rects = '', i = 0;
    while (i < e.bits.length) {
      if (e.bits.charAt(i) === '1') { var j = i; while (j < e.bits.length && e.bits.charAt(j) === '1') j++; rects += '<rect x="' + (quiet + i * mod) + '" y="0" width="' + ((j - i) * mod) + '" height="' + h + '"/>'; i = j; } else i++;
    }
    var label = opts.text === false ? '' : '<text x="' + (w / 2) + '" y="' + (h + 13) + '" font-size="12" text-anchor="middle" font-family="monospace" fill="#000">' + String(code).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</text>';
    var th = h + (opts.text === false ? 0 : 17);
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + th + '" width="' + w + '" height="' + th + '" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges"><rect width="' + w + '" height="' + th + '" fill="#fff"/><g fill="#000">' + rects + '</g>' + label + '</svg>';
  }

  root.PosBarcode = { encode: encode, svg: svg, isEan13: isEan13 };
})(typeof window !== 'undefined' ? window : module.exports);
