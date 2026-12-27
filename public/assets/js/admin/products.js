import { api, html, render, $, $$, money, route, setQuery, pager, toast, state, loadMeta, uploadImage, confirmAction, go, fieldErrors } from './app.js';

export default async function products(el, r) {
  if (r.parts[1]) return editor(el, r.parts[1] === 'new' ? null : Number(r.parts[1]));
  return list(el);
}

async function list(el) {
  const q = route().query;
  const params = new URLSearchParams();
  for (const k of ['q', 'category', 'status', 'page']) if (q.get(k)) params.set(k, q.get(k));
  const d = await api(`/api/admin/products?${params}`);
  const meta = state.meta;
  const threshold = meta.low_stock_threshold;
  render(el, html`
    <div class="view-head">
      <div><h1>Products</h1><p>${d.total} product${d.total === 1 ? '' : 's'}</p></div>
      <div class="actions"><a class="btn" href="#/products/new">Add product</a></div>
    </div>
    <div class="seg" role="group" aria-label="Show">${[['', 'All'], ['active', 'In shop'], ['hidden', 'Hidden'], ['featured', 'Featured'], ['low', 'Low stock'], ['out', 'Out of stock']].map(([k, l]) => html`<button type="button" data-status="${k}" aria-current="${(q.get('status') || '') === k}">${l}</button>`)}</div>
    <form class="toolbar" data-filters>
      <label class="sr-only" for="pq">Search</label>
      <input class="input grow" id="pq" name="q" type="search" placeholder="Name, brand or SKU" value="${q.get('q') || ''}">
      <label class="sr-only" for="pc">Category</label>
      <select class="select" id="pc" name="category"><option value="">All categories</option>${meta.categories.map((c) => html`<option value="${c.id}" ${String(c.id) === q.get('category') ? html`selected` : ''}>${c.name}</option>`)}</select>
      <button class="btn btn-sm" type="submit">Search</button>
    </form>
    ${d.items.length ? html`<div class="table-wrap"><table class="t"><thead><tr><th>Product</th><th>Category</th><th class="num">Price</th><th class="num">Stock</th><th class="num">Sold</th><th>In shop</th><th>Featured</th><th></th></tr></thead><tbody>
      ${d.items.map((p) => html`<tr>
        <td><div class="cell-flex"><span class="thumb">${p.image ? html`<img src="${p.image}" alt="">` : ''}</span><span><a class="row-link" href="#/products/${p.id}">${p.name}</a>${p.brand ? html`<br><span class="muted">${p.brand}</span>` : ''}</span></div></td>
        <td>${p.category || html`<span class="muted">None</span>`}</td>
        <td class="num">${p.price !== null ? money(p.price) : '–'}${p.variant_count > 1 ? html`<br><span class="muted">${p.variant_count} variants</span>` : ''}</td>
        <td class="num"><span class="${p.stock <= 0 ? 'stock-out' : p.low_variants ? 'stock-low' : ''}">${p.stock}</span>${p.low_variants && p.stock > 0 ? html`<br><span class="muted">${p.low_variants} low</span>` : ''}</td>
        <td class="num">${p.sold_count}</td>
        <td><label class="switch"><input type="checkbox" data-flag="is_active" data-id="${p.id}" ${p.is_active ? html`checked` : ''} aria-label="Show ${p.name} in shop"><span></span></label></td>
        <td><label class="switch"><input type="checkbox" data-flag="is_featured" data-id="${p.id}" ${p.is_featured ? html`checked` : ''} aria-label="Feature ${p.name} on home page"><span></span></label></td>
        <td style="white-space:nowrap"><a href="#/products/${p.id}">Edit</a> · <a href="/product?slug=${p.slug}" target="_blank" rel="noopener">View</a></td>
      </tr>`)}
    </tbody></table></div>` : html`<div class="card-a empty-a">No products found. <a href="#/products/new">Add a product</a></div>`}
    ${pager(d.page, d.pages, (p) => { setQuery({ page: p }); list(el); })}`);
  $('.seg', el).addEventListener('click', (e) => { const b = e.target.closest('[data-status]'); if (b) { setQuery({ status: b.dataset.status, page: '' }); list(el); } });
  $('[data-filters]', el).addEventListener('submit', (e) => { e.preventDefault(); const f = new FormData(e.target); setQuery({ q: f.get('q'), category: f.get('category'), page: '' }); list(el); });
  el.onchange = async (e) => {
    const t = e.target.closest('[data-flag]');
    if (!t) return;
    try {
      await api(`/api/admin/products/${t.dataset.id}/flags`, { method: 'PUT', body: { [t.dataset.flag]: t.checked } });
      toast(t.dataset.flag === 'is_active' ? (t.checked ? 'Product is now in the shop' : 'Product hidden from the shop') : (t.checked ? 'Product featured' : 'Product no longer featured'));
    } catch (err) { t.checked = !t.checked; toast(err.message, { error: true }); }
  };
}

