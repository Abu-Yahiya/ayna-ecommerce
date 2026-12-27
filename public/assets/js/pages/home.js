import { initLayout, api, html, raw, render, $, bindQuickAdd, priceHtml, icon, carouselSection, reduceMotion } from '../core.js';

const store = await initLayout();
bindQuickAdd();

let data;
try {
  data = await api('/api/home');
} catch (err) {
  render($('#main'), html`<div class="wrap section"><div class="alert alert-error">${err.message}</div></div>`);
  throw err;
}

// ---------- Hero: background image, headline, and featured products standing on one baseline ----------
const hero = $('#hero');
if (store?.hero_image) hero.style.setProperty('--hero-img', `url("${store.hero_image.replace(/["\\()]/g, '')}")`);
const lineup = (data.featured.length >= 3 ? data.featured : data.new_arrivals).slice(0, 3);
const lead = 0;
const ordered = lineup.length ? [lineup[lead], ...lineup.filter((_, i) => i !== lead)] : [];
const visual = ordered.length >= 3 ? [ordered[1], ordered[0], ...ordered.slice(2)] : ordered;
const words = (store?.hero_title || '').split(/\s+/).filter(Boolean);
render(hero, html`
  <div class="hero-media" aria-hidden="true"></div>
  <div class="wrap hero-grid">
    <div class="hero-copy">
      <h1 aria-label="${store?.hero_title || ''}">${raw(words.map((w, i) => `<span class="w" aria-hidden="true"><span style="--i:${i}">${w.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</span></span>`).join(' '))}</h1>
      ${store?.hero_text ? html`<p class="hero-text">${store.hero_text}</p>` : ''}
      <div class="hero-actions">
        <a class="btn btn-light" href="/shop">Shop all products${icon('arrowRight')}</a>
        ${data.offers.length ? html`<a class="btn btn-glass" href="/shop?sale=1">${icon('sparkle')}See offers</a>` : ''}
      </div>
    </div>
    <ul class="lineup" aria-label="Featured products">
      ${visual.map((p, i) => html`
        <li style="--i:${i}" ${p === ordered[0] ? html`aria-current="true"` : ''}>
          <a href="/product?slug=${p.slug}">
            <span class="lineup-img"><img src="${p.image || ''}" alt="${p.name}" width="600" height="600" ${p === ordered[0] ? '' : html`loading="lazy"`}></span>
            <span class="cap"><span>${p.name}</span>${priceHtml(p, { showOff: false })}</span>
          </a>
        </li>`)}
    </ul>
  </div>`);

// Colour the top notice strip like the top of the hero photo, so the two read as one surface.
(function matchTopColour() {
  const src = store?.hero_image;
  if (!src) return;
  const im = new Image();
  im.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = 48; c.height = 6;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      // Average the top strip of the photo (as the hero crops it: centred, covering the width).
      const ratio = Math.max(hero.clientWidth / im.naturalWidth, hero.clientHeight / im.naturalHeight);
      const visibleH = hero.clientHeight / ratio;
      const sy = Math.max(0, (im.naturalHeight - visibleH) / 2);
      ctx.drawImage(im, 0, sy, im.naturalWidth, Math.max(1, visibleH * 0.06), 0, 0, 48, 6);
      const d = ctx.getImageData(0, 0, 48, 6).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4;
      // The hero darkens its top edge with a 55% overlay of #0f0a08; do the same so the colours meet.
      const mix = (v, o) => Math.round((v / n) * 0.45 + o * 0.55);
      const col = `rgb(${mix(r, 15)}, ${mix(g, 10)}, ${mix(b, 8)})`;
      document.documentElement.style.setProperty('--hero-top', col);
      try { localStorage.setItem('hero-top', col); } catch { /* storage blocked */ }
    } catch { /* image not readable: keep the default colour */ }
  };
  im.src = src;
})();

