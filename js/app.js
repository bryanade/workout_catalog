import * as store from './store.js';
import { persist } from './db.js';
import { toast } from './ui.js';
import * as sync from './sync.js';
import { catalogView } from './views/catalog.js';
import { programView } from './views/program.js';
import { editorView } from './views/editor.js';
import { logView } from './views/log.js';
import { historyView } from './views/history.js';
import { exercisesView, exerciseView, duplicatesView } from './views/exercises.js';
import { settingsView } from './views/settings.js';

const routes = {
  catalog: [catalogView, 'catalog'], program: [programView, 'catalog'], edit: [editorView, 'catalog'],
  log: [logView, 'history'], history: [historyView, 'history'],
  exercises: [exercisesView, 'exercises'], exercise: [exerciseView, 'exercises'], duplicates: [duplicatesView, 'exercises'],
  settings: [settingsView, 'settings'],
};

const main = document.getElementById('view');
let cleanup = null;

async function render() {
  const [name, id] = location.hash.replace(/^#\/?/, '').split('/');
  const [view, tab] = routes[name] || routes.catalog;
  try { await cleanup?.(); } catch (e) { console.error(e); }
  // A fresh container per screen, so each screen's event listeners go away with it.
  const el = document.createElement('div');
  el.className = 'screen';
  main.replaceChildren(el);
  // The editor holds unsaved changes, so the tab bar is hidden there to avoid leaving by accident.
  document.body.classList.toggle('no-tabs', name === 'edit');
  for (const a of document.querySelectorAll('nav.tabs a')) a.toggleAttribute('aria-current', a.dataset.tab === tab);
  try { cleanup = (await view(el, id)) || null; }
  catch (e) { console.error(e); el.innerHTML = '<p class="pad">Something went wrong showing this screen. Go back and try again.</p>'; cleanup = null; }
  window.scrollTo(0, 0);
}

async function start() {
  try { await store.load(); }
  catch (e) { console.error(e); main.innerHTML = '<p class="pad">This browser is blocking on-device storage, so the app cannot save your data. Private browsing can cause this.</p>'; return; }
  window.addEventListener('hashchange', render);
  await render();
  persist();
  // Background sync: after changes, when the connection returns, and when the app comes back to the front.
  store.onChange(() => sync.scheduleAuto());
  window.addEventListener('online', () => sync.scheduleAuto(1000));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync.scheduleAuto(1000); });
  sync.onStatus(() => document.querySelector('nav.tabs a[data-tab="settings"]')?.classList.toggle('attn', sync.status.needsSignIn));
  sync.scheduleAuto(1500);
  if ('serviceWorker' in navigator) {
    try {
      const hadController = !!navigator.serviceWorker.controller;
      await navigator.serviceWorker.register('./sw.js');
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) toast('App updated. Reopen it to use the new version.'); });
    } catch (e) { console.warn('Offline support is unavailable', e); }
  }
}

start();
