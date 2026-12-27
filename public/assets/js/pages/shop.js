import { initLayout, api, html, render, raw, $, $$, productCard, bindQuickAdd, money } from '../core.js';

const store = await initLayout({ title: 'Shop' });
bindQuickAdd();

const SORTS = [['relevance', 'Recommended'], ['newest', 'Newest'], ['popular', 'Most popular'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']];
const params = () => new URLSearchParams(location.search);

function setParams(patch, { resetPage = true } = {}) {
  const p = params();
  for (const [k, v] of Object.entries(patch)) {
    if (v === '' || v === null || v === undefined || v === false) p.delete(k); else p.set(k, v);
  }
  if (resetPage) p.delete('page');
  history.pushState(null, '', `/shop${p.toString() ? `?${p}` : ''}`);
  load();
}

const filtersEl = $('#filters');
const resultsEl = $('#results');

function renderFilters(facets) {
  const p = params();
  const cat = p.get('category') || '';
  const brands = new Set((p.get('brand') || '').split(',').filter(Boolean));
  render(filtersEl, html`
    <div class="filters-close"><h2 style="font-size:1.3rem">Filters</h2><button class="btn btn-ghost btn-sm" type="button" data-close-filters>Close</button></div>
    <fieldset>
      <legend>Category</legend>
      <ul class="cat-links opt-list ${(store?.categories || []).length + 1 > 5 ? 'is-scroll' : ''}" data-scroll-list>
        <li><a href="/shop" data-cat="" ${!cat ? html`aria-current="true"` : ''}><span>All products</span></a></li>
        ${(store?.categories || []).map((c) => html`<li><a href="/shop?category=${c.slug}" data-cat="${c.slug}" ${cat === c.slug ? html`aria-current="true"` : ''}><span>${c.name}</span><span class="muted">${c.product_count}</span></a></li>`)}
      </ul>
    </fieldset>
    ${facets.brands.length ? html`
      <fieldset>
        <legend>Brand</legend>
        <div class="opt-list ${facets.brands.length > 5 ? 'is-scroll' : ''}" data-scroll-list>
          ${facets.brands.map((b) => html`<label class="check"><input type="checkbox" value="${b.slug}" data-brand ${brands.has(b.slug) ? html`checked` : ''}> <span>${b.name} <span class="muted">(${b.count})</span></span></label>`)}
        </div>
      </fieldset>` : ''}
    <fieldset>
      <legend>Price (৳)</legend>
      <form class="price-range" data-price>
        <label class="sr-only" for="pmin">Minimum price</label>
        <input class="input" id="pmin" name="min" type="number" inputmode="numeric" min="0" placeholder="${facets.price.min || 0}" value="${p.get('min') || ''}">
        <span class="muted">to</span>
        <label class="sr-only" for="pmax">Maximum price</label>
        <input class="input" id="pmax" name="max" type="number" inputmode="numeric" min="0" placeholder="${facets.price.max || ''}" value="${p.get('max') || ''}">
        <button class="btn btn-ghost btn-sm" type="submit" style="grid-column:1/-1">Apply price</button>
      </form>
    </fieldset>
    <fieldset>
      <legend>Show</legend>
      <label class="check"><input type="checkbox" data-flag="in_stock" ${p.get('in_stock') === '1' ? html`checked` : ''}> In stock only</label>
      <label class="check"><input type="checkbox" data-flag="sale" ${p.get('sale') === '1' ? html`checked` : ''}> On offer</label>
    </fieldset>
    <div class="filters-apply"><button class="btn btn-block" type="button" data-close-filters>Show results</button></div>`);
}

filtersEl.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-cat]');
  if (a) { e.preventDefault(); setParams({ category: a.dataset.cat, brand: '' }); }
  if (e.target.closest('[data-close-filters]')) closeFilters();
});
filtersEl.addEventListener('change', (e) => {
  if (e.target.matches('[data-brand]')) {
    const picked = $$('[data-brand]:checked', filtersEl).map((i) => i.value);
    setParams({ brand: picked.join(',') });
  }
  if (e.target.matches('[data-flag]')) setParams({ [e.target.dataset.flag]: e.target.checked ? '1' : '' });
});
filtersEl.addEventListener('submit', (e) => {
  if (!e.target.matches('[data-price]')) return;
  e.preventDefault();
  const f = new FormData(e.target);
  setParams({ min: f.get('min'), max: f.get('max') });
});

