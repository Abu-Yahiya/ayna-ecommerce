import { api, html, render, $, money, dateFmt, statusBadge, route, setQuery, pager, toast, downloadCsv, confirmAction } from './app.js';

export default async function customers(el, r) {
  if (r.parts[1]) return profile(el, decodeURIComponent(r.parts[1]));
  return list(el);
}

const SEGMENTS = [['', 'All'], ['repeat', 'Repeat buyers'], ['registered', 'With account'], ['guest', 'Guests'], ['none', 'No orders yet']];
const SORTS = [['recent', 'Last order'], ['spent', 'Total spent'], ['orders', 'Number of orders'], ['name', 'Name']];

async function list(el) {
  const q = route().query;
  const params = new URLSearchParams();
  for (const k of ['q', 'segment', 'sort', 'page']) if (q.get(k)) params.set(k, q.get(k));
  const d = await api(`/api/admin/customers?${params}`);
  render(el, html`
    <div class="view-head">
      <div><h1>Customers</h1><p>Everyone who ordered or created an account, grouped by phone number. ${d.total} total.</p></div>
      <div class="actions"><button class="btn btn-ghost btn-sm" type="button" data-export>Export CSV</button></div>
    </div>
    <div class="seg" role="group" aria-label="Segment">${SEGMENTS.map(([k, l]) => html`<button type="button" data-seg="${k}" aria-current="${(q.get('segment') || '') === k}">${l}</button>`)}</div>
    <form class="toolbar" data-search>
      <label class="sr-only" for="cq">Search</label>
      <input class="input grow" id="cq" name="q" type="search" placeholder="Name, phone, email or city" value="${q.get('q') || ''}">
      <label class="sr-only" for="cs">Sort by</label>
      <select class="select" id="cs" name="sort">${SORTS.map(([k, l]) => html`<option value="${k}" ${(q.get('sort') || 'recent') === k ? html`selected` : ''}>Sort: ${l}</option>`)}</select>
      <button class="btn btn-sm" type="submit">Search</button>
    </form>
    ${d.items.length ? html`<div class="table-wrap"><table class="t"><thead><tr><th>Customer</th><th>Phone</th><th>City</th><th>Account</th><th class="num">Orders</th><th class="num">Spent</th><th>Last order</th></tr></thead><tbody>
      ${d.items.map((c) => html`<tr>
        <td><a class="row-link" href="#/customers/${encodeURIComponent(c.key)}">${c.name}</a>${c.email ? html`<br><span class="muted">${c.email}</span>` : ''}</td>
        <td>${c.phone || html`<span class="muted">–</span>`}</td>
        <td>${c.city || html`<span class="muted">–</span>`}</td>
        <td>${c.registered ? 'Registered' : html`<span class="muted">Guest</span>`}</td>
        <td class="num">${c.orders}${c.completed >= 2 ? html`<br><span class="muted" style="font-size:.82rem">repeat</span>` : ''}</td>
        <td class="num"><strong>${money(c.spent)}</strong></td>
        <td>${c.last_order ? dateFmt(c.last_order) : html`<span class="muted">Never</span>`}</td>
      </tr>`)}
    </tbody></table></div>` : html`<div class="card-a empty-a">No customers found.</div>`}
    ${pager(d.page, d.pages, (p) => { setQuery({ page: p }); list(el); })}`);
  $('.seg', el).addEventListener('click', (e) => { const b = e.target.closest('[data-seg]'); if (b) { setQuery({ segment: b.dataset.seg, page: '' }); list(el); } });
  $('[data-search]', el).addEventListener('submit', (e) => { e.preventDefault(); const f = new FormData(e.target); setQuery({ q: f.get('q'), sort: f.get('sort') === 'recent' ? '' : f.get('sort'), page: '' }); list(el); });
  $('[data-export]', el).addEventListener('click', () => downloadCsv('/api/admin/customers.csv'));
}

