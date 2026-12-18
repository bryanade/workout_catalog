import puppeteer from 'puppeteer-core';
const base = 'http://localhost:8765/';
const check = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage(); const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto(base, { waitUntil: 'networkidle0' });
await page.evaluate(async () => {
  const t = await import('./js/transfer.js'); const s = await import('./js/store.js');
  await t.importPrograms({ programs: [
    { name: 'Old block', workouts: [{ name: 'A', slots: [{ exercise: 'DB Bench Press', sets: 1, reps: 8, substitutes: ['Dumbbell bench press', 'Push-up'] }] }] },
    { name: 'New block', workouts: [{ name: 'A', slots: [{ exercise: 'Dumbbell bench press', sets: 1, reps: 8 }, { exercise: 'Leg press' }, { exercise: 'Leg raise' }] }] }] });
  for (const p of s.cache.programs) { const ses = await s.startSession(p.id, p.workouts[0].id); ses.entries[0].sets[0] = { weight: 60, reps: 8, drops: [] }; await s.finishSession(ses); }
});
await page.goto(base + '#/exercises'); await wait(300);
check((await page.$eval('#dupes', e => e.innerText)).includes('1 possible duplicate'), 'exercise list flags one possible duplicate');
await page.goto(base + '#/duplicates'); await wait(300);
await page.screenshot({ path: '/tmp/15-duplicates.png' });
const keepText = await page.$$eval('button[data-keep]', bs => bs.map(b => b.innerText));
const idx = keepText.findIndex(t => t.includes('keep "Dumbbell bench press"'));
await (await page.$$('button[data-keep]'))[idx].click(); await wait(500);
const r = await page.evaluate(async () => {
  const s = await import('./js/store.js'); const m = await import('./js/model.js');
  const ex = s.findExerciseByName('db bench press');
  return { names: s.cache.exercises.map(e => e.name).sort(), alias: ex?.name, aliases: ex?.aliases,
    slots: s.cache.programs.map(p => p.workouts[0].slots[0]).map(sl => [s.exName(sl.exerciseId), sl.substitutes.map(s.exName)]),
    hist: m.exerciseSeries(s.cache.sessions, ex.id, 'weight').length, empty: document.querySelector('#view').innerText.includes('No duplicates found') };
});
check(r.alias === 'Dumbbell bench press' && r.aliases.includes('DB Bench Press') && !r.names.includes('DB Bench Press'), 'old name kept as alias: ' + JSON.stringify(r.aliases));
check(JSON.stringify(r.slots) === JSON.stringify([['Dumbbell bench press', ['Push-up']], ['Dumbbell bench press', []]]), 'programs repointed, self-substitute removed: ' + JSON.stringify(r.slots));
check(r.hist === 2 && r.empty, 'history joined, list now empty');
console.log(errors.length ? 'ERRORS ' + errors.join('\n') : 'no page errors'); if (errors.length) process.exitCode = 1;
await browser.close();
