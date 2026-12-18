import puppeteer from 'puppeteer-core';
const base = 'http://localhost:8765/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const shot = n => page.screenshot({ path: `/tmp/${n}.png` });
const wait = ms => new Promise(r => setTimeout(r, ms));
const center = sel => page.$eval(sel, el => el.scrollIntoView({ block: 'center' }));
const click = async sel => { await page.waitForSelector(sel, { visible: true }); await center(sel); await page.click(sel); await wait(150); };
const type = async (sel, text) => { await page.waitForSelector(sel, { visible: true }); await center(sel); await page.click(sel, { clickCount: 3 }); await page.type(sel, text); };
const text = () => page.evaluate(() => document.querySelector('#view').innerText);
const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };

await page.goto(base, { waitUntil: 'networkidle0' });
check((await text()).includes('No programs yet'), 'empty catalog shown');
await shot('01-empty');

// Build a program in the editor
await click('a[href="#/edit/new"]');
await type('#p-name', 'Upper Lower Block 3');
await type('#p-source', 'Coach Sam');
await type('#w0-name', 'Day 1 Upper');
await click('[data-act="s-add"][data-w="0"]');
await type('#w0s0-group', 'A1'); await type('#w0s0-ex', 'Barbell Bench Press'); await type('#w0s0-sets', '3'); await type('#w0s0-reps', '5'); await type('#w0s0-load', '185 lb');
await page.evaluate(() => document.querySelectorAll('.slot-edit details')[0].open = true);
await type('#w0s0-subs', 'Dumbbell Bench Press');
await click('[data-act="s-add"][data-w="0"]');
await type('#w0s1-group', 'A2'); await type('#w0s1-ex', 'Pull-ups'); await type('#w0s1-sets', '3'); await type('#w0s1-reps', 'AMRAP');
await click('[data-act="s-add"][data-w="0"]');
await type('#w0s2-ex', 'Treadmill run'); await type('#w0s2-reps', '20 min');
await click('[data-act="w-add"]');
await type('#w1-name', 'Day 2 Lower');
await click('[data-act="s-add"][data-w="1"]');
await type('#w1s0-ex', 'Barbell Bench Press'); await type('#w1s0-sets', '2'); await type('#w1s0-reps', '12'); 
await page.evaluate(() => document.querySelectorAll('.slot-edit details')[3].open = true);
await click('#w1s0-drop');
await shot('02-editor');
await click('[data-act="save"]');
await page.waitForFunction(() => location.hash.startsWith('#/program/'));
await wait(200);
let t = await text();
check(t.includes('Superset A') && t.includes('Or: Dumbbell Bench Press') && t.includes('3 × 5 · 185 lb'), 'program view shows superset, substitute, prescription');
await shot('03-program');

// Session 1 on Day 1
await click('[data-act="start"]');
await page.waitForFunction(() => location.hash.startsWith('#/log/'));
t = await text();
check(t.includes('No history for this exercise in this workout yet'), 'first session has no history');
// add gym via store (the select opens a native picker)
await page.evaluate(async () => { const s = await import('./js/store.js'); const g = await s.ensureGym('Home Gym'); await s.saveSettings({ defaultGymId: g.id }); });
await type('#e0k0-w', '185'); await type('#e0k0-r', '5');
await type('#e0k1-w', '185'); await type('#e0k1-r', '5');
await type('#e0k2-w', '185'); await type('#e0k2-r', '4');
// pull-ups: assisted
await page.select('#e1k0-mode', 'assist'); await wait(100);
await type('#e1k0-amt', '40'); await type('#e1k0-r', '6');
await page.select('#e1k1-mode', 'added'); await wait(100);
await type('#e1k1-amt', '10'); await type('#e1k1-r', '3');
// leave pull-up set 3 empty; cardio
await type('#e2k0-dur', '20:00'); await type('#e2k0-dist', '2.1 mi');
await shot('04-log');
await click('[data-act="finish"]');
await wait(200);
t = await page.evaluate(() => document.querySelector('dialog.sheet')?.innerText || '');
check(t.includes('1 set was left empty'), 'finish warns about the empty set');
await click('dialog.sheet button[data-i="0"]');
await page.waitForFunction(() => location.hash.startsWith('#/program/'));
await wait(300);
t = await text();
check(t.includes('Done 1 session') && t.includes('Up next'), 'program shows usage and up next');

// Session 2 on Day 2 (bench in a different slot): must NOT show day 1 numbers
await click('section.card.next [data-act="start"]');
await page.waitForFunction(() => location.hash.startsWith('#/log/'));
await wait(200);
t = await text();
check(t.includes('Day 2 Lower') && t.includes('No history for this exercise in this workout yet') && !t.includes('185 × 5'), 'different slot of same lift has separate history');
await type('#e0k0-w', '135'); await type('#e0k0-r', '12');
await click('[data-act="drop-add"][data-k="0"]');
await type('#e0k0d0-w', '115'); await type('#e0k0d0-r', '8');
await type('#e0k1-w', '135'); await type('#e0k1-r', '10');
await shot('05-log-drops');
await click('[data-act="finish"]');
await page.waitForFunction(() => location.hash.startsWith('#/program/'));
await wait(300);

