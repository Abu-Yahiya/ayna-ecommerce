// Password hashing (scrypt), DB-backed sessions and route guards.
import crypto from 'node:crypto';
import { q, now } from './db.js';
import { HttpError, parseCookies, setCookie, clientIp } from './http.js';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const SESSION_COOKIE = 'sid';
const SESSION_DAYS = { customer: 30, admin: 7 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, N, r, p, saltB64, keyB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(keyB64, 'base64');
    const key = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: +N, r: +r, p: +p });
    return crypto.timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

// Used to keep login timing similar whether or not the account exists.
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));
export function burnPasswordCheck(password) { verifyPassword(password, DUMMY_HASH); }

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function createSession(req, res, user) {
  const token = randomToken();
  const days = SESSION_DAYS[user.role] || 30;
  const expires = new Date(Date.now() + days * 864e5);
  q.run(
    'INSERT INTO sessions(id, user_id, created_at, expires_at, ip, user_agent) VALUES (?,?,?,?,?,?)',
    sha256(token), user.id, now(), expires.toISOString(), clientIp(req), String(req.headers['user-agent'] || '').slice(0, 300),
  );
  q.run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), user.id);
  setCookie(res, SESSION_COOKIE, token, { maxAge: days * 86400 });
}

export function destroySession(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) q.run('DELETE FROM sessions WHERE id = ?', sha256(token));
  setCookie(res, SESSION_COOKIE, '', { maxAge: 0 });
}

export function destroyUserSessions(userId, exceptReq) {
  const keep = exceptReq ? parseCookies(exceptReq)[SESSION_COOKIE] : null;
  if (keep) q.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', userId, sha256(keep));
  else q.run('DELETE FROM sessions WHERE user_id = ?', userId);
}

/** Returns the logged-in user (without password hash) or null. */
export function currentUser(req) {
  if (req._user !== undefined) return req._user;
  const token = parseCookies(req)[SESSION_COOKIE];
  let user = null;
  if (token) {
    const row = q.get(
      `SELECT u.id, u.role, u.name, u.email, u.phone, u.is_active, u.created_at, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
      sha256(token),
    );
    if (row && row.is_active && row.expires_at > now()) {
      delete row.expires_at;
      user = row;
    }
  }
  req._user = user;
  return user;
}

export function requireUser(req) {
  const user = currentUser(req);
  if (!user) throw new HttpError(401, 'Please log in to continue');
  return user;
}

export function requireAdmin(req) {
  const user = currentUser(req);
  if (!user) throw new HttpError(401, 'Please log in to continue');
  if (user.role !== 'admin') throw new HttpError(403, 'You do not have access to this page');
  return user;
}

export function publicUser(u) {
  return u ? { id: u.id, role: u.role, name: u.name, email: u.email, phone: u.phone, created_at: u.created_at } : null;
}

// Periodically clear expired sessions and reset tokens.
setInterval(() => {
  try {
    q.run('DELETE FROM sessions WHERE expires_at < ?', now());
    q.run('DELETE FROM password_resets WHERE expires_at < ?', now());
  } catch { /* ignore */ }
}, 3600_000).unref();
