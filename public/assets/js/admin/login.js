import { api, html, render, $, setBusy, logoHtml } from '../core.js';

const me = await api('/api/auth/me').then((r) => r.user).catch(() => null);
if (me?.role === 'admin') location.replace('/admin');
api('/api/store').then((s) => { $('#store-name').textContent = s.name; render($('#login-brand'), logoHtml(s)); document.title = `Admin login | ${s.name}`; }).catch(() => {});

const form = $('#form');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = form.querySelector('[type=submit]');
  render($('#msg'), '');
  setBusy(btn, true, 'Logging in…');
  try {
    await api('/api/auth/login', { method: 'POST', body: { login: $('#email').value, password: $('#password').value, admin: true } });
    location.href = '/admin';
  } catch (err) {
    setBusy(btn, false);
    render($('#msg'), html`<div class="alert alert-error" role="alert">${err.message}</div>`);
    $('#password').select();
  }
});
