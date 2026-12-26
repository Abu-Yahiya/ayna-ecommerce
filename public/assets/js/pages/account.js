import { initLayout, api, html, render, $, $$, money, dateFmt, getMe, logout, showFieldErrors, formData, setBusy, toast } from '../core.js';

await initLayout({ title: 'My account' });
const me = await getMe();
if (!me) location.replace('/login?next=/account');
if (me?.role === 'admin') location.replace('/admin');

const root = $('#account');
const TABS = [['orders', 'Orders'], ['profile', 'Profile'], ['addresses', 'Addresses'], ['password', 'Password']];
let tab = TABS.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : 'orders';
let user = me;

render(root, html`
  <div class="page-head" style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:end">
    <div><h1>My account</h1><p>Hello, ${me?.name}</p></div>
    <button class="btn btn-ghost btn-sm" type="button" id="logout">Log out</button>
  </div>
  <div class="tabs" role="tablist">${TABS.map(([k, l]) => html`<button type="button" role="tab" id="tab-${k}" aria-controls="panel" data-tab="${k}">${l}</button>`)}</div>
  <div id="panel" role="tabpanel"></div>`);
$('#logout').addEventListener('click', logout);
const panel = $('#panel');

function selectTab(k) {
  tab = k;
  history.replaceState(null, '', `#${k}`);
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === k));
  panel.setAttribute('aria-labelledby', `tab-${k}`);
  ({ orders, profile, addresses, password })[k]();
}
root.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) selectTab(b.dataset.tab); });

async function orders() {
  render(panel, html`<div class="skeleton" style="height:180px"></div>`);
  const list = await api('/api/account/orders').catch((err) => { render(panel, html`<div class="alert alert-error">${err.message}</div>`); return null; });
  if (!list) return;
  render(panel, list.length ? html`<div class="order-list">${list.map((o) => html`
    <a class="order-row" href="/order?no=${o.order_no}">
      <span class="line-img">${o.image ? html`<img src="${o.image}" alt="" width="120" height="120">` : ''}</span>
      <span><strong>Order #${o.order_no}</strong><br><span class="muted">${dateFmt(o.created_at)} · ${o.item_count} item${o.item_count === 1 ? '' : 's'}</span></span>
      <span style="text-align:right"><span class="price">${money(o.total)}</span><br><span class="status-text s-${o.status}">${o.status_label}</span></span>
    </a>`)}</div>` : html`<div class="empty"><h2>No orders yet</h2><a class="btn" href="/shop">Start shopping</a></div>`);
}

function profile() {
  render(panel, html`
    <form class="panel form-grid" id="pf" style="max-width:560px" novalidate>
      <div class="field"><label for="p-name">Full name</label><input class="input" id="p-name" name="name" value="${user.name}" autocomplete="name"><span class="err" data-for="name" hidden></span></div>
      <div class="field"><label for="p-email">Email</label><input class="input" id="p-email" name="email" type="email" value="${user.email}" autocomplete="email"><span class="err" data-for="email" hidden></span></div>
      <div class="field"><label for="p-phone">Mobile number</label><input class="input" id="p-phone" name="phone" type="tel" value="${user.phone}" autocomplete="tel"><span class="err" data-for="phone" hidden></span></div>
      <div><button class="btn" type="submit">Save changes</button></div>
    </form>`);
  const f = $('#pf');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    setBusy(btn, true);
    try {
      user = (await api('/api/account/profile', { method: 'PUT', body: formData(f) })).user;
      toast('Profile saved');
    } catch (err) { if (!showFieldErrors(f, err)) toast(err.message, { error: true }); }
    setBusy(btn, false);
  });
}

