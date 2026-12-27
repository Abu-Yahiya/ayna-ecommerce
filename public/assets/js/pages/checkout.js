import { initLayout, api, html, render, $, $$, money, cart, getMe, showFieldErrors, setBusy, ApiError, savedOrders } from '../core.js';

const [store, me] = await Promise.all([initLayout({ title: 'Checkout' }), getMe()]);
const root = $('#checkout');

if (!cart.items().length) {
  render(root, html`<div class="empty"><h2>Your cart is empty</h2><a class="btn" href="/shop">Start shopping</a></div>`);
  throw new Error('empty cart');
}
if (me?.role === 'admin') {
  render(root, html`<div class="alert alert-warn">You are logged in as the store admin. Log out, or open the shop in a private window, to place a test order as a customer.</div>`);
  throw new Error('admin');
}

const addresses = me ? await api('/api/account/addresses').catch(() => []) : [];
const def = addresses.find((a) => a.is_default) || addresses[0];
let area = def?.area || (localStorage.getItem('area') === 'outside' ? 'outside' : 'dhaka');
const methods = store?.payment_methods || [];
const d = store?.delivery || {};

render(root, html`
  <div class="checkout-layout">
    <form id="form" novalidate>
      ${!me ? html`<p class="alert">Have an account? <a href="/login?next=/checkout">Log in</a> for faster checkout and order history. You can also continue as a guest.</p>` : ''}
      <section class="panel">
        <h2>Contact</h2>
        <div class="form-grid two">
          <div class="field"><label for="name">Full name</label><input class="input" id="name" name="name" autocomplete="name" required value="${def?.name || me?.name || ''}"><span class="err" data-for="name" hidden></span></div>
          <div class="field"><label for="phone">Mobile number</label><input class="input" id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX" required value="${def?.phone || me?.phone || ''}"><span class="err" data-for="phone" hidden></span></div>
          <div class="field" style="grid-column:1/-1"><label for="email">Email <span class="muted" style="font-weight:400">(optional, for order updates)</span></label><input class="input" id="email" name="email" type="email" autocomplete="email" value="${me?.email || ''}"><span class="err" data-for="email" hidden></span></div>
        </div>
      </section>

      <section class="panel">
        <h2>Delivery address</h2>
        ${addresses.length ? html`<div class="field" style="margin-bottom:16px"><label for="saved">Saved addresses</label>
          <select class="select" id="saved">${addresses.map((a) => html`<option value="${a.id}" ${a.id === def?.id ? html`selected` : ''}>${a.label || 'Address'}: ${a.address_line}, ${a.city}</option>`)}<option value="">Use a new address</option></select></div>` : ''}
        <fieldset style="border:0;padding:0;margin:0 0 16px">
          <legend class="label" style="margin-bottom:8px">Delivery area</legend>
          <div class="choice-list" style="grid-template-columns:1fr 1fr">
            <label class="choice"><input type="radio" name="area" value="dhaka" ${area === 'dhaka' ? html`checked` : ''}><span><strong>Inside Dhaka</strong><span class="muted">${d.dhaka_days || ''}</span></span><span class="choice-aside">${money(d.dhaka)}</span></label>
            <label class="choice"><input type="radio" name="area" value="outside" ${area === 'outside' ? html`checked` : ''}><span><strong>Outside Dhaka</strong><span class="muted">${d.outside_days || ''}</span></span><span class="choice-aside">${money(d.outside)}</span></label>
          </div>
          <span class="err" data-for="area" hidden></span>
        </fieldset>
        <div class="form-grid">
          <div class="field"><label for="city">City / district</label><input class="input" id="city" name="city" autocomplete="address-level2" required value="${def?.city || ''}"><span class="err" data-for="city" hidden></span></div>
          <div class="field"><label for="address_line">Full address</label><textarea class="textarea" id="address_line" name="address_line" autocomplete="street-address" rows="3" placeholder="House, road, area, nearby landmark" required>${def?.address_line || ''}</textarea><span class="err" data-for="address_line" hidden></span></div>
          <div class="field"><label for="note">Note for delivery <span class="muted" style="font-weight:400">(optional)</span></label><input class="input" id="note" name="note" maxlength="500" placeholder="E.g. call before coming"></div>
          ${me ? html`<label class="check"><input type="checkbox" name="save_address" ${addresses.length ? '' : html`checked`}> Save this address to my account</label>` : ''}
        </div>
      </section>

      <section class="panel">
        <h2>Payment</h2>
        ${methods.length ? html`<div class="choice-list">${methods.map((m, i) => html`
          <label class="choice"><input type="radio" name="payment_method" value="${m.value}" ${i === 0 ? html`checked` : ''}><span><strong>${m.label}</strong><span class="muted">${m.note}</span></span></label>`)}</div>
          <span class="err" data-for="payment_method" hidden></span>` : html`<div class="alert alert-error">No payment method is available right now. Please contact us to order.</div>`}
      </section>
      <div id="form-error" role="alert"></div>
    </form>

    <aside class="panel summary" aria-label="Order summary">
      <h2>Your order</h2>
      <div id="summary"><div class="skeleton" style="height:160px"></div></div>
      <button class="btn btn-accent btn-block" type="submit" form="form" id="place" ${methods.length ? '' : html`disabled`}>Place order</button>
      <p class="muted" style="font-size:.88rem">By placing your order you agree to our <a href="/page?slug=terms">terms</a> and <a href="/page?slug=returns">return policy</a>.</p>
    </aside>
  </div>`);

