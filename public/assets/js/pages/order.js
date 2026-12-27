import { initLayout, api, html, render, $, money, dateTimeFmt, waLink, icon, toast, getMe, savedOrders } from '../core.js';

const qs = new URLSearchParams(location.search);
const no = qs.get('no');
const token = qs.get('t') || '';
const [store, me] = await Promise.all([initLayout({ title: `Order #${no || ''}` }), getMe()]);
const root = $('#order');

const STEPS = ['pending', 'confirmed', 'processing', 'packed', 'shipped', 'delivered'];
const STEP_LABEL = { pending: 'Placed', confirmed: 'Confirmed', processing: 'Processing', packed: 'Packed', shipped: 'Shipped', delivered: 'Delivered' };

function banner(o) {
  const pay = qs.get('payment');
  if (pay === 'success' || (pay && o.payment_status === 'paid')) return html`<div class="alert alert-ok" role="status">Payment received. Thank you! We will confirm your order shortly.</div>`;
  if (pay === 'failed' || pay === 'cancelled') return html`<div class="alert alert-error" role="alert">The online payment was ${pay === 'failed' ? 'not successful' : 'cancelled'}. Your order is saved. You can try paying again below or contact us.</div>`;
  if (pay === 'error') return html`<div class="alert alert-error" role="alert">We could not open the payment page. Your order is saved. Try paying again below or contact us.</div>`;
  if (pay === 'unverified') return html`<div class="alert alert-warn" role="alert">We could not verify your payment yet. We will check it and update your order. Contact us if money was taken from your account.</div>`;
  if (qs.get('placed')) return html`<div class="alert alert-ok" role="status"><strong>Thank you, your order has been placed.</strong> We will call or message you to confirm it.</div>`;
  return '';
}

function stepsHtml(o) {
  if (['cancelled', 'returned', 'refunded', 'failed_delivery'].includes(o.status)) {
    return html`<p class="status-text s-${o.status}" style="font-size:1.25rem">${o.status_label}</p>`;
  }
  const idx = STEPS.indexOf(o.status);
  const delivered = o.status === 'delivered';
  return html`<ol class="steps ${delivered ? 'is-delivered' : ''}" aria-label="Order progress">${STEPS.map((s, i) => html`<li style="--i:${i}" class="${i < idx ? 'done' : i === idx ? 'current' : ''}" ${i === idx ? html`aria-current="step"` : ''}>${STEP_LABEL[s]}</li>`)}</ol>`;
}