// Session 3 on Day 1 again: shows last time, same-as-last fill, then swap
await click('section.card.next [data-act="start"]');
await page.waitForFunction(() => location.hash.startsWith('#/log/'));
await wait(200);
t = await text();
check(t.includes('Day 1 Upper') && t.includes('185 × 5, 185 × 5, 185 × 4'), 'same slot shows last time numbers');
check(t.includes('-40 lb assist × 6, +10 lb × 3, skipped') || t.includes('-40 lb assist × 6, +10 lb × 3'), 'bodyweight last time shows assistance and added');
await click('[data-act="set-fill"][data-e="0"][data-k="0"]');
check(await page.$eval('#e0k0-w', e => e.value) === '185' && await page.$eval('#e0k0-r', e => e.value) === '5', 'tick copies last time');
await shot('06-log-last-time');
await click('[data-act="swap"][data-e="1"]');
await wait(150);
await type('#swap-name', 'Lat Pulldown');
await shot('07-swap');
await click('dialog.sheet button[data-x="__name"]');
await wait(300);
t = await text();
check(t.includes('Lat Pulldown') && t.includes('Swapped from Pull-ups'), 'swap shows substitute and origin');
await type('#e1k0-w', '120'); await type('#e1k0-r', '10');
// skip cardio
await click('[data-act="entry-skip"][data-e="2"]');
await wait(150);
await type('#ask-input', 'Time');
await click('dialog.sheet button[value="ok"]');
await wait(200);
await click('[data-act="finish"]');
await wait(200);
await click('dialog.sheet button[data-i="0"]');
await page.waitForFunction(() => location.hash.startsWith('#/program/'));
await wait(300);

t = await text();
check(t.includes('Summary of your runs') && t.includes('Completed') && /Barbell Bench Press\s*Day 1 Upper · 185 × 5 to 185 × 5/.test(t), 'program summary shows runs and lift change');
await shot('14-program-summary');
// History + exercise page
await page.goto(base + '#/history'); await wait(300);
t = await text();
check(t.includes('Partial') && t.includes('Completed') && t.includes('Home Gym'), 'history lists sessions with status and gym');
check(t.includes('Last 12 weeks') && t.includes('3 workouts'), 'weekly consistency shown');
await shot('08-history');
await page.goto(base + '#/exercises'); await wait(300);
await shot('09-exercises');
const benchHref = await page.$$eval('#list a', as => as.find(a => a.innerText.includes('Barbell Bench Press')).getAttribute('href'));
await page.goto(base + benchHref); await wait(300);
t = await text();
check(t.includes('Upper Lower Block 3 · Day 1 Upper') && t.includes('Upper Lower Block 3 · Day 2 Lower') && t.includes('135 × 12 → 115 × 8'), 'exercise page groups by workout and shows drops');
check(t.includes('Progress') && t.includes('Best,') && !!(await page.$('.chart svg path.line')), 'exercise page shows progress chart');
await shot('10-exercise');
await click('[data-group="date"]');
await shot('11-exercise-date');
const pullHref = await page.evaluate(async () => { const s = await import('./js/store.js'); return '#/exercise/' + s.findExerciseByName('Pull-ups').id; });
await page.goto(base + pullHref); await wait(300);
check((await text()).includes('Swapped for Lat Pulldown'), 'planned exercise page notes the swap');

// Past-log edit
await page.goto(base + '#/history'); await wait(300);
await click('#view a.card');
await wait(300);
await type('#e0k0-r', '6');
await page.goto(base + '#/settings'); await wait(900);
const reps = await page.evaluate(async () => { const s = await import('./js/store.js'); return s.sessionsSorted()[0].entries[0].sets[0].reps; });
check(reps === 6, 'editing a past log saves');
await shot('12-settings');

// Backup round trip + program import
const counts = await page.evaluate(async () => {
  const t = await import('./js/transfer.js'); const s = await import('./js/store.js'); const db = await import('./js/db.js');
  const backup = JSON.parse(JSON.stringify(await t.buildBackup()));
  const before = [s.cache.programs.length, s.cache.sessions.length, s.cache.exercises.length];
  await new Promise((res, rej) => { const r = indexedDB.deleteDatabase('workout-catalog'); r.onsuccess = res; r.onerror = rej; r.onblocked = res; });
  return { before, backupSize: JSON.stringify(backup).length, backup };
});
await page.reload({ waitUntil: 'networkidle0' });
const after = await page.evaluate(async (backup) => {
  const t = await import('./js/transfer.js'); const s = await import('./js/store.js');
  const empty = s.cache.programs.length;
  await t.restoreBackup(backup);
  const n = await t.importPrograms({ type: 'workout-catalog-programs', programs: [{ name: 'Imported Push Day', source: 'Trainerize', workouts: [{ name: 'Push', slots: [{ group: 'A1', exercise: 'barbell bench press', sets: 4, reps: '8-12', substitutes: ['Machine chest press'] }] }] }] });
  return { empty, restored: [s.cache.programs.length - n, s.cache.sessions.length, s.cache.exercises.length], n, benchCount: s.cache.exercises.filter(e => /bench press/i.test(e.name) && !/dumbbell/i.test(e.name)).length };
}, counts.backup);
check(JSON.stringify(after.restored.slice(0, 2)) === JSON.stringify(counts.before.slice(0, 2)), `backup restores programs and sessions ${counts.before} -> ${after.restored}`);
check(after.n === 1 && after.benchCount === 1, 'program import reuses existing exercise by name');

// Offline
await page.goto(base, { waitUntil: 'networkidle0' });
await page.evaluate(() => navigator.serviceWorker.ready);
await wait(1500);
await page.setOfflineMode(true);
await page.reload({ waitUntil: 'load' }); await wait(500);
check((await text()).includes('Upper Lower Block 3'), 'app loads offline with data');
await shot('13-offline-catalog');
await page.setOfflineMode(false);

// no horizontal overflow
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
check(overflow <= 0, 'no sideways scroll on catalog');
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
if (errors.length) process.exitCode = 1;
await browser.close();
