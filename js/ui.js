// Small DOM helpers: escaping, toasts, bottom sheets, prompts.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let toastTimer;
export function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

export function openSheet(html) {
  const d = document.createElement('dialog');
  d.className = 'sheet';
  d.innerHTML = html;
  document.body.append(d);
  d.showModal();
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  return d;
}

// Pick one of several options. Resolves the option's value, or null if dismissed.
export function choose(title, options, message = '') {
  return new Promise(resolve => {
    const d = openSheet(`
      <h2>${esc(title)}</h2>
      ${message ? `<p class="muted">${esc(message)}</p>` : ''}
      <div class="stack">
        ${options.map((o, i) => `<button class="btn ${o.danger ? 'danger' : o.primary ? 'primary' : ''}" data-i="${i}">${esc(o.label)}</button>`).join('')}
        <button class="btn ghost" data-i="-1">Cancel</button>
      </div>`);
    let result = null;
    d.addEventListener('click', e => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const i = Number(b.dataset.i);
      result = i >= 0 ? options[i].value : null;
      d.close();
    });
    d.addEventListener('close', () => resolve(result));
  });
}

export async function confirmAction(title, okLabel, message = '', danger = true) {
  return (await choose(title, [{ label: okLabel, value: true, danger, primary: !danger }], message)) === true;
}

// Ask for one line of text. Resolves the string (possibly empty), or null if cancelled.
export function ask(title, { value = '', placeholder = '', options = [], okLabel = 'OK', message = '' } = {}) {
  return new Promise(resolve => {
    const d = openSheet(`
      <form method="dialog" class="stack">
        <h2>${esc(title)}</h2>
        ${message ? `<p class="muted">${esc(message)}</p>` : ''}
        <input id="ask-input" type="text" value="${esc(value)}" placeholder="${esc(placeholder)}" list="ask-list" autocomplete="off" autocapitalize="sentences">
        <datalist id="ask-list">${options.map(o => `<option value="${esc(o)}">`).join('')}</datalist>
        <button class="btn primary" value="ok">${esc(okLabel)}</button>
        <button class="btn ghost" value="cancel" formnovalidate>Cancel</button>
      </form>`);
    const input = d.querySelector('#ask-input');
    input.focus();
    d.addEventListener('close', () => resolve(d.returnValue === 'ok' ? input.value.trim() : null));
  });
}

export function chips(all, selected, attr) {
  return all.map(t => `<button type="button" class="chip ${selected.includes(t) ? 'on' : ''}" ${attr}="${esc(t)}" aria-pressed="${selected.includes(t)}">${esc(t)}</button>`).join('');
}

export const statusLabel = { done: 'Completed', partial: 'Partial', skipped: 'Skipped', active: 'In progress' };
