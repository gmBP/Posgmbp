/* POS gmBP - api.js : เรียก Apps Script Web App */
(function (root) {
  'use strict';
  var TOKEN_KEY = 'pos_token';

  function store(k, v) { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* ไม่มี storage ก็ใช้ต่อได้ */ } }
  function load(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

  var memToken = load(TOKEN_KEY);

  function PosError(code, message, detail) {
    var e = new Error(message); e.code = code; e.detail = detail; return e;
  }

  function call(action, data) {
    var url = (root.POS_CONFIG || {}).API_URL;
    if (!url) return Promise.reject(PosError('NO_API', 'ยังไม่ได้ตั้งค่า API_URL ในไฟล์ docs/config.js'));
    // ใช้ text/plain เพื่อไม่ให้เบราว์เซอร์ส่ง preflight (Apps Script ไม่รองรับ OPTIONS)
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, token: memToken, data: data || {} })
    }).then(function (r) {
      if (!r.ok) throw PosError('HTTP_' + r.status, 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (' + r.status + ')');
      return r.json();
    }, function () {
      throw PosError('NETWORK', 'ไม่มีอินเทอร์เน็ตหรือเชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
    }).then(function (res) {
      if (res.ok) return res.data;
      if (res.error.code === 'UNAUTHORIZED') { setToken(null); if (root.onSessionExpired) root.onSessionExpired(); }
      throw PosError(res.error.code, res.error.message, res.error.detail);
    });
  }

  function setToken(t) { memToken = t; store(TOKEN_KEY, t); }
  function hasToken() { return !!memToken; }

  root.PosApi = { call: call, setToken: setToken, hasToken: hasToken };
})(window);
