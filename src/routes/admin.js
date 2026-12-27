// Admin API. Every route here requires an admin session (enforced in server.js).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { q, tx, now } from '../db.js';
import { bad, notFound, sendText } from '../http.js';
import { v, slugify, normalizePhone } from '../validate.js';
import { config } from '../config.js';
import { getSettings, saveSettings } from '../settings.js';
import { listCategories, cleanAttributes, serializeVariant, ATTRIBUTE_FIELDS } from '../catalog.js';
import { STATUSES, PAYMENT_STATUSES, TRANSITIONS, changeStatus, loadOrder, addEvent, adjustStock } from '../orders.js';
import { sslEnabled } from '../sslcommerz.js';

const COUNTED = "('confirmed','processing','packed','shipped','delivered')";
const DHAKA = "'+6 hours'";

function uniqueSlug(table, base, exceptId) {
  let slug = slugify(base);
  let n = 1;
  while (q.get(`SELECT 1 FROM ${table} WHERE slug = ? AND id <> ?`, slug, exceptId || 0)) slug = `${slugify(base)}-${++n}`;
  return slug;
}

function csv(rows, columns) {
  const esc = (x) => {
    const s = x === null || x === undefined ? '' : String(x);
    // Prevent formula injection in spreadsheet apps.
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const head = columns.map((c) => esc(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(',')).join('\r\n');
  return '﻿' + head + '\r\n' + body + '\r\n';
}

function sendCsv(res, name, text) {
  sendText(res, 200, text, 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
}

// ---------- Uploads ----------
function saveImage(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw bad('Upload a JPG, PNG or WebP image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > config.maxUploadBytes) throw bad(`Image is larger than ${Math.round(config.maxUploadBytes / 1048576)} MB`);
  // Check magic bytes; do not trust the declared type.
  let ext = null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ext = 'jpg';
  else if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ext = 'png';
  else if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') ext = 'webp';
  if (!ext) throw bad('This file is not a valid image');
  const d = new Date();
  const dir = path.join(config.uploadDir, 'products', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  fs.mkdirSync(dir, { recursive: true });
  const name = `${crypto.randomBytes(10).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf);
  return '/uploads/' + path.relative(config.uploadDir, path.join(dir, name)).split(path.sep).join('/');
}

const isUploadPath = (p) => typeof p === 'string' && /^\/uploads\/[\w\-/]+\.(jpg|jpeg|png|webp|svg)$/.test(p) && !p.includes('..');

// ---------- Products ----------
function productInput(body) {
  const base = v(body)
    .str('name', { label: 'Product name', required: true, max: 160 })
    .str('slug', { max: 90 })
    .int('category_id', { label: 'Category', required: true, min: 1 })
    .int('brand_id', { min: 1 })
    .str('brand_name', { max: 80 })
    .str('short_description', { max: 300 })
    .str('description', { max: 10000 })
    .str('variant_name', { max: 40 })
    .bool('is_featured')
    .bool('is_active')
    .done();
  if (!q.get('SELECT 1 FROM categories WHERE id = ?', base.category_id)) throw bad('Choose a category', { category_id: 'Choose a category' });

  const images = (Array.isArray(body.images) ? body.images : []).slice(0, 12)
    .filter((i) => isUploadPath(i?.path))
    .map((i, idx) => ({ path: i.path, alt: String(i.alt || '').slice(0, 160), sort_order: idx }));

  const rawVariants = Array.isArray(body.variants) ? body.variants.slice(0, 40) : [];
  if (!rawVariants.length) throw bad('Add at least one price / variant');
  const variants = rawVariants.map((rv, idx) => {
    const x = v(rv)
      .int('id', { min: 1 })
      .str('label', { max: 60 })
      .str('sku', { max: 60 })
      .int('price', { label: 'Price', required: true, min: 0, max: 10_000_000 })
      .int('sale_price', { label: 'Sale price', min: 0, max: 10_000_000 })
      .int('stock', { label: 'Stock', min: 0, max: 1_000_000, def: 0 })
      .int('low_stock_threshold', { min: 0, max: 100000 })
      .str('batch_no', { max: 60 })
      .str('image', { max: 200 })
      .str('expiry_date', { max: 10, pattern: /^\d{4}-\d{2}-\d{2}$/, patternMsg: 'Expiry date must be a date' })
      .done();
    x.is_active = rv.is_active === undefined ? 1 : (rv.is_active ? 1 : 0);
    x.sort_order = idx;
    if (x.sale_price !== null && x.sale_price >= x.price) x.sale_price = null;
    if (rawVariants.length > 1 && !x.label) throw bad(`Variant ${idx + 1} needs a name, e.g. "100 ml"`);
    x.sku = x.sku || null;
    x.image = isUploadPath(x.image) ? x.image : '';
    return x;
  });
  const skus = variants.map((x) => x.sku).filter(Boolean);
  if (new Set(skus).size !== skus.length) throw bad('Each variant needs a different SKU');
  return { ...base, images, variants };
}

function saveProduct(input, id, adminId, attributesRaw) {
  return tx(() => {
    const cat = q.get('SELECT kind FROM categories WHERE id = ?', input.category_id);
    const attributes = JSON.stringify(cleanAttributes(cat.kind, attributesRaw));
    let brandId = input.brand_id || null;
    if (!brandId && input.brand_name) {
      const existing = q.get('SELECT id FROM brands WHERE name = ?', input.brand_name);
      brandId = existing ? existing.id : Number(q.run('INSERT INTO brands(name, slug) VALUES (?, ?)', input.brand_name, uniqueSlug('brands', input.brand_name)).lastInsertRowid);
    }
    const slug = uniqueSlug('products', input.slug || input.name, id);
    const t = now();
    if (id) {
      q.run(`UPDATE products SET name=?, slug=?, category_id=?, brand_id=?, short_description=?, description=?, attributes=?, variant_name=?,
             is_featured=?, is_active=?, updated_at=? WHERE id=?`,
        input.name, slug, input.category_id, brandId, input.short_description, input.description, attributes, input.variant_name,
        input.is_featured ? 1 : 0, input.is_active ? 1 : 0, t, id);
    } else {
      id = Number(q.run(`INSERT INTO products(name, slug, category_id, brand_id, short_description, description, attributes, variant_name,
             is_featured, is_active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        input.name, slug, input.category_id, brandId, input.short_description, input.description, attributes, input.variant_name,
        input.is_featured ? 1 : 0, input.is_active ? 1 : 0, t, t).lastInsertRowid);
    }

    q.run('DELETE FROM product_images WHERE product_id = ?', id);
    for (const img of input.images) q.run('INSERT INTO product_images(product_id, path, alt, sort_order) VALUES (?,?,?,?)', id, img.path, img.alt, img.sort_order);

    const existing = new Map(q.all('SELECT * FROM variants WHERE product_id = ?', id).map((x) => [x.id, x]));
    const kept = new Set();
    for (const x of input.variants) {
      if (x.sku) {
        const clash = q.get('SELECT 1 FROM variants WHERE sku = ? AND id <> ?', x.sku, x.id || 0);
        if (clash) throw bad(`SKU "${x.sku}" is already used by another product`);
      }
      const old = x.id && existing.get(x.id);
      if (old) {
        kept.add(old.id);
        q.run(`UPDATE variants SET label=?, sku=?, price=?, sale_price=?, low_stock_threshold=?, batch_no=?, expiry_date=?, is_active=?, sort_order=?, image=? WHERE id=?`,
          x.label, x.sku, x.price, x.sale_price, x.low_stock_threshold, x.batch_no, x.expiry_date, x.is_active, x.sort_order, x.image, old.id);
        if (x.stock !== null && x.stock !== old.stock) {
          adjustStock(old.id, x.stock - old.stock, 'manual', { userId: adminId, note: 'Edited on product form' });
        }
      } else {
        const vid = Number(q.run(`INSERT INTO variants(product_id, label, sku, price, sale_price, stock, low_stock_threshold, batch_no, expiry_date, is_active, sort_order, image)
          VALUES (?,?,?,?,?,0,?,?,?,?,?,?)`, id, x.label, x.sku, x.price, x.sale_price, x.low_stock_threshold, x.batch_no, x.expiry_date, x.is_active, x.sort_order, x.image).lastInsertRowid);
        kept.add(vid);
        if (x.stock > 0) adjustStock(vid, x.stock, 'restock', { userId: adminId, note: 'Opening stock' });
      }
    }
    for (const old of existing.values()) {
      if (kept.has(old.id)) continue;
      const used = q.get('SELECT 1 FROM order_items WHERE variant_id = ? LIMIT 1', old.id);
      if (used) q.run('UPDATE variants SET is_active = 0 WHERE id = ?', old.id);
      else q.run('DELETE FROM variants WHERE id = ?', old.id);
    }
    return id;
  });
}

function adminProduct(id) {
  const p = q.get('SELECT * FROM products WHERE id = ?', id);
  if (!p) return null;
  let attributes = {};
  try { attributes = JSON.parse(p.attributes || '{}'); } catch { /* ignore */ }
  return {
    ...p,
    attributes,
    is_featured: !!p.is_featured,
    is_active: !!p.is_active,
    images: q.all('SELECT path, alt FROM product_images WHERE product_id = ? ORDER BY sort_order, id', id),
    variants: q.all('SELECT * FROM variants WHERE product_id = ? ORDER BY sort_order, id', id).map((x) => serializeVariant(x, { admin: true })),
    brand_name: p.brand_id ? q.get('SELECT name FROM brands WHERE id = ?', p.brand_id)?.name : '',
  };
}

// ---------- Customers ----------
function customerRows() {
  const users = q.all("SELECT id, name, email, phone, created_at, last_login_at, is_active FROM users WHERE role = 'customer'");
  const agg = q.all(`
    SELECT phone, MAX(customer_name) AS name, MAX(email) AS email, MAX(user_id) AS user_id, COUNT(*) AS orders,
           SUM(CASE WHEN status IN ${COUNTED} THEN total ELSE 0 END) AS spent,
           SUM(CASE WHEN status IN ${COUNTED} THEN 1 ELSE 0 END) AS completed,
           MIN(created_at) AS first_order, MAX(created_at) AS last_order, MAX(city) AS city
      FROM orders GROUP BY phone`);
  const byPhone = new Map(agg.map((a) => [a.phone, a]));
  const out = [];
  const seen = new Set();
  for (const u of users) {
    const a = u.phone ? byPhone.get(u.phone) : null;
    if (a) seen.add(u.phone);
    out.push({
      key: u.phone || `u${u.id}`, user_id: u.id, registered: true, active: !!u.is_active, name: u.name, email: u.email, phone: u.phone || '',
      city: a?.city || '', orders: a?.orders || 0, completed: a?.completed || 0, spent: a?.spent || 0,
      first_order: a?.first_order || null, last_order: a?.last_order || null, joined: u.created_at,
    });
  }
  for (const a of agg) {
    if (seen.has(a.phone)) continue;
    out.push({
      key: a.phone, user_id: null, registered: false, name: a.name, email: a.email || '', phone: a.phone, city: a.city || '',
      orders: a.orders, completed: a.completed, spent: a.spent, first_order: a.first_order, last_order: a.last_order, joined: a.first_order,
    });
  }
  return out;
}

export default function register(r) {
  // ---------- Dashboard ----------
  r.get('/api/admin/dashboard', ({ query }) => {
    const days = Math.min(Math.max(Number(query.get('days')) || 30, 7), 365);
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const threshold = getSettings().low_stock_threshold;
    const totals = q.get(`
      SELECT (SELECT COALESCE(SUM(total),0) FROM orders WHERE status IN ${COUNTED}) AS sales_all,
             (SELECT COALESCE(SUM(total),0) FROM orders WHERE status IN ${COUNTED} AND created_at >= ?) AS sales_period,
             (SELECT COUNT(*) FROM orders WHERE created_at >= ?) AS orders_period,
             (SELECT COUNT(*) FROM orders) AS orders_all,
             (SELECT COUNT(*) FROM orders WHERE status = 'pending') AS pending,
             (SELECT COUNT(*) FROM orders WHERE status IN ('confirmed','processing','packed')) AS to_ship,
             (SELECT COUNT(*) FROM users WHERE role = 'customer') AS registered_customers,
             (SELECT COUNT(DISTINCT phone) FROM orders) AS ordering_customers,
             (SELECT COUNT(*) FROM products WHERE is_active = 1) AS products_active,
             (SELECT COUNT(*) FROM products) AS products_all`, since, since);
    const series = q.all(`
      SELECT date(created_at, ${DHAKA}) AS day, COUNT(*) AS orders,
             SUM(CASE WHEN status IN ${COUNTED} THEN total ELSE 0 END) AS sales
        FROM orders WHERE created_at >= ? GROUP BY day ORDER BY day`, since);
    const lowStock = q.all(`
      SELECT v.id, v.label, v.sku, v.stock, COALESCE(v.low_stock_threshold, ?) AS threshold, p.id AS product_id, p.name
        FROM variants v JOIN products p ON p.id = v.product_id
       WHERE v.is_active = 1 AND p.is_active = 1 AND v.stock <= COALESCE(v.low_stock_threshold, ?)
       ORDER BY v.stock ASC, p.name LIMIT 12`, threshold, threshold);
    const recent = q.all(`SELECT order_no, customer_name, total, status, payment_status, payment_method, created_at FROM orders ORDER BY id DESC LIMIT 8`)
      .map((o) => ({ ...o, status_label: STATUSES[o.status] }));
    const best = q.all(`
      SELECT oi.product_id, oi.product_name AS name, SUM(oi.qty) AS qty, SUM(oi.line_total) AS revenue
        FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status IN ${COUNTED} AND o.created_at >= ?
       GROUP BY oi.product_id ORDER BY qty DESC LIMIT 6`, since);
    return { days, totals, series, low_stock: lowStock, recent_orders: recent, best_sellers: best, sample_notice: getSettings().show_sample_notice };
  });

  r.post('/api/admin/uploads', ({ body }) => ({ path: saveImage(body.data) }), { limit: config.maxUploadBytes * 1.4 + 1024 });

  r.get('/api/admin/meta', () => ({
    statuses: STATUSES,
    payment_statuses: PAYMENT_STATUSES,
    transitions: TRANSITIONS,
    attribute_fields: ATTRIBUTE_FIELDS,
    categories: listCategories({ admin: true }),
    brands: q.all('SELECT * FROM brands ORDER BY name COLLATE NOCASE'),
    currency: getSettings().currency_symbol,
    low_stock_threshold: getSettings().low_stock_threshold,
  }));

  // ---------- Products ----------
  r.get('/api/admin/products', ({ query }) => {
    const where = ['1=1'];
    const params = [];
    const term = (query.get('q') || '').trim();
    if (term) {
      const like = `%${term}%`;
      where.push('(p.name LIKE ? OR b.name LIKE ? OR EXISTS (SELECT 1 FROM variants x WHERE x.product_id = p.id AND x.sku LIKE ?))');
      params.push(like, like, like);
    }
    if (query.get('category')) { where.push('p.category_id = ?'); params.push(Number(query.get('category'))); }
    const status = query.get('status');
    if (status === 'active') where.push('p.is_active = 1');
    if (status === 'hidden') where.push('p.is_active = 0');
    if (status === 'featured') where.push('p.is_featured = 1');
    const threshold = getSettings().low_stock_threshold;
    if (status === 'low') { where.push('EXISTS (SELECT 1 FROM variants x WHERE x.product_id = p.id AND x.is_active = 1 AND x.stock <= COALESCE(x.low_stock_threshold, ?))'); params.push(threshold); }
    if (status === 'out') where.push('NOT EXISTS (SELECT 1 FROM variants x WHERE x.product_id = p.id AND x.is_active = 1 AND x.stock > 0)');
    const page = Math.max(Number(query.get('page')) || 1, 1);
    const limit = 30;
    const sql = `FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id WHERE ${where.join(' AND ')}`;
    const total = q.get(`SELECT COUNT(*) AS n ${sql}`, ...params).n;
    const items = q.all(`
      SELECT p.id, p.name, p.slug, p.is_active, p.is_featured, p.sold_count, p.updated_at, c.name AS category, b.name AS brand,
             (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image,
             (SELECT MIN(CASE WHEN sale_price IS NOT NULL AND sale_price < price THEN sale_price ELSE price END) FROM variants x WHERE x.product_id = p.id AND x.is_active = 1) AS price,
             (SELECT COALESCE(SUM(stock),0) FROM variants x WHERE x.product_id = p.id AND x.is_active = 1) AS stock,
             (SELECT COUNT(*) FROM variants x WHERE x.product_id = p.id AND x.is_active = 1) AS variant_count,
             (SELECT COUNT(*) FROM variants x WHERE x.product_id = p.id AND x.is_active = 1 AND x.stock <= COALESCE(x.low_stock_threshold, ?)) AS low_variants
        ${sql} ORDER BY p.updated_at DESC, p.id DESC LIMIT ? OFFSET ?`, threshold, ...params, limit, (page - 1) * limit);
    return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
  });

  r.get('/api/admin/products/:id', ({ params }) => {
    const p = adminProduct(Number(params.id));
    if (!p) throw notFound('Product not found');
    return p;
  });

  r.post('/api/admin/products', ({ body, user }) => {
    const input = productInput(body);
    return adminProduct(saveProduct(input, null, user.id, body.attributes));
  });

  r.put('/api/admin/products/:id', ({ params, body, user }) => {
    const id = Number(params.id);
    if (!q.get('SELECT 1 FROM products WHERE id = ?', id)) throw notFound('Product not found');
    const input = productInput(body);
    return adminProduct(saveProduct(input, id, user.id, body.attributes));
  });

  r.put('/api/admin/products/:id/flags', ({ params, body }) => {
    const id = Number(params.id);
    if (!q.get('SELECT 1 FROM products WHERE id = ?', id)) throw notFound('Product not found');
    if ('is_active' in body) q.run('UPDATE products SET is_active = ?, updated_at = ? WHERE id = ?', body.is_active ? 1 : 0, now(), id);
    if ('is_featured' in body) q.run('UPDATE products SET is_featured = ?, updated_at = ? WHERE id = ?', body.is_featured ? 1 : 0, now(), id);
    return { ok: true };
  });

  r.delete('/api/admin/products/:id', ({ params }) => {
    const id = Number(params.id);
    if (!q.get('SELECT 1 FROM products WHERE id = ?', id)) throw notFound('Product not found');
    if (q.get('SELECT 1 FROM order_items WHERE product_id = ? LIMIT 1', id)) {
      q.run('UPDATE products SET is_active = 0, updated_at = ? WHERE id = ?', now(), id);
      return { archived: true, message: 'This product has orders, so it was hidden from the shop instead of deleted.' };
    }
    q.run('DELETE FROM products WHERE id = ?', id);
    return { deleted: true };
  });

  // ---------- Categories & brands ----------
  r.get('/api/admin/categories', () => listCategories({ admin: true }));
  const categoryInput = (body) => v(body)
    .str('name', { label: 'Name', required: true, max: 80 })
    .str('slug', { max: 90 })
    .oneOf('kind', ['perfume', 'cosmetic', 'electronic', 'general'], { label: 'Type' })
    .str('description', { max: 300 })
    .int('sort_order', { min: 0, max: 9999, def: 0 })
    .bool('is_active')
    .done();
  r.post('/api/admin/categories', ({ body }) => {
    const c = categoryInput(body);
    const image = isUploadPath(body.image) ? body.image : null;
    q.run('INSERT INTO categories(name, slug, kind, description, image, sort_order, is_active) VALUES (?,?,?,?,?,?,?)',
      c.name, uniqueSlug('categories', c.slug || c.name), c.kind, c.description, image, c.sort_order, c.is_active ? 1 : 0);
    return listCategories({ admin: true });
  });
  r.put('/api/admin/categories/:id', ({ params, body }) => {
    const id = Number(params.id);
    if (!q.get('SELECT 1 FROM categories WHERE id = ?', id)) throw notFound('Category not found');
    const c = categoryInput(body);
    const image = isUploadPath(body.image) ? body.image : null;
    q.run('UPDATE categories SET name=?, slug=?, kind=?, description=?, image=?, sort_order=?, is_active=? WHERE id=?',
      c.name, uniqueSlug('categories', c.slug || c.name, id), c.kind, c.description, image, c.sort_order, c.is_active ? 1 : 0, id);
    return listCategories({ admin: true });
  });
  r.delete('/api/admin/categories/:id', ({ params }) => {
    const id = Number(params.id);
    const n = q.get('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', id).n;
    if (n) throw bad(`Move or delete the ${n} product${n === 1 ? '' : 's'} in this category first`);
    q.run('DELETE FROM categories WHERE id = ?', id);
    return listCategories({ admin: true });
  });

  const brandsList = () => q.all('SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id) AS product_count FROM brands b ORDER BY name COLLATE NOCASE');
  r.get('/api/admin/brands', brandsList);
  r.post('/api/admin/brands', ({ body }) => {
    const b = v(body).str('name', { label: 'Brand name', required: true, max: 80 }).done();
    if (q.get('SELECT 1 FROM brands WHERE name = ?', b.name)) throw bad('This brand already exists');
    q.run('INSERT INTO brands(name, slug) VALUES (?, ?)', b.name, uniqueSlug('brands', b.name));
    return brandsList();
  });
  r.put('/api/admin/brands/:id', ({ params, body }) => {
    const id = Number(params.id);
    const b = v(body).str('name', { label: 'Brand name', required: true, max: 80 }).bool('is_active').done();
    if (q.get('SELECT 1 FROM brands WHERE name = ? AND id <> ?', b.name, id)) throw bad('Another brand has this name');
    q.run('UPDATE brands SET name = ?, slug = ?, is_active = ? WHERE id = ?', b.name, uniqueSlug('brands', b.name, id), b.is_active ? 1 : 0, id);
    return brandsList();
  });
  r.delete('/api/admin/brands/:id', ({ params }) => {
    q.run('UPDATE products SET brand_id = NULL WHERE brand_id = ?', Number(params.id));
    q.run('DELETE FROM brands WHERE id = ?', Number(params.id));
    return brandsList();
  });

  // ---------- Inventory ----------
  r.get('/api/admin/inventory', ({ query }) => {
    const threshold = getSettings().low_stock_threshold;
    const where = ['v.is_active = 1'];
    const params = [];
    const term = (query.get('q') || '').trim();
    if (term) { where.push('(p.name LIKE ? OR v.sku LIKE ? OR v.label LIKE ? OR v.batch_no LIKE ?)'); params.push(...Array(4).fill(`%${term}%`)); }
    const filter = query.get('filter');
    if (filter === 'low') { where.push('v.stock > 0 AND v.stock <= COALESCE(v.low_stock_threshold, ?)'); params.push(threshold); }
    if (filter === 'out') where.push('v.stock <= 0');
    if (filter === 'expiring') { where.push("v.expiry_date <> '' AND v.expiry_date <= date('now', '+90 days')"); }
    if (query.get('category')) { where.push('p.category_id = ?'); params.push(Number(query.get('category'))); }
    const rows = q.all(`
      SELECT v.id, v.label, v.sku, v.stock, v.batch_no, v.expiry_date, COALESCE(v.low_stock_threshold, ?) AS threshold,
             CASE WHEN v.sale_price IS NOT NULL AND v.sale_price < v.price THEN v.sale_price ELSE v.price END AS price,
             p.id AS product_id, p.name AS product_name, p.is_active AS product_active, c.name AS category,
             (SELECT COALESCE(SUM(oi.qty),0) FROM order_items oi JOIN orders o ON o.id = oi.order_id
               WHERE oi.variant_id = v.id AND o.status = 'pending') AS reserved
        FROM variants v JOIN products p ON p.id = v.product_id LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${where.join(' AND ')} ORDER BY (v.stock <= COALESCE(v.low_stock_threshold, ?)) DESC, p.name COLLATE NOCASE, v.sort_order LIMIT 500`,
      threshold, ...params, threshold);
    const summary = q.get(`
      SELECT COUNT(*) AS variants, COALESCE(SUM(MAX(v.stock,0)),0) AS units,
             COALESCE(SUM(MAX(v.stock,0) * CASE WHEN v.sale_price IS NOT NULL AND v.sale_price < v.price THEN v.sale_price ELSE v.price END),0) AS retail_value,
             SUM(CASE WHEN v.stock <= 0 THEN 1 ELSE 0 END) AS out_of_stock,
             SUM(CASE WHEN v.stock > 0 AND v.stock <= COALESCE(v.low_stock_threshold, ?) THEN 1 ELSE 0 END) AS low
        FROM variants v JOIN products p ON p.id = v.product_id WHERE v.is_active = 1`, threshold);
    return { items: rows, summary };
  });

  r.post('/api/admin/inventory/:id/adjust', ({ params, body, user }) => {
    const id = Number(params.id);
    const variant = q.get('SELECT * FROM variants WHERE id = ?', id);
    if (!variant) throw notFound('Variant not found');
    const input = v(body)
      .oneOf('mode', ['add', 'remove', 'set'], { label: 'Adjustment' })
      .int('qty', { label: 'Quantity', required: true, min: 0, max: 1_000_000 })
      .oneOf('reason', ['restock', 'manual', 'damage', 'return', 'correction', 'expired'], { label: 'Reason' })
      .str('note', { max: 300 })
      .str('batch_no', { max: 60 })
      .str('image', { max: 200 })
      .str('expiry_date', { max: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ })
      .done();
    let change = input.mode === 'add' ? input.qty : input.mode === 'remove' ? -input.qty : input.qty - variant.stock;
    if (variant.stock + change < 0) throw bad(`Only ${variant.stock} in stock`);
    if (change === 0 && !input.batch_no && !input.expiry_date) throw bad('Nothing to change');
    tx(() => {
      if (change !== 0) adjustStock(id, change, input.reason, { userId: user.id, note: input.note });
      if (input.batch_no) q.run('UPDATE variants SET batch_no = ? WHERE id = ?', input.batch_no, id);
      if (input.expiry_date) q.run('UPDATE variants SET expiry_date = ? WHERE id = ?', input.expiry_date, id);
    });
    return { stock: q.get('SELECT stock FROM variants WHERE id = ?', id).stock };
  });

  r.get('/api/admin/inventory/movements', ({ query }) => {
    const where = ['1=1'];
    const params = [];
    if (query.get('variant')) { where.push('m.variant_id = ?'); params.push(Number(query.get('variant'))); }
    if (query.get('product')) { where.push('v.product_id = ?'); params.push(Number(query.get('product'))); }
    if (query.get('reason')) { where.push('m.reason = ?'); params.push(query.get('reason')); }
    return q.all(`
      SELECT m.*, v.label, v.sku, p.name AS product_name, u.name AS by_name, o.order_no
        FROM stock_movements m JOIN variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id
        LEFT JOIN users u ON u.id = m.user_id LEFT JOIN orders o ON o.id = m.order_id
       WHERE ${where.join(' AND ')} ORDER BY m.id DESC LIMIT 300`, ...params);
  });

  // ---------- Orders ----------
  function orderFilters(query) {
    const where = ['1=1'];
    const params = [];
    const term = (query.get('q') || '').trim().replace(/^#/, '');
    if (term) {
      const phone = normalizePhone(term);
      where.push('(o.order_no = ? OR o.customer_name LIKE ? OR o.phone LIKE ? OR o.email LIKE ?)');
      params.push(term, `%${term}%`, `%${phone || term}%`, `%${term}%`);
    }
    const status = query.get('status');
    if (status === 'open') where.push("o.status IN ('pending','confirmed','processing','packed','shipped')");
    else if (status && STATUSES[status]) { where.push('o.status = ?'); params.push(status); }
    if (query.get('payment') && PAYMENT_STATUSES[query.get('payment')]) { where.push('o.payment_status = ?'); params.push(query.get('payment')); }
    if (['cod', 'sslcommerz'].includes(query.get('method'))) { where.push('o.payment_method = ?'); params.push(query.get('method')); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(query.get('from') || '')) { where.push(`date(o.created_at, ${DHAKA}) >= ?`); params.push(query.get('from')); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(query.get('to') || '')) { where.push(`date(o.created_at, ${DHAKA}) <= ?`); params.push(query.get('to')); }
    if (query.get('phone')) { where.push('o.phone = ?'); params.push(query.get('phone')); }
    return { sql: where.join(' AND '), params };
  }

  r.get('/api/admin/orders', ({ query }) => {
    const { sql, params } = orderFilters(query);
    const page = Math.max(Number(query.get('page')) || 1, 1);
    const limit = 30;
    const total = q.get(`SELECT COUNT(*) AS n FROM orders o WHERE ${sql}`, ...params).n;
    const items = q.all(`
      SELECT o.order_no, o.customer_name, o.phone, o.city, o.area, o.total, o.status, o.payment_status, o.payment_method, o.created_at,
             (SELECT SUM(qty) FROM order_items WHERE order_id = o.id) AS item_count
        FROM orders o WHERE ${sql} ORDER BY o.id DESC LIMIT ? OFFSET ?`, ...params, limit, (page - 1) * limit)
      .map((o) => ({ ...o, status_label: STATUSES[o.status], payment_status_label: PAYMENT_STATUSES[o.payment_status] }));
    const counts = Object.fromEntries(q.all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').map((x) => [x.status, x.n]));
    return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)), counts };
  });

  r.get('/api/admin/orders.csv', ({ res, query }) => {
    const { sql, params } = orderFilters(query);
    const rows = q.all(`SELECT o.*, (SELECT GROUP_CONCAT(product_name || CASE WHEN variant_label <> '' THEN ' (' || variant_label || ')' ELSE '' END || ' x' || qty, '; ') FROM order_items WHERE order_id = o.id) AS items
                          FROM orders o WHERE ${sql} ORDER BY o.id DESC`, ...params);
    sendCsv(res, `orders-${new Date().toISOString().slice(0, 10)}.csv`, csv(rows, [
      { label: 'Order', key: 'order_no' }, { label: 'Date', value: (o) => o.created_at.replace('T', ' ').slice(0, 16) + ' UTC' },
      { label: 'Customer', key: 'customer_name' }, { label: 'Phone', key: 'phone' }, { label: 'Email', key: 'email' },
      { label: 'Area', value: (o) => (o.area === 'dhaka' ? 'Inside Dhaka' : 'Outside Dhaka') }, { label: 'City', key: 'city' }, { label: 'Address', key: 'address_line' },
      { label: 'Items', key: 'items' }, { label: 'Subtotal', key: 'subtotal' }, { label: 'Delivery', key: 'delivery_fee' }, { label: 'Total', key: 'total' },
      { label: 'Payment method', value: (o) => (o.payment_method === 'cod' ? 'Cash on delivery' : 'SSLCommerz') },
      { label: 'Payment status', value: (o) => PAYMENT_STATUSES[o.payment_status] }, { label: 'Status', value: (o) => STATUSES[o.status] },
      { label: 'Courier', key: 'courier' }, { label: 'Tracking', key: 'tracking_code' },
    ]));
  });

  const orderById = (no) => {
    const o = loadOrder('order_no = ?', no, { admin: true });
    if (!o) throw notFound('Order not found');
    return o;
  };
  r.get('/api/admin/orders/:no', ({ params }) => {
    const o = orderById(params.no);
    o.customer_history = q.get(`SELECT COUNT(*) AS orders, SUM(CASE WHEN status IN ${COUNTED} THEN total ELSE 0 END) AS spent FROM orders WHERE phone = ?`, o.phone);
    return o;
  });

  r.post('/api/admin/orders/:no/status', ({ params, body, user }) => {
    const o = orderById(params.no);
    const input = v(body).oneOf('status', Object.keys(STATUSES), { label: 'Status' }).str('note', { max: 500 }).bool('restock').done();
    changeStatus(o.id, input.status, { note: input.note, restock: input.restock, userId: user.id });
    return orderById(params.no);
  });

  r.put('/api/admin/orders/:no/payment', ({ params, body, user }) => {
    const o = orderById(params.no);
    const input = v(body).oneOf('payment_status', Object.keys(PAYMENT_STATUSES), { label: 'Payment status' }).str('reference', { max: 120 }).str('note', { max: 300 }).done();
    if (input.payment_status === o.payment_status) throw bad('Payment status is unchanged');
    tx(() => {
      q.run('UPDATE orders SET payment_status = ?, updated_at = ? WHERE id = ?', input.payment_status, now(), o.id);
      q.run('INSERT INTO payments(order_id, method, amount, status, bank_tran_id, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        o.id, 'manual', o.total, input.payment_status, input.reference, input.note || 'Updated manually by admin', now(), now());
      addEvent(o.id, { note: `Payment marked ${PAYMENT_STATUSES[input.payment_status].toLowerCase()}${input.reference ? ` (ref ${input.reference})` : ''}`, isPublic: input.payment_status === 'paid' || input.payment_status === 'refunded', userId: user.id });
    });
    return orderById(params.no);
  });

  r.put('/api/admin/orders/:no/shipping', ({ params, body, user }) => {
    const o = orderById(params.no);
    const input = v(body).str('courier', { max: 60 }).str('tracking_code', { max: 80 }).done();
    q.run('UPDATE orders SET courier = ?, tracking_code = ?, updated_at = ? WHERE id = ?', input.courier, input.tracking_code, now(), o.id);
    if (input.courier || input.tracking_code) addEvent(o.id, { note: `Shipping details: ${[input.courier, input.tracking_code].filter(Boolean).join(' · ')}`, userId: user.id });
    return orderById(params.no);
  });

  r.put('/api/admin/orders/:no/details', ({ params, body, user }) => {
    const o = orderById(params.no);
    const input = v(body)
      .str('customer_name', { label: 'Name', required: true, max: 100 })
      .phone('phone')
      .email('email')
      .oneOf('area', ['dhaka', 'outside'])
      .str('city', { label: 'City', required: true, max: 80 })
      .str('address_line', { label: 'Address', required: true, max: 300 })
      .done();
    q.run('UPDATE orders SET customer_name=?, phone=?, email=?, area=?, city=?, address_line=?, updated_at=? WHERE id=?',
      input.customer_name, input.phone, input.email, input.area, input.city, input.address_line, now(), o.id);
    addEvent(o.id, { note: 'Customer details edited', isPublic: false, userId: user.id });
    return orderById(params.no);
  });

  r.put('/api/admin/orders/:no/note', ({ params, body, user }) => {
    const o = orderById(params.no);
    const input = v(body).str('admin_note', { max: 2000 }).str('message', { max: 500 }).bool('public').done();
    q.run('UPDATE orders SET admin_note = ?, updated_at = ? WHERE id = ?', input.admin_note, now(), o.id);
    if (input.message) addEvent(o.id, { note: input.message, isPublic: input.public, userId: user.id });
    return orderById(params.no);
  });

  r.put('/api/admin/orders/:no/items/:id/serials', ({ params, body }) => {
    const o = orderById(params.no);
    const serials = String(body.serials || '').trim().slice(0, 1000);
    q.run('UPDATE order_items SET serials = ? WHERE id = ? AND order_id = ?', serials, Number(params.id), o.id);
    return orderById(params.no);
  });

  // ---------- Customers ----------
  r.get('/api/admin/customers', ({ query }) => {
    let rows = customerRows();
    const term = (query.get('q') || '').trim().toLowerCase();
    if (term) rows = rows.filter((c) => [c.name, c.email, c.phone, c.city].some((x) => String(x || '').toLowerCase().includes(term)));
    const seg = query.get('segment');
    if (seg === 'repeat') rows = rows.filter((c) => c.completed >= 2);
    if (seg === 'registered') rows = rows.filter((c) => c.registered);
    if (seg === 'guest') rows = rows.filter((c) => !c.registered);
    if (seg === 'none') rows = rows.filter((c) => c.orders === 0);
    const sort = query.get('sort') || 'recent';
    const by = {
      recent: (a, b) => String(b.last_order || b.joined).localeCompare(String(a.last_order || a.joined)),
      spent: (a, b) => b.spent - a.spent,
      orders: (a, b) => b.orders - a.orders,
      name: (a, b) => String(a.name).localeCompare(String(b.name)),
    }[sort] || ((a, b) => 0);
    rows.sort(by);
    if (query.get('format') === 'csv') return { rows };
    const page = Math.max(Number(query.get('page')) || 1, 1);
    const limit = 40;
    return { items: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, pages: Math.max(1, Math.ceil(rows.length / limit)) };
  });

  r.get('/api/admin/customers.csv', ({ res }) => {
    const rows = customerRows().sort((a, b) => b.spent - a.spent);
    sendCsv(res, `customers-${new Date().toISOString().slice(0, 10)}.csv`, csv(rows, [
      { label: 'Name', key: 'name' }, { label: 'Phone', key: 'phone' }, { label: 'Email', key: 'email' }, { label: 'City', key: 'city' },
      { label: 'Account', value: (c) => (c.registered ? 'Registered' : 'Guest') }, { label: 'Orders', key: 'orders' },
      { label: 'Completed orders', key: 'completed' }, { label: 'Total spent', key: 'spent' },
      { label: 'First order', value: (c) => (c.first_order || '').slice(0, 10) }, { label: 'Last order', value: (c) => (c.last_order || '').slice(0, 10) },
    ]));
  });

  r.get('/api/admin/customers/:key', ({ params }) => {
    const c = customerRows().find((x) => x.key === params.key);
    if (!c) throw notFound('Customer not found');
    const orders = c.phone
      ? q.all('SELECT order_no, total, status, payment_status, created_at, (SELECT SUM(qty) FROM order_items WHERE order_id = orders.id) AS item_count FROM orders WHERE phone = ? ORDER BY id DESC', c.phone)
        .map((o) => ({ ...o, status_label: STATUSES[o.status] }))
      : [];
    const addresses = c.user_id ? q.all('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC', c.user_id) : [];
    const favourites = c.phone ? q.all(`
      SELECT oi.product_name AS name, SUM(oi.qty) AS qty FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.phone = ? AND o.status IN ${COUNTED} GROUP BY oi.product_id ORDER BY qty DESC LIMIT 5`, c.phone) : [];
    const notes = c.phone ? q.get('SELECT notes FROM customer_notes WHERE phone = ?', c.phone)?.notes || '' : '';
    return { ...c, order_list: orders, addresses, favourites, notes };
  });

  r.put('/api/admin/customers/:key/notes', ({ params, body }) => {
    const phone = normalizePhone(params.key);
    if (!phone) throw bad('Notes can be saved for customers with a phone number');
    const notes = String(body.notes || '').slice(0, 4000);
    q.run('INSERT INTO customer_notes(phone, notes, updated_at) VALUES (?,?,?) ON CONFLICT(phone) DO UPDATE SET notes = excluded.notes, updated_at = excluded.updated_at', phone, notes, now());
    return { ok: true };
  });

  r.put('/api/admin/customers/:key/active', ({ params, body }) => {
    const c = customerRows().find((x) => x.key === params.key);
    if (!c?.user_id) throw notFound('Registered customer not found');
    q.run('UPDATE users SET is_active = ? WHERE id = ?', body.is_active ? 1 : 0, c.user_id);
    if (!body.is_active) q.run('DELETE FROM sessions WHERE user_id = ?', c.user_id);
    return { ok: true };
  });

  // ---------- Settings ----------
  r.get('/api/admin/settings', () => ({
    settings: getSettings(),
    environment: {
      sslcommerz: sslEnabled() ? (config.sslcommerz.sandbox ? 'sandbox' : 'live') : 'not configured',
      smtp: config.smtp.enabled ? 'configured' : 'not configured',
      base_url: config.baseUrl,
      database: path.relative(process.cwd(), config.dbFile) || config.dbFile,
    },
  }));
  r.put('/api/admin/settings', ({ body }) => ({ settings: saveSettings(body || {}) }));

  // ---------- Banners ----------
  const bannerInput = (body) => v(body)
    .str('title', { label: 'Title', required: true, max: 120 })
    .str('subtitle', { max: 240 })
    .str('link_url', { max: 300, pattern: /^(\/[^\s]*|https:\/\/[^\s]+)$/, patternMsg: 'Link must start with / or https://' })
    .str('link_label', { max: 40 })
    .int('sort_order', { min: 0, max: 9999, def: 0 })
    .bool('is_active')
    .done();
  const bannersList = () => q.all('SELECT * FROM banners ORDER BY sort_order, id');
  r.get('/api/admin/banners', bannersList);
  r.post('/api/admin/banners', ({ body }) => {
    const b = bannerInput(body);
    q.run('INSERT INTO banners(title, subtitle, link_url, link_label, image, sort_order, is_active) VALUES (?,?,?,?,?,?,?)',
      b.title, b.subtitle, b.link_url, b.link_label, isUploadPath(body.image) ? body.image : null, b.sort_order, b.is_active ? 1 : 0);
    return bannersList();
  });
  r.put('/api/admin/banners/:id', ({ params, body }) => {
    const b = bannerInput(body);
    q.run('UPDATE banners SET title=?, subtitle=?, link_url=?, link_label=?, image=?, sort_order=?, is_active=? WHERE id=?',
      b.title, b.subtitle, b.link_url, b.link_label, isUploadPath(body.image) ? body.image : null, b.sort_order, b.is_active ? 1 : 0, Number(params.id));
    return bannersList();
  });
  r.delete('/api/admin/banners/:id', ({ params }) => {
    q.run('DELETE FROM banners WHERE id = ?', Number(params.id));
    return bannersList();
  });

  // ---------- Pages ----------
  r.get('/api/admin/pages', () => q.all('SELECT slug, title, body, updated_at FROM pages ORDER BY slug'));
  r.put('/api/admin/pages/:slug', ({ params, body }) => {
    const page = q.get('SELECT slug FROM pages WHERE slug = ?', params.slug);
    if (!page) throw notFound('Page not found');
    const input = v(body).str('title', { label: 'Title', required: true, max: 120 }).str('body', { max: 30000, trim: false }).done();
    q.run('UPDATE pages SET title = ?, body = ?, updated_at = ? WHERE slug = ?', input.title, input.body, now(), params.slug);
    return q.all('SELECT slug, title, body, updated_at FROM pages ORDER BY slug');
  });
}
