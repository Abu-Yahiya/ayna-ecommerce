import { initLayout, api, html, render, $, $$, money, priceHtml, bindQuickAdd, cart, toast, waLink, icon, prose, dateFmt, carouselSection, flyToCart, reduceMotion } from '../core.js';
import { openLightbox } from '../lightbox.js';

const slug = new URLSearchParams(location.search).get('slug');
const storeP = initLayout({ title: 'Product' });
bindQuickAdd();
const main = $('#main');

let product;
try {
  if (!slug) throw new Error('Product not found');
  [product] = await Promise.all([api(`/api/products/${encodeURIComponent(slug)}`), storeP]);
} catch (err) {
  render(main, html`<div class="wrap section"><div class="empty"><h1 style="font-size:1.6rem">This product is not available</h1><p class="muted">It may have been removed or the link is wrong.</p><a class="btn" href="/shop">Browse the shop</a></div></div>`);
  throw err;
}
const store = await storeP;
document.title = `${product.name} | ${store?.name || ''}`;
const meta = document.querySelector('meta[name="description"]');
if (meta) meta.content = product.short_description || product.name;

const maxPerItem = store?.max_qty_per_item || 10;
let variant = product.variants.find((v) => v.in_stock) || product.variants[0];
let qty = 1;
let lastVariantId = null;

function stockLine(v) {
  if (!v.in_stock) return html`<p class="stock-line out">Out of stock</p>`;
  if (v.stock <= 5) return html`<p class="stock-line low">Only ${v.stock} left in stock</p>`;
  return html`<p class="stock-line ok">In stock</p>`;
}

// Short facts become tiles; long text (for example fragrance notes) sits beside the description.
const shortFacts = product.details.filter((x) => !x.long && String(x.value).length <= 40);
const longFacts = product.details.filter((x) => x.long || String(x.value).length > 40);

const d = store?.delivery || {};
const c = store?.contact || {};
// Photos: the product's own images, then any variant photos that are not already in the list.
const gallery = product.images.map((i) => ({ path: i.path, alt: i.alt || product.name }));
for (const v of product.variants) {
  if (v.image && !gallery.some((g) => g.path === v.image)) gallery.push({ path: v.image, alt: `${product.name} ${v.label}`.trim(), variant: v.id });
}
if (!gallery.length) gallery.push({ path: '', alt: product.name });
const indexFor = (v) => (v?.image ? gallery.findIndex((g) => g.path === v.image) : -1);
let imageIndex = Math.max(0, indexFor(variant));
const multi = product.variants.length > 1 || (product.variants[0]?.label && product.variants.length === 1);

