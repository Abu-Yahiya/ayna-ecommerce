import { api, html, render, $, toast, dialog, confirmAction, loadMeta, uploadImage } from './app.js';

const KINDS = { perfume: 'Perfume', cosmetic: 'Cosmetic', electronic: 'Electronics', general: 'General' };

export default async function catalog(el) {
  const [cats, brands] = await Promise.all([api('/api/admin/categories'), api('/api/admin/brands')]);
  render(el, html`
    <div class="view-head"><div><h1>Categories & brands</h1><p>The category type decides which product detail fields appear, for example fragrance notes for perfumes or warranty for electronics.</p></div></div>
    <div class="cols-even">
      <section class="card-a">
        <h2>Categories <button class="btn btn-sm" type="button" data-cat-new>Add category</button></h2>
        <div class="table-wrap" style="border:0"><table class="t t-compact"><thead><tr><th>Name</th><th>Type</th><th class="num">Products</th><th>Shown</th><th></th></tr></thead><tbody>
          ${cats.map((c) => html`<tr><td><strong>${c.name}</strong><br><span class="muted">/shop?category=${c.slug}</span></td><td>${KINDS[c.kind]}</td><td class="num">${c.product_count}</td><td>${c.is_active ? 'Yes' : html`<span class="muted">Hidden</span>`}</td>
            <td style="white-space:nowrap"><button class="link-btn" type="button" data-cat-edit="${c.id}">Edit</button> · <button class="link-btn" type="button" data-cat-del="${c.id}">Delete</button></td></tr>`)}
        </tbody></table></div>
      </section>
      <section class="card-a">
        <h2>Brands <button class="btn btn-sm" type="button" data-brand-new>Add brand</button></h2>
        ${brands.length ? html`<div class="table-wrap" style="border:0"><table class="t t-compact"><thead><tr><th>Name</th><th class="num">Products</th><th>Shown in filters</th><th></th></tr></thead><tbody>
          ${brands.map((b) => html`<tr><td><strong>${b.name}</strong></td><td class="num">${b.product_count}</td><td>${b.is_active ? 'Yes' : html`<span class="muted">No</span>`}</td>
            <td style="white-space:nowrap"><button class="link-btn" type="button" data-brand-edit="${b.id}">Edit</button> · <button class="link-btn" type="button" data-brand-del="${b.id}">Delete</button></td></tr>`)}
        </tbody></table></div>` : html`<p class="muted">No brands yet. Brands are also created when you type a new brand on a product.</p>`}
      </section>
    </div>`);

  const reload = async (msg) => { if (msg) toast(msg); await loadMeta(true); catalog(el); };
  const err = (e) => toast(e.message, { error: true });

  async function catDialog(c = { name: '', slug: '', kind: 'general', description: '', sort_order: 0, is_active: 1, image: null }) {
    const v = await dialog({
      title: c.id ? `Edit ${c.name}` : 'Add category',
      body: html`
        <div class="field"><label for="cn">Name</label><input class="input" id="cn" name="name" value="${c.name}" required></div>
        <div class="field"><label for="ck">Type</label><select class="select" id="ck" name="kind">${Object.entries(KINDS).map(([k, l]) => html`<option value="${k}" ${k === c.kind ? html`selected` : ''}>${l}</option>`)}</select><span class="hint">Decides the product detail fields.</span></div>
        <div class="field"><label for="cd">Short description</label><input class="input" id="cd" name="description" value="${c.description}" maxlength="300"></div>
        <div class="form-grid two">
          <div class="field"><label for="cs">Web address</label><input class="input" id="cs" name="slug" value="${c.slug}" placeholder="From the name"></div>
          <div class="field"><label for="co">Order in menus</label><input class="input" id="co" name="sort_order" type="number" min="0" value="${c.sort_order}"></div>
        </div>
        <div class="field"><label for="ci">Cover image (optional)</label><input class="input" id="ci" type="file" accept="image/jpeg,image/png,image/webp"><span class="hint">${c.image ? 'A cover image is set. Choose a file to replace it.' : 'If empty, a product image is used.'}</span></div>
        <label class="check"><input type="checkbox" name="is_active" ${c.is_active ? html`checked` : ''}> Show in the shop</label>`,
    });
    if (!v) return;
    try {
      const file = v['file:ci'];
      v['file:ci'] = undefined;
      v.image = c.image;
      if (file) v.image = await uploadImage(file, { max: 1400 });
      await api(c.id ? `/api/admin/categories/${c.id}` : '/api/admin/categories', { method: c.id ? 'PUT' : 'POST', body: v });
      reload('Category saved');
    } catch (e) { err(e); }
  }

  async function brandDialog(b = { name: '', is_active: 1 }) {
    const v = await dialog({
      title: b.id ? `Edit ${b.name}` : 'Add brand',
      body: html`<div class="field"><label for="bn">Brand name</label><input class="input" id="bn" name="name" value="${b.name}" required></div>
        ${b.id ? html`<label class="check"><input type="checkbox" name="is_active" ${b.is_active ? html`checked` : ''}> Show in shop filters</label>` : ''}`,
    });
    if (!v) return;
    try {
      await api(b.id ? `/api/admin/brands/${b.id}` : '/api/admin/brands', { method: b.id ? 'PUT' : 'POST', body: b.id ? v : { name: v.name } });
      reload('Brand saved');
    } catch (e) { err(e); }
  }

  el.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.matches('[data-cat-new]')) catDialog();
    if (t.dataset.catEdit) catDialog(cats.find((c) => c.id === Number(t.dataset.catEdit)));
    if (t.dataset.catDel && await confirmAction('Delete category?', 'You can only delete a category with no products in it.', 'Delete')) {
      try { await api(`/api/admin/categories/${t.dataset.catDel}`, { method: 'DELETE' }); reload('Category deleted'); } catch (e2) { err(e2); }
    }
    if (t.matches('[data-brand-new]')) brandDialog();
    if (t.dataset.brandEdit) brandDialog(brands.find((b) => b.id === Number(t.dataset.brandEdit)));
    if (t.dataset.brandDel && await confirmAction('Delete brand?', 'Products of this brand will keep working but will have no brand.', 'Delete')) {
      try { await api(`/api/admin/brands/${t.dataset.brandDel}`, { method: 'DELETE' }); reload('Brand deleted'); } catch (e2) { err(e2); }
    }
  };
}