function syncFade(list) {
  list.classList.toggle('at-end', list.scrollTop + list.clientHeight >= list.scrollHeight - 4);
}
filtersEl.addEventListener('scroll', (e) => { if (e.target.matches?.('[data-scroll-list]')) syncFade(e.target); }, true);

function openFilters() { filtersEl.dataset.open = 'true'; document.body.style.overflow = 'hidden'; $('[data-close-filters]', filtersEl)?.focus(); }
function closeFilters() {
  if (filtersEl.dataset.open !== 'true') return;
  filtersEl.dataset.open = 'false'; document.body.style.overflow = '';
  $('[data-open-filters]')?.focus();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFilters(); });

function activeChips(facets) {
  const p = params();
  const chips = [];
  if (p.get('q')) chips.push(['q', `“${p.get('q')}”`]);
  for (const b of (p.get('brand') || '').split(',').filter(Boolean)) chips.push([`brand:${b}`, facets.brands.find((x) => x.slug === b)?.name || b]);
  if (p.get('min') || p.get('max')) chips.push(['price', `${p.get('min') ? money(p.get('min')) : money(0)} – ${p.get('max') ? money(p.get('max')) : 'any'}`]);
  if (p.get('in_stock') === '1') chips.push(['in_stock', 'In stock']);
  if (p.get('sale') === '1') chips.push(['sale', 'On offer']);
  if (p.get('featured') === '1') chips.push(['featured', 'Featured']);
  return chips;
}

function removeChip(key) {
  if (key.startsWith('brand:')) {
    const b = key.slice(6);
    setParams({ brand: (params().get('brand') || '').split(',').filter((x) => x && x !== b).join(',') });
  } else if (key === 'price') setParams({ min: '', max: '' });
  else setParams({ [key]: '' });
}

let seq = 0;
const PAGE_SIZE = Math.min(60, Math.max(4, Number(new URLSearchParams(location.search).get('per')) || 24));
let state = { page: 1, pages: 1, total: 0, shown: 0 };

function loadMoreHtml() {
  const done = state.page >= state.pages;
  if (state.total <= PAGE_SIZE && done) return '';
  const pct = Math.min(100, Math.round((state.shown / Math.max(1, state.total)) * 100));
  return html`
    <p class="count" aria-live="polite">Showing ${state.shown} of ${state.total} products</p>
    <div class="progress" aria-hidden="true"><i style="--pct:${pct}%"></i></div>
    ${done ? '' : html`<button class="btn btn-ghost" type="button" data-load-more>Load more products</button>`}`;
}

async function loadMore(btn) {
  if (state.page >= state.pages || btn.classList.contains('is-loading')) return;
  const my = seq;
  btn.classList.add('is-loading');
  btn.disabled = true;
  btn.textContent = 'Loading…';
  const p = params();
  p.delete('page');
  try {
    const data = await api(`/api/products?${p}&limit=${PAGE_SIZE}&page=${state.page + 1}`);
    if (my !== seq) return;
    const grid = $('.grid-products', resultsEl);
    const first = grid.children.length;
    const frag = document.createElement('div');
    render(frag, html`${data.items.map((x, i) => productCard(x, { lazy: true }))}`);
    [...frag.children].forEach((card, i) => { card.classList.add('is-new'); card.style.setProperty('--n', i % 8); });
    grid.append(...frag.children);
    state = { ...state, page: data.page, pages: data.pages, total: data.total, shown: state.shown + data.items.length };
    render($('.load-more', resultsEl), loadMoreHtml());
    // Move keyboard focus to the first new product so screen reader and keyboard users continue from there.
    grid.children[first]?.querySelector('h3 a')?.focus({ preventScroll: true });
  } catch (err) {
    btn.classList.remove('is-loading');
    btn.disabled = false;
    btn.textContent = 'Could not load. Try again';
  }
}

