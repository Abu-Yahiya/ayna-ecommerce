import { api, html, render, $, $$, money, dateTimeFmt, statusBadge, route, setQuery, state, adminIcon } from './app.js';
import { reduceMotion } from '../core.js';

function chart(series, days) {
  // Fill missing days so the bars line up with real dates (Dhaka time).
  const byDay = new Map(series.map((s) => [s.day, s]));
  const out = [];
  const today = new Date(Date.now() + 6 * 3600e3);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today - i * 864e5).toISOString().slice(0, 10);
    out.push({ day: d, sales: byDay.get(d)?.sales || 0, orders: byDay.get(d)?.orders || 0 });
  }
  const max = Math.max(1, ...out.map((d) => d.sales));
  const W = 720, H = 240, pad = { l: 60, r: 8, t: 12, b: 28 };
  const bw = (W - pad.l - pad.r) / out.length;
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0, max / 2, max];
  const labelEvery = Math.ceil(out.length / 8);
  const total = out.reduce((s, d) => s + d.sales, 0);
  // The gradient lives inside this SVG so the bars always have a paint to use.
  return html`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sales per day for the last ${days} days, ${money(total)} in total">
    <defs>
      <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#c0564a"/>
        <stop offset="1" stop-color="#9a4f17"/>
      </linearGradient>
    </defs>
    ${ticks.map((t) => html`<line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${pad.l - 8}" y="${y(t) + 4}" text-anchor="end">${money(t)}</text>`)}
    ${out.map((d, i) => html`${d.sales > 0 ? html`<rect class="bar" fill="url(#barGrad)" style="--i:${i}" x="${pad.l + i * bw + bw * 0.15}" y="${y(d.sales)}" width="${Math.max(1, bw * 0.7)}" height="${Math.max(2, H - pad.b - y(d.sales))}" rx="${Math.min(4, bw * 0.25)}"><title>${d.day}: ${money(d.sales)} from ${d.orders} order${d.orders === 1 ? '' : 's'}</title></rect>` : ''}
      ${i % labelEvery === 0 ? html`<text class="axis" x="${pad.l + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${new Date(d.day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</text>` : ''}`)}
  </svg>`;
}

/** Counts numbers up from zero when the dashboard opens. */
function countUp(root) {
  for (const el of $$('[data-count-to]', root)) {
    const end = Number(el.dataset.countTo);
    const isMoney = el.dataset.money === '1';
    const fmt = (n) => (isMoney ? money(n) : Math.round(n).toLocaleString('en-IN'));
    if (reduceMotion || !end) { el.textContent = fmt(end); continue; }
    const start = performance.now();
    const dur = 900;
    const step = (now) => {
      const p = Math.min(1, (now - start) / dur);
      el.textContent = fmt(end * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

const num = (n, isMoney = false) => html`<span class="k-value" data-count-to="${n}" data-money="${isMoney ? 1 : 0}">${isMoney ? money(n) : n}</span>`;

export default async function dashboard(el) {
  const r = route();
  const days = Number(r.query.get('days')) || 30;
  const d = await api(`/api/admin/dashboard?days=${days}`);
  const t = d.totals;
  const topRevenue = Math.max(1, ...d.best_sellers.map((b) => b.revenue));
  render(el, html`
    <div class="view-head">
      <div><h1>Dashboard</h1><p>Hello, ${state.me.name}. Here is how the shop is doing.</p></div>
      <div class="seg" role="group" aria-label="Period" style="margin:0">${[7, 30, 90].map((n) => html`<button type="button" data-days="${n}" aria-current="${n === days}">Last ${n} days</button>`)}</div>
    </div>
    ${d.sample_notice ? html`<div class="alert alert-warn" style="margin-bottom:18px">The shop shows sample products and a sample notice. Replace the products, then turn off the notice in <a href="#/settings">Settings</a>.</div>` : ''}
    <div class="kpis">
      <div class="kpi hero-kpi"><span class="k-icon">${adminIcon('chart')}</span><span class="k-label">Sales, last ${days} days</span>${num(t.sales_period, true)}<span class="k-note">Confirmed orders onwards · all time ${money(t.sales_all)}</span></div>
      <a class="kpi" href="#/orders"><span class="k-icon">${adminIcon('orders')}</span><span class="k-label">Orders, last ${days} days</span>${num(t.orders_period)}<span class="k-note">${t.orders_all} all time</span></a>
      <a class="kpi ${t.pending ? 'attention' : ''}" href="#/orders?status=pending"><span class="k-icon">${adminIcon('clock')}</span><span class="k-label">Waiting for confirmation</span>${num(t.pending)}<span class="k-note">Call and confirm these</span></a>
      <a class="kpi" href="#/orders?status=open"><span class="k-icon">${adminIcon('truck')}</span><span class="k-label">To pack and ship</span>${num(t.to_ship)}<span class="k-note">Confirmed, processing or packed</span></a>
      <a class="kpi" href="#/customers"><span class="k-icon">${adminIcon('customers')}</span><span class="k-label">Customers</span>${num(t.ordering_customers)}<span class="k-note">${t.registered_customers} with an account</span></a>
      <a class="kpi" href="#/products"><span class="k-icon">${adminIcon('products')}</span><span class="k-label">Products in shop</span>${num(t.products_active)}<span class="k-note">${t.products_all - t.products_active} hidden</span></a>
    </div>
    <div class="cols-2">
      <div class="stack">
        <section class="card-a"><h2>Sales per day</h2>${chart(d.series, days)}<p class="chart-legend">Each bar is the value of orders placed that day that are confirmed, processing, packed, shipped or delivered. Hover a bar for the exact figure.</p></section>
        <section class="card-a"><h2>Recent orders <a href="#/orders">All orders</a></h2>
          ${d.recent_orders.length ? html`<div class="table-wrap" style="border:0"><table class="t t-compact"><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th class="num">Total</th></tr></thead><tbody>
            ${d.recent_orders.map((o) => html`<tr><td><a class="row-link" href="#/orders/${o.order_no}">#${o.order_no}</a><br><span class="muted" style="font-size:.85rem">${dateTimeFmt(o.created_at)}</span></td><td>${o.customer_name}</td><td>${statusBadge(o.status, o.status_label)}</td><td class="num">${money(o.total)}</td></tr>`)}
          </tbody></table></div>` : html`<p class="empty-a">No orders yet.</p>`}
        </section>
      </div>
      <div class="stack">
        <section class="card-a"><h2>Low stock <a href="#/inventory?filter=low">Inventory</a></h2>
          ${d.low_stock.length ? html`<ul class="list-plain">${d.low_stock.map((v) => html`<li><a href="#/products/${v.product_id}">${v.name}${v.label ? html` <span class="muted">· ${v.label}</span>` : ''}</a><span class="${v.stock <= 0 ? 'stock-out' : 'stock-low'}">${v.stock <= 0 ? 'Out of stock' : `${v.stock} left`}</span></li>`)}</ul>` : html`<p class="muted">Every product is above its low-stock level.</p>`}
        </section>
        <section class="card-a"><h2>Best sellers, last ${days} days</h2>
          ${d.best_sellers.length ? html`<ul class="list-plain">${d.best_sellers.map((b, i) => html`<li style="display:block">
            <div style="display:flex;justify-content:space-between;gap:12px;align-items:center"><span style="display:flex;align-items:center;min-width:0"><span class="rank">${i + 1}</span><a href="#/products/${b.product_id}">${b.name}</a></span><span class="muted" style="white-space:nowrap">${b.qty} sold · ${money(b.revenue)}</span></div>
            <div class="meter" aria-hidden="true"><i style="width:${Math.round((b.revenue / topRevenue) * 100)}%"></i></div>
          </li>`)}</ul>` : html`<p class="muted">No confirmed sales in this period.</p>`}
        </section>
      </div>
    </div>`);
  countUp(el);
  $('.seg', el).addEventListener('click', (e) => {
    const b = e.target.closest('[data-days]');
    if (!b) return;
    setQuery({ days: b.dataset.days === '30' ? '' : b.dataset.days });
    dashboard(el);
  });
}
