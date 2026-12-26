// Login, register, forgot-password, reset-password and track-order forms.
import { initLayout, api, html, render, $, getMe, showFieldErrors, formData, setBusy } from '../core.js';

const page = document.body.dataset.page;
const TITLES = { login: 'Log in', register: 'Create account', forgot: 'Forgot password', reset: 'Choose a new password', track: 'Track your order' };
await initLayout({ title: TITLES[page] });

const qs = new URLSearchParams(location.search);
const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/account');
const next = safeNext(qs.get('next'));
const form = $('#form');
const msg = $('#msg');

if ((page === 'login' || page === 'register') && (await getMe())) location.replace(next);

async function submit(handler) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    render(msg, '');
    setBusy(btn, true);
    try {
      await handler(formData(form));
    } catch (err) {
      setBusy(btn, false);
      showFieldErrors(form, err);
      render(msg, html`<div class="alert alert-error" role="alert">${err.message}</div>`);
    }
  });
}

if (page === 'login') {
  submit(async (d) => {
    await api('/api/auth/login', { method: 'POST', body: { login: d.login, password: d.password } });
    location.href = next;
  });
  for (const a of document.querySelectorAll('[data-keep-next]')) a.href += `?next=${encodeURIComponent(next)}`;
}

if (page === 'register') {
  submit(async (d) => {
    await api('/api/auth/register', { method: 'POST', body: d });
    location.href = next;
  });
  for (const a of document.querySelectorAll('[data-keep-next]')) a.href += `?next=${encodeURIComponent(next)}`;
}

if (page === 'forgot') {
  submit(async (d) => {
    const r = await api('/api/auth/forgot', { method: 'POST', body: d });
    render(form, html`<div class="alert alert-ok" role="status">${r.message}</div><a class="btn btn-ghost" href="/login">Back to log in</a>`);
  });
}

if (page === 'reset') {
  const token = qs.get('token');
  if (!token) render(form, html`<div class="alert alert-error">This reset link is not complete. Please request a new one.</div><a class="btn" href="/forgot-password">Request a new link</a>`);
  else submit(async (d) => {
    if (d.password !== d.confirm) throw Object.assign(new Error('The two passwords do not match'), { fields: { confirm: 'Passwords do not match' } });
    await api('/api/auth/reset', { method: 'POST', body: { token, password: d.password } });
    render(form, html`<div class="alert alert-ok" role="status">Your password has been changed. You can now log in.</div><a class="btn" href="/login">Log in</a>`);
  });
}

if (page === 'track') {
  if (qs.get('no')) form.order_no.value = qs.get('no');
  submit(async (d) => {
    const r = await api('/api/track', { method: 'POST', body: d });
    location.href = `/order?no=${encodeURIComponent(r.order_no)}&t=${encodeURIComponent(r.token)}`;
  });
}
