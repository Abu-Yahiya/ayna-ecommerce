// Catalogue queries shared by the storefront and admin APIs.
import { q } from './db.js';

/** Category-specific product information fields. Shared with the admin form and product page. */
export const ATTRIBUTE_FIELDS = {
  perfume: [
    { key: 'fragrance_name', label: 'Fragrance name' },
    { key: 'perfume_type', label: 'Type', type: 'select', options: ['Eau de Parfum (EDP)', 'Eau de Toilette (EDT)', 'Parfum', 'Eau de Cologne (EDC)', 'Attar / perfume oil', 'Body mist'] },
    { key: 'gender', label: 'For', type: 'select', options: ['Men', 'Women', 'Unisex'] },
    { key: 'fragrance_notes', label: 'Fragrance notes', type: 'textarea' },
    { key: 'origin', label: 'Country of origin' },
  ],
  cosmetic: [
    { key: 'product_type', label: 'Product type' },
    { key: 'skin_type', label: 'Skin type', type: 'select', options: ['All skin types', 'Dry', 'Oily', 'Combination', 'Normal', 'Sensitive'] },
    { key: 'shade', label: 'Shade / colour' },
    { key: 'size', label: 'Weight or volume' },
    { key: 'ingredients', label: 'Ingredients', type: 'textarea' },
    { key: 'usage', label: 'How to use', type: 'textarea' },
    { key: 'origin', label: 'Country of origin' },
  ],
  electronic: [
    { key: 'model', label: 'Model' },
    { key: 'specifications', label: 'Specifications', type: 'textarea', help: 'One per line, e.g. "Battery: 30 hours"' },
    { key: 'color', label: 'Colour' },
    { key: 'warranty', label: 'Warranty' },
    { key: 'compatibility', label: 'Compatibility' },
    { key: 'origin', label: 'Country of origin' },
  ],
  general: [],
};

export function cleanAttributes(kind, raw) {
  const fields = ATTRIBUTE_FIELDS[kind] || [];
  const out = {};
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const f of fields) {
    const val = String(src[f.key] ?? '').trim().slice(0, f.type === 'textarea' ? 4000 : 200);
    if (val) out[f.key] = val;
  }
  return out;
}

const effective = (v) => (v.sale_price !== null && v.sale_price !== undefined && v.sale_price < v.price ? v.sale_price : v.price);

export function serializeVariant(v, { admin = false } = {}) {
  const price = effective(v);
  const out = {
    id: v.id,
    label: v.label,
    sku: v.sku,
    price,
    regular_price: v.price,
    on_sale: price < v.price,
    in_stock: v.stock > 0,
    stock: admin ? v.stock : Math.max(0, Math.min(v.stock, 99)),
    batch_no: v.batch_no || '',
    expiry_date: v.expiry_date || '',
    image: v.image || '',
  };
  if (admin) {
    out.sale_price = v.sale_price;
    out.low_stock_threshold = v.low_stock_threshold;
    out.is_active = v.is_active;
    out.sort_order = v.sort_order;
  }
  return out;
}

function summarize(product, variants) {
  const active = variants.filter((v) => v.is_active);
  const priced = active.map((v) => ({ v, eff: effective(v) })).sort((a, b) => a.eff - b.eff);
  const cheapest = priced[0];
  const stock = active.reduce((s, v) => s + Math.max(0, v.stock), 0);
  return {
    price: cheapest ? cheapest.eff : 0,
    regular_price: cheapest ? cheapest.v.price : 0,
    on_sale: active.some((v) => effective(v) < v.price),
    price_varies: new Set(priced.map((p) => p.eff)).size > 1,
    in_stock: stock > 0,
    variant_count: active.length,
    default_variant_id: active.length === 1 ? active[0].id : null,
  };
}

const CARD_SELECT = `
  SELECT p.id, p.name, p.slug, p.short_description, p.is_featured, p.is_active, p.sold_count, p.created_at,
         c.name AS category_name, c.slug AS category_slug, c.kind AS category_kind,
         b.name AS brand_name, b.slug AS brand_slug,
         (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS image,
         agg.min_price, agg.stock
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN brands b ON b.id = p.brand_id
    JOIN (SELECT product_id,
                 MIN(CASE WHEN sale_price IS NOT NULL AND sale_price < price THEN sale_price ELSE price END) AS min_price,
                 MAX(CASE WHEN sale_price IS NOT NULL AND sale_price < price THEN 1 ELSE 0 END) AS has_sale,
                 SUM(MAX(stock, 0)) AS stock
            FROM variants WHERE is_active = 1 GROUP BY product_id) agg ON agg.product_id = p.id`;

function attachSummaries(rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const variants = q.all(`SELECT * FROM variants WHERE product_id IN (${ids.map(() => '?').join(',')}) ORDER BY sort_order, id`, ...ids);
  const byProduct = new Map();
  for (const v of variants) {
    if (!byProduct.has(v.product_id)) byProduct.set(v.product_id, []);
    byProduct.get(v.product_id).push(v);
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    short_description: r.short_description,
    is_featured: !!r.is_featured,
    sold_count: r.sold_count,
    created_at: r.created_at,
    category: r.category_slug ? { name: r.category_name, slug: r.category_slug, kind: r.category_kind } : null,
    brand: r.brand_slug ? { name: r.brand_name, slug: r.brand_slug } : null,
    image: r.image,
    ...summarize(r, byProduct.get(r.id) || []),
  }));
}

