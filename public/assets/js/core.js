// Shared storefront code: API client, HTML escaping, money, cart, header/footer, toasts.

// ---------- HTML ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
const fmt = (v) => (v === null || v === undefined || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(fmt).join('') : esc(v));
/** Tagged template that escapes every interpolated value unless wrapped in raw() or produced by html``. */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += fmt(vals[i]); });
  return new Raw(out);
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function render(el, content) { if (el) el.innerHTML = String(content); }

/** Renders admin-editable page text: blank lines = paragraphs, "## " = heading, "- " = list item. */
export function prose(text) {
  const blocks = String(text || '').replace(/\r/g, '').split(/\n{2,}/);
  return raw(blocks.map((b) => {
    const lines = b.split('\n');
    if (lines.every((l) => l.startsWith('- '))) return `<ul>${lines.map((l) => `<li>${esc(l.slice(2))}</li>`).join('')}</ul>`;
    if (lines[0].startsWith('## ')) {
      const rest = lines.slice(1);
      const body = rest.length ? (rest.every((l) => l.startsWith('- ')) ? `<ul>${rest.map((l) => `<li>${esc(l.slice(2))}</li>`).join('')}</ul>` : `<p>${rest.map(esc).join('<br>')}</p>`) : '';
      return `<h2>${esc(lines[0].slice(3))}</h2>${body}`;
    }
    return `<p>${lines.map(esc).join('<br>')}</p>`;
  }).join(''));
}

