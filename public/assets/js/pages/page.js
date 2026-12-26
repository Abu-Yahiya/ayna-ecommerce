import { initLayout, api, html, render, $, $$, prose, esc, raw, waLink, telLink, icon, pageIcon, dateFmt, reduceMotion } from '../core.js';

const slug = new URLSearchParams(location.search).get('slug') || 'about';
const storeP = initLayout();
const root = $('#page');

// Preferred order in the side menu; any other pages follow.
const ORDER = ['about', 'contact', 'faq', 'delivery', 'returns', 'privacy', 'terms'];
const SHORT = { about: 'About us', contact: 'Contact', faq: 'FAQ', delivery: 'Delivery', returns: 'Returns & refunds', privacy: 'Privacy', terms: 'Terms' };

/** FAQ text ("## Question" followed by the answer) becomes an accordion. */
function faqHtml(body) {
  const blocks = String(body || '').replace(/\r/g, '').split(/\n(?=## )/);
  const intro = [];
  const items = [];
  for (const b of blocks) {
    if (b.startsWith('## ')) {
      const [q, ...rest] = b.split('\n');
      items.push({ q: q.slice(3).trim(), a: rest.join('\n').trim() });
    } else if (b.trim()) intro.push(b);
  }
  return html`
    ${intro.length ? html`<div class="prose" style="margin-bottom:24px">${prose(intro.join('\n\n'))}</div>` : ''}
    <div class="faq">${items.map((it, i) => html`
      <details ${i === 0 ? raw('open') : ''}>
        <summary id="q-${i + 1}">${it.q}<span class="plus" aria-hidden="true"></span></summary>
        <div class="faq-body"><div class="prose">${prose(it.a)}</div></div>
      </details>`)}</div>`;
}

function contactCards(c) {
  const wa = waLink(c.whatsapp, 'Hello!');
  const cards = [];
  if (wa) cards.push(html`<a class="contact-card is-wa" href="${wa}" target="_blank" rel="noopener"><span class="ci">${icon('whatsapp')}</span><small>WhatsApp</small><strong>Chat with us</strong></a>`);
  if (c.phone) cards.push(html`<a class="contact-card" href="${telLink(c.phone)}"><span class="ci">${icon('phone')}</span><small>Phone</small><strong>${c.phone}</strong></a>`);
  if (c.email) cards.push(html`<a class="contact-card" href="mailto:${c.email}"><span class="ci">${icon('mail')}</span><small>Email</small><strong>${c.email}</strong></a>`);
  if (c.hours) cards.push(html`<div class="contact-card"><span class="ci">${icon('clock')}</span><small>Opening hours</small><strong>${c.hours}</strong></div>`);
  if (c.address) cards.push(html`<div class="contact-card"><span class="ci">${icon('pin')}</span><small>Address</small><strong>${c.address}</strong></div>`);
  return cards.length ? html`<div class="contact-cards" data-stagger data-reveal>${cards}</div>` : '';
}

try {
  const [page, pages, store] = await Promise.all([
    api(`/api/pages/${encodeURIComponent(slug)}`),
    api('/api/pages').catch(() => []),
    storeP,
  ]);
  document.title = `${page.title} | ${store?.name || ''}`;
  const c = store?.contact || {};
  const wa = waLink(c.whatsapp, 'Hello!');
  const sorted = [...pages].sort((a, b) => (ORDER.indexOf(a.slug) + 1 || 99) - (ORDER.indexOf(b.slug) + 1 || 99));
  const words = String(page.body || '').split(/\s+/).length;
  const minutes = Math.max(1, Math.round(words / 200));
  const isFaq = slug === 'faq';

  render(root, html`
    <div class="read-progress" aria-hidden="true"></div>
    <header class="info-hero">
      <div class="info-hero-media" aria-hidden="true"></div>
      <div class="wrap">
        <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/">Home</a></li><li aria-current="page">${page.title}</li></ol></nav>
        <div class="info-hero-row">
          <span class="info-icon" aria-hidden="true">${icon(pageIcon(slug))}</span>
          <div>
            <h1>${page.title}</h1>
            <p class="info-meta">
              ${page.updated_at ? html`<span>${icon('clock')}Updated ${dateFmt(page.updated_at)}</span>` : ''}
              ${!isFaq && slug !== 'contact' ? html`<span>${icon('doc')}${minutes} min read</span>` : ''}
              ${isFaq ? html`<span>${icon('question')}Tap a question to see the answer</span>` : ''}
            </p>
          </div>
        </div>
      </div>
    </header>

    <div class="wrap">
      <div class="info-layout">
        <aside class="info-aside">
          ${sorted.length ? html`<nav class="side-card" aria-label="Information pages">
            <h2>Information</h2>
            <div class="side-nav">${sorted.map((p) => html`<a href="/page?slug=${p.slug}" ${p.slug === slug ? raw('aria-current="page"') : ''}><span class="si">${icon(pageIcon(p.slug))}</span>${SHORT[p.slug] || p.title}</a>`)}</div>
          </nav>` : ''}
          <nav class="side-card toc-card" aria-label="On this page" hidden>
            <h2>On this page</h2>
            <div class="toc"></div>
          </nav>
        </aside>

        <article class="info-article" data-reveal>
          ${slug === 'contact' ? contactCards(c) : ''}
          ${isFaq ? faqHtml(page.body) : html`<div class="prose">${prose(page.body)}</div>`}
          <div class="info-help">
            <div><h2>${slug === 'contact' ? 'Already ordered?' : 'Still need help?'}</h2><p>${slug === 'contact' ? 'Check the status of your order any time.' : 'Our team answers questions about orders, delivery and products.'}</p></div>
            <div class="actions">
              ${wa ? html`<a class="btn btn-wa" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')}WhatsApp us</a>` : ''}
              <a class="btn btn-light" href="${slug === 'contact' ? '/track' : '/page?slug=contact'}">${slug === 'contact' ? 'Track an order' : 'Contact us'}${icon('arrowRight')}</a>
            </div>
          </div>
        </article>
      </div>
    </div>`);

  // Headings get anchors; the table of contents follows the reader.
  const heads = isFaq ? $$('.faq summary', root) : $$('.info-article .prose h2', root);
  heads.forEach((h, i) => { if (!h.id) h.id = `s-${i + 1}-${esc(h.textContent).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`; });
  if (heads.length >= 2) {
    const tocCard = $('.toc-card', root);
    tocCard.hidden = false;
    render($('.toc', root), html`${heads.map((h) => html`<a href="#${h.id}">${h.childNodes[0]?.textContent || h.textContent}</a>`)}`);
    const links = $$('.toc a', root);
    const spy = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        links.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === `#${e.target.id}`));
      }
    }, { rootMargin: '-20% 0px -70% 0px' });
    heads.forEach((h) => spy.observe(h));
    $('.toc', root).addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      const target = document.getElementById(a.getAttribute('href').slice(1));
      if (target?.tagName === 'SUMMARY' && !target.parentElement.open) target.click();
    });
  }

  // FAQ: animate opening and closing.
  for (const d of $$('.faq details', root)) {
    const summary = $('summary', d);
    const body = $('.faq-body', d);
    summary.addEventListener('click', (e) => {
      if (reduceMotion || !body.animate) return;
      e.preventDefault();
      if (d.open) {
        const h = body.offsetHeight;
        body.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' })
          .finished.then(() => { d.open = false; });
      } else {
        d.open = true;
        const h = body.offsetHeight;
        body.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
      }
    });
  }

  // Reading progress bar.
  const bar = $('.read-progress', root);
  const article = $('.info-article', root);
  const onScroll = () => {
    const r = article.getBoundingClientRect();
    const total = r.height - innerHeight * 0.6;
    const p = Math.min(1, Math.max(0, (innerHeight * 0.4 - r.top) / Math.max(1, total)));
    bar.style.setProperty('--p', p.toFixed(3));
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
} catch {
  render(root, html`<div class="wrap"><div class="empty" style="margin-top:40px"><h1 style="font-size:1.5rem">Page not found</h1><p class="muted">The page may have moved.</p><a class="btn" href="/">Go to the home page</a></div></div>`);
}
