// Admin single-page app: shell, hash router and shared helpers.
import { api, html, render, $, $$, money, toast, raw, esc, dateFmt, dateTimeFmt, icon, logoMark } from '../core.js';

export { api, html, render, $, $$, money, toast, raw, esc, dateFmt, dateTimeFmt };

// Admin icons (one colour, 24px grid).
const A = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
const ADMIN_ICONS = {
  dashboard: `<rect x="3.5" y="3.5" width="7" height="8" rx="2" ${A}/><rect x="13.5" y="3.5" width="7" height="5" rx="2" ${A}/><rect x="13.5" y="11.5" width="7" height="9" rx="2" ${A}/><rect x="3.5" y="14.5" width="7" height="6" rx="2" ${A}/>`,
  orders: `<path d="M6 3.5h12a1 1 0 0 1 1 1v16l-3-2-2 2-2-2-2 2-2-2-3 2v-16a1 1 0 0 1 1-1Z" ${A}/><path d="M9 8.5h6M9 12.5h6" ${A}/>`,
  products: `<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" ${A}/><path d="m4 7.5 8 4.5 8-4.5M12 12v9" ${A}/>`,
  inventory: `<path d="M3.5 8 12 3.5 20.5 8v12h-17V8Z" ${A}/><path d="M7.5 20v-7h9v7M7.5 16.5h9" ${A}/>`,
  customers: `<circle cx="9" cy="8.5" r="3.5" ${A}/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" ${A}/><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6M18 14.8c1.8.7 3 2.4 3.5 5.2" ${A}/>`,
  catalog: `<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1 1 0 0 1 0 1.4l-7.1 7.1a1 1 0 0 1-1.4 0Z" ${A}/><circle cx="8" cy="8" r="1.4" ${A}/>`,
  content: `<rect x="3.5" y="4.5" width="17" height="15" rx="2.5" ${A}/><circle cx="9" cy="10" r="1.8" ${A}/><path d="m20.5 16-5-5-8 8.5" ${A}/>`,
  settings: `<circle cx="12" cy="12" r="3" ${A}/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" ${A}/>`,
  chart: `<path d="M4 20V10M10 20V4M16 20v-7M21 20H3" ${A}/>`,
  external: `<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" ${A}/>`,
  logout: `<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H4" ${A}/>`,
};
/** Admin icon by name; falls back to the storefront icon set (clock, truck, ...). */
export const adminIcon = (name) => (ADMIN_ICONS[name] ? raw(`<svg viewBox="0 0 24 24" aria-hidden="true">${ADMIN_ICONS[name]}</svg>`) : icon(name));

export const state = { me: null, meta: null };

export async function loadMeta(force = false) {
  if (!state.meta || force) state.meta = await api('/api/admin/meta');
  return state.meta;
}

export const STATUS_CLASS = (s) => `st st-${s}`;
export const statusBadge = (s, label) => html`<span class="${STATUS_CLASS(s)}">${label || state.meta?.statuses?.[s] || s}</span>`;
export const payBadge = (s) => html`<span class="${STATUS_CLASS(s)}">${state.meta?.payment_statuses?.[s] || s}</span>`;

/** Hash route helpers: "#/orders/123?status=pending" */
export function route() {
  const h = location.hash.slice(1) || '/';
  const [path, qs = ''] = h.split('?');
  return { path, parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs) };
}
export function go(path) { location.hash = path; }
export function setQuery(patch) {
  const r = route();
  for (const [k, v] of Object.entries(patch)) { if (v === '' || v === null || v === undefined) r.query.delete(k); else r.query.set(k, v); }
  const qs = r.query.toString();
  history.replaceState(null, '', `#${r.path}${qs ? `?${qs}` : ''}`);
}