render(main, html`
  <div class="wrap">
    <nav aria-label="Breadcrumb" style="padding-top:20px"><ol class="crumbs">
      <li><a href="/">Home</a></li>
      ${product.category ? html`<li><a href="/shop?category=${product.category.slug}">${product.category.name}</a></li>` : html`<li><a href="/shop">Shop</a></li>`}
      <li aria-current="page">${product.name}</li>
    </ol></nav>
    <div class="product">
      <div class="gallery">
        <button type="button" class="gallery-main" id="gallery-main" ${gallery[0].path ? '' : html`disabled`} aria-label="Open photo to zoom">
          <img id="main-img" src="${gallery[imageIndex].path}" alt="${gallery[imageIndex].alt}" width="900" height="900">
          <span class="card-flags" id="flag-slot"></span>
          ${gallery[0].path ? html`<span class="zoom-hint">${icon('zoomIn')}Click to zoom</span>` : ''}
        </button>
        ${gallery.length > 1 ? html`<ul class="thumbs" aria-label="Product images">${gallery.map((im, i) => html`
          <li><button type="button" data-img="${i}" aria-current="${i === imageIndex}" aria-label="Show image ${i + 1} of ${gallery.length}"><img src="${im.path}" alt="" loading="lazy" width="150" height="150"></button></li>`)}</ul>` : ''}
      </div>
      <div class="buy">
        <div style="display:grid;gap:8px">
          ${product.brand ? html`<p class="brand-line"><a href="/shop?brand=${product.brand.slug}">${product.brand.name}</a></p>` : ''}
          <h1>${product.name}</h1>
          ${product.short_description ? html`<p class="lead">${product.short_description}</p>` : ''}
        </div>
        <div id="price-slot"></div>
        ${multi ? html`
          <div style="display:grid;gap:10px">
            <p class="label" id="opt-label">${product.variant_name}: <span id="opt-name" style="font-weight:500"></span></p>
            <div class="options" role="group" aria-labelledby="opt-label">
              ${product.variants.map((v) => html`<button type="button" class="option ${v.in_stock ? '' : 'is-out'}" data-variant="${v.id}" aria-pressed="false">
                <span>${v.label || 'Standard'}</span>${product.price_varies ? html`<small>${money(v.price)}</small>` : ''}</button>`)}
            </div>
          </div>` : ''}
        <div id="stock-slot"></div>
        <div class="sticky-buy">
          <div class="buy-row">
            <div class="qty" role="group" aria-label="Quantity">
              <button type="button" data-qty="-1" aria-label="Decrease quantity">−</button>
              <input id="qty" type="number" inputmode="numeric" min="1" value="1" aria-label="Quantity">
              <button type="button" data-qty="1" aria-label="Increase quantity">+</button>
            </div>
            <button class="btn" type="button" id="add">Add to cart</button>
            <button class="btn btn-accent" type="button" id="buy">Buy now</button>
          </div>
        </div>
        ${c.whatsapp ? html`<p><a href="${waLink(c.whatsapp, `Hello, I want to ask about ${product.name}: ${location.href}`)}" target="_blank" rel="noopener" style="display:inline-flex;gap:8px;align-items:center;font-weight:560"><span style="width:20px;color:#1f7a4d">${icon('whatsapp')}</span>Ask about this product on WhatsApp</a></p>` : ''}
        <div class="delivery-lines" aria-label="Delivery">
          <div><span class="dl-label">${icon('truck')}<span>Inside Dhaka${d.dhaka_days ? html` <span class="muted">· ${d.dhaka_days}</span>` : ''}</span></span><strong>${money(d.dhaka)}</strong></div>
          <div><span class="dl-label">${icon('pin')}<span>Outside Dhaka${d.outside_days ? html` <span class="muted">· ${d.outside_days}</span>` : ''}</span></span><strong>${money(d.outside)}</strong></div>
          ${(store?.payment_methods || []).length ? html`<div><span class="dl-label">${icon('shield')}<span>Payment</span></span><span>${store.payment_methods.map((m) => m.label).join(' · ')}</span></div>` : ''}
        </div>
        <div id="batch-slot"></div>
      </div>
    </div>

    ${product.description || product.details.length ? html`
    <section class="about" data-reveal aria-labelledby="about-h">
      <div class="about-head">
        <p class="about-kicker">${icon('sparkle')}About this product</p>
        <h2 id="about-h">${product.name}</h2>
      </div>
      ${shortFacts.length ? html`<dl class="facts-row" data-stagger data-reveal>${shortFacts.map((x) => html`<div><dt>${x.label}</dt><dd>${x.value}</dd></div>`)}</dl>` : ''}
      <div class="about-body ${longFacts.length && product.description ? 'has-both' : ''}">
        ${product.description ? html`<div class="about-text prose">${prose(product.description)}</div>` : ''}
        ${longFacts.length ? html`<div class="about-more">${longFacts.map((x) => html`<div><h3>${x.label}</h3><p>${x.value}</p></div>`)}</div>` : ''}
      </div>
    </section>` : ''}

    ${product.related.length ? html`<section class="section">${carouselSection({
      title: 'You may also like', items: product.related,
      link: product.category ? `/shop?category=${product.category.slug}` : '/shop',
      linkText: product.category ? `More ${product.category.name.toLowerCase()}` : 'See all',
    })}</section>` : ''}
  </div>`);

const qtyInput = $('#qty');
function maxQty() { return Math.max(1, Math.min(variant.stock, maxPerItem)); }

