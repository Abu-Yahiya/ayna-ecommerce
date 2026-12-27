import { api, html, render, $, $$, money, dateTimeFmt, statusBadge, payBadge, route, setQuery, pager, dialog, downloadCsv, toast, state, refreshCounts, formValues, fieldErrors, adminIcon, go } from './app.js';

export default async function orders(el, r) {
  if (r.parts[1]) return detail(el, r.parts[1]);
  return list(el);
}

const TABS = [['', 'All'], ['pending', 'Pending'], ['open', 'Open'], ['confirmed', 'Confirmed'], ['packed', 'Packed'], ['shipped', 'Shipped'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['returned', 'Returned']];

async function list(el) {
  const q = route().query;
  const params = new URLSearchParams();
  for (const k of ['q', 'status', 'payment', 'method', 'from', 'to', 'page']) if (q.get(k)) params.set(k, q.get(k));
  const d = await api(`/api/admin/orders?${params}`);
  const status = q.get('status') || '';
  const countFor = (k) => (k === '' ? Object.values(d.counts).reduce((a, b) => a + b, 0) : k === 'open' ? ['pending', 'confirmed', 'processing', 'packed', 'shipped'].reduce((a, s) => a + (d.counts[s] || 0), 0) : d.counts[k] || 0);
  render(el, html`
    <div class="view-head">
      <div><h1>Orders</h1><p>${d.total} order${d.total === 1 ? '' : 's'} match.</p></div>
      <div class="actions"><button class="btn btn-ghost btn-sm" type="button" data-export>Export CSV</button></div>
    </div>
    <div class="seg" role="group" aria-label="Status">${TABS.map(([k, l]) => html`<button type="button" data-status="${k}" aria-current="${k === status}">${l}<span class="n">${countFor(k)}</span></button>`)}</div>
    <form class="toolbar" data-filters>
      <label class="sr-only" for="oq">Search orders</label>
      <input class="input grow" id="oq" name="q" type="search" placeholder="Order number, name or phone" value="${q.get('q') || ''}">
      <label class="sr-only" for="op">Payment status</label>
      <select class="select" id="op" name="payment"><option value="">Any payment</option>${Object.entries(state.meta.payment_statuses).map(([k, l]) => html`<option value="${k}" ${q.get('payment') === k ? html`selected` : ''}>${l}</option>`)}</select>
      <label class="sr-only" for="om">Payment method</label>
      <select class="select" id="om" name="method"><option value="">Any method</option><option value="cod" ${q.get('method') === 'cod' ? html`selected` : ''}>Cash on delivery</option><option value="sslcommerz" ${q.get('method') === 'sslcommerz' ? html`selected` : ''}>Online</option></select>
      <label class="muted" for="of">From</label><input class="input" id="of" name="from" type="date" value="${q.get('from') || ''}">
      <label class="muted" for="ot">To</label><input class="input" id="ot" name="to" type="date" value="${q.get('to') || ''}">
      <button class="btn btn-sm" type="submit">Filter</button>
    </form>
    ${d.items.length ? html`<div class="table-wrap"><table class="t"><thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Area</th><th>Status</th><th>Payment</th><th class="num">Items</th><th class="num">Total</th><th class="act"><span class="sr-only">Actions</span></th></tr></thead><tbody>
      ${d.items.map((o) => html`<tr class="row-click" data-order="${o.order_no}" tabindex="0" aria-label="Open order ${o.order_no}">
        <td><span class="order-id"><a class="row-link" href="#/orders/${o.order_no}">#${o.order_no}</a><button class="copy-btn" type="button" data-copy="${o.order_no}" title="Copy order number" aria-label="Copy order number ${o.order_no}">${adminIcon('copy')}</button></span></td>
        <td style="white-space:nowrap">${dateTimeFmt(o.created_at)}</td>
        <td>${o.customer_name}<br><span class="muted">${o.phone}</span></td>
        <td>${o.city}<br><span class="muted">${o.area === 'dhaka' ? 'Inside Dhaka' : 'Outside Dhaka'}</span></td>
        <td>${statusBadge(o.status, o.status_label)}</td>
        <td>${payBadge(o.payment_status)}<br><span class="muted">${o.payment_method === 'cod' ? 'COD' : 'Online'}</span></td>
        <td class="num">${o.item_count}</td>
        <td class="num"><strong>${money(o.total)}</strong></td>
        <td class="act"><a class="btn btn-ghost btn-sm view-btn" href="#/orders/${o.order_no}">${adminIcon('eye')}View</a></td>
      </tr>`)}
    </tbody></table></div>` : html`<div class="card-a empty-a">No orders match these filters.</div>`}
    ${pager(d.page, d.pages, (p) => { setQuery({ page: p }); list(el); })}`);

  // Whole row opens the order. Links, buttons and text selection keep working as normal.
  const table = $('table.t', el);
  table?.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      e.stopPropagation();
      await copyText(copy.dataset.copy);
      copy.classList.add('is-copied');
      toast(`Order number ${copy.dataset.copy} copied`);
      setTimeout(() => copy.classList.remove('is-copied'), 1400);
      return;
    }
    if (e.target.closest('a, button, input, select, label')) return;
    if (getSelection()?.toString()) return; // the user is selecting text
    const row = e.target.closest('tr[data-order]');
    if (row) go(`/orders/${row.dataset.order}`);
  });
  table?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.closest('a, button')) return;
    const row = e.target.closest('tr[data-order]');
    if (row) go(`/orders/${row.dataset.order}`);
  });

  $('.seg', el).addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) { setQuery({ status: b.dataset.status, page: '' }); list(el); } });
  $('[data-filters]', el).addEventListener('submit', (e) => { e.preventDefault(); setQuery({ ...formValues(e.target), page: '' }); list(el); });
  $('[data-export]', el).addEventListener('click', () => { params.delete('page'); downloadCsv(`/api/admin/orders.csv?${params}`); });
}

