import * as store from '../store.js';
import { esc, toast, ask, choose, confirmAction } from '../ui.js';
import { buildBackup, restoreBackup, importPrograms, saveFile } from '../transfer.js';
import { today } from '../model.js';
import * as db from '../db.js';
import * as sync from '../sync.js';

export const APP_VERSION = '0.3.0';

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
      <section class="card" id="sync-card"></section>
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
        <p class="muted">Workout Catalog ${APP_VERSION}. Your data is stored on this device and works offline.</p>
        <p class="muted" id="persist"></p>
        <button class="btn" data-act="update">Check for an app update</button>
      </section>`;
    drawSync();
    navigator.storage?.persisted?.().then(ok => {
      const el = root.querySelector('#persist');
      if (el) el.textContent = ok ? 'This device is set to keep your data.' : 'Tip: add the app to your Home Screen so iOS keeps your data, and export a backup now and then.';
    });
  }

  function drawSync() {
    const el = root.querySelector('#sync-card');
    if (!el) return;
    const cfg = sync.config(), st = sync.status;
    const when = cfg.lastSyncOk ? new Date(cfg.lastSyncOk).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    let body;
    if (!cfg.clientId) {
      body = `<p class="muted">Keep a copy of everything in a Google Sheet in your own Drive. This needs a Google client ID, which is a one-time setup.</p>
        <label class="f"><span>Google client ID</span><input id="sync-client" placeholder="1234567890-abc123.apps.googleusercontent.com" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
        <button class="btn primary" data-act="sync-client">Save client ID</button>`;
    } else if (!cfg.sheetId) {
      body = `<p class="muted">Ready to connect. The app can only open the one sheet it creates or that you pick here.</p>
        <div class="row wrap"><button class="btn primary" data-act="sync-now" ${st.busy ? 'disabled' : ''}>${st.busy ? 'Connecting…' : 'Create my sheet and sync'}</button>
        <button class="btn" data-act="sync-existing">Use an existing sheet</button>
        <button class="btn ghost" data-act="sync-reset">Change client ID</button></div>`;
    } else {
      body = `<p class="muted">${st.busy ? 'Syncing…' : st.needsSignIn ? 'Changes are waiting. Tap Sync now to sign in to Google.' : when ? `Last synced ${esc(when)}.` : 'Not synced yet.'}</p>
        <div class="row wrap"><button class="btn primary" data-act="sync-now" ${st.busy ? 'disabled' : ''}>Sync now</button>
        <a class="btn" href="${esc(sync.sheetUrl())}" target="_blank" rel="noopener">Open the sheet</a>
        <button class="btn ghost" data-act="sync-off">Disconnect</button></div>`;
    }
    el.innerHTML = `<h2>Google Sheets sync</h2>${body}${st.error ? `<p class="note">${esc(st.error)}</p>` : ''}`;
  }
  const offStatus = sync.onStatus(drawSync);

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
    if (act === 'sync-client') {
      const id = root.querySelector('#sync-client').value.trim();
      if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return toast('That does not look like a Google client ID');
      sync.setConfig({ clientId: id });
    }
    if (act === 'sync-reset') sync.setConfig({ clientId: '' });
    if (act === 'sync-existing') {
      const link = await ask('Use an existing sheet', { placeholder: 'Paste the Google Sheet link', okLabel: 'Use this sheet', message: 'Use this to get your data back on a new phone. It must be a sheet this app created.' });
      if (link === null) return;
      const id = sync.sheetIdFromUrl(link);
      if (!id) return toast('That link is not a Google Sheet');
      sync.setConfig({ sheetId: id, lastSyncAt: 0 });
    }
    if (act === 'sync-now') {
      try {
        const r = await sync.sync({ interactive: true });
        if (r) toast(r.pulled || r.pushed ? `Synced: ${r.pushed} sent, ${r.pulled} received` : 'Everything is up to date');
        draw();
      } catch (err) { toast(err.message); }
    }
    if (act === 'sync-off' && await confirmAction('Disconnect Google Sheets?', 'Disconnect', 'Your data stays on this device and the sheet stays in your Drive.')) sync.disconnect();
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
  return offStatus;
}