// Parallax: the background drifts with scroll, the products follow the pointer.
if (!reduceMotion) {
  let raf = 0;
  addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const y = Math.min(scrollY, hero.offsetHeight);
      hero.style.setProperty('--py', `${y * 0.28}px`);
    });
  }, { passive: true });
  if (matchMedia('(hover: hover)').matches) {
    hero.addEventListener('pointermove', (e) => {
      const r = hero.getBoundingClientRect();
      hero.style.setProperty('--mx', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
      hero.style.setProperty('--my', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
    });
    hero.addEventListener('pointerleave', () => { hero.style.setProperty('--mx', 0); hero.style.setProperty('--my', 0); });
  }
}

// Category names running under the hero (decorative; the categories section below has the links).
const catNames = (store?.categories || []).map((c) => c.name);
if (catNames.length) {
  const run = [...catNames, ...catNames, ...catNames];
  render($('#ticker'), html`<div class="ticker-track">${[0, 1].map(() => html`<span>${run.map((n) => html`${n}${icon('sparkle')}`)}</span>`)}</div>`);
} else $('#ticker').remove();

// ---------- Categories ----------
render($('#categories'), data.categories.length ? html`
  <div class="wrap">
    <div class="section-head" data-reveal><h2>Shop by category</h2><a class="see-all" href="/shop">All products${icon('arrowRight')}</a></div>
    <div class="categories" data-stagger data-reveal>
      ${data.categories.map((c, i) => html`
        <a class="cat-tile" href="/shop?category=${c.slug}" style="--i:${i}">
          ${c.image ? html`<img src="${c.image}" alt="" loading="lazy" width="800" height="800">` : ''}
          <span class="cat-label"><span><strong>${c.name}</strong><span class="cat-sub">${c.description || `${c.product_count} products`}</span></span><span class="cat-go">${icon('arrowRight')}</span></span>
        </a>`)}
    </div>
  </div>` : '');

render($('#banners'), data.banners.length ? html`
  <div class="wrap">
    <h2 class="sr-only">Promotions</h2>
    <div class="banners" data-stagger data-reveal>
      ${data.banners.map((b, i) => html`
        <a class="banner" href="${b.link_url || '/shop'}" style="--i:${i}">
          ${b.image ? html`<img src="${b.image}" alt="" loading="lazy">` : ''}
          <div><h3>${b.title}</h3>${b.subtitle ? html`<p>${b.subtitle}</p>` : ''}</div>
          <span class="btn btn-sm">${b.link_label || 'Shop now'}${icon('arrowRight')}</span>
        </a>`)}
    </div>
  </div>` : '');

// ---------- Product carousels ----------
function section(id, opts) {
  render($(id), opts.items.length ? html`<div class="wrap">${carouselSection(opts)}</div>` : '');
}
section('#featured', { title: 'Featured', items: data.featured, link: '/shop?featured=1' });
section('#offers', { title: 'Special offers', items: data.offers, link: '/shop?sale=1' });
section('#new', { title: 'New arrivals', items: data.new_arrivals, link: '/shop?sort=newest' });
section('#best', { title: 'Best sellers', items: data.best_sellers, link: '/shop?sort=popular', note: 'What other customers are ordering most.' });

// ---------- Special offer banner ----------
const promo = store?.promo;
const offers = data.offers;
const maxOff = Math.max(0, ...offers.map((p) => (p.regular_price > p.price ? Math.round((1 - p.price / p.regular_price) * 100) : 0)));
if (promo) {
  render($('#promo'), html`
    <div class="wrap">
      <div class="promo" data-reveal>
        <div class="promo-bg" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="promo-copy">
          ${promo.label ? html`<span class="promo-label">${icon('sparkle')}${promo.label}</span>` : ''}
          <h2>${promo.title}</h2>
          ${promo.text ? html`<p>${promo.text}</p>` : ''}
          ${maxOff >= 5 ? html`<p class="promo-save">Save up to <strong>${maxOff}%</strong></p>` : ''}
          ${promo.ends_at ? html`<div class="countdown" data-ends="${promo.ends_at}" role="timer" aria-label="Offer ends ${new Date(promo.ends_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' })}">
            ${[['d', 'days'], ['h', 'hours'], ['m', 'min'], ['s', 'sec']].map(([k, l]) => html`<div><b data-cd="${k}">00</b><small>${l}</small></div>`)}
          </div>` : ''}
          <a class="btn btn-light" href="${promo.link}">${promo.button}${icon('arrowRight')}</a>
        </div>
        <div class="promo-art">
          ${promo.image ? html`<img class="promo-img" src="${promo.image}" alt="" loading="lazy">` : offers.length ? html`
            <div class="promo-stack">
              ${offers.slice(0, 3).map((p) => html`<a href="/product?slug=${p.slug}" aria-label="${p.name}">
                ${p.image ? html`<img src="${p.image}" alt="" loading="lazy" width="600" height="600">` : ''}
                ${p.regular_price > p.price ? html`<span class="tag">−${Math.round((1 - p.price / p.regular_price) * 100)}%</span>` : ''}
              </a>`)}
            </div>` : ''}
        </div>
      </div>
    </div>`);
  const cd = $('.countdown');
  if (cd) {
    const ends = new Date(cd.dataset.ends).getTime();
    const tick = () => {
      let left = Math.max(0, Math.floor((ends - Date.now()) / 1000));
      if (!left) { render($('#promo'), ''); return; }
      const parts = { d: Math.floor(left / 86400), h: Math.floor(left / 3600) % 24, m: Math.floor(left / 60) % 60, s: left % 60 };
      for (const [k, v] of Object.entries(parts)) {
        const el = cd.querySelector(`[data-cd="${k}"]`);
        const txt = String(v).padStart(2, '0');
        if (el.textContent !== txt) {
          el.textContent = txt;
          if (!reduceMotion) { el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); }
        }
      }
      setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    tick();
  }
}
