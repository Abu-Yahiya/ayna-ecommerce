// Registration, login, password reset, profile, addresses and order history.
import { q, now } from '../db.js';
import { bad, notFound, HttpError, rateLimit, clientIp } from '../http.js';
import { v, normalizePhone } from '../validate.js';
import {
  hashPassword, verifyPassword, burnPasswordCheck, createSession, destroySession, destroyUserSessions,
  currentUser, requireUser, publicUser, sha256, randomToken,
} from '../auth.js';
import { sendMail } from '../mail.js';
import { config } from '../config.js';
import { getSettings } from '../settings.js';
import { STATUSES } from '../orders.js';

function addressInput(body) {
  return v(body)
    .str('label', { max: 40, def: 'Home' })
    .str('name', { label: 'Name', required: true, max: 100 })
    .phone('phone')
    .oneOf('area', ['dhaka', 'outside'], { label: 'Delivery area' })
    .str('city', { label: 'City / district', required: true, max: 80 })
    .str('address_line', { label: 'Full address', required: true, min: 6, max: 300 })
    .bool('is_default')
    .done();
}

export default function register(r) {
  r.get('/api/auth/me', ({ req }) => ({ user: publicUser(currentUser(req)) }));

  r.post('/api/auth/register', ({ req, res, body }) => {
    rateLimit(`register:${clientIp(req)}`, 10, 60 * 60_000);
    const input = v(body)
      .str('name', { label: 'Full name', required: true, min: 2, max: 100 })
      .email('email', { required: true })
      .phone('phone')
      .password('password')
      .done();
    if (q.get('SELECT 1 FROM users WHERE email = ?', input.email)) {
      throw bad('An account with this email already exists. Try logging in.', { email: 'This email is already registered' });
    }
    const t = now();
    const info = q.run('INSERT INTO users(role, name, email, phone, password_hash, created_at) VALUES (?,?,?,?,?,?)',
      'customer', input.name, input.email, input.phone, hashPassword(input.password), t);
    const user = q.get('SELECT * FROM users WHERE id = ?', Number(info.lastInsertRowid));
    // Guest orders are not linked automatically: email and phone are not verified yet.
    createSession(req, res, user);
    return { user: publicUser(user) };
  });

  r.post('/api/auth/login', ({ req, res, body }) => {
    const ip = clientIp(req);
    rateLimit(`login:${ip}`, 15, 15 * 60_000);
    const login = String(body.login || body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!login || !password) throw bad('Enter your email or phone and password');
    rateLimit(`login-acct:${login}`, 8, 15 * 60_000);
    const phone = normalizePhone(login);
    const user = phone
      ? q.get("SELECT * FROM users WHERE phone = ? AND role = 'customer' ORDER BY id LIMIT 1", phone)
      : q.get('SELECT * FROM users WHERE email = ?', login);
    if (!user) { burnPasswordCheck(password); throw new HttpError(401, 'Email/phone or password is incorrect'); }
    if (!verifyPassword(password, user.password_hash)) throw new HttpError(401, 'Email/phone or password is incorrect');
    if (!user.is_active) throw new HttpError(403, 'This account is disabled. Please contact us.');
    if (body.admin && user.role !== 'admin') throw new HttpError(403, 'This is not an admin account');
    createSession(req, res, user);
    return { user: publicUser(user) };
  });

  r.post('/api/auth/logout', ({ req, res }) => {
    destroySession(req, res);
    return { ok: true };
  });

  r.post('/api/auth/forgot', async ({ req, body }) => {
    rateLimit(`forgot:${clientIp(req)}`, 5, 60 * 60_000);
    const { email } = v(body).email('email', { required: true }).done();
    const user = q.get('SELECT * FROM users WHERE email = ? AND is_active = 1', email);
    if (user) {
      const token = randomToken();
      q.run('INSERT INTO password_resets(token_hash, user_id, expires_at) VALUES (?,?,?)', sha256(token), user.id, new Date(Date.now() + 3600_000).toISOString());
      const link = `${config.baseUrl}/reset-password?token=${token}`;
      const store = getSettings().store_name;
      sendMail({
        to: user.email,
        subject: `Reset your ${store} password`,
        text: `Hello ${user.name},\n\nWe received a request to reset your password. Open this link within one hour to choose a new password:\n\n${link}\n\nIf you did not ask for this, you can ignore this email.\n\n${store}`,
      }).catch((err) => console.error('[mail] failed:', err.message));
    }
    // Same answer either way, so the form cannot be used to find registered emails.
    return { ok: true, message: 'If an account exists for this email, we have sent a reset link. Check your inbox.' };
  });

  r.post('/api/auth/reset', ({ body }) => {
    const input = v(body).str('token', { required: true, max: 200 }).password('password').done();
    const row = q.get('SELECT * FROM password_resets WHERE token_hash = ?', sha256(input.token));
    if (!row || row.used_at || row.expires_at < now()) throw bad('This reset link has expired. Please request a new one.');
    q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(input.password), row.user_id);
    q.run('UPDATE password_resets SET used_at = ? WHERE token_hash = ?', now(), row.token_hash);
    destroyUserSessions(row.user_id);
    return { ok: true };
  });

  r.put('/api/account/profile', ({ req, body }) => {
    const user = requireUser(req);
    const input = v(body).str('name', { label: 'Full name', required: true, min: 2, max: 100 }).email('email', { required: true }).phone('phone', { required: user.role === 'customer' }).done();
    const taken = q.get('SELECT 1 FROM users WHERE email = ? AND id <> ?', input.email, user.id);
    if (taken) throw bad('Another account uses this email', { email: 'Already in use' });
    q.run('UPDATE users SET name = ?, email = ?, phone = ? WHERE id = ?', input.name, input.email, input.phone, user.id);
    return { user: publicUser(q.get('SELECT * FROM users WHERE id = ?', user.id)) };
  });

  r.put('/api/account/password', ({ req, body }) => {
    const user = requireUser(req);
    rateLimit(`pw:${user.id}`, 10, 15 * 60_000);
    const row = q.get('SELECT password_hash FROM users WHERE id = ?', user.id);
    if (!verifyPassword(String(body.current || ''), row.password_hash)) throw bad('Current password is incorrect', { current: 'Incorrect password' });
    const input = v(body).password('password', { label: 'New password' }).done();
    q.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(input.password), user.id);
    destroyUserSessions(user.id, req);
    return { ok: true };
  });

  r.get('/api/account/addresses', ({ req }) => {
    const user = requireUser(req);
    return q.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', user.id);
  });

  r.post('/api/account/addresses', ({ req, body }) => {
    const user = requireUser(req);
    const a = addressInput(body);
    if (q.get('SELECT COUNT(*) AS n FROM addresses WHERE user_id = ?', user.id).n >= 10) throw bad('You can save up to 10 addresses');
    const first = !q.get('SELECT 1 FROM addresses WHERE user_id = ?', user.id);
    if (a.is_default) q.run('UPDATE addresses SET is_default = 0 WHERE user_id = ?', user.id);
    q.run('INSERT INTO addresses(user_id, label, name, phone, area, city, address_line, is_default, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      user.id, a.label, a.name, a.phone, a.area, a.city, a.address_line, a.is_default || first ? 1 : 0, now());
    return q.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', user.id);
  });

  r.put('/api/account/addresses/:id', ({ req, params, body }) => {
    const user = requireUser(req);
    const row = q.get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', Number(params.id), user.id);
    if (!row) throw notFound('Address not found');
    const a = addressInput(body);
    if (a.is_default) q.run('UPDATE addresses SET is_default = 0 WHERE user_id = ?', user.id);
    q.run('UPDATE addresses SET label=?, name=?, phone=?, area=?, city=?, address_line=?, is_default=? WHERE id=?',
      a.label, a.name, a.phone, a.area, a.city, a.address_line, a.is_default ? 1 : row.is_default, row.id);
    return q.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', user.id);
  });

  r.delete('/api/account/addresses/:id', ({ req, params }) => {
    const user = requireUser(req);
    const row = q.get('SELECT * FROM addresses WHERE id = ? AND user_id = ?', Number(params.id), user.id);
    if (!row) throw notFound('Address not found');
    q.run('DELETE FROM addresses WHERE id = ?', row.id);
    if (row.is_default) {
      const next = q.get('SELECT id FROM addresses WHERE user_id = ? ORDER BY id DESC LIMIT 1', user.id);
      if (next) q.run('UPDATE addresses SET is_default = 1 WHERE id = ?', next.id);
    }
    return q.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC', user.id);
  });

  r.get('/api/account/orders', ({ req }) => {
    const user = requireUser(req);
    const rows = q.all(
      `SELECT o.order_no, o.status, o.payment_status, o.payment_method, o.total, o.created_at,
              (SELECT SUM(qty) FROM order_items WHERE order_id = o.id) AS item_count,
              (SELECT image FROM order_items WHERE order_id = o.id ORDER BY id LIMIT 1) AS image
         FROM orders o WHERE o.user_id = ? ORDER BY o.id DESC LIMIT 200`, user.id);
    return rows.map((r) => ({ ...r, status_label: STATUSES[r.status] }));
  });
}
