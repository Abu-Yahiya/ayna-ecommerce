import { api, html, render, $, $$, toast, state, formValues, fieldErrors, uploadImage } from './app.js';

export default async function settings(el) {
  const { settings: s, environment: env } = await api('/api/admin/settings');
  const text = (k, label, opts = {}) => html`<div class="field" ${opts.wide ? html`style="grid-column:1/-1"` : ''}><label for="s-${k}">${label}</label>${opts.area ? html`<textarea class="textarea" id="s-${k}" name="${k}" rows="2">${s[k]}</textarea>` : html`<input class="input" id="s-${k}" name="${k}" value="${s[k]}" ${opts.type ? html`type="${opts.type}"` : ''} ${opts.placeholder ? html`placeholder="${opts.placeholder}"` : ''}>`}${opts.hint ? html`<span class="hint">${opts.hint}</span>` : ''}</div>`;
  const num = (k, label, hint) => html`<div class="field"><label for="s-${k}">${label}</label><input class="input" id="s-${k}" name="${k}" type="number" min="0" inputmode="numeric" value="${s[k]}">${hint ? html`<span class="hint">${hint}</span>` : ''}</div>`;
  const check = (k, label, hint) => html`<label class="check"><input type="checkbox" name="${k}" ${s[k] ? html`checked` : ''}><span>${label}${hint ? html`<br><span class="muted" style="font-size:.9rem">${hint}</span>` : ''}</span></label>`;

  // Single image picker: a hidden field holds the stored path; empty = built-in artwork.
  const picker = (k, label, { hint, kind = '', fallback = '', max = 2000 } = {}) => html`
    <div class="field">
      <span class="label" id="l-${k}">${label}</span>
      <div class="img-pick" data-pick="${k}" data-fallback="${fallback}" data-max="${max}">
        <input type="hidden" name="${k}" value="${s[k]}">
        <span class="preview ${kind}" aria-hidden="true"></span>
        <span class="pick-actions">
          <label class="btn btn-ghost btn-sm" style="cursor:pointer">Upload image<input type="file" accept="image/jpeg,image/png,image/webp" hidden aria-labelledby="l-${k}"></label>
          <button class="btn btn-ghost btn-sm" type="button" data-clear>Use built-in</button>
        </span>
      </div>
      ${hint ? html`<span class="hint">${hint}</span>` : ''}
    </div>`;

  render(el, html`
    <div class="view-head"><div><h1>Settings</h1><p>Store details, delivery charges and payment options.</p></div></div>
    <form id="sf" novalidate>
      <div class="cols-even">
        <div class="stack">
          <section class="card-a form-grid">
            <h2>Store</h2>
            ${text('store_name', 'Store name')}
            ${text('store_tagline', 'Tagline', { hint: 'Shown in the browser tab and footer.' })}
            ${text('hero_title', 'Home page headline', { area: true })}
            ${text('hero_text', 'Home page text', { area: true })}
            ${check('show_sample_notice', 'Show the "sample products" notice at the top of the shop', 'Turn this off when your real products are in.')}
          </section>
          <section class="card-a form-grid">
            <h2>Appearance</h2>
            ${picker('logo_image', 'Logo', { kind: 'is-logo', hint: 'Optional. Without a logo, the shop shows the built-in mark with the store name. A wide PNG or WebP with a transparent background works best.', max: 800 })}
            ${picker('hero_image', 'Home page background', { kind: 'is-dark', fallback: '/assets/img/hero-bg.svg', hint: 'A wide photo, at least 1600 pixels across. The left side is darkened so the headline stays readable.', max: 2400 })}
          </section>
          <section class="card-a form-grid">
            <h2>Special offer banner</h2>
            ${check('promo_enabled', 'Show the offer banner on the home page')}
            <div class="form-grid two">
              ${text('promo_label', 'Small label', { placeholder: 'Limited-time offer' })}
              ${text('promo_button', 'Button text', { placeholder: 'Shop the sale' })}
            </div>
            ${text('promo_title', 'Headline')}
            ${text('promo_text', 'Text', { area: true })}
            <div class="form-grid two">
              ${text('promo_link', 'Button link', { placeholder: '/shop?sale=1', hint: 'A shop address such as /shop?sale=1 or /shop?category=perfumes.' })}
              <div class="field"><label for="s-promo_ends_at">Offer ends (Dhaka time)</label><input class="input" id="s-promo_ends_at" name="promo_ends_at" type="datetime-local" value="${s.promo_ends_at}"><span class="hint">Shows a countdown. The banner hides itself after this time. Leave empty for no end.</span></div>
            </div>
            ${picker('promo_image', 'Banner image', { hint: 'Optional. Without an image, the banner shows your discounted products.', max: 1600 })}
          </section>
          <section class="card-a form-grid">
            <h2>Contact</h2>
            <div class="form-grid two">
              ${text('contact_phone', 'Phone')}
              ${text('contact_email', 'Email', { type: 'email' })}
              ${text('whatsapp_number', 'WhatsApp number', { placeholder: '8801XXXXXXXXX', hint: 'With country code, digits only.' })}
              ${text('business_hours', 'Opening hours', { placeholder: 'Every day, 10 am – 8 pm' })}
              ${text('contact_address', 'Address', { wide: true })}
            </div>
          </section>
          <section class="card-a form-grid">
            <h2>Social media</h2>
            <div class="form-grid two">
              ${text('facebook_url', 'Facebook page link', { placeholder: 'https://facebook.com/…' })}
              ${text('instagram_url', 'Instagram link')}
              ${text('youtube_url', 'YouTube link')}
              ${text('tiktok_url', 'TikTok link')}
            </div>
          </section>
        </div>
        <div class="stack">
          <section class="card-a form-grid">
            <h2>Delivery</h2>
            <div class="form-grid two">
              ${num('delivery_fee_dhaka', 'Charge inside Dhaka (৳)')}
              ${num('delivery_fee_outside', 'Charge outside Dhaka (৳)')}
              ${text('delivery_days_dhaka', 'Time inside Dhaka', { placeholder: '1–2 days' })}
              ${text('delivery_days_outside', 'Time outside Dhaka', { placeholder: '3–5 days' })}
            </div>
            ${num('free_delivery_min', 'Free delivery for orders from (৳)', 'Set to 0 to turn free delivery off.')}
          </section>
          <section class="card-a form-grid">
            <h2>Payments</h2>
            ${check('cod_enabled', 'Cash on delivery')}
            ${check('online_payment_enabled', 'Online payment through SSLCommerz', env.sslcommerz === 'not configured' ? 'SSLCommerz keys are not set on the server yet, so this option is hidden from customers.' : `Connected (${env.sslcommerz} mode).`)}
          </section>
          <section class="card-a form-grid">
            <h2>Orders and stock</h2>
            <div class="form-grid two">
              ${num('low_stock_threshold', 'Low-stock level', 'Default for products without their own level.')}
              ${num('max_qty_per_item', 'Most of one item per order')}
            </div>
          </section>
          <section class="card-a">
            <h2>Server</h2>
            <dl class="kv">
              <div><dt>Website address</dt><dd>${env.base_url}</dd></div>
              <div><dt>Online payments</dt><dd class="${env.sslcommerz === 'not configured' ? 'env-no' : 'env-ok'}">${env.sslcommerz}</dd></div>
              <div><dt>Email (password reset)</dt><dd class="${env.smtp === 'configured' ? 'env-ok' : 'env-no'}">${env.smtp}${env.smtp !== 'configured' ? ' · reset links are written to the server log' : ''}</dd></div>
              <div><dt>Database file</dt><dd>${env.database}</dd></div>
            </dl>
            <p class="muted" style="font-size:.9rem;margin-top:10px">These are set in the server's .env file. See the README.</p>
          </section>
        </div>
      </div>
      <div class="sticky-save"><button class="btn" type="submit">Save settings</button></div>
    </form>

    <div class="cols-even" style="margin-top:24px">
      <section class="card-a">
        <h2>Your admin login</h2>
        <form class="form-grid" id="af" novalidate>
          <div class="field"><label for="a-name">Name</label><input class="input" id="a-name" name="name" value="${state.me.name}"></div>
          <div class="field"><label for="a-email">Login email</label><input class="input" id="a-email" name="email" type="email" value="${state.me.email}"></div>
          <div><button class="btn btn-ghost" type="submit">Save login details</button></div>
        </form>
      </section>
      <section class="card-a">
        <h2>Change password</h2>
        <form class="form-grid" id="pf" novalidate>
          <div class="field"><label for="p-cur">Current password</label><input class="input" id="p-cur" name="current" type="password" autocomplete="current-password"></div>
          <div class="field"><label for="p-new">New password</label><input class="input" id="p-new" name="password" type="password" autocomplete="new-password" minlength="8"><span class="hint">Use at least 12 characters for the admin account.</span></div>
          <div><button class="btn btn-ghost" type="submit">Change password</button></div>
        </form>
      </section>
    </div>`);

  // Image pickers
  for (const box of $$('[data-pick]', el)) {
    const input = $('input[type=hidden]', box);
    const preview = $('.preview', box);
    const paint = () => {
      const src = input.value || box.dataset.fallback;
      preview.style.backgroundImage = src ? `url("${src.replace(/["\\()]/g, '')}")` : '';
      preview.textContent = src ? '' : 'Built-in';
      $('[data-clear]', box).hidden = !input.value;
    };
    paint();
    $('input[type=file]', box).addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      preview.textContent = 'Uploading…';
      try {
        input.value = await uploadImage(file, { max: Number(box.dataset.max) || 1600 });
        paint();
        toast('Image uploaded. Save settings to use it.');
      } catch (err) { paint(); toast(err.message, { error: true }); }
    });
    $('[data-clear]', box).addEventListener('click', () => { input.value = ''; paint(); });
  }

  $('#sf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/admin/settings', { method: 'PUT', body: formValues(e.target) });
      try { sessionStorage.removeItem('store:v1'); } catch { /* ignore */ }
      toast('Settings saved');
    } catch (err) { fieldErrors(e.target, err); }
  });
  $('#af').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/account/profile', { method: 'PUT', body: formValues(e.target) });
      state.me = r.user;
      toast('Login details saved');
    } catch (err) { fieldErrors(e.target, err); }
  });
  $('#pf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = formValues(e.target);
    if ((v.password || '').length < 12) { toast('Use at least 12 characters for the admin password', { error: true }); return; }
    try {
      await api('/api/account/password', { method: 'PUT', body: v });
      e.target.reset();
      toast('Password changed. Other sessions were logged out.');
    } catch (err) { fieldErrors(e.target, err); }
  });
}
