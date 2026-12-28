import { initLayout, api, html, render, $, $$, money, dateFmt, getMe, logout, showFieldErrors, formData, setBusy, toast, icon } from '../core.js';

await initLayout({ title: 'My account' });
const me = await getMe();
if (!me) location.replace('/login?next=/account');
if (me?.role === 'admin') location.replace('/admin');

const root = $('#account');
const TABS = [
  ['overview', 'Overview', 'grid', 'Your orders and account at a glance.'],
  ['orders', 'Orders', 'bag', 'Every order you have placed with us.'],
  ['profile', 'Profile', 'user', 'Your name, email and mobile number.'],
  ['addresses', 'Addresses', 'pin', 'Saved delivery addresses for faster checkout.'],
  ['password', 'Password', 'lock', 'Change the password you use to sign in.'],
];
let tab = TABS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
let user = me;

// Order statuses grouped for badges, filters and stats.
const ACTIVE = ['pending', 'confirmed', 'processing', 'packed', 'shipped'];
const PROBLEM = ['cancelled', 'failed_delivery', 'returned'];
const tone = (s) => (s === 'delivered' ? 'ok' : PROBLEM.includes(s) ? 'bad' : s === 'refunded' ? 'muted' : 'active');
const counted = (o) => !PROBLEM.includes(o.status) && o.status !== 'refunded';

const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const firstName = (name = '') => name.trim().split(/\s+/)[0] || 'there';

function shell() {
  render(root, html`
    <div class="acct">
      <aside class="acct-side">
        <div class="acct-me">
          <span class="acct-avatar" aria-hidden="true">${initials(user.name)}</span>
          <div class="acct-me-text">
            <strong data-me-name>${user.name}</strong>
            <span data-me-email>${user.email}</span>
          </div>
        </div>
        <nav class="acct-nav" role="tablist" aria-label="Account sections" aria-orientation="vertical">
          ${TABS.map(([k, l, ic]) => html`<button type="button" role="tab" id="tab-${k}" aria-controls="panel" data-tab="${k}">${icon(ic)}<span>${l}</span></button>`)}
        </nav>
        <button class="btn btn-danger acct-logout" type="button" id="logout">${icon('logout')}Log out</button>
      </aside>
      <section class="acct-main">
        <header class="acct-head"><h1 id="acct-title"></h1><p id="acct-sub"></p></header>
        <div id="panel" role="tabpanel"></div>
      </section>
    </div>`);
  $('#logout').addEventListener('click', async (e) => {
    setBusy(e.currentTarget, true);
    await logout();
  });
}
shell();
const panel = $('#panel');

function selectTab(k, { focus = false } = {}) {
  tab = k;
  history.replaceState(null, '', `#${k}`);
  for (const b of $$('[data-tab]')) {
    const on = b.dataset.tab === k;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  const [, label, , sub] = TABS.find(([x]) => x === k);
  $('#acct-title').textContent = k === 'overview' ? `Hello, ${firstName(user.name)}` : label;
  $('#acct-sub').textContent = sub;
  panel.setAttribute('aria-labelledby', `tab-${k}`);
  panel.onclick = null;
  ({ overview, orders, profile, addresses, password })[k]();
}
root.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) { e.preventDefault(); selectTab(b.dataset.tab); scrollTo({ top: 0 }); }
});
// Arrow keys move between tabs.
$('.acct-nav').addEventListener('keydown', (e) => {
  const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
  if (!(e.key in keys)) return;
  e.preventDefault();
  const i = TABS.findIndex(([k]) => k === tab);
  selectTab(TABS[(i + keys[e.key] + TABS.length) % TABS.length][0], { focus: true });
});

// ---------- Orders (loaded once, shared by Overview and Orders) ----------
let ordersPromise;
const loadOrders = () => (ordersPromise ||= api('/api/account/orders'));