const SORTS = {
  relevance: 'p.is_featured DESC, p.sold_count DESC, p.id DESC',
  newest: 'p.created_at DESC, p.id DESC',
  popular: 'p.sold_count DESC, p.id DESC',
  price_asc: 'agg.min_price ASC, p.id DESC',
  price_desc: 'agg.min_price DESC, p.id DESC',
  name: 'p.name COLLATE NOCASE ASC',
};

/** Public product listing with search, filters, sorting and pagination. */
export function listProducts(opts = {}) {
  const where = ['p.is_active = 1', '(c.id IS NULL OR c.is_active = 1)'];
  const params = [];
  const terms = String(opts.q || '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
  for (const t of terms) {
    const like = `%${t.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    where.push(`(p.name LIKE ? ESCAPE '\\' OR b.name LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR p.short_description LIKE ? ESCAPE '\\')`);
    params.push(like, like, like, like);
  }
  if (opts.category) { where.push('c.slug = ?'); params.push(opts.category); }
  if (opts.brands?.length) { where.push(`b.slug IN (${opts.brands.map(() => '?').join(',')})`); params.push(...opts.brands); }
  if (Number.isFinite(opts.min)) { where.push('agg.min_price >= ?'); params.push(opts.min); }
  if (Number.isFinite(opts.max)) { where.push('agg.min_price <= ?'); params.push(opts.max); }
  if (opts.featured) where.push('p.is_featured = 1');
  if (opts.onSale) where.push('agg.has_sale = 1');
  if (opts.inStock) where.push('agg.stock > 0');
  if (opts.excludeId) { where.push('p.id <> ?'); params.push(opts.excludeId); }

  const limit = Math.min(Math.max(Number(opts.limit) || 24, 1), 60);
  const page = Math.max(Number(opts.page) || 1, 1);
  const order = SORTS[opts.sort] || SORTS.relevance;
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const total = q.get(`SELECT COUNT(*) AS n FROM (${CARD_SELECT} ${whereSql})`, ...params).n;
  const rows = q.all(`${CARD_SELECT} ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, limit, (page - 1) * limit);
  return { items: attachSummaries(rows), total, page, pages: Math.max(1, Math.ceil(total / limit)), limit };
}

/** Facets for the shop filters: brands and price range within the current category. */
export function listFacets(categorySlug) {
  const params = [];
  let cat = '';
  if (categorySlug) { cat = 'AND c.slug = ?'; params.push(categorySlug); }
  const brands = q.all(
    `SELECT b.name, b.slug, COUNT(DISTINCT p.id) AS count FROM products p
       JOIN brands b ON b.id = p.brand_id LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.is_active = 1 AND b.is_active = 1 ${cat} GROUP BY b.id ORDER BY b.name COLLATE NOCASE`, ...params);
  const range = q.get(
    `SELECT MIN(CASE WHEN v.sale_price IS NOT NULL AND v.sale_price < v.price THEN v.sale_price ELSE v.price END) AS min,
            MAX(CASE WHEN v.sale_price IS NOT NULL AND v.sale_price < v.price THEN v.sale_price ELSE v.price END) AS max
       FROM variants v JOIN products p ON p.id = v.product_id LEFT JOIN categories c ON c.id = p.category_id
      WHERE v.is_active = 1 AND p.is_active = 1 ${cat}`, ...params);
  return { brands, price: { min: range?.min ?? 0, max: range?.max ?? 0 } };
}

export function listCategories({ admin = false } = {}) {
  return q.all(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id ${admin ? '' : 'AND p.is_active = 1'}) AS product_count
       FROM categories c ${admin ? '' : 'WHERE c.is_active = 1'} ORDER BY c.sort_order, c.name COLLATE NOCASE`,
  );
}

/** Full product for the product page. */
export function getProduct(slug) {
  const p = q.get(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug, c.kind AS category_kind, c.is_active AS category_active,
            b.name AS brand_name, b.slug AS brand_slug
       FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.slug = ? AND p.is_active = 1`, slug);
  if (!p || p.category_active === 0) return null;
  const variants = q.all('SELECT * FROM variants WHERE product_id = ? AND is_active = 1 ORDER BY sort_order, id', p.id);
  if (!variants.length) return null;
  const images = q.all('SELECT path, alt FROM product_images WHERE product_id = ? ORDER BY sort_order, id', p.id);
  const kind = p.category_kind || 'general';
  let attrs = {};
  try { attrs = JSON.parse(p.attributes || '{}'); } catch { /* ignore */ }
  const details = (ATTRIBUTE_FIELDS[kind] || [])
    .filter((f) => attrs[f.key])
    .map((f) => ({ key: f.key, label: f.label, value: attrs[f.key], long: f.type === 'textarea' }));
  const related = p.category_slug
    ? listProducts({ category: p.category_slug, excludeId: p.id, limit: 4, sort: 'popular' }).items
    : [];
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    short_description: p.short_description,
    description: p.description,
    variant_name: p.variant_name || 'Option',
    category: p.category_slug ? { name: p.category_name, slug: p.category_slug, kind } : null,
    brand: p.brand_slug ? { name: p.brand_name, slug: p.brand_slug } : null,
    images,
    details,
    variants: variants.map((v) => serializeVariant(v)),
    ...summarize(p, variants),
    related,
  };
}