const form = $('#form');
let quote = null;

async function refresh() {
  try {
    quote = await api('/api/cart/quote', { method: 'POST', body: { items: cart.items(), area } });
  } catch (err) {
    render($('#summary'), html`<div class="alert alert-error">${err.message}</div>`);
    return;
  }
  const fixed = quote.lines.filter((l) => l.qty > 0).map((l) => ({ variant_id: l.variant_id, qty: l.qty }));
  if (JSON.stringify(fixed) !== JSON.stringify(cart.items())) cart.save(fixed);
  const lines = quote.lines.filter((l) => l.qty > 0);
  render($('#summary'), html`
    ${quote.problems.length ? html`<div class="alert alert-warn" style="margin-bottom:12px">${quote.problems.map((p) => html`<p>${p.message}</p>`)}</div>` : ''}
    <div class="mini-lines">${lines.map((l) => html`
      <div class="mini-line">
        <span class="line-img">${l.image ? html`<img src="${l.image}" alt="" width="120" height="120">` : ''}<span class="badge-qty">${l.qty}</span></span>
        <span>${l.name}${l.variant_label ? html`<br><span class="muted">${l.variant_label}</span>` : ''}</span>
        <span class="price">${money(l.line_total)}</span>
      </div>`)}</div>
    <div style="display:grid;gap:8px;margin-top:14px">
      <div class="sum-row"><span>Subtotal</span><span class="price">${money(quote.subtotal)}</span></div>
      <div class="sum-row"><span>Delivery (${area === 'outside' ? 'outside Dhaka' : 'inside Dhaka'})</span><span class="price">${quote.delivery_fee ? money(quote.delivery_fee) : 'Free'}</span></div>
      <div class="sum-row total"><span>Total</span><span class="price">${money(quote.total)}</span></div>
    </div>
    <p><a href="/cart">Edit cart</a></p>`);
  if (!lines.length) $('#place').disabled = true;
}

form.addEventListener('change', (e) => {
  if (e.target.name === 'area') { area = e.target.value; try { localStorage.setItem('area', area); } catch { /* ignore */ } refresh(); }
});
$('#saved')?.addEventListener('change', (e) => {
  const a = addresses.find((x) => x.id === Number(e.target.value));
  $('#name').value = a?.name || me?.name || '';
  $('#phone').value = a?.phone || me?.phone || '';
  $('#city').value = a?.city || '';
  $('#address_line').value = a?.address_line || '';
  if (a) { area = a.area; for (const r of $$('input[name="area"]', form)) r.checked = r.value === area; refresh(); }
  const save = form.querySelector('[name="save_address"]');
  if (save) save.checked = !a;
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#place');
  render($('#form-error'), '');
  const f = new FormData(form);
  const body = {
    items: cart.items(),
    contact: { name: f.get('name'), phone: f.get('phone'), email: f.get('email') },
    address: { area: f.get('area'), city: f.get('city'), address_line: f.get('address_line') },
    note: f.get('note'),
    payment_method: f.get('payment_method'),
    save_address: !!form.querySelector('[name="save_address"]')?.checked,
  };
  setBusy(btn, true, 'Placing order…');
  try {
    const res = await api('/api/checkout', { method: 'POST', body });
    cart.clear();
    savedOrders.add({ no: res.order_no, t: res.token, at: new Date().toISOString() });
    location.href = res.redirect;
  } catch (err) {
    setBusy(btn, false);
    if (err instanceof ApiError && err.status === 409) {
      await refresh();
      render($('#form-error'), html`<div class="alert alert-warn">${err.message} Your cart has been updated. Please check your order and place it again.</div>`);
      $('#summary').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!showFieldErrors(form, err)) render($('#form-error'), html`<div class="alert alert-error">${err.message}</div>`);
  }
});

refresh();