// ---------- Editor ----------
const blankVariant = () => ({ id: null, image: '', label: '', sku: '', price: '', sale_price: '', stock: 0, low_stock_threshold: '', batch_no: '', expiry_date: '', is_active: 1 });

async function editor(el, id) {
  const meta = await loadMeta(true);
  const p = id ? await api(`/api/admin/products/${id}`) : {
    name: '', slug: '', category_id: meta.categories[0]?.id, brand_name: '', short_description: '', description: '', attributes: {},
    variant_name: '', is_featured: false, is_active: true, images: [], variants: [blankVariant()],
  };
  if (!meta.categories.length) {
    render(el, html`<div class="alert alert-warn">Create a category first in <a href="#/catalog">Categories & brands</a>.</div>`);
    return;
  }
  const model = {
    images: p.images.map((i) => ({ ...i })),
    // The API's "price" is the effective (sale) price; the form edits the regular price.
    variants: p.variants.map((v) => ({ ...v, price: v.regular_price ?? v.price, sale_price: v.sale_price ?? '', low_stock_threshold: v.low_stock_threshold ?? '' })),
  };
  let dirty = false;

  const attrFields = (catId) => {
    const kind = meta.categories.find((c) => c.id === Number(catId))?.kind || 'general';
    const fields = meta.attribute_fields[kind] || [];
    if (!fields.length) return html`<p class="muted">This category has no extra fields.</p>`;
    return html`<div class="form-grid two">${fields.map((f) => {
      const val = p.attributes?.[f.key] || '';
      const idf = `attr-${f.key}`;
      let input;
      if (f.type === 'select') input = html`<select class="select" id="${idf}" name="attr:${f.key}"><option value="">Not set</option>${f.options.map((o) => html`<option ${o === val ? html`selected` : ''}>${o}</option>`)}</select>`;
      else if (f.type === 'textarea') input = html`<textarea class="textarea" id="${idf}" name="attr:${f.key}" rows="3">${val}</textarea>`;
      else input = html`<input class="input" id="${idf}" name="attr:${f.key}" value="${val}">`;
      return html`<div class="field" ${f.type === 'textarea' ? html`style="grid-column:1/-1"` : ''}><label for="${idf}">${f.label}</label>${input}${f.help ? html`<span class="hint">${f.help}</span>` : ''}</div>`;
    })}</div>`;
  };

  render(el, html`
    <a class="back" href="#/products">← All products</a>
    <div class="view-head">
      <div><h1>${id ? p.name : 'Add product'}</h1>${id ? html`<p><a href="/product?slug=${p.slug}" target="_blank" rel="noopener">View in shop ↗</a> · ${p.sold_count} sold</p>` : ''}</div>
      ${id ? html`<div class="actions"><a class="btn btn-ghost btn-sm" href="#/inventory/history?product=${id}">Stock history</a><button class="btn btn-ghost btn-sm" type="button" data-delete>Delete</button></div>` : ''}
    </div>
    <form id="pform" novalidate>
      <div class="cols-2">
        <div class="stack">
          <section class="card-a form-grid">
            <h2>Basic information</h2>
            <div class="field"><label for="f-name">Product name</label><input class="input" id="f-name" name="name" required maxlength="160" value="${p.name}"></div>
            <div class="field"><label for="f-short">Short description</label><input class="input" id="f-short" name="short_description" maxlength="300" value="${p.short_description}"><span class="hint">One line shown under the name.</span></div>
            <div class="field"><label for="f-desc">Full description</label><textarea class="textarea" id="f-desc" name="description" rows="6">${p.description}</textarea><span class="hint">Leave an empty line between paragraphs.</span></div>
          </section>

          <section class="card-a">
            <h2>Images</h2>
            <div class="images-edit" id="images"></div>
            <p class="hint muted" style="margin-top:10px;font-size:.88rem">JPG, PNG or WebP. Images are resized to 1600 px and compressed before upload. The first image is the main one. Square images look best.</p>
          </section>

          <section class="card-a">
            <h2>Prices, variants and stock</h2>
            <div class="field" style="max-width:340px;margin-bottom:12px"><label for="f-vn">Variant type</label><input class="input" id="f-vn" name="variant_name" value="${p.variant_name}" placeholder="E.g. Volume, Shade, Colour" list="vn-list"><datalist id="vn-list"><option value="Volume"><option value="Size"><option value="Shade"><option value="Colour"><option value="Model"></datalist><span class="hint">Use one row for a product without options. Add rows for sizes, shades or colours.</span></div>
            <div class="table-wrap"><table class="t variants-table" id="variants"></table></div>
            <button class="btn btn-ghost btn-sm" type="button" data-add-variant style="margin-top:10px">Add variant</button>
            ${id ? html`<p class="muted" style="font-size:.88rem;margin-top:8px">Changing stock here is saved in the stock history as a manual change. For deliveries and damaged items, use Inventory.</p>` : ''}
          </section>
        </div>

        <div class="stack">
          <section class="card-a form-grid">
            <h2>Visibility</h2>
            <label class="check"><input type="checkbox" name="is_active" ${p.is_active ? html`checked` : ''}> Show in shop</label>
            <label class="check"><input type="checkbox" name="is_featured" ${p.is_featured ? html`checked` : ''}> Feature on the home page</label>
          </section>
          <section class="card-a form-grid">
            <h2>Organisation</h2>
            <div class="field"><label for="f-cat">Category</label><select class="select" id="f-cat" name="category_id">${meta.categories.map((c) => html`<option value="${c.id}" ${c.id === p.category_id ? html`selected` : ''}>${c.name}</option>`)}</select></div>
            <div class="field"><label for="f-brand">Brand</label><input class="input" id="f-brand" name="brand_name" value="${p.brand_name || ''}" list="brand-list" autocomplete="off"><datalist id="brand-list">${meta.brands.map((b) => html`<option value="${b.name}">`)}</datalist><span class="hint">Type a new name to create a brand.</span></div>
            <div class="field"><label for="f-slug">Web address</label><input class="input" id="f-slug" name="slug" value="${p.slug}" placeholder="Created from the name"><span class="hint">/product?slug=…</span></div>
          </section>
          <section class="card-a">
            <h2>Product details</h2>
            <div id="attrs">${attrFields(p.category_id)}</div>
          </section>
        </div>
      </div>
      <div class="sticky-save"><span class="muted" id="dirty" hidden>Unsaved changes</span><a class="btn btn-ghost" href="#/products">Cancel</a><button class="btn" type="submit">${id ? 'Save changes' : 'Create product'}</button></div>
    </form>`);

  const form = $('#pform');
  const markDirty = () => { dirty = true; $('#dirty').hidden = false; };

  function paintImages() {
    render($('#images'), html`
      ${model.images.map((im, i) => html`
        <div class="img-tile">
          <div class="img-box"><img src="${im.path}" alt="">${i === 0 ? html`<span class="main-tag">Main</span>` : ''}</div>
          <input class="input" data-alt="${i}" value="${im.alt}" placeholder="Describe the image" aria-label="Image ${i + 1} description">
          <div class="img-actions">
            <button type="button" data-img-left="${i}" aria-label="Move image ${i + 1} left" ${i === 0 ? html`disabled` : ''}>←</button>
            <button type="button" data-img-right="${i}" aria-label="Move image ${i + 1} right" ${i === model.images.length - 1 ? html`disabled` : ''}>→</button>
            <button type="button" data-img-del="${i}" aria-label="Remove image ${i + 1}">✕</button>
          </div>
        </div>`)}
      ${model.images.length < 12 ? html`<label class="img-add" id="img-drop"><span>Add images<br><span style="font-size:.8rem">or drop them here</span></span><input type="file" accept="image/jpeg,image/png,image/webp" multiple class="sr-only" data-img-input></label>` : ''}`);
  }

  function paintVariants() {
    const multi = model.variants.length > 1;
    render($('#variants'), html`
      <thead><tr><th>Photo</th><th>Name${multi ? '' : ' (optional)'}</th><th>SKU</th><th>Price (৳)</th><th>Sale price</th><th>Stock</th><th>Low at</th><th>Batch</th><th>Expiry</th><th>On sale</th><th></th></tr></thead>
      <tbody>${model.variants.map((v, i) => html`<tr>
        <td><div class="vimg">
          <label class="vimg-pick ${v.image ? 'has-img' : ''}" title="${v.image ? 'Change photo' : 'Add a photo for this variant'}">
            ${v.image ? html`<img src="${v.image}" alt="Variant ${i + 1} photo">` : html`<span aria-hidden="true">+</span>`}
            <input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" data-vimg="${i}" aria-label="Variant ${i + 1} photo">
          </label>
          ${v.image ? html`<button type="button" class="link-btn" data-vimg-clear="${i}" aria-label="Remove variant ${i + 1} photo">Remove</button>` : ''}
        </div></td>
        <td><input class="input" data-v="${i}" data-k="label" value="${v.label}" placeholder="${multi ? 'E.g. 100 ml' : 'E.g. 100 ml'}" aria-label="Variant ${i + 1} name" style="min-width:110px"></td>
        <td><input class="input" data-v="${i}" data-k="sku" value="${v.sku || ''}" aria-label="Variant ${i + 1} SKU" style="min-width:100px"></td>
        <td><input class="input" data-v="${i}" data-k="price" type="number" min="0" inputmode="numeric" value="${v.price}" aria-label="Variant ${i + 1} price" required style="width:96px"></td>
        <td><input class="input" data-v="${i}" data-k="sale_price" type="number" min="0" inputmode="numeric" value="${v.sale_price}" aria-label="Variant ${i + 1} sale price" style="width:96px"></td>
        <td><input class="input" data-v="${i}" data-k="stock" type="number" min="0" inputmode="numeric" value="${v.stock}" aria-label="Variant ${i + 1} stock" style="width:80px"></td>
        <td><input class="input" data-v="${i}" data-k="low_stock_threshold" type="number" min="0" inputmode="numeric" value="${v.low_stock_threshold}" placeholder="${meta.low_stock_threshold}" aria-label="Variant ${i + 1} low stock level" style="width:70px"></td>
        <td><input class="input" data-v="${i}" data-k="batch_no" value="${v.batch_no}" aria-label="Variant ${i + 1} batch" style="width:90px"></td>
        <td><input class="input" data-v="${i}" data-k="expiry_date" type="date" value="${v.expiry_date}" aria-label="Variant ${i + 1} expiry date"></td>
        <td><label class="switch"><input type="checkbox" data-v="${i}" data-k="is_active" ${v.is_active ? html`checked` : ''} aria-label="Variant ${i + 1} available"><span></span></label></td>
        <td>${model.variants.length > 1 ? html`<button class="link-btn" type="button" data-v-del="${i}">Remove</button>` : ''}</td>
      </tr>`)}</tbody>`);
  }

  async function addFiles(files) {
    for (const file of [...files].slice(0, 12 - model.images.length)) {
      try {
        toast(`Uploading ${file.name}…`, { timeout: 1500 });
        const path = await uploadImage(file);
        model.images.push({ path, alt: '' });
        markDirty();
        paintImages();
      } catch (err) { toast(err.message, { error: true }); }
    }
  }

  paintImages();
  paintVariants();

  $('#images').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const swap = (a, b) => { [model.images[a], model.images[b]] = [model.images[b], model.images[a]]; };
    if (t.dataset.imgLeft) swap(+t.dataset.imgLeft, +t.dataset.imgLeft - 1);
    if (t.dataset.imgRight) swap(+t.dataset.imgRight, +t.dataset.imgRight + 1);
    if (t.dataset.imgDel) model.images.splice(+t.dataset.imgDel, 1);
    markDirty();
    paintImages();
  });
  $('#images').addEventListener('input', (e) => { if (e.target.dataset.alt) { model.images[+e.target.dataset.alt].alt = e.target.value; markDirty(); } });
  $('#images').addEventListener('change', (e) => { if (e.target.matches('[data-img-input]')) addFiles(e.target.files); });
  $('#images').addEventListener('dragover', (e) => { if (e.target.closest('#img-drop')) { e.preventDefault(); $('#img-drop').classList.add('drag'); } });
  $('#images').addEventListener('dragleave', () => $('#img-drop')?.classList.remove('drag'));
  $('#images').addEventListener('drop', (e) => { if (e.target.closest('#img-drop')) { e.preventDefault(); addFiles(e.dataTransfer.files); } });

  $('#variants').addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.v === undefined) return;
    model.variants[+t.dataset.v][t.dataset.k] = t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.value;
    markDirty();
  });
  $('#variants').addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.vimg !== undefined) {
      const file = t.files[0];
      if (!file) return;
      try {
        toast(`Uploading ${file.name}…`, { timeout: 1500 });
        model.variants[+t.dataset.vimg].image = await uploadImage(file);
        markDirty();
        paintVariants();
      } catch (err) { toast(err.message, { error: true }); }
      return;
    }
    if (t.type === 'checkbox' && t.dataset.v !== undefined) { model.variants[+t.dataset.v].is_active = t.checked ? 1 : 0; markDirty(); }
  });
  $('#variants').addEventListener('click', (e) => {
    const t = e.target.closest('[data-v-del]');
    if (t) { model.variants.splice(+t.dataset.vDel, 1); markDirty(); paintVariants(); }
    const c = e.target.closest('[data-vimg-clear]');
    if (c) { model.variants[+c.dataset.vimgClear].image = ''; markDirty(); paintVariants(); }
  });
  $('[data-add-variant]', el).addEventListener('click', () => {
    const last = model.variants.at(-1);
    model.variants.push({ ...blankVariant(), price: last?.price || '' });
    markDirty();
    paintVariants();
    $$('#variants [data-k="label"]').at(-1)?.focus();
  });
  $('#f-cat').addEventListener('change', (e) => { render($('#attrs'), attrFields(e.target.value)); markDirty(); });
  form.addEventListener('input', (e) => { if (!e.target.closest('#variants, #images')) markDirty(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const attributes = {};
    for (const [k, v] of f) if (k.startsWith('attr:')) attributes[k.slice(5)] = v;
    const body = {
      name: f.get('name'), slug: f.get('slug'), category_id: Number(f.get('category_id')), brand_name: f.get('brand_name').trim(),
      short_description: f.get('short_description'), description: f.get('description'), variant_name: f.get('variant_name'),
      is_active: form.is_active.checked, is_featured: form.is_featured.checked, attributes, images: model.images,
      variants: model.variants.map((v) => ({
        id: v.id || undefined, label: v.label, sku: v.sku, price: v.price, sale_price: v.sale_price === '' ? null : v.sale_price,
        stock: v.stock === '' ? 0 : v.stock, low_stock_threshold: v.low_stock_threshold === '' ? null : v.low_stock_threshold,
        batch_no: v.batch_no, expiry_date: v.expiry_date, is_active: v.is_active, image: v.image || '',
      })),
    };
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const saved = await api(id ? `/api/admin/products/${id}` : '/api/admin/products', { method: id ? 'PUT' : 'POST', body });
      dirty = false;
      toast(id ? 'Product saved' : 'Product created');
      if (!id) go(`/products/${saved.id}`); else editor(el, id);
    } catch (err) {
      btn.disabled = false;
      fieldErrors(form, err);
    }
  });

  $('[data-delete]', el)?.addEventListener('click', async () => {
    if (!(await confirmAction('Delete this product?', 'Products with orders are hidden instead of deleted, so your order history stays complete.', 'Delete'))) return;
    try {
      const r = await api(`/api/admin/products/${id}`, { method: 'DELETE' });
      toast(r.message || 'Product deleted');
      go('/products');
    } catch (err) { toast(err.message, { error: true }); }
  });

  const leaveGuard = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', leaveGuard);
  window.addEventListener('hashchange', () => window.removeEventListener('beforeunload', leaveGuard), { once: true });
}