async function profile(el, key) {
  const c = await api(`/api/admin/customers/${encodeURIComponent(key)}`);
  const avg = c.completed ? Math.round(c.spent / c.completed) : 0;
  render(el, html`
    <a class="back" href="#/customers">← All customers</a>
    <div class="view-head">
      <div><h1>${c.name}</h1><p>${c.registered ? (c.active ? 'Registered customer' : 'Registered customer · account disabled') : 'Guest customer'} · first seen ${dateFmt(c.joined)}</p></div>
      <div class="actions">
        ${c.phone ? html`<a class="btn btn-ghost btn-sm" href="tel:${c.phone}">Call</a><a class="btn btn-ghost btn-sm" href="https://wa.me/88${c.phone}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        ${c.user_id ? html`<button class="btn btn-ghost btn-sm" type="button" data-active="${c.active ? '0' : '1'}">${c.active ? 'Disable account' : 'Enable account'}</button>` : ''}
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><span class="k-label">Total spent</span><span class="k-value">${money(c.spent)}</span><span class="k-note">Confirmed orders onwards</span></div>
      <div class="kpi"><span class="k-label">Orders</span><span class="k-value">${c.orders}</span><span class="k-note">${c.completed} confirmed or later</span></div>
      <div class="kpi"><span class="k-label">Average order</span><span class="k-value">${money(avg)}</span></div>
      <div class="kpi"><span class="k-label">Last order</span><span class="k-value" style="font-size:1.2rem">${c.last_order ? dateFmt(c.last_order) : 'None'}</span></div>
    </div>
    <div class="cols-2">
      <div class="stack">
        <section class="card-a"><h2>Orders</h2>
          ${c.order_list.length ? html`<div class="table-wrap" style="border:0"><table class="t t-compact"><thead><tr><th>Order</th><th>Date</th><th>Status</th><th class="num">Items</th><th class="num">Total</th></tr></thead><tbody>
            ${c.order_list.map((o) => html`<tr><td><a class="row-link" href="#/orders/${o.order_no}">#${o.order_no}</a></td><td>${dateFmt(o.created_at)}</td><td>${statusBadge(o.status, o.status_label)}</td><td class="num">${o.item_count}</td><td class="num">${money(o.total)}</td></tr>`)}
          </tbody></table></div>` : html`<p class="muted">No orders yet.</p>`}
        </section>
        ${c.favourites.length ? html`<section class="card-a"><h2>Most bought</h2><ul class="list-plain">${c.favourites.map((f) => html`<li><span>${f.name}</span><span class="muted">${f.qty} bought</span></li>`)}</ul></section>` : ''}
      </div>
      <div class="stack">
        <section class="card-a"><h2>Contact</h2>
          <dl class="kv">
            <div><dt>Phone</dt><dd>${c.phone || '–'}</dd></div>
            <div><dt>Email</dt><dd>${c.email || '–'}</dd></div>
            <div><dt>City</dt><dd>${c.city || '–'}</dd></div>
          </dl>
          ${c.addresses.length ? html`<h3 style="font-size:1rem;margin:16px 0 8px">Saved addresses</h3><ul class="list-plain">${c.addresses.map((a) => html`<li><span>${a.address_line}, ${a.city}${a.is_default ? html` <span class="muted">(default)</span>` : ''}</span></li>`)}</ul>` : ''}
        </section>
        ${c.phone ? html`<section class="card-a"><h2>Private notes</h2>
          <form class="form-grid" data-notes>
            <label class="sr-only" for="cn">Notes</label>
            <textarea class="textarea" id="cn" name="notes" rows="5" placeholder="E.g. prefers evening delivery, sensitive skin">${c.notes}</textarea>
            <div><button class="btn btn-sm" type="submit">Save notes</button></div>
          </form></section>` : ''}
      </div>
    </div>`);
  $('[data-notes]', el)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api(`/api/admin/customers/${encodeURIComponent(c.phone)}/notes`, { method: 'PUT', body: { notes: new FormData(e.target).get('notes') } }); toast('Notes saved'); } catch (err) { toast(err.message, { error: true }); }
  });
  $('[data-active]', el)?.addEventListener('click', async (e) => {
    const enable = e.currentTarget.dataset.active === '1';
    if (!enable && !(await confirmAction('Disable this account?', 'The customer will be logged out and cannot log in. Their orders stay in the system.', 'Disable'))) return;
    try {
      await api(`/api/admin/customers/${encodeURIComponent(key)}/active`, { method: 'PUT', body: { is_active: enable } });
      toast(enable ? 'Account enabled' : 'Account disabled');
      profile(el, key);
    } catch (err) { toast(err.message, { error: true }); }
  });
}