async function detail(el, no) {
  const o = await api(`/api/admin/orders/${encodeURIComponent(no)}`);
  const hist = o.customer_history;
  const needsRestockChoice = (s) => (s === 'cancelled' || s === 'returned') && o.stock_deducted;
  render(el, html`
    <a class="back" href="#/orders">← All orders</a>
    <div class="view-head">
      <div><h1 style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">Order #${o.order_no}<button class="copy-btn" type="button" data-copy="${o.order_no}" title="Copy order number" aria-label="Copy order number ${o.order_no}">${adminIcon('copy')}</button></h1><p>Placed ${dateTimeFmt(o.created_at)} · ${statusBadge(o.status, o.status_label)} · ${payBadge(o.payment_status)}</p></div>
      <div class="actions">
        <a class="btn btn-ghost btn-sm" href="/admin/invoice?no=${o.order_no}" target="_blank" rel="noopener">Print invoice</a>
        <a class="btn btn-ghost btn-sm" href="/order?no=${o.order_no}" target="_blank" rel="noopener">Customer view</a>
      </div>
    </div>
    <div class="cols-2">
      <div class="stack">
        <section class="card-a">
          <h2>Next step</h2>
          ${o.next_statuses.length ? html`
            <p class="muted" style="margin-bottom:12px">${o.status === 'pending' ? 'Call the customer to confirm. Confirming takes the items out of stock.' : 'Move the order forward as you pack and ship it.'}</p>
            <div class="next-actions">${o.next_statuses.map((s) => html`<button class="btn ${['cancelled', 'returned', 'failed_delivery'].includes(s.value) ? 'btn-ghost' : ''} btn-sm" type="button" data-next="${s.value}">Mark ${s.label.toLowerCase()}</button>`)}</div>`
            : html`<p class="muted">This order is ${o.status_label.toLowerCase()}. No further steps.</p>`}
        </section>
        <section class="card-a">
          <h2>Items</h2>
          <div class="table-wrap" style="border:0"><table class="t t-compact"><thead><tr><th>Product</th><th class="num">Price</th><th class="num">Qty</th><th class="num">Total</th></tr></thead><tbody>
            ${o.items.map((i) => html`<tr>
              <td><div class="cell-flex"><span class="thumb">${i.image ? html`<img src="${i.image}" alt="">` : ''}</span><span>${i.product_id ? html`<a class="row-link" href="#/products/${i.product_id}">${i.product_name}</a>` : i.product_name}${i.variant_label ? html`<br><span class="muted">${i.variant_label}</span>` : ''}${i.sku ? html`<br><span class="muted" style="font-size:.82rem">SKU ${i.sku}</span>` : ''}
                <br><button class="link-btn" style="font-size:.85rem" type="button" data-serial="${i.id}">${i.serials ? `Serial: ${i.serials}` : 'Add serial number'}</button></span></div></td>
              <td class="num">${money(i.unit_price)}</td><td class="num">${i.qty}</td><td class="num">${money(i.line_total)}</td></tr>`)}
          </tbody></table></div>
          <div style="display:grid;gap:6px;max-width:300px;margin:14px 0 0 auto">
            <div class="sum-row"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
            <div class="sum-row"><span>Delivery</span><span>${money(o.delivery_fee)}</span></div>
            ${o.discount ? html`<div class="sum-row"><span>Discount</span><span>−${money(o.discount)}</span></div>` : ''}
            <div class="sum-row total"><span>Total</span><span>${money(o.total)}</span></div>
          </div>
        </section>
        <section class="card-a">
          <h2>History</h2>
          <ol class="timeline-a">${o.events.map((e) => html`<li><div><strong>${e.status_label || 'Note'}</strong>${e.note ? html` · ${e.note}` : ''}${e.is_public ? '' : html` <span class="private">(only visible to you)</span>`}<time>${dateTimeFmt(e.created_at)}${e.by ? ` · ${e.by}` : ''}</time></div></li>`)}</ol>
          <form class="form-grid" data-message style="margin-top:16px;border-top:1px solid var(--line);padding-top:16px">
            <div class="field"><label for="msg">Add an update</label><input class="input" id="msg" name="message" maxlength="500" placeholder="E.g. Customer asked to deliver after 5 pm"></div>
            <label class="check"><input type="checkbox" name="public"> Show this update to the customer on their order page</label>
            <div><button class="btn btn-sm" type="submit">Add update</button></div>
          </form>
        </section>
      </div>
      <div class="stack">
        <section class="card-a">
          <h2>Customer <button class="link-btn" type="button" data-edit-customer style="font-size:.9rem">Edit</button></h2>
          <dl class="kv">
            <div><dt>Name</dt><dd>${o.customer_name}</dd></div>
            <div><dt>Phone</dt><dd><a href="tel:${o.phone}">${o.phone}</a> · <a href="https://wa.me/88${o.phone}" target="_blank" rel="noopener">WhatsApp</a></dd></div>
            ${o.email ? html`<div><dt>Email</dt><dd><a href="mailto:${o.email}">${o.email}</a></dd></div>` : ''}
            <div><dt>Address</dt><dd>${o.address_line}, ${o.city}<br><span class="muted">${o.area === 'dhaka' ? 'Inside Dhaka' : 'Outside Dhaka'}</span></dd></div>
            ${o.customer_note ? html`<div><dt>Customer note</dt><dd>${o.customer_note}</dd></div>` : ''}
            <div><dt>History</dt><dd>${hist.orders} order${hist.orders === 1 ? '' : 's'} · ${money(hist.spent || 0)} spent · <a href="#/customers/${o.phone}">Profile</a></dd></div>
          </dl>
        </section>
        <section class="card-a">
          <h2>Payment</h2>
          <dl class="kv">
            <div><dt>Method</dt><dd>${o.payment_method === 'cod' ? 'Cash on delivery' : 'Online (SSLCommerz)'}</dd></div>
            <div><dt>Status</dt><dd>${payBadge(o.payment_status)}</dd></div>
          </dl>
          ${o.payments.length ? html`<ul class="list-plain" style="margin-top:10px;font-size:.9rem">${o.payments.map((p) => html`<li><span>${p.method === 'sslcommerz' ? 'SSLCommerz' : p.method === 'cod' ? 'Cash' : 'Manual'} · ${p.status}${p.tran_id ? html`<br><span class="muted">Txn ${p.tran_id}</span>` : ''}${p.bank_tran_id ? html`<br><span class="muted">Ref ${p.bank_tran_id}</span>` : ''}${p.card_type ? html`<br><span class="muted">${p.card_type}</span>` : ''}</span><span class="muted">${dateTimeFmt(p.created_at)}</span></li>`)}</ul>` : ''}
          <button class="btn btn-ghost btn-sm" type="button" data-payment style="margin-top:12px">Update payment status</button>
        </section>
        <section class="card-a">
          <h2>Shipping</h2>
          <form class="form-grid" data-shipping>
            <div class="field"><label for="cr">Courier</label><input class="input" id="cr" name="courier" value="${o.courier}" placeholder="E.g. Pathao, Steadfast, own rider" list="couriers"><datalist id="couriers"><option value="Pathao"><option value="Steadfast"><option value="RedX"><option value="Sundarban Courier"><option value="Own delivery"></datalist></div>
            <div class="field"><label for="tc">Tracking / consignment number</label><input class="input" id="tc" name="tracking_code" value="${o.tracking_code}"></div>
            <div><button class="btn btn-sm" type="submit">Save shipping</button></div>
          </form>
        </section>
        <section class="card-a">
          <h2>Private note</h2>
          <form class="form-grid" data-note>
            <label class="sr-only" for="an">Private note</label>
            <textarea class="textarea" id="an" name="admin_note" rows="3" placeholder="Only you can see this">${o.admin_note}</textarea>
            <div><button class="btn btn-ghost btn-sm" type="submit">Save note</button></div>
          </form>
        </section>
      </div>
    </div>`);

  const reload = () => detail(el, no);
  const guard = async (fn, ok) => { try { await fn(); if (ok) toast(ok); reload(); refreshCounts(); } catch (err) { toast(err.message, { error: true }); } };

  el.querySelector('.next-actions')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-next]');
    if (!b) return;
    const s = b.dataset.next;
    const label = state.meta.statuses[s];
    const v = await dialog({
      title: `Mark order #${o.order_no} as ${label.toLowerCase()}?`,
      submit: `Mark ${label.toLowerCase()}`,
      danger: ['cancelled', 'returned', 'failed_delivery'].includes(s),
      body: html`
        ${s === 'confirmed' && !o.stock_deducted ? html`<p class="muted">The items will be taken out of stock.</p>` : ''}
        ${s === 'delivered' && o.payment_method === 'cod' && o.payment_status !== 'paid' ? html`<p class="muted">The cash payment will be marked as received.</p>` : ''}
        ${needsRestockChoice(s) ? html`<label class="check"><input type="checkbox" name="restock" checked> Put the items back in stock</label><p class="muted" style="font-size:.9rem">Untick this if the items are damaged or lost. You can record damaged stock in Inventory.</p>` : ''}
        <div class="field"><label for="dn">Note (optional)</label><input class="input" id="dn" name="note" maxlength="500" placeholder="${s === 'cancelled' ? 'Reason for cancelling' : ''}"></div>`,
    });
    if (v) guard(() => api(`/api/admin/orders/${o.order_no}/status`, { method: 'POST', body: { status: s, note: v.note, restock: !!v.restock } }), `Order marked ${label.toLowerCase()}`);
  });

  el.onclick = async (e) => {
    const cp = e.target.closest('[data-copy]');
    if (cp) {
      await copyText(cp.dataset.copy);
      cp.classList.add('is-copied');
      toast(`Order number ${cp.dataset.copy} copied`);
      setTimeout(() => cp.classList.remove('is-copied'), 1400);
      return;
    }
    const sb = e.target.closest('[data-serial]');
    if (sb) {
      const item = o.items.find((i) => i.id === Number(sb.dataset.serial));
      const v = await dialog({ title: 'Serial numbers', body: html`<p class="muted">${item.product_name}${item.variant_label ? ` · ${item.variant_label}` : ''} × ${item.qty}</p><div class="field"><label for="sn">Serial or IMEI numbers</label><textarea class="textarea" id="sn" name="serials" rows="3" placeholder="One per line">${item.serials}</textarea></div>` });
      if (v) guard(() => api(`/api/admin/orders/${o.order_no}/items/${item.id}/serials`, { method: 'PUT', body: v }), 'Serial numbers saved');
    }
    if (e.target.closest('[data-payment]')) {
      const v = await dialog({
        title: 'Update payment status',
        body: html`
          <div class="field"><label for="ps">Payment status</label><select class="select" id="ps" name="payment_status">${Object.entries(state.meta.payment_statuses).map(([k, l]) => html`<option value="${k}" ${k === o.payment_status ? html`selected` : ''}>${l}</option>`)}</select></div>
          <div class="field"><label for="pr">Transaction reference (optional)</label><input class="input" id="pr" name="reference" placeholder="E.g. bKash TrxID"></div>
          <div class="field"><label for="pn">Note (optional)</label><input class="input" id="pn" name="note"></div>`,
      });
      if (v) guard(() => api(`/api/admin/orders/${o.order_no}/payment`, { method: 'PUT', body: v }), 'Payment updated');
    }
    if (e.target.closest('[data-edit-customer]')) {
      const v = await dialog({
        title: 'Edit customer details',
        body: html`
          <div class="field"><label for="cn">Name</label><input class="input" id="cn" name="customer_name" value="${o.customer_name}"></div>
          <div class="field"><label for="cp">Phone</label><input class="input" id="cp" name="phone" value="${o.phone}"></div>
          <div class="field"><label for="ce">Email</label><input class="input" id="ce" name="email" value="${o.email}"></div>
          <div class="field"><label for="ca">Delivery area</label><select class="select" id="ca" name="area"><option value="dhaka" ${o.area === 'dhaka' ? html`selected` : ''}>Inside Dhaka</option><option value="outside" ${o.area === 'outside' ? html`selected` : ''}>Outside Dhaka</option></select></div>
          <div class="field"><label for="cc">City</label><input class="input" id="cc" name="city" value="${o.city}"></div>
          <div class="field"><label for="cl">Address</label><textarea class="textarea" id="cl" name="address_line" rows="2">${o.address_line}</textarea></div>
          <p class="muted" style="font-size:.9rem">The delivery charge on this order does not change.</p>`,
      });
      if (v) guard(() => api(`/api/admin/orders/${o.order_no}/details`, { method: 'PUT', body: v }), 'Customer details saved');
    }
  };

  $('[data-shipping]', el).addEventListener('submit', (e) => { e.preventDefault(); guard(() => api(`/api/admin/orders/${o.order_no}/shipping`, { method: 'PUT', body: formValues(e.target) }), 'Shipping details saved'); });
  $('[data-note]', el).addEventListener('submit', (e) => { e.preventDefault(); guard(() => api(`/api/admin/orders/${o.order_no}/note`, { method: 'PUT', body: formValues(e.target) }), 'Note saved'); });
  $('[data-message]', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formValues(e.target);
    if (!v.message.trim()) return;
    guard(() => api(`/api/admin/orders/${o.order_no}/note`, { method: 'PUT', body: { admin_note: o.admin_note, message: v.message, public: v.public } }), 'Update added');
  });
}

/** Copies text; falls back for pages that are not on HTTPS (clipboard API needs a secure page). */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(String(text));
  } catch {
    const t = document.createElement('textarea');
    t.value = String(text);
    t.setAttribute('readonly', '');
    t.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.append(t);
    t.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    t.remove();
  }
}
