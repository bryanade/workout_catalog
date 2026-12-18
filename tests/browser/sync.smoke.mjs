import puppeteer from 'puppeteer-core';
const base = 'http://localhost:8765/';
const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---- a fake Google Sheets with grid limits ----
const book = { id: 'FAKE_SHEET_ID_0123456789abcdefghij', tabs: new Map(), next: 1, calls: [] };
const tabOf = range => range.match(/^'?([^'!]+)'?(?:!|$)/)[1];
function handle(method, url, body) {
  const u = new URL(url); const path = u.pathname.replace('/v4/spreadsheets', '');
  book.calls.push(method + ' ' + path);
  const mk = (title, rows = 1000, cols = 26) => book.tabs.set(title, { sheetId: book.next++, title, rowCount: rows, columnCount: cols, values: [] });
  if (method === 'POST' && path === '') { for (const s of body.sheets) mk(s.properties.title); return [200, { spreadsheetId: book.id }]; }
  if (!path.startsWith('/' + book.id)) return [404, { error: { message: 'not found' } }];
  const rest = path.slice(book.id.length + 1);
  if (method === 'GET' && rest === '') return [200, { sheets: [...book.tabs.values()].map(t => ({ properties: { sheetId: t.sheetId, title: t.title, gridProperties: { rowCount: t.rowCount, columnCount: t.columnCount } } })) }];
  if (rest === ':batchUpdate') {
    for (const r of body.requests) {
      if (r.addSheet) mk(r.addSheet.properties.title, r.addSheet.properties.gridProperties.rowCount, r.addSheet.properties.gridProperties.columnCount);
      if (r.updateSheetProperties) { const t = [...book.tabs.values()].find(t => t.sheetId === r.updateSheetProperties.properties.sheetId); Object.assign(t, r.updateSheetProperties.properties.gridProperties); }
    }
    return [200, {}];
  }
  if (rest === '/values:batchGet') return [200, { valueRanges: u.searchParams.getAll('ranges').map(r => { const t = book.tabs.get(tabOf(r)); if (!t) throw new Error('no tab ' + r); const v = t.values.slice(1).map(row => row.map(String)); return v.length ? { range: r, values: v } : { range: r }; }) }];
  if (rest === '/values:batchClear') { for (const r of body.ranges) book.tabs.get(tabOf(r)).values = []; return [200, {}]; }
  if (rest === '/values:batchUpdate') {
    for (const d of body.data) { const t = book.tabs.get(tabOf(d.range)); const cols = Math.max(...d.values.map(r => r.length));
      if (d.values.length > t.rowCount || cols > t.columnCount) return [400, { error: { message: 'Range exceeds grid limits' } }];
      if (d.values.some(r => r.some(c => String(c).length > 50000))) return [400, { error: { message: 'cell too long' } }];
      t.values = d.values; }
    return [200, {}];
  }
  return [400, { error: { message: 'unhandled ' + method + ' ' + rest } }];
}

const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const errors = [];
async function device(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  page.on('pageerror', e => errors.push(name + ' pageerror: ' + e.message));
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = req.url();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (url.startsWith('https://accounts.google.com/gsi/client')) return req.respond({ status: 200, contentType: 'text/javascript', body: `window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'tok',expires_in:3600}),20)})}}};` });
    if (url.startsWith('https://sheets.googleapis.com/')) {
      if (req.method() === 'OPTIONS') return req.respond({ status: 204, headers: cors });
      if (req.headers().authorization !== 'Bearer tok') return req.respond({ status: 401, headers: cors, contentType: 'application/json', body: '{}' });
      let out; try { out = handle(req.method(), url, req.postData() ? JSON.parse(req.postData()) : null); } catch (e) { out = [500, { error: { message: String(e) } }]; }
      return req.respond({ status: out[0], headers: cors, contentType: 'application/json', body: JSON.stringify(out[1]) });
    }
    req.continue();
  });
  await page.goto(base, { waitUntil: 'networkidle0' });
  return page;
}
const syncNow = page => page.evaluate(async () => { const s = await import('./js/sync.js'); try { return await s.sync({ interactive: true }); } catch (e) { return { error: e.message }; } });

