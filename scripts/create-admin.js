// Creates an admin account or resets an admin's password.
//   npm run create-admin -- owner@example.com "a-strong-password" "Owner name"
import { q, now } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const [email, password, name = 'Store admin'] = process.argv.slice(2);
if (!email || !password) {
  console.log('Usage: npm run create-admin -- <email> <password> [name]');
  process.exit(1);
}
if (password.length < 10) {
  console.log('Use a password of at least 10 characters for the admin account.');
  process.exit(1);
}
const existing = q.get('SELECT * FROM users WHERE email = ?', email.toLowerCase());
if (existing) {
  q.run("UPDATE users SET password_hash = ?, role = 'admin', is_active = 1 WHERE id = ?", hashPassword(password), existing.id);
  q.run('DELETE FROM sessions WHERE user_id = ?', existing.id);
  console.log(`Updated ${email}: role admin, password reset.`);
} else {
  q.run('INSERT INTO users(role, name, email, phone, password_hash, created_at) VALUES (?,?,?,?,?,?)', 'admin', name, email.toLowerCase(), '', hashPassword(password), now());
  console.log(`Created admin ${email}.`);
}