const statusBadge = (o) => html`<span class="badge-status t-${tone(o.status)}">${o.status_label}</span>`;
const orderCard = (o) => html`
  <a class="acct-order" href="/order?no=${o.order_no}">
    <span class="acct-order-img">${o.image ? html`<img src="${o.image}" alt="" width="120" height="120" loading="lazy">` : icon('bag')}</span>
    <span class="acct-order-info">
      <strong>Order #${o.order_no}</strong>
      <span class="muted">${dateFmt(o.created_at)} · ${o.item_count} item${o.item_count === 1 ? '' : 's'}</span>
    </span>
    <span class="acct-order-end">
      <span class="price">${money(o.total)}</span>
      ${statusBadge(o)}
    </span>
    <span class="acct-order-go" aria-hidden="true">${icon('chevron')}</span>
  </a>`;

const emptyOrders = () => html`
  <div class="acct-empty">
    <span class="acct-empty-icon">${icon('bag')}</span>
    <h2>No orders yet</h2>
    <p class="muted">When you place an order, you can follow it here.</p>
    <a class="btn" href="/shop">Start shopping</a>
  </div>`;

const loadError = (err) => render(panel, html`<div class="alert alert-error">${err.message}</div>`);
const skeleton = () => render(panel, html`<div class="skeleton" style="height:220px;border-radius:20px"></div>`);

async function overview() {
  skeleton();
  let list;
  try { list = await loadOrders(); } catch (err) { loadError(err); return; }
  if (tab !== 'overview') return;
  const active = list.filter((o) => ACTIVE.includes(o.status));
  const delivered = list.filter((o) => o.status === 'delivered').length;
  const spent = list.filter(counted).reduce((sum, o) => sum + o.total, 0);
  const stats = [
    ['Total orders', list.length, 'bag'],
    ['In progress', active.length, 'truck'],
    ['Delivered', delivered, 'check'],
    ['Total spent', money(spent), 'cash'],
  ];
  render(panel, html`
    <div class="acct-stack">
      <div class="acct-stats">
        ${stats.map(([l, n, ic]) => html`<div class="acct-stat"><span class="acct-stat-icon">${icon(ic)}</span><span class="acct-stat-num">${n}</span><span class="acct-stat-label">${l}</span></div>`)}
      </div>
      ${active.length ? html`
        <div class="acct-callout">
          <span class="acct-callout-icon">${icon('truck')}</span>
          <div><strong>${active.length === 1 ? 'You have 1 order on the way' : `You have ${active.length} orders on the way`}</strong>
          <p class="muted">Latest: order #${active[0].order_no}, ${active[0].status_label.toLowerCase()}.</p></div>
          <a class="btn btn-sm btn-ghost" href="/order?no=${active[0].order_no}">Track it</a>
        </div>` : ''}
      <div class="acct-card">
        <div class="acct-card-head"><h2>Recent orders</h2>${list.length > 3 ? html`<a class="link-arrow" href="#orders" data-tab="orders">View all ${icon('arrowRight')}</a>` : ''}</div>
        ${list.length ? html`<div class="acct-orders">${list.slice(0, 3).map(orderCard)}</div>` : emptyOrders()}
      </div>
      <div class="acct-quick">
        <a class="acct-quick-item" href="#profile" data-tab="profile">${icon('user')}<span><strong>Profile</strong><span class="muted">${user.phone || user.email}</span></span></a>
        <a class="acct-quick-item" href="#addresses" data-tab="addresses">${icon('pin')}<span><strong>Addresses</strong><span class="muted">Manage delivery addresses</span></span></a>
        <a class="acct-quick-item" href="/track">${icon('truck')}<span><strong>Track an order</strong><span class="muted">With order number and phone</span></span></a>
      </div>
    </div>`);
}

