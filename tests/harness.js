// สร้างสภาพแวดล้อมจำลองของ Apps Script (Sheets/Cache/Lock/Properties/Utilities) เพื่อทดสอบโค้ดจริงใน Node
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path'), crypto = require('crypto');

function makeSheet(name) {
  const sh = { name, data: [], frozen: 0, getName: () => name };
  const range = (r, c, nr, nc) => ({
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (sh.data[r - 1 + i] || [])[c - 1 + j] ?? '')),
    setValues(vals) {
      vals.forEach((row, i) => {
        sh.data[r - 1 + i] = sh.data[r - 1 + i] || [];
        row.forEach((v, j) => { sh.data[r - 1 + i][c - 1 + j] = v === '' || v == null ? '' : String(v); }); // จำลองคอลัมน์ข้อความ '@'
      });
      return this;
    },
    setNumberFormat() { return this; }, clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.data[r - 1 + i]) sh.data[r - 1 + i][c - 1 + j] = ''; return this; }, setFontWeight() { return this; }, setBackground() { return this; }
  });
  sh.getRange = range;
  sh.getDataRange = () => { const w = Math.max(0, ...sh.data.map(r => r.length)); return range(1, 1, sh.data.length, w); };
  sh.getLastRow = () => sh.data.length;
  sh.getLastColumn = () => Math.max(0, ...sh.data.map(r => r.length));
  sh.getMaxRows = () => 1000;
  sh.setFrozenRows = n => { sh.frozen = n; };
  sh.deleteRow = r => { sh.data.splice(r - 1, 1); };
  return sh;
}

function createEnv() {
  const sheets = {}, props = {}, cache = {}, drive = { files: [] };
  const state = { locks: 0, logs: [], uuid: 0 };
  const ssObj = {
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = makeSheet(n)),
    getSheets: () => Object.values(sheets),
    deleteSheet() {}, getUrl: () => 'https://sheets.test/abc', getId: () => 'SS1'
  };
  const sandbox = {
    console: { log: m => state.logs.push(String(m)), error: () => {}, warn: () => {} },
    SpreadsheetApp: { create: () => ssObj, openById: () => ssObj },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({
      get: k => (cache[k] && cache[k].exp > Date.now() ? cache[k].v : null),
      put: (k, v, s) => { cache[k] = { v, exp: Date.now() + s * 1000 }; },
      remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() { state.locks++; }, releaseLock() { state.locks--; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (a, t) => Array.from(crypto.createHash('sha256').update(t).digest()).map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      base64Decode: s => Array.from(Buffer.from(s, 'base64')),
      newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
      formatDate: () => { const d = new Date(Date.now() + 7 * 3600e3 + (state.clockSkew || 0)); return d.toISOString().slice(0, 19) + '+07:00'; }
    },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 },
      createFolder: n => ({ getId: () => 'FOLDER1', name: n }),
      getFolderById: id => ({ getId: () => id, createFile: blob => { const f = { id: 'FILE' + (drive.files.length + 1), blob, getId() { return this.id; }, setSharing() { if (drive.failShare) throw new Error('Access denied: sharing policy'); }, setTrashed(v) { this.trashed = v; } }; drive.files.push(f); return f; } })
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) }
  };
  vm.createContext(sandbox);
  const dir = path.join(__dirname, '..', 'apps-script');
  for (const f of ['Config', 'Db', 'Auth', 'Users', 'Products', 'Customers', 'Sales', 'Preorders', 'Stock', 'Accounting', 'Reports', 'Api', 'Setup']) {
    vm.runInContext(fs.readFileSync(path.join(dir, f + '.gs'), 'utf8'), sandbox, { filename: f + '.gs' });
  }
  // ส่งผ่าน JSON เหมือนจริง (ผลลัพธ์จาก vm เป็นคนละ realm กับเทสต์)
  const call = (action, data, token) => JSON.parse(JSON.stringify(vm.runInContext('handle_', sandbox)(JSON.stringify({ action, data, token }))));
  return { sandbox, sheets, props, cache, drive, state, call, run: code => { const r = vm.runInContext(code, sandbox); return r && typeof r === 'object' ? JSON.parse(JSON.stringify(r)) : r; } };
}

/** ติดตั้งระบบและคืน token ของ admin */
function boot() {
  const env = createEnv();
  env.run('setupSystem()');
  const pin = /PIN ผู้ดูแลระบบเริ่มต้น: (\d+)/.exec(env.state.logs.join('\n'))[1];
  const login = env.call('login', { pin });
  return Object.assign(env, { adminPin: pin, token: login.data.token, login });
}
module.exports = { createEnv, boot };
