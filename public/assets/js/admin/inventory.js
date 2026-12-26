import { api, html, render, $, money, dateTimeFmt, dateFmt, route, setQuery, dialog, toast, state } from './app.js';

const REASONS = { restock: 'New stock arrived', manual: 'Manual change', damage: 'Damaged', return: 'Returned by customer', correction: 'Stock count correction', expired: 'Expired', order: 'Order', cancel: 'Order cancelled' };

export default async function inventory(el, r) {
  if (r.parts[1] === 'history') return history(el, r.query);
  return list(el);
}

async function list(el) {
  const q = route().query;
  const params = new URLSearchParams();
  for (const k of ['q', 'filter', 'category']) if (q.get(k)) params.set(k, q.get(k));
  const d = await api(`/api/admin/inventory?${params}`);
  const s = d.summary;
  const filter = q.get('filter') || '';
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  render(el, html`
    <div class="view-head">
      <div><h1>Inventory</h1><p>Stock is taken out when you confirm an order. Pending orders are shown as reserved.</p></div>
      <div class="actions"><a class="btn btn-ghost btn-sm" href="#/inventory/history">Stock history</a></div>
    </div>
    <div class="kpis">
      <div class="kpi"><span class="k-label">Units in stock</span><span class="k-value">${s.units}</span><span class="k-note">${s.variants} product variants</span></div>
      <div class="kpi"><span class="k-label">Stock value at selling price</span><span class="k-value">${money(s.retail_value)}</span></div>
      <button class="kpi ${s.low ? 'attention' : ''}" type="button" data-filter="low" style="text-align:left;cursor:pointer;font:inherit"><span class="k-label">Low stock</span><span class="k-value">${s.low}</span><span class="k-note">At or below the low-stock level</span></button>
      <button class="kpi ${s.out_of_stock ? 'attention' : ''}" type="button" data-filter="out" style="text-align:left;cursor:pointer;font:inherit"><span class="k-label">Out of stock</span><span class="k-value">${s.out_of_stock}</span><span class="k-note">Shown as out of stock in the shop</span></button>
    </div>
    <div class="seg" role="group" aria-label="Show">${[['', 'All'], ['low', 'Low stock'], ['out', 'Out of stock'], ['expiring', 'Expiring in 90 days']].map(([k, l]) => html`<button type="button" data-filter="${k}" aria-current="${filter === k}">${l}</button>`)}</div>
    <form class="toolbar" data-search>
      <label class="sr-only" for="iq">Search</label>
      <input class="input grow" id="iq" name="q" type="search" placeholder="Product, SKU or batch" value="${q.get('q') || ''}">
      <label class="sr-only" for="ic">Category</label>
      <select class="select" id="ic" name="category"><option value="">All categories</option>${state.meta.categories.map((c) => html`<option value="${c.id}" ${String(c.id) === q.get('category') ? html`selected` : ''}>${c.name}</option>`)}</select>
      <button class="btn btn-sm" type="submit">Search</button>
    </form>
    ${d.items.length ? html`<div class="table-wrap"><table class="t"><thead><tr><th>Product</th><th>SKU</th><th>Batch / expiry</th><th class="num">In stock</th><th class="num">Reserved</th><th class="num">Price</th><th></th></tr></thead><tbody>
      ${d.items.map((v) => html`<tr>
        <td><a class="row-link" href="#/products/${v.product_id}">${v.product_name}</a>${v.label ? html` <span class="muted">· ${v.label}</span>` : ''}${v.product_active ? '' : html`<br><span class="muted">Hidden from shop</span>`}<br><span class="muted" style="font-size:.85rem">${v.category || ''}</span></td>
        <td>${v.sku || html`<span class="muted">–</span>`}</td>
        <td>${v.batch_no || html`<span class="muted">–</span>`}${v.expiry_date ? html`<br><span class="${v.expiry_date < today ? 'stock-out' : v.expiry_date <= soon ? 'stock-low' : 'muted'}">${v.expiry_date < today ? 'Expired ' : 'Expires '}${dateFmt(v.expiry_date + 'T00:00:00Z')}</span>` : ''}</td>
        <td class="num"><span class="${v.stock <= 0 ? 'stock-out' : v.stock <= v.threshold ? 'stock-low' : ''}" style="font-size:1.05rem">${v.stock}</span><br><span class="muted" style="font-size:.82rem">low at ${v.threshold}</span></td>
        <td class="num">${v.reserved || html`<span class="muted">0</span>`}</td>
        <td class="num">${money(v.price)}</td>
        <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" type="button" data-adjust="${v.id}">Update stock</button> <a href="#/inventory/history?variant=${v.id}" style="margin-left:6px">History</a></td>
      </tr>`)}
    </tbody></table></div>` : html`<div class="card-a empty-a">Nothing to show here.</div>`}`);

  el.onclick = async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { setQuery({ filter: f.dataset.filter }); list(el); return; }
    const a = e.target.closest('[data-adjust]');
    if (!a) return;
    const v = d.items.find((x) => x.id === Number(a.dataset.adjust));
    const res = await dialog({
      title: `Update stock: ${v.product_name}${v.label ? ` (${v.label})` : ''}`,
      submit: 'Save',
      body: html`
        <p>Now in stock: <strong>${v.stock}</strong>${v.reserved ? html` · ${v.reserved} reserved by pending orders` : ''}</p>
        <div class="choice-list" style="grid-template-columns:repeat(3,1fr)">
          <label class="choice"><input type="radio" name="mode" value="add" checked><span>Add</span></label>
          <label class="choice"><input type="radio" name="mode" value="remove"><span>Remove</span></label>
          <label class="choice"><input type="radio" name="mode" value="set"><span>Set to</span></label>
        </div>
        <div class="field"><label for="aq">Quantity</label><input class="input" id="aq" name="qty" type="number" min="0" inputmode="numeric" required></div>
        <div class="field"><label for="ar">Reason</label><select class="select" id="ar" name="reason">${['restock', 'damage', 'return', 'correction', 'expired', 'manual'].map((k) => html`<option value="${k}">${REASONS[k]}</option>`)}</select></div>
        <div class="field"><label for="an">Note (optional)</label><input class="input" id="an" name="note" maxlength="300" placeholder="E.g. supplier invoice number"></div>
        <details><summary style="cursor:pointer">Batch and expiry</summary>
          <div class="form-grid two" style="margin-top:10px">
            <div class="field"><label for="ab">Batch number</label><input class="input" id="ab" name="batch_no" value="${v.batch_no}"></div>
            <div class="field"><label for="ae">Expiry date</label><input class="input" id="ae" name="expiry_date" type="date" value="${v.expiry_date}"></div>
          </div>
        </details>`,
    });
    if (!res) return;
    try {
      const body = { ...res, qty: Number(res.qty || 0) };
      if (body.batch_no === v.batch_no) delete body.batch_no;
      if (body.expiry_date === v.expiry_date || !body.expiry_date) delete body.expiry_date;
      const out = await api(`/api/admin/inventory/${v.id}/adjust`, { method: 'POST', body });
      toast(`Stock is now ${out.stock}`);
      list(el);
    } catch (err) { toast(err.message, { error: true }); }
  };
  $('[data-search]', el).addEventListener('submit', (e) => { e.preventDefault(); const f = new FormData(e.target); setQuery({ q: f.get('q'), category: f.get('category') }); list(el); });
}