const mainImg = $('#main-img');
function showImage(i) {
  if (i === imageIndex || !gallery[i]) return;
  imageIndex = i;
  const im = gallery[i];
  const swap = () => { mainImg.src = im.path; mainImg.alt = im.alt; mainImg.classList.remove('is-swapping'); };
  if (reduceMotion) swap(); else { mainImg.classList.add('is-swapping'); setTimeout(swap, 160); }
  for (const b of $$('[data-img]')) b.setAttribute('aria-current', String(Number(b.dataset.img) === i));
}

function update() {
  if (lastVariantId !== variant.id) {
    // Picking an option shows that option's own photo.
    const vi = indexFor(variant);
    if (vi >= 0) showImage(vi);
    else if (gallery[imageIndex]?.variant) showImage(0);
    lastVariantId = variant.id;
  }
  render($('#price-slot'), priceHtml({ ...variant, price_varies: false }));
  render($('#stock-slot'), stockLine(variant));
  const pct = variant.price < variant.regular_price ? Math.round((1 - variant.price / variant.regular_price) * 100) : 0;
  render($('#flag-slot'), pct >= 5 ? html`<span class="flag flag-sale">−${pct}%</span>` : '');
  const name = $('#opt-name');
  if (name) name.textContent = variant.label;
  for (const b of $$('[data-variant]')) b.setAttribute('aria-pressed', String(Number(b.dataset.variant) === variant.id));
  qty = Math.min(Math.max(1, qty), maxQty());
  qtyInput.value = qty;
  qtyInput.max = maxQty();
  const out = !variant.in_stock;
  $('#add').disabled = out;
  $('#buy').disabled = out;
  $('#add').textContent = out ? 'Out of stock' : 'Add to cart';
  const facts = [];
  if (variant.batch_no) facts.push(['Batch', variant.batch_no]);
  if (variant.expiry_date) facts.push(['Best before', dateFmt(variant.expiry_date + 'T00:00:00Z', { month: 'long', year: 'numeric' })]);
  if (variant.sku) facts.push(['SKU', variant.sku]);
  render($('#batch-slot'), facts.length ? html`<p class="muted" style="font-size:.92rem">${facts.map(([k, v], i) => html`${i ? ' · ' : ''}${k}: ${v}`)}</p>` : '');
}

main.addEventListener('click', (e) => {
  const vb = e.target.closest('[data-variant]');
  if (vb) { variant = product.variants.find((v) => v.id === Number(vb.dataset.variant)); update(); }
  const qb = e.target.closest('[data-qty]');
  if (qb) { qty = Math.min(Math.max(1, qty + Number(qb.dataset.qty)), maxQty()); update(); }
  const tb = e.target.closest('[data-img]');
  if (tb) showImage(Number(tb.dataset.img));
  if (e.target.closest('#gallery-main') && gallery[0].path) {
    openLightbox(gallery, imageIndex, (i) => {
      showImage(i);
      // Landing on a variant's photo also selects that variant.
      const g = gallery[i];
      const v = product.variants.find((x) => x.id === g.variant) || product.variants.find((x) => x.image && x.image === g.path);
      if (v && v.id !== variant.id) { variant = v; update(); }
    });
  }
});
qtyInput.addEventListener('change', () => { qty = Math.floor(Number(qtyInput.value)) || 1; update(); });

function addToCart() {
  const already = cart.items().find((i) => i.variant_id === variant.id)?.qty || 0;
  if (already + qty > maxQty()) {
    const room = Math.max(0, maxQty() - already);
    if (!room) { toast(`You already have the maximum of ${maxQty()} in your cart`, { link: '/cart', linkText: 'View cart', error: true }); return false; }
    cart.add(variant.id, room, maxQty());
    toast(`Added ${room}. That is the most you can order of this item.`, { link: '/cart', linkText: 'View cart' });
    return 'partial';
  }
  cart.add(variant.id, qty, maxQty());
  return 'full';
}
$('#add').addEventListener('click', () => {
  const r = addToCart();
  if (r) flyToCart($('#main-img'));
  if (r === 'full') toast(`${product.name}${variant.label ? ` (${variant.label})` : ''} added to your cart`, { link: '/cart', linkText: 'View cart' });
});
$('#buy').addEventListener('click', () => { if (addToCart()) location.href = '/checkout'; });

update();