async function load() {
  let o;
  try {
    o = await api(`/api/orders/${encodeURIComponent(no)}${token ? `?t=${encodeURIComponent(token)}` : ''}`);
  } catch (err) {
    render(root, html`<div class="empty"><h1 style="font-size:1.5rem">Order not found</h1><p class="muted">Check the link, or find your order with its number and your phone number.</p><a class="btn" href="/track">Track an order</a></div>`);
    return;
  }
  if (token) savedOrders.add({ no: o.order_no, t: token, total: o.total, at: o.created_at });
  const c = store?.contact || {};
  const wa = waLink(c.whatsapp, `Hello, I have a question about order #${o.order_no}.`);
  const isGuestLink = !me && token;
  render(root, html`
    <div style="display:grid;gap:18px">
      ${banner(o)}
      <div class="page-head" style="padding:0">
        <h1>Order #${o.order_no}</h1>
        <p>Placed ${dateTimeFmt(o.created_at)}</p>
      </div>
      <section class="panel" aria-label="Status">${stepsHtml(o)}</section>
      ${isGuestLink ? html`<p class="alert">Bookmark this page to check your order later, or use <a href="/track">Track order</a> with your order number and phone number.</p>` : ''}
      <div class="order-grid">
        <div style="display:grid;gap:18px">
          <section class="panel">
            <h2>Items</h2>
            ${o.items.map((i) => html`
              <div class="mini-line" style="padding-block:8px">
                <span class="line-img">${i.image ? html`<img src="${i.image}" alt="" width="120" height="120">` : ''}<span class="badge-qty">${i.qty}</span></span>
                <span>${i.slug ? html`<a href="/product?slug=${i.slug}">${i.product_name}</a>` : i.product_name}${i.variant_label ? html`<br><span class="muted">${i.variant_label}</span>` : ''}<br><span class="muted">${money(i.unit_price)} × ${i.qty}</span></span>
                <span class="price">${money(i.line_total)}</span>
              </div>`)}
            <div style="display:grid;gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line)">
              <div class="sum-row"><span>Subtotal</span><span class="price">${money(o.subtotal)}</span></div>
              <div class="sum-row"><span>Delivery</span><span class="price">${o.delivery_fee ? money(o.delivery_fee) : 'Free'}</span></div>
              ${o.discount ? html`<div class="sum-row"><span>Discount</span><span class="price">−${money(o.discount)}</span></div>` : ''}
              <div class="sum-row total"><span>Total</span><span class="price">${money(o.total)}</span></div>
            </div>
          </section>
          <section class="panel">
            <h2>Updates</h2>
            <ol class="timeline">${o.events.map((e) => html`<li><div><strong>${e.status_label || 'Update'}</strong>${e.note ? html` · ${e.note}` : ''}<time datetime="${e.created_at}">${dateTimeFmt(e.created_at)}</time></div></li>`)}</ol>
          </section>
        </div>
        <aside style="display:grid;gap:18px">
          <section class="panel">
            <h2>Delivery</h2>
            <dl class="kv">
              <div><dt>Name</dt><dd>${o.customer_name}</dd></div>
              <div><dt>Phone</dt><dd>${o.phone}</dd></div>
              <div><dt>Address</dt><dd>${o.address_line}, ${o.city} (${o.area === 'dhaka' ? 'inside Dhaka' : 'outside Dhaka'})</dd></div>
              ${o.courier || o.tracking_code ? html`<div><dt>Courier</dt><dd>${o.courier}${o.tracking_code ? html` · Tracking ${o.tracking_code}` : ''}</dd></div>` : ''}
              ${o.customer_note ? html`<div><dt>Note</dt><dd>${o.customer_note}</dd></div>` : ''}
            </dl>
          </section>
          <section class="panel">
            <h2>Payment</h2>
            <dl class="kv">
              <div><dt>Method</dt><dd>${o.payment_method === 'cod' ? 'Cash on delivery' : 'Online payment (SSLCommerz)'}</dd></div>
              <div><dt>Status</dt><dd>${o.payment_status_label}</dd></div>
            </dl>
            ${o.can_retry_payment ? html`<button class="btn btn-accent btn-block" type="button" data-pay style="margin-top:14px">Pay ${money(o.total)} online</button>` : ''}
          </section>
          <section class="panel" style="display:grid;gap:10px">
            <h2>Need help?</h2>
            ${wa ? html`<a class="btn btn-wa" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')} Message us about this order</a>` : ''}
            ${c.phone ? html`<a class="btn btn-ghost" href="tel:${c.phone.replace(/[^\d+]/g, '')}">Call ${c.phone}</a>` : ''}
            ${o.can_cancel ? html`<button class="btn btn-ghost" type="button" data-cancel>Cancel this order</button>` : ''}
          </section>
        </aside>
      </div>
      <p><a href="/shop">Continue shopping</a>${me ? html` · <a href="/account">My orders</a>` : ''}</p>
    </div>`);
}

root.addEventListener('click', async (e) => {
  if (e.target.closest('[data-cancel]')) {
    if (!confirm('Cancel this order? This cannot be undone.')) return;
    try {
      await api(`/api/orders/${encodeURIComponent(no)}/cancel`, { method: 'POST', body: { t: token } });
      toast('Your order has been cancelled');
      load();
    } catch (err) { toast(err.message, { error: true }); }
  }
  const pay = e.target.closest('[data-pay]');
  if (pay) {
    pay.disabled = true;
    try {
      const r = await api(`/api/orders/${encodeURIComponent(no)}/pay`, { method: 'POST', body: { t: token } });
      location.href = r.redirect;
    } catch (err) { pay.disabled = false; toast(err.message, { error: true }); }
  }
});

if (!no) render(root, html`<div class="empty"><h1 style="font-size:1.5rem">Order not found</h1><a class="btn" href="/track">Track an order</a></div>`);
else load();