async function history(el, q) {
  const params = new URLSearchParams();
  for (const k of ['variant', 'product', 'reason']) if (q.get(k)) params.set(k, q.get(k));
  const rows = await api(`/api/admin/inventory/movements?${params}`);
  const title = rows[0] && (q.get('variant') || q.get('product')) ? `${rows[0].product_name}${q.get('variant') && rows[0].label ? ` · ${rows[0].label}` : ''}` : 'All products';
  render(el, html`
    <a class="back" href="#/inventory">← Inventory</a>
    <div class="view-head"><div><h1>Stock history</h1><p>${title}. Latest 300 changes.</p></div></div>
    ${rows.length ? html`<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Product</th><th>Reason</th><th class="num">Change</th><th class="num">Stock after</th><th>By</th></tr></thead><tbody>
      ${rows.map((m) => html`<tr>
        <td style="white-space:nowrap">${dateTimeFmt(m.created_at)}</td>
        <td>${m.product_name}${m.label ? html` <span class="muted">· ${m.label}</span>` : ''}</td>
        <td>${REASONS[m.reason] || m.reason}${m.order_no ? html` <a href="#/orders/${m.order_no}">#${m.order_no}</a>` : ''}${m.note && !m.order_no ? html`<br><span class="muted">${m.note}</span>` : ''}</td>
        <td class="num" style="color:${m.change < 0 ? 'var(--danger)' : 'var(--ok)'};font-weight:650">${m.change > 0 ? '+' : ''}${m.change}</td>
        <td class="num">${m.stock_after}</td>
        <td>${m.by_name || html`<span class="muted">System</span>`}</td>
      </tr>`)}
    </tbody></table></div>` : html`<div class="card-a empty-a">No stock changes recorded yet.</div>`}`);
}
