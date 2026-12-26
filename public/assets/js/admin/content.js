import { api, html, render, $, toast, dialog, confirmAction, uploadImage, dateFmt, route, setQuery } from './app.js';
import { prose } from '../core.js';

const PAGE_HELP = 'Leave an empty line between paragraphs. Start a line with "## " for a heading and "- " for a list item.';

export default async function content(el) {
  const [banners, pages] = await Promise.all([api('/api/admin/banners'), api('/api/admin/pages')]);
  const current = route().query.get('page') || pages[0]?.slug;
  const page = pages.find((p) => p.slug === current) || pages[0];
  render(el, html`
    <div class="view-head"><div><h1>Banners & pages</h1><p>Home page banners, and the information pages linked in the footer.</p></div></div>
    <div class="stack">
      <section class="card-a">
        <h2>Home page banners <button class="btn btn-sm" type="button" data-banner-new>Add banner</button></h2>
        ${banners.length ? html`<div class="table-wrap" style="border:0"><table class="t t-compact"><thead><tr><th>Banner</th><th>Link</th><th class="num">Order</th><th>Shown</th><th></th></tr></thead><tbody>
          ${banners.map((b) => html`<tr>
            <td><div class="cell-flex"><span class="thumb">${b.image ? html`<img src="${b.image}" alt="">` : ''}</span><span><strong>${b.title}</strong>${b.subtitle ? html`<br><span class="muted">${b.subtitle}</span>` : ''}</span></div></td>
            <td>${b.link_url ? html`${b.link_label || 'Link'} → <span class="muted">${b.link_url}</span>` : html`<span class="muted">None</span>`}</td>
            <td class="num">${b.sort_order}</td>
            <td>${b.is_active ? 'Yes' : html`<span class="muted">Hidden</span>`}</td>
            <td style="white-space:nowrap"><button class="link-btn" type="button" data-banner-edit="${b.id}">Edit</button> · <button class="link-btn" type="button" data-banner-del="${b.id}">Delete</button></td>
          </tr>`)}
        </tbody></table></div>` : html`<p class="muted">No banners. The home page works without them.</p>`}
      </section>

      <section class="card-a">
        <h2>Pages</h2>
        <div class="seg" role="group" aria-label="Choose page">${pages.map((p) => html`<button type="button" data-page="${p.slug}" aria-current="${p.slug === page.slug}">${p.title}</button>`)}</div>
        <form class="cols-even" data-page-form>
          <div class="form-grid">
            <div class="field"><label for="pt">Title</label><input class="input" id="pt" name="title" value="${page.title}"></div>
            <div class="field"><label for="pb">Text</label><textarea class="textarea" id="pb" name="body" rows="18">${page.body}</textarea><span class="hint">${PAGE_HELP}</span></div>
            <div style="display:flex;gap:10px;align-items:center"><button class="btn" type="submit">Save page</button><a href="/page?slug=${page.slug}" target="_blank" rel="noopener">View page ↗</a><span class="muted" style="font-size:.88rem">Updated ${dateFmt(page.updated_at)}</span></div>
          </div>
          <div><p class="label" style="margin-bottom:8px">Preview</p><div class="card-a prose" id="preview" style="background:#fbfaf8">${prose(page.body)}</div></div>
        </form>
        ${/\[[^\]]+\]/.test(page.body) ? html`<p class="alert alert-warn" style="margin-top:14px">This page still has text in [brackets] for you to replace before launch.</p>` : ''}
      </section>
    </div>`);

  const f = $('[data-page-form]', el);
  f.addEventListener('input', () => render($('#preview'), prose($('#pb').value)));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/admin/pages/${page.slug}`, { method: 'PUT', body: { title: $('#pt').value, body: $('#pb').value } });
      toast('Page saved');
      content(el);
    } catch (err) { toast(err.message, { error: true }); }
  });

  async function bannerDialog(b = { title: '', subtitle: '', link_url: '/shop', link_label: 'Shop now', sort_order: banners.length + 1, is_active: 1, image: null }) {
    const v = await dialog({
      title: b.id ? 'Edit banner' : 'Add banner',
      body: html`
        <div class="field"><label for="bt">Title</label><input class="input" id="bt" name="title" value="${b.title}" maxlength="120" required></div>
        <div class="field"><label for="bs">Text</label><input class="input" id="bs" name="subtitle" value="${b.subtitle}" maxlength="240"></div>
        <div class="form-grid two">
          <div class="field"><label for="bl">Button text</label><input class="input" id="bl" name="link_label" value="${b.link_label}" maxlength="40"></div>
          <div class="field"><label for="bu">Link</label><input class="input" id="bu" name="link_url" value="${b.link_url}" placeholder="/shop?sale=1"><span class="hint">A page on this site, e.g. /shop?category=perfumes</span></div>
        </div>
        <div class="field"><label for="bi">Background image (optional)</label><input class="input" id="bi" type="file" accept="image/jpeg,image/png,image/webp">${b.image ? html`<label class="check" style="margin-top:6px"><input type="checkbox" name="remove_image"> Remove current image</label>` : ''}</div>
        <div class="form-grid two">
          <div class="field"><label for="bo">Order</label><input class="input" id="bo" name="sort_order" type="number" min="0" value="${b.sort_order}"></div>
          <label class="check" style="align-self:end"><input type="checkbox" name="is_active" ${b.is_active ? html`checked` : ''}> Show on home page</label>
        </div>`,
    });
    if (!v) return;
    try {
      let image = v.remove_image ? null : b.image;
      if (v['file:bi']) image = await uploadImage(v['file:bi'], { max: 1800 });
      const body = { title: v.title, subtitle: v.subtitle, link_url: v.link_url, link_label: v.link_label, sort_order: v.sort_order, is_active: v.is_active, image };
      await api(b.id ? `/api/admin/banners/${b.id}` : '/api/admin/banners', { method: b.id ? 'PUT' : 'POST', body });
      toast('Banner saved');
      content(el);
    } catch (err) { toast(err.message, { error: true }); }
  }

  el.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.page) { setQuery({ page: t.dataset.page }); content(el); }
    if (t.matches('[data-banner-new]')) bannerDialog();
    if (t.dataset.bannerEdit) bannerDialog(banners.find((b) => b.id === Number(t.dataset.bannerEdit)));
    if (t.dataset.bannerDel && await confirmAction('Delete banner?', 'It will be removed from the home page.', 'Delete')) {
      await api(`/api/admin/banners/${t.dataset.bannerDel}`, { method: 'DELETE' }).catch((err) => toast(err.message, { error: true }));
      toast('Banner deleted');
      content(el);
    }
  };
}
