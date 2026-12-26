import { initLayout, api, html, render, $, money, cart, toast } from '../core.js';

const store = await initLayout({ title: 'Your cart' });
const el = $('#cart');
let area = localStorage.getItem('area') === 'outside' ? 'outside' : 'dhaka';

async function load() {
  const items = cart.items();
  if (!items.length) {
    render(el, html`<div class="empty"><h2>Your cart is empty</h2><p class="muted">Browse the shop and add something you like.</p><a class="btn" href="/shop">Start shopping</a></div>`);
    return;
  }
  let quote;
  try {
    quote = await api('/api/cart/quote', { method: 'POST', body: { items, area } });
  } catch (err) {
    render(el, html`<div class="alert alert-error">${err.message}</div>`);
    return;
  }
  // Keep the stored cart in line with what is actually available.
  const fixed = quote.lines.filter((l) => l.qty > 0).map((l) => ({ variant_id: l.variant_id, qty: l.qty }));
  const changed = JSON.stringify(fixed) !== JSON.stringify(items.filter((i) => fixed.some((f) => f.variant_id === i.variant_id)));
  if (changed || fixed.length !== items.length) cart.save(fixed);

  const lines = quote.lines;
  const d = store?.delivery || {};
  const canCheckout = lines.some((l) => l.qty > 0);
  render(el, html`
    ${quote.problems.length ? html`<div class="alert alert-warn" role="alert" style="margin-bottom:18px">${quote.problems.map((p) => html`<p>${p.message}</p>`)}</div>` : ''}
    <div class="cart-layout">
      <section class="panel" aria-label="Items in your cart">
        ${lines.map((l) => html`
          <div class="line">
            <a class="line-img" href="/product?slug=${l.slug}" tabindex="-1" aria-hidden="true">${l.image ? html`<img src="${l.image}" alt="" width="200" height="200">` : ''}</a>
            <div class="line-info">
              <a href="/product?slug=${l.slug}">${l.name}</a>
              ${l.variant_label ? html`<span class="muted">${l.variant_name || 'Option'}: ${l.variant_label}</span>` : ''}
              <span>${money(l.price)}${l.price < l.regular_price ? html` <s class="muted">${money(l.regular_price)}</s>` : ''}</span>
              ${l.qty === 0 ? html`<span class="stock-line out">Out of stock</span>` : ''}
              <div class="line-controls">
                ${l.qty > 0 ? html`<div class="qty" role="group" aria-label="Quantity for ${l.name}">
                  <button type="button" data-dec="${l.variant_id}" aria-label="Decrease">−</button>
                  <input type="number" inputmode="numeric" min="1" max="${l.max_qty}" value="${l.qty}" data-set="${l.variant_id}" aria-label="Quantity">
                  <button type="button" data-inc="${l.variant_id}" aria-label="Increase" ${l.qty >= l.max_qty ? html`disabled` : ''}>+</button>
                </div>` : ''}
                <button class="link-btn" type="button" data-remove="${l.variant_id}">Remove</button>
              </div>
            </div>
            <div class="line-total"><strong class="price">${money(l.line_total)}</strong></div>
          </div>`)}
      </section>
      <aside class="panel summary" aria-label="Order summary">
        <h2>Order summary</h2>
        <fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px">
          <legend class="label" style="margin-bottom:8px">Delivery area</legend>
          <label class="choice"><input type="radio" name="area" value="dhaka" ${area === 'dhaka' ? html`checked` : ''}><span>Inside Dhaka</span><span class="choice-aside">${money(d.dhaka)}</span></label>
          <label class="choice"><input type="radio" name="area" value="outside" ${area === 'outside' ? html`checked` : ''}><span>Outside Dhaka</span><span class="choice-aside">${money(d.outside)}</span></label>
        </fieldset>
        <div class="sum-row"><span>Subtotal</span><span class="price">${money(quote.subtotal)}</span></div>
        <div class="sum-row"><span>Delivery</span><span class="price">${quote.delivery_fee ? money(quote.delivery_fee) : 'Free'}</span></div>
        ${quote.free_delivery_min > 0 && quote.subtotal < quote.free_delivery_min ? html`<p class="muted" style="font-size:.92rem">Add ${money(quote.free_delivery_min - quote.subtotal)} more for free delivery.</p>` : ''}
        <div class="sum-row total"><span>Total</span><span class="price">${money(quote.total)}</span></div>
        <a class="btn btn-accent btn-block" href="/checkout" ${canCheckout ? '' : html`aria-disabled="true"`}>Checkout</a>
        <a class="btn btn-ghost btn-block" href="/shop">Continue shopping</a>
      </aside>
    </div>`);
}

el.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const items = cart.items();
  const find = (id) => items.find((i) => i.variant_id === Number(id));
  if (t.dataset.inc) { const i = find(t.dataset.inc); if (i) cart.set(i.variant_id, i.qty + 1); load(); }
  if (t.dataset.dec) { const i = find(t.dataset.dec); if (i) cart.set(i.variant_id, Math.max(1, i.qty - 1)); load(); }
  if (t.dataset.remove) { cart.remove(Number(t.dataset.remove)); toast('Item removed'); load(); }
});
el.addEventListener('change', (e) => {
  if (e.target.dataset.set) { cart.set(Number(e.target.dataset.set), Math.max(1, Math.floor(Number(e.target.value)) || 1)); load(); }
  if (e.target.name === 'area') { area = e.target.value; try { localStorage.setItem('area', area); } catch { /* ignore */ } load(); }
});
window.addEventListener('cart:change', () => {});
load();