function addressForm(a = {}) {
  return html`
    <form class="panel form-grid" id="af" novalidate data-id="${a.id || ''}">
      <h2>${a.id ? 'Edit address' : 'Add an address'}</h2>
      <div class="form-grid two">
        <div class="field"><label for="a-label">Label</label><input class="input" id="a-label" name="label" value="${a.label || 'Home'}" placeholder="Home, Office"></div>
        <div class="field"><label for="a-name">Name</label><input class="input" id="a-name" name="name" value="${a.name || user.name}"><span class="err" data-for="name" hidden></span></div>
        <div class="field"><label for="a-phone">Mobile number</label><input class="input" id="a-phone" name="phone" type="tel" value="${a.phone || user.phone}"><span class="err" data-for="phone" hidden></span></div>
        <div class="field"><label for="a-area">Delivery area</label><select class="select" id="a-area" name="area"><option value="dhaka" ${a.area === 'outside' ? '' : html`selected`}>Inside Dhaka</option><option value="outside" ${a.area === 'outside' ? html`selected` : ''}>Outside Dhaka</option></select></div>
        <div class="field"><label for="a-city">City / district</label><input class="input" id="a-city" name="city" value="${a.city || ''}"><span class="err" data-for="city" hidden></span></div>
      </div>
      <div class="field"><label for="a-line">Full address</label><textarea class="textarea" id="a-line" name="address_line" rows="2">${a.address_line || ''}</textarea><span class="err" data-for="address_line" hidden></span></div>
      <label class="check"><input type="checkbox" name="is_default" ${a.is_default ? html`checked` : ''}> Use as my default address</label>
      <div style="display:flex;gap:10px"><button class="btn" type="submit">Save address</button>${a.id ? html`<button class="btn btn-ghost" type="button" data-cancel-edit>Cancel</button>` : ''}</div>
    </form>`;
}

async function addresses(list) {
  if (!list) list = await api('/api/account/addresses').catch(() => []);
  render(panel, html`
    <div style="display:grid;gap:20px">
      ${list.length ? html`<div class="address-cards">${list.map((a) => html`
        <div class="address-card">
          <strong>${a.label || 'Address'}${a.is_default ? html` <span class="muted" style="font-weight:400">· Default</span>` : ''}</strong>
          <span>${a.name} · ${a.phone}</span>
          <span class="muted">${a.address_line}, ${a.city} (${a.area === 'dhaka' ? 'inside Dhaka' : 'outside Dhaka'})</span>
          <div class="row-actions"><button class="link-btn" type="button" data-edit="${a.id}">Edit</button><button class="link-btn" type="button" data-del="${a.id}">Delete</button></div>
        </div>`)}</div>` : html`<p class="muted">You have no saved addresses yet.</p>`}
      <div id="af-slot">${addressForm()}</div>
    </div>`);
  bindAddressForm(list);
  panel.onclick = async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) { render($('#af-slot'), addressForm(list.find((a) => a.id === Number(ed.dataset.edit)))); bindAddressForm(list); $('#af input').focus(); }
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
    try {
      const list = await api(id ? `/api/account/addresses/${id}` : '/api/account/addresses', { method: id ? 'PUT' : 'POST', body: formData(f) });
      toast('Address saved');
      addresses(list);
    } catch (err) { if (!showFieldErrors(f, err)) toast(err.message, { error: true }); }
  });
}

function password() {
  render(panel, html`
    <form class="panel form-grid" id="pw" style="max-width:480px" novalidate>
      <div class="field"><label for="cur">Current password</label><input class="input" id="cur" name="current" type="password" autocomplete="current-password"><span class="err" data-for="current" hidden></span></div>
      <div class="field"><label for="npw">New password</label><input class="input" id="npw" name="password" type="password" autocomplete="new-password" minlength="8"><span class="hint">At least 8 characters.</span><span class="err" data-for="password" hidden></span></div>
      <div><button class="btn" type="submit">Change password</button></div>
    </form>`);
  const f = $('#pw');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/account/password', { method: 'PUT', body: formData(f) });
      f.reset();
      toast('Password changed. Other devices have been logged out.');
    } catch (err) { if (!showFieldErrors(f, err)) toast(err.message, { error: true }); }
  });
}

if (me) selectTab(tab);
