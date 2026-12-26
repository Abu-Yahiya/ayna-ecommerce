// Entry point: HTTP server, API routing, static files and security headers.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './src/config.js';
import './src/db.js';
import { Router } from './src/router.js';
import { HttpError, parseBody, sendJson, sendText } from './src/http.js';
import { currentUser, requireAdmin } from './src/auth.js';
import { ensureBaseData } from './scripts/base-data.js';
import registerPublic from './src/routes/public.js';
import registerAccount from './src/routes/account.js';
import registerAdmin from './src/routes/admin.js';
import registerPayment from './src/routes/payment.js';

ensureBaseData();

const router = new Router();
registerPublic(router);
registerAccount(router);
registerAdmin(router);
registerPayment(router);

const PUBLIC_DIR = path.join(ROOT, 'public');

// Clean URLs for storefront pages.
const PAGES = {
  '/': 'index.html',
  '/shop': 'shop.html',
  '/product': 'product.html',
  '/cart': 'cart.html',
  '/checkout': 'checkout.html',
  '/order': 'order.html',
  '/track': 'track.html',
  '/login': 'login.html',
  '/register': 'register.html',
  '/forgot-password': 'forgot.html',
  '/reset-password': 'reset.html',
  '/account': 'account.html',
  '/page': 'page.html',
  '/admin': 'admin/index.html',
  '/admin/login': 'admin/login.html',
  '/admin/invoice': 'admin/invoice.html',
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self'",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};
if (config.isProd && config.cookieSecure) SECURITY_HEADERS['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';

function serveFile(req, res, filePath, { cache = 'no-cache' } = {}) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return notFoundPage(req, res);
    const ext = path.extname(filePath).toLowerCase();
    const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;
    if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': cache,
      ETag: etag,
    };
    // Uploaded SVGs could carry scripts; force them to render as images only.
    if (ext === '.svg') headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

function notFoundPage(req, res) {
  const file = path.join(PUBLIC_DIR, '404.html');
  if (req.headers.accept?.includes('text/html') && fs.existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(file).pipe(res);
  }
  sendText(res, 404, 'Not found');
}

function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  return p.startsWith(base + path.sep) ? p : null;
}

// Blocks cross-site form/fetch posts to the JSON API (CSRF defence in addition to SameSite cookies).
function checkSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  try {
    if (new URL(origin).host !== host) throw new HttpError(403, 'Cross-site request blocked');
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(403, 'Cross-site request blocked');
  }
}

async function handleRoute(req, res, url) {
  const match = router.match(req.method, url.pathname);
  if (!match) return false;
  if (match.methodNotAllowed) throw new HttpError(405, 'Method not allowed');
  const { route, params } = match;
  const isApi = url.pathname.startsWith('/api/');
  const mutating = !['GET', 'HEAD'].includes(req.method);
  if (isApi && mutating) {
    checkSameOrigin(req);
    const type = (req.headers['content-type'] || '').split(';')[0].trim();
    if (type !== 'application/json') throw new HttpError(415, 'Send JSON');
  }
  let user = null;
  if (url.pathname.startsWith('/api/admin/')) user = requireAdmin(req);
  const body = mutating ? await parseBody(req, route.opts.limit || 256 * 1024) : {};
  const result = await route.handler({ req, res, params, query: url.searchParams, body, user: user || currentUser(req) });
  if (!res.headersSent && !res.writableEnded) sendJson(res, 200, result ?? { ok: true });
  return true;
}

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return sendText(res, 400, 'Bad request');
  }
  try {
    if (await handleRoute(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) throw new HttpError(404, 'Not found');
    if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Method not allowed');

    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return sendText(res, 400, 'Bad request'); }

    if (pathname.startsWith('/uploads/')) {
      const file = safeJoin(config.uploadDir, pathname.slice('/uploads/'.length));
      return file ? serveFile(req, res, file, { cache: 'public, max-age=31536000, immutable' }) : notFoundPage(req, res);
    }
    const clean = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
    if (PAGES[clean]) {
      // Keep the admin shell away from non-admins (the API is protected regardless).
      if (clean === '/admin' || clean === '/admin/invoice') {
        const u = currentUser(req);
        if (!u || u.role !== 'admin') { res.writeHead(303, { Location: '/admin/login' }); return res.end(); }
      }
      return serveFile(req, res, path.join(PUBLIC_DIR, PAGES[clean]));
    }
    if (pathname.endsWith('.html') && !pathname.startsWith('/admin/')) return notFoundPage(req, res);
    if (pathname.startsWith('/admin/') && pathname.endsWith('.html')) return notFoundPage(req, res);
    const file = safeJoin(PUBLIC_DIR, pathname.slice(1));
    if (!file) return notFoundPage(req, res);
    const longCache = pathname.startsWith('/assets/fonts/') || pathname.startsWith('/assets/img/');
    return serveFile(req, res, file, { cache: longCache ? 'public, max-age=604800' : 'no-cache' });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) console.error(err);
    if (res.headersSent) return res.end();
    if (url.pathname.startsWith('/api/') || req.headers['content-type']?.includes('json')) {
      return sendJson(res, status, { error: status === 500 ? 'Something went wrong on our side. Please try again.' : err.message, fields: err.fields });
    }
    return sendText(res, status, status === 500 ? 'Something went wrong' : err.message);
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
server.listen(config.port, config.host, () => {
  console.log(`Store running at ${config.baseUrl}  (database: ${path.relative(ROOT, config.dbFile)})`);
  console.log(`Admin dashboard: ${config.baseUrl}/admin`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close();
    process.exit(0);
  });
}