async function load() {
  const my = ++seq;
  const p = params();
  p.delete('page'); // older links used pages; the shop now loads more on demand
  const cat = (store?.categories || []).find((c) => c.slug === p.get('category'));
  const heading = p.get('q') ? `Results for “${p.get('q')}”` : cat ? cat.name : p.get('sale') === '1' ? 'Special offers' : 'All products';
  render($('#shop-title'), heading);
  render($('#shop-sub'), cat?.description || '');
  document.title = `${heading} | ${store?.name || ''}`;
  for (const i of $$('input[name="q"]')) if (document.activeElement !== i) i.value = p.get('q') || '';
  resultsEl.setAttribute('aria-busy', 'true');

  let data;
  try {
    data = await api(`/api/products?${p}&limit=${PAGE_SIZE}`);
  } catch (err) {
    render(resultsEl, html`<div class="alert alert-error">${err.message}</div>`);
    return;
  }
  if (my !== seq) return;
  resultsEl.removeAttribute('aria-busy');
  state = { page: data.page, pages: data.pages, total: data.total, shown: data.items.length };
  // Re-render filters but keep keyboard focus on the control the shopper just used.
  const active = document.activeElement;
  const focusKey = active && filtersEl.contains(active) ? (active.dataset.brand !== undefined ? `[data-brand][value="${active.value}"]` : active.dataset.flag ? `[data-flag="${active.dataset.flag}"]` : null) : null;
  const scrolled = $$('[data-scroll-list]', filtersEl).map((l) => l.scrollTop);
  renderFilters(data.facets);
  $$('[data-scroll-list]', filtersEl).forEach((l, i) => { l.scrollTop = scrolled[i] || 0; syncFade(l); });
  if (focusKey) $(focusKey, filtersEl)?.focus({ preventScroll: true });

  const chips = activeChips(data.facets);
  const sort = p.get('sort') || 'relevance';
  render(resultsEl, html`
    <div class="shop-toolbar">
      <p aria-live="polite"><strong>${data.total}</strong> product${data.total === 1 ? '' : 's'}</p>
      <div style="display:flex;gap:10px;align-items:center">
        <button class="btn btn-ghost btn-sm filter-toggle" type="button" data-open-filters>Filters${chips.length ? ` (${chips.length})` : ''}</button>
        <label class="sr-only" for="sort">Sort by</label>
        <select class="select" id="sort" data-sort>${SORTS.map(([v, l]) => html`<option value="${v}" ${v === sort ? html`selected` : ''}>${l}</option>`)}</select>
      </div>
    </div>
    ${chips.length ? html`<div class="active-filters">${chips.map(([k, l]) => html`<button class="chip" type="button" data-chip="${k}" aria-label="Remove filter ${l}">${l} <span aria-hidden="true">×</span></button>`)}<button class="link-btn" type="button" data-clear>Clear all</button></div>` : ''}
    ${data.items.length ? html`<div class="grid-products">${data.items.map((x, i) => productCard(x, { lazy: i > 7 }))}</div><div class="load-more">${loadMoreHtml()}</div>` : html`
      <div class="empty">
        <h2>No products found</h2>
        <p class="muted">${p.get('q') ? 'Try a shorter word, check the spelling, or browse a category.' : 'Try removing a filter.'}</p>
        <a class="btn btn-ghost" href="/shop">See all products</a>
      </div>`}`);
}

resultsEl.addEventListener('change', (e) => { if (e.target.matches('[data-sort]')) setParams({ sort: e.target.value === 'relevance' ? '' : e.target.value }); });
resultsEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-filters]')) openFilters();
  const chip = e.target.closest('[data-chip]');
  if (chip) removeChip(chip.dataset.chip);
  if (e.target.closest('[data-clear]')) setParams({ q: '', brand: '', min: '', max: '', in_stock: '', sale: '', featured: '' });
  const more = e.target.closest('[data-load-more]');
  if (more) loadMore(more);
});

// Search from the header without reloading the page.
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[role="search"]');
  if (!f) return;
  e.preventDefault();
  setParams({ q: new FormData(f).get('q').trim() });
});

window.addEventListener('popstate', load);
load();