// ---------- Formatting ----------
let currency = '৳';
export const money = (n) => `${currency}${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
export const dateFmt = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', ...opts });
export const dateTimeFmt = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function priceHtml(p, { showOff = true } = {}) {
  const sale = p.price < p.regular_price;
  const pct = sale ? Math.round((1 - p.price / p.regular_price) * 100) : 0;
  return html`<span class="price ${sale ? 'is-sale' : ''}"><span>${p.price_varies ? 'From ' : ''}${money(p.price)}</span>${sale ? html`<s aria-label="Regular price">${money(p.regular_price)}</s>${showOff && pct >= 5 ? html`<span class="off">−${pct}%</span>` : ''}` : ''}</span>`;
}

// ---------- API ----------
export class ApiError extends Error {
  constructor(message, status, fields) { super(message); this.status = status; this.fields = fields || {}; }
}
export async function api(path, { method = 'GET', body } = {}) {
  method = method.toUpperCase();
  // The server only accepts changes sent as JSON (part of its cross-site request protection),
  // so every POST/PUT/DELETE carries a JSON body, even when there is nothing to send.
  const changes = method !== 'GET' && method !== 'HEAD';
  if (changes && body === undefined) body = {};
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: changes ? { 'Content-Type': 'application/json' } : {},
      body: changes ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('You seem to be offline. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.fields);
  return data;
}

// ---------- Store info & session ----------
const STORE_KEY = 'store:v1';
let storePromise;
export function getStore() {
  if (!storePromise) {
    storePromise = api('/api/store').then((s) => {
      currency = s.currency || '৳';
      try { sessionStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
      return s;
    });
  }
  return storePromise;
}
function cachedStore() {
  try { return JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null'); } catch { return null; }
}

let mePromise;
export function getMe(refresh = false) {
  if (!mePromise || refresh) mePromise = api('/api/auth/me').then((r) => r.user).catch(() => null);
  return mePromise;
}
export async function logout() {
  await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
  try { sessionStorage.removeItem('me:role'); } catch { /* storage blocked */ }
  location.href = '/';
}

// ---------- Cart (stored in the browser; prices are always re-checked by the server) ----------
const CART_KEY = 'cart:v1';
export const cart = {
  items() {
    try {
      const v = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      return Array.isArray(v) ? v.filter((i) => Number.isInteger(i.variant_id) && i.qty > 0) : [];
    } catch { return []; }
  },
  save(items) {
    try { localStorage.setItem(CART_KEY, JSON.stringify(items)); } catch { /* storage full or blocked */ }
    updateCartCount();
    window.dispatchEvent(new CustomEvent('cart:change'));
  },
  add(variantId, qty = 1, max = 10) {
    const items = this.items();
    const found = items.find((i) => i.variant_id === variantId);
    if (found) found.qty = Math.min(found.qty + qty, max);
    else items.push({ variant_id: variantId, qty: Math.min(qty, max) });
    this.save(items);
  },
  set(variantId, qty) {
    let items = this.items();
    if (qty <= 0) items = items.filter((i) => i.variant_id !== variantId);
    else { const f = items.find((i) => i.variant_id === variantId); if (f) f.qty = qty; }
    this.save(items);
  },
  remove(variantId) { this.set(variantId, 0); },
  clear() { this.save([]); },
  count() { return this.items().reduce((s, i) => s + i.qty, 0); },
};
window.addEventListener('storage', (e) => { if (e.key === CART_KEY) updateCartCount(); });

let lastCount = null;
function updateCartCount(silent = false) {
  const n = cart.count();
  const grew = lastCount !== null && n > lastCount && !silent;
  lastCount = n;
  for (const el of $$('[data-cart-count]')) {
    el.textContent = n > 99 ? '99+' : String(n);
    el.hidden = n === 0;
    if (grew) { el.classList.toggle('bump', false); void el.offsetWidth; el.classList.add('bump'); }
  }
  for (const el of $$('[data-cart-label]')) el.setAttribute('aria-label', `Cart, ${n} item${n === 1 ? '' : 's'}`);
}

// ---------- Orders remembered on this device (so guests can find an order if they lose the number) ----------
const ORDERS_KEY = 'orders:v1';
export const savedOrders = {
  list() {
    try {
      const v = JSON.parse(localStorage.getItem(ORDERS_KEY) || '[]');
      return Array.isArray(v) ? v.filter((o) => o && o.no && o.t).slice(0, 30) : [];
    } catch { return []; }
  },
  add(entry) {
    if (!entry?.no || !entry?.t) return;
    const list = this.list().filter((o) => String(o.no) !== String(entry.no));
    const old = this.list().find((o) => String(o.no) === String(entry.no));
    list.unshift({ ...old, ...entry, no: String(entry.no) });
    try { localStorage.setItem(ORDERS_KEY, JSON.stringify(list.slice(0, 30))); } catch { /* storage full or blocked */ }
  },
  remove(no) {
    try { localStorage.setItem(ORDERS_KEY, JSON.stringify(this.list().filter((o) => String(o.no) !== String(no)))); } catch { /* ignore */ }
  },
  clear() { try { localStorage.removeItem(ORDERS_KEY); } catch { /* ignore */ } },
};

// ---------- Toasts ----------
export function toast(message, { link, linkText, error = false, timeout = 4200 } = {}) {
  let zone = $('.toast-zone');
  if (!zone) {
    zone = document.createElement('div');
    zone.className = 'toast-zone';
    zone.setAttribute('role', 'status');
    zone.setAttribute('aria-live', 'polite');
    document.body.append(zone);
  }
  const t = document.createElement('div');
  t.className = `toast${error ? ' error' : ''}`;
  render(t, html`<span class="toast-icon" aria-hidden="true">${icon(error ? 'alert' : 'check')}</span><span class="toast-text">${message}</span>${link ? html`<a href="${link}">${linkText}</a>` : ''}`);
  zone.append(t);
  setTimeout(() => {
    t.classList.add('is-leaving');
    setTimeout(() => t.remove(), 260);
  }, timeout);
}

// ---------- Icons (one colour, 24px grid) ----------
const S = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  search: `<path d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Zm10.5 3-5.2-5.2" ${S}/>`,
  bag: `<path d="M5 8h14l-1.2 12.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9L5 8Z" ${S}/><path d="M9 10V6.5a3 3 0 0 1 6 0V10" ${S}/>`,
  grid: `<rect x="4" y="4" width="7" height="7" rx="1.6" ${S}/><rect x="13" y="4" width="7" height="7" rx="1.6" ${S}/><rect x="4" y="13" width="7" height="7" rx="1.6" ${S}/><rect x="13" y="13" width="7" height="7" rx="1.6" ${S}/>`,
  logout: `<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" ${S}/><path d="M10 16l-4-4 4-4M6 12h10" ${S}/>`,
  user: `<circle cx="12" cy="8" r="4" ${S}/><path d="M4 21c1.2-4 4.3-6 8-6s6.8 2 8 6" ${S}/>`,
  menu: `<path d="M4 7h16M4 12h10M4 17h16" ${S}/>`,
  close: `<path d="M6 6l12 12M18 6 6 18" ${S}/>`,
  arrowLeft: `<path d="M19 12H5m6-6-6 6 6 6" ${S}/>`,
  arrowRight: `<path d="M5 12h14m-6-6 6 6-6 6" ${S}/>`,
  arrowUp: `<path d="M12 19V5m-6 6 6-6 6 6" ${S}/>`,
  chevron: `<path d="m9 6 6 6-6 6" ${S}/>`,
  check: `<path d="m5 12.5 4.5 4.5L19 7.5" ${S}/>`,
  alert: `<circle cx="12" cy="12" r="9" ${S}/><path d="M12 7.5v5.5m0 3.2v.1" ${S}/>`,
  phone: `<path d="M5 4h3.5l1.8 4.4-2.3 1.4a11 11 0 0 0 6.2 6.2l1.4-2.3L20 15.5V19a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z" ${S}/>`,
  mail: `<rect x="3" y="5" width="18" height="14" rx="2.5" ${S}/><path d="m4 7 8 6 8-6" ${S}/>`,
  clock: `<circle cx="12" cy="12" r="9" ${S}/><path d="M12 7v5l3 2" ${S}/>`,
  pin: `<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" ${S}/><circle cx="12" cy="9.5" r="2.5" ${S}/>`,
  truck: `<path d="M3 6h11v10H3zM14 9h4l3 3.5V16h-7" ${S}/><circle cx="7" cy="17.5" r="1.8" ${S}/><circle cx="17" cy="17.5" r="1.8" ${S}/>`,
  shield: `<path d="M12 3 5 6v5.5c0 4.4 3 7.9 7 9.5 4-1.6 7-5.1 7-9.5V6l-7-3Z" ${S}/><path d="m9 12 2.2 2.2L15.5 10" ${S}/>`,
  cash: `<rect x="3" y="6" width="18" height="12" rx="2" ${S}/><circle cx="12" cy="12" r="2.6" ${S}/><path d="M6.5 9.5v.01M17.5 14.5v.01" ${S}/>`,
  card: `<rect x="3" y="5.5" width="18" height="13" rx="2.2" ${S}/><path d="M3 10h18M7 15h3" ${S}/>`,
  heart: `<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20Z" ${S}/>`,
  chat: `<path d="M4 5h16v11H9l-5 4V5Z" ${S}/><path d="M8.5 10.5h7" ${S}/>`,
  question: `<circle cx="12" cy="12" r="9" ${S}/><path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.4c-.6.3-1 .8-1 1.5v.6m0 3v.1" ${S}/>`,
  refresh: `<path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9" ${S}/><path d="M18.5 3v4.5H14M5.5 21v-4.5H10" ${S}/>`,
  lock: `<rect x="5" y="10.5" width="14" height="10" rx="2.2" ${S}/><path d="M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3" ${S}/>`,
  doc: `<path d="M7 3h7l4 4v14H7z" ${S}/><path d="M14 3v4h4M10 12h5M10 16h5" ${S}/>`,
  sparkle: `<path d="M12 3c.5 4.3 2.7 6.5 7 7-4.3.5-6.5 2.7-7 7-.5-4.3-2.7-6.5-7-7 4.3-.5 6.5-2.7 7-7Z" fill="currentColor"/>`,
  zoomIn: `<circle cx="10.5" cy="10.5" r="7" ${S}/><path d="m20.5 20.5-5-5M10.5 7.5v6M7.5 10.5h6" ${S}/>`,
  zoomOut: `<circle cx="10.5" cy="10.5" r="7" ${S}/><path d="m20.5 20.5-5-5M7.5 10.5h6" ${S}/>`,
  sliders: `<path d="M4 7h9M17 7h3M4 17h3M11 17h9" ${S}/><circle cx="15" cy="7" r="2" ${S}/><circle cx="9" cy="17" r="2" ${S}/>`,
  copy: `<rect x="8.5" y="8.5" width="11" height="11" rx="2.2" ${S}/><path d="M15.5 8.5V6.7a2.2 2.2 0 0 0-2.2-2.2H6.7a2.2 2.2 0 0 0-2.2 2.2v6.6a2.2 2.2 0 0 0 2.2 2.2h1.8" ${S}/>`,
  eye: `<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" ${S}/><circle cx="12" cy="12" r="2.8" ${S}/>`,
  tag: `<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1 1 0 0 1 0 1.4l-7.1 7.1a1 1 0 0 1-1.4 0Z" ${S}/><circle cx="8" cy="8" r="1.4" ${S}/>`,
  whatsapp: '<path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3c-.2.3-.9.9-.9 2.2s1 2.6 1.1 2.7c.1.2 1.9 2.9 4.6 4.1 1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.3Z"/>',
  facebook: '<path fill="currentColor" d="M13.5 21v-7.2h2.4l.4-2.8h-2.8V9.2c0-.8.2-1.4 1.4-1.4h1.5V5.3a20 20 0 0 0-2.2-.1c-2.2 0-3.7 1.3-3.7 3.8V11H8v2.8h2.5V21h3Z"/>',
  instagram: `<rect x="3.5" y="3.5" width="17" height="17" rx="5" ${S}/><circle cx="12" cy="12" r="4" ${S}/><circle cx="17.2" cy="6.8" r="1" fill="currentColor"/>`,
  youtube: '<path fill="currentColor" d="M21.6 7.2a2.6 2.6 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.6 2.6 0 0 0-1.8 1.8C2 8.8 2 12 2 12s0 3.2.4 4.8a2.6 2.6 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.6 2.6 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8ZM10 15V9l5.2 3L10 15Z"/>',
  tiktok: '<path fill="currentColor" d="M16.6 3h-3v12.1a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.5a5.7 5.7 0 1 0 4.8 5.6V9.3a7.4 7.4 0 0 0 4.3 1.4V7.6a4.3 4.3 0 0 1-4.3-4.3V3Z"/>',
};
export const icon = (name, label) => raw(`<svg viewBox="0 0 24 24" aria-hidden="${label ? 'false' : 'true'}"${label ? ` role="img" aria-label="${esc(label)}"` : ''}>${ICONS[name] || ''}</svg>`);