export function pager(page, pages, onPage) {
  if (pages <= 1) return '';
  const nums = [];
  for (let i = 1; i <= pages; i++) if (i === 1 || i === pages || Math.abs(i - page) <= 2) nums.push(i); else if (nums.at(-1) !== '…') nums.push('…');
  const id = `pg${Math.random().toString(36).slice(2, 7)}`;
  queueMicrotask(() => {
    $(`#${id}`)?.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) onPage(Number(b.dataset.p)); });
  });
  return html`<nav class="pager" id="${id}" aria-label="Pages">${nums.map((n) => n === '…' ? html`<span>…</span>` : n === page ? html`<span aria-current="page">${n}</span>` : html`<a href="javascript:void 0" role="button" data-p="${n}">${n}</a>`)}</nav>`;
}

/** Native <dialog> form. Resolves with FormData values, or null if cancelled. */
export function dialog({ title, body, submit = 'Save', danger = false }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal';
    render(d, html`<form method="dialog" novalidate>
      <h2>${title}</h2>
      ${body}
      <div class="err-slot"></div>
      <div class="modal-actions"><button class="btn btn-ghost" value="cancel" type="button" data-cancel>Cancel</button><button class="btn ${danger ? 'btn-accent' : ''}" value="ok" type="submit">${submit}</button></div>
    </form>`);
    document.body.append(d);
    const form = $('form', d);
    const finish = (v) => { d.close(); d.remove(); resolve(v); };
    $('[data-cancel]', d).addEventListener('click', () => finish(null));
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const out = {};
      for (const [k, v] of new FormData(form)) out[k] = v;
      for (const cb of $$('input[type=checkbox][name]', form)) out[cb.name] = cb.checked;
      for (const fi of $$('input[type=file]', form)) out[`file:${fi.id}`] = fi.files[0] || null;
      finish(out);
    });
    d.showModal();
    $('input, select, textarea', form)?.focus();
  });
}
export async function confirmAction(title, text, submit = 'Confirm') {
  return (await dialog({ title, body: html`<p>${text}</p>`, submit, danger: true })) !== null;
}

