import * as store from '../store.js';
import { esc, toast, ask, choose, confirmAction } from '../ui.js';
import { buildBackup, restoreBackup, importPrograms, saveFile } from '../transfer.js';
import { today } from '../model.js';
import * as db from '../db.js';

export const APP_VERSION = '0.2.0';

export function settingsView(root) {
  function draw() {
    const { gyms, settings, programs, sessions, exercises } = store.cache;
    root.innerHTML = `
      <header class="top"><h1>Settings</h1></header>
      <section class="card"><h2>Gyms</h2>
        <p class="muted">Machine and cable exercises keep a separate history for each gym.</p>
        ${gyms.map(g => `<div class="row"><span class="grow">${esc(g.name)}${g.id === settings.defaultGymId ? ' <span class="pill">Usual</span>' : ''}</span>
          <button class="btn small" data-act="gym" data-id="${g.id}">Options</button></div>`).join('') || '<p class="muted">No gyms yet.</p>'}
        <button class="btn" data-act="gym-add">Add a gym</button>
      </section>
      <section class="card"><h2>Add programs from a file</h2>
        <p class="muted">Load a programs file prepared for this app. Nothing already in your catalog is changed.</p>
        <label class="btn">Choose programs file<input type="file" id="import-file" accept=".json,application/json" hidden></label>
      </section>
      <section class="card"><h2>Backup</h2>
        <p class="muted">${programs.length} programs, ${sessions.length} logged sessions, ${exercises.length} exercises on this device.${settings.lastBackup ? ` Last backup ${esc(settings.lastBackup)}.` : ''}</p>
        <div class="row wrap"><button class="btn primary" data-act="export">Export everything</button>
        <label class="btn">Restore from a backup<input type="file" id="restore-file" accept=".json,application/json" hidden></label></div>
      </section>
      <section class="card"><h2>About</h2>
        <p class="muted">Workout Catalog ${APP_VERSION}. Your data is stored on this device and works offline. Sync with Google Sheets is not set up yet.</p>
        <p class="muted" id="persist"></p>
        <button class="btn" data-act="update">Check for an app update</button>
      </section>`;
    navigator.storage?.persisted?.().then(ok => {
      const el = root.querySelector('#persist');
      if (el) el.textContent = ok ? 'This device is set to keep your data.' : 'Tip: add the app to your Home Screen so iOS keeps your data, and export a backup now and then.';
    });
  }

  async function readJson(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return null;
    try { return JSON.parse(await file.text()); } catch { toast('That file could not be read'); return null; }
  }

  root.addEventListener('change', async e => {
    if (e.target.id === 'import-file') {
      const data = await readJson(e.target);
      if (!data) return;
      try {
        if (data.type === 'workout-catalog-backup') return toast('That is a backup file. Use Restore from a backup.');
        const n = await importPrograms(data);
        toast(`Added ${n} program${n === 1 ? '' : 's'}`);
        location.hash = '#/catalog';
      } catch (err) { toast(err.message); }
    }
    if (e.target.id === 'restore-file') {
      const data = await readJson(e.target);
      if (!data) return;
      try { const n = await restoreBackup(data); toast(n ? `Restored ${n} items` : 'Everything was already up to date'); draw(); }
      catch (err) { toast(err.message); }
    }
  });

  root.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'gym-add') {
      const name = await ask('Add a gym', { placeholder: 'Gym name', okLabel: 'Add gym' });
      if (name) { const g = await store.ensureGym(name); if (!store.cache.settings.defaultGymId) await store.saveSettings({ defaultGymId: g.id }); draw(); }
    }
    if (act === 'gym') {
      const g = store.cache.gyms.find(x => x.id === b.dataset.id);
      const pick = await choose(g.name, [{ label: 'Make this my usual gym', value: 'default' }, { label: 'Rename', value: 'rename' }, { label: 'Delete', value: 'del', danger: true }]);
      if (pick === 'default') await store.saveSettings({ defaultGymId: g.id });
      if (pick === 'rename') { const name = await ask('Rename gym', { value: g.name, okLabel: 'Rename' }); if (name) { await db.put('gyms', { ...g, name }); await store.load(); } }
      if (pick === 'del' && await confirmAction('Delete this gym?', 'Delete gym', 'Sessions logged there keep their numbers but lose the gym label.')) {
        await db.remove('gyms', g.id);
        if (store.cache.settings.defaultGymId === g.id) await store.saveSettings({ defaultGymId: null });
        await store.load();
      }
      draw();
    }
    if (act === 'export') {
      const backup = await buildBackup();
      await saveFile(`workout-catalog-backup-${today()}.json`, JSON.stringify(backup));
      await store.saveSettings({ lastBackup: today() });
      draw();
    }
    if (act === 'update') {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg) return toast('Updates need the installed app or a normal browser tab');
      try { await reg.update(); toast(reg.installing || reg.waiting ? 'Update found. It will load in a moment.' : 'You have the latest version'); }
      catch { toast('Could not check. Are you offline?'); }
    }
  });
  draw();
}