async function orders() {
  skeleton();
  let list;
  try { list = await loadOrders(); } catch (err) { loadError(err); return; }
  if (tab !== 'orders') return;
  if (!list.length) { render(panel, emptyOrders()); return; }
  const FILTERS = [
    ['all', 'All', () => true],
    ['active', 'In progress', (o) => ACTIVE.includes(o.status)],
    ['delivered', 'Delivered', (o) => o.status === 'delivered'],
    ['other', 'Cancelled & returned', (o) => !ACTIVE.includes(o.status) && o.status !== 'delivered'],
  ].filter(([k, , f]) => k === 'all' || list.some(f));
  let current = 'all';
  const draw = () => {
    const f = FILTERS.find(([k]) => k === current)[2];
    const shown = list.filter(f);
    render(panel, html`
      <div class="acct-stack">
        ${FILTERS.length > 2 ? html`<div class="acct-chips" role="group" aria-label="Filter orders">${FILTERS.map(([k, l, fn]) => html`<button type="button" class="chip-btn" data-filter="${k}" aria-pressed="${String(k === current)}">${l}<span>${list.filter(fn).length}</span></button>`)}</div>` : ''}
        <div class="acct-orders">${shown.map(orderCard)}</div>
      </div>`);
  };
  draw();
  panel.onclick = (e) => {
    const b = e.target.closest('[data-filter]');
    if (b) { current = b.dataset.filter; draw(); }
  };
}

// ---------- Profile ----------
function profile() {
  render(panel, html`
    <form class="acct-card form-grid" id="pf" novalidate>
      <div class="form-grid two">
        <div class="field"><label for="p-name">Full name</label><input class="input" id="p-name" name="name" value="${user.name}" autocomplete="name"><span class="err" data-for="name" hidden></span></div>
        <div class="field"><label for="p-phone">Mobile number</label><input class="input" id="p-phone" name="phone" type="tel" value="${user.phone}" autocomplete="tel"><span class="err" data-for="phone" hidden></span></div>
      </div>
      <div class="field"><label for="p-email">Email</label><input class="input" id="p-email" name="email" type="email" value="${user.email}" autocomplete="email"><span class="err" data-for="email" hidden></span></div>
      ${user.created_at ? html`<p class="muted acct-note">Customer since ${dateFmt(user.created_at, { month: 'long', year: 'numeric' })}</p>` : ''}
      <div class="acct-actions"><button class="btn" type="submit">Save changes</button></div>
    </form>`);
  const f = $('#pf');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    setBusy(btn, true);
    try {
      user = (await api('/api/account/profile', { method: 'PUT', body: formData(f) })).user;
      $('[data-me-name]').textContent = user.name;
      $('[data-me-email]').textContent = user.email;
      $('.acct-avatar').textContent = initials(user.name);
      toast('Profile saved');
    } catch (err) { if (!showFieldErrors(f, err)) toast(err.message, { error: true }); }
    setBusy(btn, false);
  });
}

// ---------- Addresses ----------
function addressForm(a = {}) {
  return html`
    <form class="acct-card form-grid" id="af" novalidate data-id="${a.id || ''}">
      <h2>${a.id ? 'Edit address' : 'Add a new address'}</h2>
      <div class="form-grid two">
        <div class="field"><label for="a-label">Label</label><input class="input" id="a-label" name="label" value="${a.label || 'Home'}" placeholder="Home, Office"></div>
        <div class="field"><label for="a-name">Name</label><input class="input" id="a-name" name="name" value="${a.name || user.name}"><span class="err" data-for="name" hidden></span></div>
        <div class="field"><label for="a-phone">Mobile number</label><input class="input" id="a-phone" name="phone" type="tel" value="${a.phone || user.phone}"><span class="err" data-for="phone" hidden></span></div>
        <div class="field"><label for="a-area">Delivery area</label><select class="select" id="a-area" name="area"><option value="dhaka" ${a.area === 'outside' ? '' : html`selected`}>Inside Dhaka</option><option value="outside" ${a.area === 'outside' ? html`selected` : ''}>Outside Dhaka</option></select></div>
        <div class="field"><label for="a-city">City / district</label><input class="input" id="a-city" name="city" value="${a.city || ''}"><span class="err" data-for="city" hidden></span></div>
      </div>
      <div class="field"><label for="a-line">Full address</label><textarea class="textarea" id="a-line" name="address_line" rows="2">${a.address_line || ''}</textarea><span class="err" data-for="address_line" hidden></span></div>
      <label class="check"><input type="checkbox" name="is_default" ${a.is_default ? html`checked` : ''}> Use as my default address</label>
      <div class="acct-actions"><button class="btn" type="submit">Save address</button>${a.id ? html`<button class="btn btn-ghost" type="button" data-cancel-edit>Cancel</button>` : ''}</div>
    </form>`;
}