// Device A: seed data, connect through the Settings screen
const A = await device('A');
await A.evaluate(async () => {
  const t = await import('./js/transfer.js'); const s = await import('./js/store.js');
  await t.importPrograms({ programs: [{ name: 'Push Pull', source: 'Coach', notes: 'x'.repeat(90000), workouts: [{ name: 'Push', slots: [{ exercise: 'Bench press', sets: 2, reps: '5', substitutes: ['DB bench'] }, { exercise: 'Treadmill run', reps: '10 min' }] }] }] });
  const p = s.cache.programs[0]; const g = await s.ensureGym('Home');
  const ses = await s.startSession(p.id, p.workouts[0].id);
  ses.gymId = g.id; ses.entries[0].sets[0] = { weight: 185, reps: 5, drops: [{ weight: 155, reps: 4 }] }; ses.entries[1].skipped = true; ses.entries[1].skipReason = 'Time';
  for (const st of ses.entries[0].sets.slice(1)) st.skipped = true;
  await s.finishSession(ses);
});
await A.goto(base + '#/settings'); await wait(300);
await A.type('#sync-client', '1234567890-abcdef.apps.googleusercontent.com');
await A.click('[data-act="sync-client"]'); await wait(200);
await A.click('[data-act="sync-now"]'); await wait(1500);
let txt = await A.$eval('#sync-card', e => e.innerText);
check(txt.includes('Last synced') && txt.includes('Open the sheet'), 'A connects and syncs from Settings: ' + txt.replace(/\n/g, ' | ').slice(0, 120));
check(book.tabs.get('data_programs').values.length === 2 && book.tabs.get('data_programs').values[1].length > 5, 'program row written, long JSON split across cells');
const log = book.tabs.get('Log').values;
check(log.length === 4 && log[1][8] === '185 × 5 → 155 × 4' && log[2][8] === 'skipped' && log[3][8] === 'skipped: Time', 'readable Log tab: ' + JSON.stringify(log.slice(1).map(r => r[8])));
check(book.tabs.get('Programs').values[1][5] === 'Bench press' && book.tabs.get('Programs').values[1][13] === 'DB bench', 'readable Programs tab');
let r = await syncNow(A);
check(r && r.pulled === 0 && r.pushed === 0, 'second sync is a no-op: ' + JSON.stringify(r));

// Device B: fresh phone, points at the same sheet
const B = await device('B');
await B.evaluate(async id => { const s = await import('./js/sync.js'); s.setConfig({ clientId: '1234567890-abcdef.apps.googleusercontent.com', sheetId: s.sheetIdFromUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`) }); }, book.id);
r = await syncNow(B);
let b = await B.evaluate(async () => { const s = await import('./js/store.js'); return { programs: s.cache.programs.map(p => p.name), sessions: s.cache.sessions.length, ex: s.cache.exercises.length, gym: s.gymName(s.cache.settings.defaultGymId) }; });
check(r.pulled > 0 && b.programs[0] === 'Push Pull' && b.sessions === 1 && b.ex === 3 && b.gym === 'Home', 'B restores everything from the sheet: ' + JSON.stringify(b));

// B edits, A receives; A deletes, B receives
await wait(20);
await B.evaluate(async () => { const s = await import('./js/store.js'); await s.saveProgram({ ...s.cache.programs[0], favorite: true }); });
r = await syncNow(B); check(r.pushed === 1 && r.pulled === 0, 'B pushes one edit: ' + JSON.stringify(r));
r = await syncNow(A);
check(r.pulled === 1 && await A.evaluate(async () => (await import('./js/store.js')).cache.programs[0].favorite) === true, 'A receives the edit');
await wait(20);
await A.evaluate(async () => { const s = await import('./js/store.js'); await s.deleteProgram(s.cache.programs[0].id); });
await syncNow(A); r = await syncNow(B);
check(await B.evaluate(async () => (await import('./js/store.js')).cache.programs.length) === 0, 'deletion reaches B');
check(book.tabs.get('Programs').values.length === 1, 'deleted program leaves the readable tab');

// Background sync after a change, with a valid token
const before = book.calls.length;
await A.evaluate(async () => { const s = await import('./js/store.js'); await s.ensureGym('Hotel gym'); });
await wait(6500);
check(book.calls.length > before && book.tabs.get('data_gyms').values.length === 3, 'background sync pushes a change on its own');

// Expired sign-in is reported, not silent
await A.evaluate(() => { sessionStorage.clear(); });
await A.reload({ waitUntil: 'networkidle0' });
await A.evaluate(async () => { const s = await import('./js/store.js'); await s.ensureGym('Third gym'); });
await wait(5500);
check(await A.$eval('nav.tabs a[data-tab="settings"]', e => e.classList.contains('attn')), 'pending changes without sign-in flag the Settings tab');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
if (errors.length) process.exitCode = 1;
await browser.close();
