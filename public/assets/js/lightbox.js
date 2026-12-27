// Full-screen photo viewer with zoom and pan. Click the photo to zoom in, click again to zoom out.
import { html, render, $, icon, reduceMotion } from './core.js';

const LEVELS = [1, 1.75, 2.5, 4];

/** items: [{ path, alt }]. Calls onChange(index) when the shopper moves to another photo. */
export function openLightbox(items, start = 0, onChange = () => {}) {
  const list = items.filter((i) => i.path);
  if (!list.length) return;
  let index = Math.min(Math.max(0, start), list.length - 1);
  let scale = 1;
  let tx = 0;
  let ty = 0;
  const opener = document.activeElement;

  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox';
  dlg.setAttribute('aria-label', 'Product photos');
  render(dlg, html`
    <div class="lb-stage" data-stage>
      <img class="lb-img" alt="" draggable="false">
    </div>
    <button class="lb-btn lb-close" type="button" data-close aria-label="Close photo viewer">${icon('close')}</button>
    ${list.length > 1 ? html`
      <button class="lb-btn lb-nav lb-prev" type="button" data-step="-1" aria-label="Previous photo">${icon('arrowLeft')}</button>
      <button class="lb-btn lb-nav lb-next" type="button" data-step="1" aria-label="Next photo">${icon('arrowRight')}</button>` : ''}
    <div class="lb-bar">
      <button class="lb-btn" type="button" data-zoom="-1" aria-label="Zoom out">${icon('zoomOut')}</button>
      <output class="lb-level" aria-live="polite">100%</output>
      <button class="lb-btn" type="button" data-zoom="1" aria-label="Zoom in">${icon('zoomIn')}</button>
      ${list.length > 1 ? html`<span class="lb-count"></span>` : ''}
    </div>`);
  document.body.append(dlg);

  const stage = $('[data-stage]', dlg);
  const img = $('.lb-img', dlg);
  const level = $('.lb-level', dlg);
  const count = $('.lb-count', dlg);

  function clamp() {
    const maxX = Math.max(0, (img.clientWidth * scale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (img.clientHeight * scale - stage.clientHeight) / 2);
    tx = Math.min(maxX, Math.max(-maxX, tx));
    ty = Math.min(maxY, Math.max(-maxY, ty));
  }
  function apply(animate = true) {
    clamp();
    img.style.transition = animate && !reduceMotion ? 'transform .3s cubic-bezier(.2,.8,.2,1)' : 'none';
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    stage.classList.toggle('is-zoomed', scale > 1);
    level.textContent = `${Math.round(scale * 100)}%`;
  }
  /** Zooms to a new level, keeping the point (px, py) — relative to the stage centre — under the cursor. */
  function zoomTo(next, px = 0, py = 0) {
    next = Math.min(LEVELS.at(-1), Math.max(1, next));
    const k = next / scale;
    tx = px - (px - tx) * k;
    ty = py - (py - ty) * k;
    scale = next;
    if (scale === 1) { tx = 0; ty = 0; }
    apply();
  }
  function stepLevel(dir, px, py) {
    const i = LEVELS.findIndex((l) => Math.abs(l - scale) < 0.01);
    const cur = i === -1 ? LEVELS.findIndex((l) => l > scale) - (dir > 0 ? 0 : 1) : i;
    zoomTo(LEVELS[Math.min(LEVELS.length - 1, Math.max(0, cur + dir))] ?? 1, px, py);
  }
  function show(i, { silent = false } = {}) {
    index = (i + list.length) % list.length;
    scale = 1; tx = 0; ty = 0;
    img.classList.add('is-loading');
    img.onload = () => img.classList.remove('is-loading');
    img.src = list[index].path;
    img.alt = list[index].alt || '';
    if (count) count.textContent = `${index + 1} / ${list.length}`;
    apply(false);
    if (!silent) onChange(index);
  }

  // Pointer: click toggles zoom, drag pans when zoomed.
  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('.lb-img')) return;
    drag = { x: e.clientX, y: e.clientY, tx, ty, moved: false, id: e.pointerId };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (scale === 1) return;
    if (!drag.moved) { drag.moved = true; stage.setPointerCapture(e.pointerId); stage.classList.add('is-panning'); }
    tx = drag.tx + dx;
    ty = drag.ty + dy;
    apply(false);
  });
  const endDrag = () => { stage.classList.remove('is-panning'); };
  stage.addEventListener('pointerup', (e) => {
    const was = drag;
    drag = null;
    endDrag();
    if (!was || was.moved) return;
    if (e.target.closest('.lb-img')) {
      const r = stage.getBoundingClientRect();
      const px = e.clientX - (r.left + r.width / 2);
      const py = e.clientY - (r.top + r.height / 2);
      if (scale > 1) zoomTo(1); else zoomTo(2.5, px, py);
    } else close(); // clicked the dark area around the photo
  });
  stage.addEventListener('pointercancel', () => { drag = null; endDrag(); });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    zoomTo(scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
  }, { passive: false });

  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
    const st = e.target.closest('[data-step]');
    if (st) show(index + Number(st.dataset.step));
    const z = e.target.closest('[data-zoom]');
    if (z) stepLevel(Number(z.dataset.zoom), 0, 0);
  });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' && list.length > 1) show(index + 1);
    else if (e.key === 'ArrowLeft' && list.length > 1) show(index - 1);
    else if (e.key === '+' || e.key === '=') stepLevel(1, 0, 0);
    else if (e.key === '-') stepLevel(-1, 0, 0);
    else if (e.key === '0') zoomTo(1);
  });
  // Swipe left or right to change photo when not zoomed (touch).
  let swipe = null;
  stage.addEventListener('touchstart', (e) => { swipe = e.touches.length === 1 && scale === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (!swipe || list.length < 2) return;
    const dx = e.changedTouches[0].clientX - swipe.x;
    const dy = e.changedTouches[0].clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) show(index + (dx < 0 ? 1 : -1));
  });
  const onResize = () => apply(false);
  addEventListener('resize', onResize);

  function close() {
    if (!dlg.open) return;
    dlg.classList.add('is-closing');
    const done = () => {
      dlg.close();
      dlg.remove();
      document.documentElement.classList.remove('lock-scroll');
      removeEventListener('resize', onResize);
      if (opener?.focus) opener.focus({ preventScroll: true });
    };
    if (reduceMotion) done(); else setTimeout(done, 220);
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });

  document.documentElement.classList.add('lock-scroll');
  dlg.showModal();
  show(index, { silent: true });
  $('[data-close]', dlg).focus({ preventScroll: true });
}