async function addresses(list) {
  if (!list) {
    skeleton();
    list = await api('/api/account/addresses').catch(() => []);
    if (tab !== 'addresses') return;
  }
  render(panel, html`
    <div class="acct-stack">
      ${list.length ? html`<div class="acct-addresses">${list.map((a) => html`
        <div class="acct-address ${a.is_default ? 'is-default' : ''}">
          <div class="acct-address-head"><span class="acct-address-icon">${icon('pin')}</span><strong>${a.label || 'Address'}</strong>${a.is_default ? html`<span class="badge-status t-ok">Default</span>` : ''}</div>
          <span>${a.name} · ${a.phone}</span>
          <span class="muted">${a.address_line}, ${a.city} (${a.area === 'dhaka' ? 'inside Dhaka' : 'outside Dhaka'})</span>
          <div class="row-actions"><button class="link-btn" type="button" data-edit="${a.id}">Edit</button><button class="link-btn link-danger" type="button" data-del="${a.id}">Delete</button></div>
        </div>`)}</div>` : html`<p class="muted">You have no saved addresses yet. Add one below to check out faster.</p>`}
      <div id="af-slot">${addressForm()}</div>
    </div>`);
  bindAddressForm();
  panel.onclick = async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { render($('#af-slot'), addressForm(list.find((a) => a.id === Number(ed.dataset.edit)))); bindAddressForm(); $('#af').scrollIntoView({ block: 'start' }); $('#af input').focus({ preventScroll: true }); }
    const del = e.target.closest('[data-del]');
    if (del && confirm('Delete this address?')) {
      try { addresses(await api(`/api/account/addresses/${del.dataset.del}`, { method: 'DELETE' })); toast('Address deleted'); } catch (err) { toast(err.message, { error: true }); }
    }
    if (e.target.closest('[data-cancel-edit]')) addresses(list);
  };
}
function bindAddressForm() {
  const f = $('#af');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = f.dataset.id;
    const btn = f.querySelector('[type=submit]');
    setBusy(btn, true);
    try {
      const list = await api(id ? `/api/account/addresses/${id}` : '/api/account/addresses', { method: id ? 'PUT' : 'POST', body: formData(f) });
      toast('Address saved');
      addresses(list);
    } catch (err) { if (!showFieldErrors(f, err)) toast(err.message, { error: true }); setBusy(btn, false); }
  });
}

// ---------- Password ----------
function password() {
  render(panel, html`
    <form class="acct-card form-grid acct-narrow" id="pw" novalidate>
      <div class="field"><label for="cur">Current password</label><input class="input" id="cur" name="current" type="password" autocomplete="current-password"><span class="err" data-for="current" hidden></span></div>
      <div class="field"><label for="npw">New password</label><input class="input" id="npw" name="password" type="password" autocomplete="new-password" minlength="8"><span class="hint">At least 8 characters. Other devices will be signed out.</span><span class="err" data-for="password" hidden></span></div>
      <div class="acct-actions"><button class="btn" type="submit">Change password</button></div>
    </form>`);
  const f = $('#pw');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    setBusy(btn, true);
    try {
      await api('/api/account/password', { method: 'PUT', body: formData(f) });
      f.reset();
      toast('Password changed. Other devices have been logged out.');
    } catch (err) { if (!showFieldErrors(f, err)) toast(err.message, { error: true }); }
    setBusy(btn, false);
  });
}

addEventListener('hashchange', () => {
  const k = location.hash.slice(1);
  if (k !== tab && TABS.some(([x]) => x === k)) selectTab(k);
});

if (me) selectTab(tab);