export function waLink(number, text) {
  const n = String(number || '').replace(/\D/g, '');
  if (!n) return '';
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
export const telLink = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;

// ---------- Logo ----------
let logoSeq = 0;
/** The built-in mark: an arched mirror with a glint. Works on light and dark backgrounds. */
export function logoMark(cls = 'logo-mark') {
  const id = `lg${++logoSeq}`;
  return raw(`<svg class="${cls}" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f2b56b"/><stop offset="1" stop-color="#c0564a"/></linearGradient></defs><path d="M8 36V17a12 12 0 0 1 24 0v19Z" fill="url(#${id})"/><path d="M14.5 19.5l6-6" stroke="#fff" stroke-opacity=".85" stroke-width="2.6" stroke-linecap="round"/><path class="logo-spark" d="M34 2.5l1.3 3.2L38.5 7l-3.2 1.3L34 11.5l-1.3-3.2L29.5 7l3.2-1.3Z" fill="currentColor"/></svg>`);
}
export function logoHtml(store) {
  if (store?.logo) return html`<img class="logo-img" src="${store.logo}" alt="${store.name || 'Home'}">`;
  return html`${logoMark()}<span class="logo-word">${store?.name || ''}</span>`;
}

// ---------- Layout ----------
const PAGE_ICONS = { about: 'heart', contact: 'chat', faq: 'question', delivery: 'truck', returns: 'refresh', privacy: 'lock', terms: 'doc' };
export const pageIcon = (slug) => PAGE_ICONS[slug] || 'doc';

function headerHtml(store, path) {
  const cats = store?.categories || [];
  const params = new URLSearchParams(location.search);
  const current = params.get('category');
  const navLinks = html`
    <a href="/shop" ${path === '/shop' && !current && !params.get('sale') ? raw('aria-current="page"') : ''}>Shop all</a>
    ${cats.slice(0, 4).map((c) => html`<a href="/shop?category=${c.slug}" ${current === c.slug ? raw('aria-current="page"') : ''}>${c.name}</a>`)}
    <a href="/shop?sale=1" class="nav-offer" ${path === '/shop' && params.get('sale') ? raw('aria-current="page"') : ''}>${icon('sparkle')}Offers</a>`;
  return html`
    ${store?.show_sample_notice ? html`<div class="notice">Preview store with sample products. The owner can turn this notice off in the admin settings.</div>` : ''}
    <header class="site-header" data-header>
      <div class="wrap">
        <div class="bar">
          <button class="icon-btn menu-toggle" type="button" aria-expanded="false" aria-controls="mobile-nav" data-menu-toggle>${icon('menu')}<span class="sr-only">Menu</span></button>
          <a class="brand" href="/" rel="home" aria-label="${store?.name || 'Home'}, home page">${logoHtml(store)}</a>
          <nav class="nav-main" aria-label="Main">${navLinks}</nav>
          <div class="nav-right">
            <form class="header-search" action="/shop" role="search">
              <label class="sr-only" for="hs">Search products</label>
              ${icon('search')}
              <input id="hs" name="q" type="search" placeholder="Search" value="${path === '/shop' ? params.get('q') || '' : ''}" autocomplete="off">
            </form>
            <a class="icon-btn hide-sm" href="/track" title="Track order">${icon('truck')}<span class="sr-only">Track order</span></a>
            <a class="icon-btn cart-btn" href="/cart" data-cart-label aria-label="Cart">${icon('bag')}<span class="cart-count" data-cart-count hidden>0</span></a>
            <a class="account-btn" href="/login" data-account-link>${icon('user')}<span class="account-label" data-account-label>Sign in</span></a>
          </div>
        </div>
        <div class="mobile-search">
          <form action="/shop" role="search"><label class="sr-only" for="ms">Search products</label>${icon('search')}<input id="ms" name="q" type="search" placeholder="Search perfumes, skincare, gadgets" autocomplete="off"></form>
        </div>
      </div>
    </header>
    <div class="drawer" id="mobile-nav" data-open="false" aria-label="Menu">
      <div class="drawer-scrim" data-menu-close></div>
      <nav class="drawer-panel" aria-label="Main">
        <div class="drawer-head"><a class="brand" href="/">${logoHtml(store)}</a><button class="icon-btn" type="button" data-menu-close>${icon('close')}<span class="sr-only">Close menu</span></button></div>
        <div class="drawer-links">
          ${navLinks}
        </div>
        <div class="drawer-links drawer-sub">
          <a href="/track">${icon('truck')}Track order</a>
          <a href="/page?slug=contact">${icon('chat')}Contact us</a>
          <a href="/login" data-account-link>${icon('user')}<span data-account-label>Sign in</span></a>
        </div>
      </nav>
    </div>`;
}

function footerHtml(store) {
  const c = store?.contact || {};
  const s = store?.social || {};
  const socials = [['Facebook', 'facebook', s.facebook], ['Instagram', 'instagram', s.instagram], ['YouTube', 'youtube', s.youtube], ['TikTok', 'tiktok', s.tiktok]].filter(([, , u]) => /^https?:\/\//.test(u || ''));
  const wa = waLink(c.whatsapp, 'Hello, I have a question.');
  const pay = store?.payment_methods || [];
  return html`
    <footer class="site-footer">
      <div class="footer-glow" aria-hidden="true"></div>
      <div class="wrap">
        <div class="footer-top">
          <div class="footer-brand">
            <a class="brand brand-light" href="/">${logoHtml(store)}</a>
            ${store?.tagline ? html`<p>${store.tagline}</p>` : ''}
          </div>
          <div class="footer-cta">
            ${wa ? html`<a class="pill-link" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')}WhatsApp</a>` : ''}
            ${c.phone ? html`<a class="pill-link" href="${telLink(c.phone)}">${icon('phone')}${c.phone}</a>` : ''}
            ${c.email ? html`<a class="pill-link" href="mailto:${c.email}">${icon('mail')}Email us</a>` : ''}
          </div>
        </div>
        <div class="footer-grid">
          <div><h2>Shop</h2><ul>
            <li><a href="/shop">All products</a></li>
            ${(store?.categories || []).map((cat) => html`<li><a href="/shop?category=${cat.slug}">${cat.name}</a></li>`)}
            <li><a href="/shop?sale=1">Offers</a></li>
            <li><a href="/shop?sort=newest">New arrivals</a></li>
          </ul></div>
          <div><h2>Help</h2><ul>
            <li><a href="/track">Track your order</a></li>
            <li><a href="/page?slug=faq">FAQ</a></li>
            <li><a href="/page?slug=delivery">Delivery policy</a></li>
            <li><a href="/page?slug=returns">Return and refund policy</a></li>
            <li><a href="/page?slug=contact">Contact us</a></li>
          </ul></div>
          <div><h2>Company</h2><ul>
            <li><a href="/page?slug=about">About us</a></li>
            <li><a href="/page?slug=privacy">Privacy policy</a></li>
            <li><a href="/page?slug=terms">Terms and conditions</a></li>
            <li><a href="/account">My account</a></li>
          </ul></div>
          <div class="footer-contact"><h2>Visit or call</h2>
            <ul>
              ${c.address ? html`<li>${icon('pin')}<span>${c.address}</span></li>` : ''}
              ${c.hours ? html`<li>${icon('clock')}<span>${c.hours}</span></li>` : ''}
              ${c.phone ? html`<li>${icon('phone')}<a href="${telLink(c.phone)}">${c.phone}</a></li>` : ''}
              ${c.email ? html`<li>${icon('mail')}<a href="mailto:${c.email}">${c.email}</a></li>` : ''}
            </ul>
            ${socials.length ? html`<div class="socials">${socials.map(([n, ic, u]) => html`<a href="${u}" rel="noopener" target="_blank" aria-label="${n}" title="${n}">${icon(ic)}</a>`)}</div>` : ''}
          </div>
        </div>
        ${pay.length ? html`<div class="footer-pay"><span>We accept</span>${pay.map((m) => html`<span class="pay-chip">${icon(m.value === 'cod' ? 'cash' : 'card')}${m.label}</span>`)}</div>` : ''}
        <div class="footer-bottom">
          <span>© ${new Date().getFullYear()} ${store?.name || ''}. All rights reserved.</span>
          <span class="footer-legal"><a href="/page?slug=privacy">Privacy</a><a href="/page?slug=terms">Terms</a><button type="button" class="to-top" data-to-top>${icon('arrowUp')}Back to top</button></span>
        </div>
      </div>
      <div class="footer-word" aria-hidden="true">${store?.name || ''}</div>
    </footer>
    ${c.whatsapp ? html`<a class="wa-float" href="${wa}" target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp">${icon('whatsapp')}</a>` : ''}`;
}

function setMenu(open) {
  const drawer = $('#mobile-nav');
  const toggle = $('[data-menu-toggle]');
  if (!drawer) return;
  drawer.dataset.open = String(open);
  toggle?.setAttribute('aria-expanded', String(open));
  document.documentElement.classList.toggle('lock-scroll', open);
  if (open) $('.drawer-links a', drawer)?.focus();
  else toggle?.focus({ preventScroll: true });
}

let headerBound = false;
function bindHeader() {
  if (headerBound) return;
  headerBound = true;
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-menu-toggle]')) setMenu(true);
    else if (e.target.closest('[data-menu-close]')) setMenu(false);
    else if (e.target.closest('[data-to-top]')) scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#mobile-nav')?.dataset.open === 'true') setMenu(false); });
  // Header: transparent over the home hero, compact after scrolling, hides while scrolling down.
  let lastY = scrollY;
  let ticking = false;
  const onScroll = () => {
    ticking = false;
    const head = $('[data-header]');
    if (!head) return;
    const y = scrollY;
    head.classList.toggle('is-scrolled', y > 12);
    const hide = y > 420 && y > lastY + 4 && !head.contains(document.activeElement);
    if (y < lastY - 4 || y < 420) head.classList.remove('is-hidden');
    else if (hide) head.classList.add('is-hidden');
    lastY = y;
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
}

// ---------- Account link in the header ----------
// Signed out: "Sign in". Customer: "My Account". Admin: "Dashboard" (opens the admin panel).
const ROLE_KEY = 'me:role';
let knownRole = (() => { try { return sessionStorage.getItem(ROLE_KEY) || ''; } catch { return ''; } })();
function accountTarget(role) {
  if (role === 'admin') return { href: '/admin', label: 'Dashboard', ic: 'grid' };
  if (role) return { href: '/account', label: 'My Account', ic: 'user' };
  const here = location.pathname + location.search;
  const skip = /^\/(login|register|forgot|reset)\b/.test(location.pathname) || here === '/';
  return { href: skip ? '/login' : `/login?next=${encodeURIComponent(here)}`, label: 'Sign in', ic: 'user' };
}
function paintAccount() {
  const t = accountTarget(knownRole);
  for (const a of $$('[data-account-link]')) {
    a.href = t.href;
    a.classList.toggle('is-signed-in', Boolean(knownRole));
    const svg = a.querySelector('svg');
    if (svg) svg.outerHTML = String(icon(t.ic));
    const label = a.querySelector('[data-account-label]');
    if (label) label.textContent = t.label;
  }
}
function setKnownRole(role) {
  knownRole = role || '';
  try {
    if (knownRole) sessionStorage.setItem(ROLE_KEY, knownRole);
    else sessionStorage.removeItem(ROLE_KEY);
  } catch { /* storage blocked */ }
  paintAccount();
}

function paintLayout(store) {
  try {
    const c = localStorage.getItem('hero-top');
    if (c && /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(c)) document.documentElement.style.setProperty('--hero-top', c);
  } catch { /* storage blocked */ }
  const path = location.pathname.replace(/\/$/, '') || '/';
  const head = $('#site-header');
  const foot = $('#site-footer');
  if (head) render(head, headerHtml(store, path));
  if (foot) render(foot, footerHtml(store));
  paintAccount();
  updateCartCount(true);
  bindHeader();
}

/** Call once per page. Resolves with the store info. */
export async function initLayout({ title } = {}) {
  const cached = cachedStore();
  if (cached) { currency = cached.currency || '৳'; paintLayout(cached); }
  const store = await getStore().catch(() => cached);
  if (store) {
    if (!cached || JSON.stringify(cached) !== JSON.stringify(store)) paintLayout(store);
    document.title = title ? `${title} | ${store.name}` : `${store.name} | ${store.tagline}`;
  }
  getMe().then((u) => setKnownRole(u?.role));
  return store;
}

// ---------- Product card ----------
export function productCard(p, { lazy = true } = {}) {
  const out = !p.in_stock;
  const quickAdd = p.default_variant_id && !out;
  const pct = p.price < p.regular_price ? Math.round((1 - p.price / p.regular_price) * 100) : 0;
  return html`
    <article class="card ${out ? 'is-out' : ''}">
      <div class="card-media">
      <a class="card-img" href="/product?slug=${p.slug}" tabindex="-1" aria-hidden="true">
        ${p.image ? html`<img src="${p.image}" alt="" ${lazy ? raw('loading="lazy"') : ''} width="600" height="600" draggable="false">` : ''}
        <span class="card-flags">
          ${pct >= 5 ? html`<span class="flag flag-sale">−${pct}%</span>` : ''}
          ${out ? html`<span class="flag flag-out">Sold out</span>` : ''}
        </span>
      </a>
      ${quickAdd ? html`<button class="card-add" type="button" data-quick-add="${p.default_variant_id}" data-name="${p.name}" aria-label="Add ${p.name} to cart">${icon('bag')}<span>Add</span></button>`
        : !out && p.variant_count > 1 ? html`<a class="card-add card-options" href="/product?slug=${p.slug}" aria-label="View options for ${p.name}">${icon('sliders')}<span>View options</span></a>` : ''}
      </div>
      <div class="card-body">
        ${p.brand ? html`<span class="card-brand">${p.brand.name}</span>` : ''}
        <h3><a href="/product?slug=${p.slug}">${p.name}</a></h3>
        <div class="card-meta">
          ${priceHtml(p, { showOff: false })}
          ${!out && p.variant_count > 1 ? html`<span class="stock-note">${p.variant_count} options</span>` : ''}
        </div>
      </div>
    </article>`;
}

/** Flies a copy of an image to the cart icon, then bumps the cart badge. */
export function flyToCart(img) {
  const target = $('[data-cart-label]');
  if (!img || !target || reduceMotion || !img.getBoundingClientRect || !img.animate) return;
  const a = img.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const ghost = img.cloneNode();
  ghost.removeAttribute('loading');
  ghost.className = 'fly-ghost';
  Object.assign(ghost.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.append(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const s = Math.max(0.08, 28 / a.width);
  ghost.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1, borderRadius: '16px' },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.35 - 60}px) scale(${(1 + s) / 2.4})`, opacity: 0.95, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.3, borderRadius: '50%' },
  ], { duration: 720, easing: 'cubic-bezier(.5,0,.3,1)' }).finished.then(() => ghost.remove(), () => ghost.remove());
}