/** Resizes an image in the browser (max 1600px, WebP) and uploads it. Returns the stored path. */
export async function uploadImage(file, { max = 1600 } = {}) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name}: use a JPG, PNG or WebP image`);
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let data = canvas.toDataURL('image/webp', 0.86);
  if (!data.startsWith('data:image/webp')) data = canvas.toDataURL('image/jpeg', 0.86); // older Safari
  const res = await api('/api/admin/uploads', { method: 'POST', body: { data } });
  return res.path;
}

export function downloadCsv(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.append(a);
  a.click();
  a.remove();
}

export function formValues(form) {
  const out = {};
  for (const [k, v] of new FormData(form)) out[k] = v;
  for (const cb of $$('input[type=checkbox][name]', form)) out[cb.name] = cb.checked;
  return out;
}

export function fieldErrors(form, err) {
  for (const el of $$('[aria-invalid="true"]', form)) el.removeAttribute('aria-invalid');
  let first = null;
  for (const key of Object.keys(err.fields || {})) {
    const el = form.querySelector(`[name="${key}"]`);
    if (el) { el.setAttribute('aria-invalid', 'true'); first ||= el; }
  }
  first?.focus();
  toast(err.message, { error: true });
}

// ---------- Shell ----------
const NAV = [
  ['/', 'Dashboard', 'dashboard'],
  ['/orders', 'Orders', 'orders', 'pending'],
  ['/products', 'Products', 'products'],
  ['/inventory', 'Inventory', 'inventory'],
  ['/customers', 'Customers', 'customers'],
  ['/catalog', 'Categories & brands', 'catalog'],
  ['/content', 'Banners & pages', 'content'],
  ['/settings', 'Settings', 'settings'],
];
const navLink = ([p, l, ic, c]) => html`<a href="#${p}" data-nav="${p}">${adminIcon(ic)}<span class="nav-text">${l}</span>${c ? html`<span class="count" data-count="${c}" hidden></span>` : ''}</a>`;

async function shell() {
  const store = await api('/api/store').catch(() => ({ name: 'Store' }));
  const brand = store.logo ? html`<img class="logo-img" src="${store.logo}" alt="">` : logoMark();
  const initials = (state.me.name || 'A').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  render($('#app'), html`
    <div class="admin-top"><button class="icon-btn" type="button" data-side-toggle aria-label="Open menu"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h10M4 17h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><a class="brand" href="#/">${logoMark()}<span class="logo-word">${store.name}</span></a></div>
    <div class="admin-shell">
      <aside class="side" id="side" data-open="false">
        <a class="side-brand" href="#/">${brand}<span><b>${store.name}</b><small>Admin dashboard</small></span></a>
        <nav aria-label="Admin">
          ${NAV.slice(0, 5).map(navLink)}
          <span class="nav-label">Store</span>
          ${NAV.slice(5).map(navLink)}
        </nav>
        <div class="side-foot">
          <div class="me"><span class="avatar" aria-hidden="true">${initials}</span><span><b>${state.me.name}</b><small>${state.me.email}</small></span></div>
          <a href="/" target="_blank" rel="noopener">${adminIcon('external')}View shop</a>
          <button type="button" data-logout>${adminIcon('logout')}Log out</button>
        </div>
      </aside>
      <main class="admin-main" id="view" tabindex="-1"></main>
    </div>`);
  document.title = `Admin | ${store.name}`;
  $('[data-logout]').addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {}); location.href = '/admin/login'; });
  $('[data-side-toggle]').addEventListener('click', () => { $('#side').dataset.open = 'true'; $('#side a').focus(); });
  $('#side').addEventListener('click', (e) => { if (e.target.closest('a')) $('#side').dataset.open = 'false'; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#side').dataset.open = 'false'; });
}

export async function refreshCounts() {
  try {
    const d = await api('/api/admin/orders?status=pending&page=1');
    const n = d.counts.pending || 0;
    const el = $('[data-count="pending"]');
    if (el) { el.textContent = n; el.hidden = !n; }
  } catch { /* ignore */ }
}

const VIEWS = {
  '': () => import('./dashboard.js'),
  orders: () => import('./orders.js'),
  products: () => import('./products.js'),
  inventory: () => import('./inventory.js'),
  customers: () => import('./customers.js'),
  catalog: () => import('./catalog.js'),
  content: () => import('./content.js'),
  settings: () => import('./settings.js'),
};

let renderSeq = 0;
async function router() {
  const r = route();
  const key = r.parts[0] || '';
  const loader = VIEWS[key];
  for (const a of $$('[data-nav]')) {
    const p = a.dataset.nav;
    a.toggleAttribute('aria-current', p === '/' ? key === '' : key === p.slice(1));
    if (a.hasAttribute('aria-current')) a.setAttribute('aria-current', 'page');
  }
  const view = $('#view');
  const my = ++renderSeq;
  if (!loader) { render(view, html`<div class="empty-a">Page not found. <a href="#/">Go to dashboard</a></div>`); return; }
  view.onclick = view.onchange = view.onsubmit = view.oninput = null;
  render(view, html`<div class="skeleton" style="height:240px"></div>`);
  try {
    const mod = await loader();
    if (my !== renderSeq) return;
    await mod.default(view, r);
    view.classList.remove('view-enter');
    void view.offsetWidth;
    view.classList.add('view-enter');
    view.focus({ preventScroll: true });
  } catch (err) {
    if (err.status === 401 || err.status === 403) { location.href = '/admin/login'; return; }
    console.error(err);
    render(view, html`<div class="alert alert-error">${err.message}</div>`);
  }
}

// ---------- Boot ----------
const me = await api('/api/auth/me').then((r) => r.user).catch(() => null);
if (!me || me.role !== 'admin') {
  location.replace('/admin/login');
} else {
  state.me = me;
  await loadMeta();
  await shell();
  // setQuery() uses replaceState, which does not fire hashchange, so every hashchange is a navigation.
  window.addEventListener('hashchange', () => { router(); scrollTo(0, 0); });
  router();
  refreshCounts();
  setInterval(refreshCounts, 60_000);
}
