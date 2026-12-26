import { api, html, render, $, money, dateFmt } from '../core.js';

const no = new URLSearchParams(location.search).get('no');
$('#print').addEventListener('click', () => print());

try {
  const [o, s] = await Promise.all([api(`/api/admin/orders/${encodeURIComponent(no)}`), api('/api/store')]);
  document.title = `Invoice #${o.order_no} | ${s.name}`;
  const c = s.contact || {};
  render($('#invoice'), html`
    <header>
      <div>
        <h1>${s.name}</h1>
        ${c.address ? html`<p>${c.address}</p>` : ''}
        <p>${[c.phone, c.email].filter(Boolean).join(' · ')}</p>
      </div>
      <div style="text-align:right">
        <h2 style="font-size:1.3rem">Invoice</h2>
        <p>Order #${o.order_no}</p>
        <p>Date: ${dateFmt(o.created_at)}</p>
        <p>Payment: ${o.payment_method === 'cod' ? 'Cash on delivery' : 'Online'} · ${o.payment_status_label}</p>
      </div>
    </header>
    <section>
      <h3 style="font-size:1rem;margin-bottom:4px">Deliver to</h3>
      <p><strong>${o.customer_name}</strong> · ${o.phone}</p>
      <p>${o.address_line}, ${o.city}</p>
      ${o.courier || o.tracking_code ? html`<p>Courier: ${o.courier} ${o.tracking_code}</p>` : ''}
    </section>
    <table>
      <thead><tr><th>Item</th><th class="num">Unit price</th><th class="num">Qty</th><th class="num">Amount</th></tr></thead>
      <tbody>${o.items.map((i) => html`<tr><td>${i.product_name}${i.variant_label ? ` (${i.variant_label})` : ''}${i.sku ? html`<br><small>SKU ${i.sku}</small>` : ''}${i.serials ? html`<br><small>Serial: ${i.serials}</small>` : ''}</td><td class="num">${money(i.unit_price)}</td><td class="num">${i.qty}</td><td class="num">${money(i.line_total)}</td></tr>`)}</tbody>
    </table>
    <div class="totals">
      <div class="sum-row"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
      <div class="sum-row"><span>Delivery</span><span>${money(o.delivery_fee)}</span></div>
      ${o.discount ? html`<div class="sum-row"><span>Discount</span><span>−${money(o.discount)}</span></div>` : ''}
      <div class="sum-row total"><span>Total</span><span>${money(o.total)}</span></div>
      ${o.payment_method === 'cod' && o.payment_status !== 'paid' ? html`<div class="sum-row" style="font-weight:700"><span>Cash to collect</span><span>${money(o.total)}</span></div>` : ''}
    </div>
    <p style="margin-top:40px;color:var(--muted);font-size:.9rem">Thank you for shopping with ${s.name}.</p>`);
} catch (err) {
  render($('#invoice'), html`<div class="alert alert-error">${err.message}</div>`);
}