export function bindQuickAdd(root = document) {
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-quick-add]');
    if (!btn) return;
    const store = await getStore().catch(() => null);
    cart.add(Number(btn.dataset.quickAdd), 1, store?.max_qty_per_item || 10);
    flyToCart(btn.closest('.card')?.querySelector('.card-img img'));
    btn.classList.add('is-added');
    setTimeout(() => btn.classList.remove('is-added'), 1400);
    toast(`${btn.dataset.name} added to your cart`, { link: '/cart', linkText: 'View cart' });
  });
}

// ---------- Carousel ----------
/** A product carousel section with heading, arrows and page dots. */
export function carouselSection({ title, link, linkText = 'See all', items, render: renderItem = (p) => productCard(p), note }) {
  if (!items?.length) return '';
  return html`
    <div class="carousel" data-carousel role="region" aria-roledescription="carousel" aria-label="${title}" data-reveal>
      <div class="section-head">
        <div><h2>${title}</h2>${note ? html`<p class="section-note">${note}</p>` : ''}</div>
        <div class="carousel-head-actions">
          ${link ? html`<a class="see-all" href="${link}">${linkText}${icon('arrowRight')}</a>` : ''}
          <div class="carousel-nav">
            <button type="button" class="round-btn" data-prev aria-label="Previous">${icon('arrowLeft')}</button>
            <button type="button" class="round-btn" data-next aria-label="Next">${icon('arrowRight')}</button>
          </div>
        </div>
      </div>
      <div class="carousel-viewport">
        <ul class="carousel-track">${items.map((p, i) => html`<li class="carousel-slide" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${items.length}" style="--i:${i}">${renderItem(p)}</li>`)}</ul>
      </div>
      <div class="carousel-dots" role="group" aria-label="Choose a page"></div>
    </div>`;
}

const INTERVAL = 5500;
function setupCarousel(el) {
  if (el.dataset.ready) return;
  el.dataset.ready = '1';
  const viewport = $('.carousel-viewport', el);
  const track = $('.carousel-track', el);
  const slides = [...track.children];
  const dotsEl = $('.carousel-dots', el);
  if (!slides.length) return;
  el.style.setProperty('--interval', `${INTERVAL}ms`);
  let index = 0;
  let per = 1;
  let timer = 0;
  let hover = false;
  let focus = false;
  let onScreen = false;

  const gap = () => parseFloat(getComputedStyle(track).columnGap) || 0;
  const measure = () => {
    const w = slides[0].getBoundingClientRect().width;
    per = Math.max(1, Math.round((viewport.clientWidth + gap()) / (w + gap())));
  };
  const maxIndex = () => Math.max(0, slides.length - per);
  const pageCount = () => Math.ceil(slides.length / per);
  const currentPage = () => (index >= maxIndex() ? pageCount() - 1 : Math.floor(index / per));

  function paintDots() {
    const n = pageCount();
    if (dotsEl.childElementCount !== n) {
      render(dotsEl, n > 1 ? raw(Array.from({ length: n }, (_, k) => `<button type="button" class="dot" data-page="${k}" aria-label="Page ${k + 1} of ${n}"><span></span></button>`).join('')) : '');
    }
    const cur = currentPage();
    [...dotsEl.children].forEach((d, k) => {
      d.setAttribute('aria-current', String(k === cur));
      d.classList.remove('is-playing');
    });
    if (playing()) { const d = dotsEl.children[cur]; if (d) { void d.offsetWidth; d.classList.add('is-playing'); } }
    el.classList.toggle('is-static', n <= 1);
  }

  function goTo(i, { instant = false } = {}) {
    index = Math.min(Math.max(0, i), maxIndex());
    track.style.transition = instant ? 'none' : '';
    track.style.transform = `translate3d(${-slides[index].offsetLeft}px,0,0)`;
    slides.forEach((s, k) => {
      const visible = k >= index && k < index + per;
      s.inert = !visible;
      s.classList.toggle('is-visible', visible);
    });
    paintDots();
    schedule();
  }
  const next = () => goTo(index >= maxIndex() ? 0 : index + per);
  const prev = () => goTo(index <= 0 ? maxIndex() : index - per);

  const playing = () => !reduceMotion && onScreen && !hover && !focus && !document.hidden && pageCount() > 1;
  function schedule() {
    clearTimeout(timer);
    if (playing()) timer = setTimeout(next, INTERVAL);
  }
  const refresh = () => { paintDots(); schedule(); };

  $('[data-next]', el)?.addEventListener('click', next);
  $('[data-prev]', el)?.addEventListener('click', prev);
  dotsEl.addEventListener('click', (e) => {
    const d = e.target.closest('[data-page]');
    if (d) goTo(Math.min(Number(d.dataset.page) * per, maxIndex()));
  });
  el.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
  });
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hover = true; refresh(); } });
  el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hover = false; refresh(); } });
  el.addEventListener('focusin', () => { focus = true; refresh(); });
  el.addEventListener('focusout', () => { setTimeout(() => { focus = el.contains(document.activeElement); refresh(); }); });
  document.addEventListener('visibilitychange', refresh);
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; refresh(); }, { threshold: 0.35 }).observe(el);

  // Swipe and drag.
  let start = null;
  let moved = 0;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    start = { x: e.clientX, y: e.clientY, base: -slides[index].offsetLeft, dragging: false, id: e.pointerId };
    moved = 0;
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.dragging) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) { if (Math.abs(dy) > 10) start = null; return; }
      start.dragging = true;
      viewport.setPointerCapture(e.pointerId);
      el.classList.add('is-dragging');
      track.style.transition = 'none';
    }
    moved = dx;
    const edge = (index === 0 && dx > 0) || (index === maxIndex() && dx < 0) ? 0.35 : 1;
    track.style.transform = `translate3d(${start.base + dx * edge}px,0,0)`;
  });
  const end = () => {
    if (!start) return;
    const wasDragging = start.dragging;
    start = null;
    el.classList.remove('is-dragging');
    if (!wasDragging) return;
    const slideW = slides[0].getBoundingClientRect().width + gap();
    const steps = Math.max(1, Math.round(Math.abs(moved) / slideW));
    if (moved < -50) goTo(Math.min(index + steps, maxIndex()));
    else if (moved > 50) goTo(Math.max(index - steps, 0));
    else goTo(index);
  };
  viewport.addEventListener('pointerup', end);
  viewport.addEventListener('pointercancel', end);
  viewport.addEventListener('click', (e) => { if (Math.abs(moved) > 8) { e.preventDefault(); e.stopPropagation(); moved = 0; } }, true);

  new ResizeObserver(() => { measure(); goTo(Math.min(index, maxIndex()), { instant: true }); }).observe(viewport);
  measure();
  goTo(0, { instant: true });
}

// ---------- Motion: reveal on scroll, carousels ----------
export const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function initMotion() {
  document.documentElement.classList.add(reduceMotion ? 'no-motion' : 'motion');
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 }) : null;
  const scan = (root) => {
    const found = root.matches?.('[data-reveal]') ? [root] : [];
    found.push(...(root.querySelectorAll?.('[data-reveal]:not(.is-in)') || []));
    for (const el of found) {
      if (el.hasAttribute('data-stagger')) [...el.children].forEach((ch, i) => { if (!ch.style.getPropertyValue('--i')) ch.style.setProperty('--i', i); });
      if (io && !reduceMotion) io.observe(el); else el.classList.add('is-in');
    }
    const cars = root.matches?.('[data-carousel]') ? [root] : [];
    cars.push(...(root.querySelectorAll?.('[data-carousel]') || []));
    for (const c of cars) setupCarousel(c);
  };
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) scan(n);
  }).observe(document.body, { childList: true, subtree: true });
  scan(document.body);
}
if (typeof document !== 'undefined' && document.body) initMotion();

/** Shows field errors from an ApiError next to inputs named in the form. */
export function showFieldErrors(form, err, map = {}) {
  for (const el of $$('[aria-invalid="true"]', form)) el.removeAttribute('aria-invalid');
  for (const el of $$('.err[data-for]', form)) { el.textContent = ''; el.hidden = true; }
  const fields = err?.fields || {};
  let first = null;
  for (const [key, msg] of Object.entries(fields)) {
    const name = map[key] || key;
    const input = form.querySelector(`[name="${name}"]`);
    const slot = form.querySelector(`.err[data-for="${name}"]`);
    if (input) { input.setAttribute('aria-invalid', 'true'); first ||= input; }
    if (slot) { slot.textContent = msg; slot.hidden = false; }
  }
  first?.focus();
  return Object.keys(fields).length > 0;
}

export function formData(form) {
  const out = {};
  for (const [k, v] of new FormData(form)) out[k] = typeof v === 'string' ? v : '';
  for (const cb of $$('input[type="checkbox"][name]', form)) out[cb.name] = cb.checked;
  return out;
}

export function setBusy(btn, busy, label) {
  if (!btn) return;
  if (busy) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Please wait…'; btn.disabled = true; }
  else { btn.textContent = btn.dataset.label || btn.textContent; btn.disabled = false; }
}
