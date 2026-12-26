// Loads .env (if present) and exposes typed configuration.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile(path.join(ROOT, '.env'));

const env = process.env;
const bool = (v, d = false) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

export const config = {
  port: Number(env.PORT || 3000),
  host: env.HOST || '0.0.0.0',
  isProd: env.NODE_ENV === 'production',
  // Public URL of the site, used for payment callbacks and password reset links.
  baseUrl: (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  dbFile: path.resolve(ROOT, env.DB_FILE || 'data/index.db'),
  uploadDir: path.resolve(ROOT, env.UPLOAD_DIR || 'uploads'),
  backupDir: path.resolve(ROOT, env.BACKUP_DIR || 'backups'),
  cookieSecure: bool(env.COOKIE_SECURE, env.NODE_ENV === 'production'),
  trustProxy: bool(env.TRUST_PROXY, false),
  maxUploadBytes: Number(env.MAX_UPLOAD_MB || 6) * 1024 * 1024,
  sslcommerz: {
    storeId: env.SSLCZ_STORE_ID || '',
    storePassword: env.SSLCZ_STORE_PASSWORD || '',
    sandbox: bool(env.SSLCZ_SANDBOX, true),
    get enabled() { return Boolean(this.storeId && this.storePassword); },
    get apiBase() { return this.sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com'; },
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 465),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || env.SMTP_USER || '',
    get enabled() { return Boolean(this.host && this.user && this.pass); },
  },
};
