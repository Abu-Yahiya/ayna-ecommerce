// Loads a SAMPLE catalogue, banners, a sample customer and sample orders.
// For a real launch, start with an empty database instead (see README).
//   npm run seed            adds sample data if the shop has no products yet
//   npm run seed -- --reset deletes data/index.db first
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../src/config.js';

if (process.argv.includes('--reset')) {
  for (const f of [config.dbFile, `${config.dbFile}-wal`, `${config.dbFile}-shm`]) fs.rmSync(f, { force: true });
  fs.rmSync(path.join(config.uploadDir, 'samples'), { recursive: true, force: true });
  console.log('Removed existing database.');
}

const { q, tx, now } = await import('../src/db.js');
const { ensureBaseData } = await import('./base-data.js');
const { hashPassword } = await import('../src/auth.js');
const { createOrder, changeStatus } = await import('../src/orders.js');
const { saveSettings } = await import('../src/settings.js');
const { sampleArt } = await import('./sample-art.js');
const { slugify } = await import('../src/validate.js');

ensureBaseData();

if (q.get('SELECT 1 FROM products LIMIT 1')) {
  console.log('The shop already has products. Run "npm run seed -- --reset" to start over with sample data.');
  process.exit(0);
}

const P = {
  amber: { bg: '#efe4d3', light: '#e8a75a', dark: '#9c5517', cap: '#3a2b20', capDark: '#1d1510' },
  rose: { bg: '#f1e1df', light: '#f0b6b0', dark: '#b75f63', cap: '#e7d6c2', capDark: '#b49a7c' },
  vetiver: { bg: '#e3e8dc', light: '#b9cf8f', dark: '#5f7a35', cap: '#e9e4d8', capDark: '#a7a08f' },
  gold: { bg: '#eee6d2', light: '#e9cf86', dark: '#a27b21', cap: '#c49a3c', capDark: '#7d5f1e' },
  cedar: { bg: '#dfe6ec', light: '#8fb2cf', dark: '#2f5778', cap: '#202a33', capDark: '#0f1419' },
  teal: { bg: '#dde9e6', light: '#6fb5a8', dark: '#22635a', cap: '#d8c49b', capDark: '#a08a5c' },
  citrus: { bg: '#f4e6d4', light: '#f6b86a', dark: '#c8661e', cap: '#f5efe6', capDark: '#cfc3b2' },
  cream: { bg: '#ede8e1', light: '#fbf7f1', dark: '#d8cfc2', cap: '#c9b8a2', capDark: '#8f7b62' },
  ruby: { bg: '#f0e0dc', light: '#d8474f', dark: '#8c1d27', cap: '#2a2120', capDark: '#100c0c' },
  mint: { bg: '#e2ece7', light: '#d9efe4', dark: '#8fc2a9', cap: '#f6f6f2', capDark: '#c9cbc2' },
  sun: { bg: '#f4ecd6', light: '#fff4cf', dark: '#f0c64e', cap: '#f19a3e', capDark: '#b8651c' },
  rosehip: { bg: '#f2e2da', light: '#f2a07a', dark: '#a8412a', cap: '#2b2421', capDark: '#100d0c' },
  graphite: { bg: '#e4e3e0', light: '#5d6066', dark: '#202226', cap: '#3a3d43', capDark: '#121315' },
  sand: { bg: '#ece6dc', light: '#f3ece0', dark: '#cbbda6', cap: '#e6dccb', capDark: '#b2a387' },
  slate: { bg: '#e2e6ea', light: '#9aa5b1', dark: '#4a5562', cap: '#5c7c99', capDark: '#33495e' },
  ocean: { bg: '#dce6ea', light: '#4f8fae', dark: '#1d4b63', cap: '#a9d6e8', capDark: '#5f9fb8' },
};

const sampleDir = path.join(config.uploadDir, 'samples');
fs.mkdirSync(sampleDir, { recursive: true });
function art(name, shape, palette) {
  const file = `${name}.svg`;
  fs.writeFileSync(path.join(sampleDir, file), sampleArt(shape, P[palette]));
  return `/uploads/samples/${file}`;
}

const brand = (name) => {
  const row = q.get('SELECT id FROM brands WHERE name = ?', name);
  return row ? row.id : Number(q.run('INSERT INTO brands(name, slug) VALUES (?, ?)', name, slugify(name)).lastInsertRowid);
};
const cat = (slug) => q.get('SELECT id FROM categories WHERE slug = ?', slug).id;

const SAMPLE_NOTE = 'Sample product for testing. Replace it with your real products in the admin dashboard.';

const products = [
  // Perfumes
  { c: 'perfumes', b: 'Maison Noor', name: 'Amber Oud Eau de Parfum', art: [['amber-oud', 'flacon', 'amber'], ['amber-oud-2', 'slim', 'amber']], featured: 1,
    short: 'Warm amber and oud with a soft vanilla dry-down.', vn: 'Volume',
    attrs: { fragrance_name: 'Amber Oud', perfume_type: 'Eau de Parfum (EDP)', gender: 'Unisex', fragrance_notes: 'Top: saffron, bergamot\nHeart: amber, rose\nBase: oud, vanilla, musk', origin: 'United Arab Emirates' },
    variants: [{ label: '50 ml', price: 3200, stock: 14, batch: 'AO-2411' }, { label: '100 ml', price: 5400, sale: 4900, stock: 9, batch: 'AO-2411' }] },
  { c: 'perfumes', b: 'Maison Noor', name: 'Rose Musk Eau de Parfum', art: [['rose-musk', 'round', 'rose']], featured: 1,
    short: 'Fresh rose petals over clean white musk.', vn: 'Volume',
    attrs: { fragrance_name: 'Rose Musk', perfume_type: 'Eau de Parfum (EDP)', gender: 'Women', fragrance_notes: 'Top: lychee, pink pepper\nHeart: Damask rose\nBase: white musk', origin: 'France' },
    variants: [{ label: '50 ml', price: 2800, stock: 20 }, { label: '100 ml', price: 4600, stock: 3 }] },
  { c: 'perfumes', b: 'Bloom Lab', name: 'Citrus Vetiver Eau de Toilette', art: [['citrus-vetiver', 'slim', 'vetiver']],
    short: 'Grapefruit and green vetiver for daytime.', vn: 'Volume',
    attrs: { fragrance_name: 'Citrus Vetiver', perfume_type: 'Eau de Toilette (EDT)', gender: 'Men', fragrance_notes: 'Top: grapefruit, lemon\nHeart: neroli\nBase: vetiver, cedar', origin: 'Spain' },
    variants: [{ label: '100 ml', price: 3500, stock: 12 }] },
  { c: 'perfumes', b: 'Oudh & Amber', name: 'White Oud Attar', art: [['white-oud-attar', 'attar', 'gold']], featured: 1,
    short: 'Alcohol-free perfume oil with a smooth oud base.', vn: 'Volume',
    attrs: { fragrance_name: 'White Oud', perfume_type: 'Attar / perfume oil', gender: 'Unisex', fragrance_notes: 'White oud, sandalwood, musk', origin: 'Saudi Arabia' },
    variants: [{ label: '12 ml', price: 1200, sale: 990, stock: 30 }, { label: '24 ml', price: 2100, sale: 1850, stock: 18 }] },
  { c: 'perfumes', b: 'Bloom Lab', name: 'Blue Cedar Eau de Toilette', art: [['blue-cedar', 'flacon', 'cedar']],
    short: 'Cool marine notes and dry cedarwood.', vn: 'Volume',
    attrs: { fragrance_name: 'Blue Cedar', perfume_type: 'Eau de Toilette (EDT)', gender: 'Men', fragrance_notes: 'Top: sea salt, mint\nHeart: lavender\nBase: cedar, amberwood', origin: 'Italy' },
    variants: [{ label: '100 ml', price: 3900, stock: 2 }] },
  { c: 'perfumes', b: 'Oudh & Amber', name: 'Jasmine Night Parfum', art: [['jasmine-night', 'round', 'teal']],
    short: 'Night-blooming jasmine with a woody trail.', vn: 'Volume',
    attrs: { fragrance_name: 'Jasmine Night', perfume_type: 'Parfum', gender: 'Women', fragrance_notes: 'Jasmine sambac, tuberose, sandalwood', origin: 'France' },
    variants: [{ label: '30 ml', price: 4200, stock: 0 }] },
  // Cosmetics
  { c: 'cosmetics', b: 'Kesar Skin', name: 'Vitamin C Brightening Serum', art: [['vitamin-c-serum', 'dropper', 'citrus']], featured: 1,
    short: 'Lightweight daily serum for an even-looking tone.', vn: 'Size',
    attrs: { product_type: 'Face serum', skin_type: 'All skin types', size: '30 ml', ingredients: 'Aqua, ascorbyl glucoside, niacinamide, glycerin, hyaluronic acid', usage: 'Apply 3–4 drops to clean skin in the morning, before moisturiser and sunscreen.', origin: 'South Korea' },
    variants: [{ label: '30 ml', price: 1450, sale: 1250, stock: 25, batch: 'KS-C301', expiry: '2027-08-31' }] },
  { c: 'cosmetics', b: 'Petal & Co', name: 'Hydrating Day Cream', art: [['day-cream', 'jar', 'cream']],
    short: 'Daily moisturiser with ceramides and aloe.', vn: 'Size',
    attrs: { product_type: 'Moisturiser', skin_type: 'Dry', size: '50 g', ingredients: 'Aqua, aloe barbadensis leaf juice, ceramide NP, squalane, shea butter', usage: 'Massage into face and neck every morning.', origin: 'Thailand' },
    variants: [{ label: '50 g', price: 1350, stock: 16, expiry: '2027-03-31' }] },
  { c: 'cosmetics', b: 'Petal & Co', name: 'Velvet Matte Lipstick', art: [['matte-lipstick', 'lipstick', 'ruby']], featured: 1,
    short: 'Long-wear matte colour that does not dry the lips.', vn: 'Shade',
    attrs: { product_type: 'Lipstick', skin_type: 'All skin types', size: '3.5 g', ingredients: 'Isododecane, dimethicone, kaolin, vitamin E', usage: 'Apply from the centre of the lips outward.', origin: 'India' },
    variants: [{ label: 'Ruby red', price: 750, stock: 22, expiry: '2028-01-31' }, { label: 'Nude rose', price: 750, stock: 4, expiry: '2028-01-31' }, { label: 'Brick', price: 750, stock: 11, expiry: '2028-01-31' }] },
  { c: 'cosmetics', b: 'Kesar Skin', name: 'Gentle Foaming Cleanser', art: [['foaming-cleanser', 'tube', 'mint']],
    short: 'Low-pH cleanser that removes sunscreen and make-up.', vn: 'Size',
    attrs: { product_type: 'Cleanser', skin_type: 'Sensitive', size: '150 ml', ingredients: 'Aqua, cocamidopropyl betaine, glycerin, centella asiatica extract', usage: 'Lather with water, massage onto damp skin and rinse.', origin: 'South Korea' },
    variants: [{ label: '150 ml', price: 890, stock: 40, expiry: '2027-11-30' }] },
  { c: 'cosmetics', b: 'Kesar Skin', name: 'Daily Sunscreen SPF 50', art: [['sunscreen-spf50', 'tube', 'sun']],
    short: 'Light, non-greasy sunscreen for everyday use.', vn: 'Size',
    attrs: { product_type: 'Sunscreen', skin_type: 'Oily', size: '50 ml', ingredients: 'Aqua, homosalate, zinc oxide, niacinamide', usage: 'Apply generously 15 minutes before going out. Reapply every 2 hours.', origin: 'South Korea' },
    variants: [{ label: '50 ml', price: 1150, stock: 35, expiry: '2027-06-30' }] },
  { c: 'cosmetics', b: 'Petal & Co', name: 'Rosehip Face Oil', art: [['rosehip-oil', 'dropper', 'rosehip']],
    short: 'Cold-pressed rosehip oil for night care.', vn: 'Size',
    attrs: { product_type: 'Face oil', skin_type: 'Combination', size: '30 ml', ingredients: '100% Rosa canina seed oil', usage: 'Warm 2–3 drops between palms and press onto skin at night.', origin: 'Chile' },
    variants: [{ label: '30 ml', price: 1650, stock: 8, expiry: '2027-02-28' }] },
  // Electronics
  { c: 'electronics', b: 'Soundline', name: 'Wireless Over-Ear Headphones', art: [['headphones-black', 'headphones', 'graphite'], ['headphones-sand', 'headphones', 'sand']], featured: 1,
    short: 'Comfortable Bluetooth headphones with long battery life.', vn: 'Colour',
    attrs: { model: 'SL-H200', specifications: 'Bluetooth: 5.3\nBattery: up to 40 hours\nCharging: USB-C\nWeight: 250 g', color: 'Black, Sand', warranty: '1 year service warranty', compatibility: 'Android, iPhone, laptops with Bluetooth', origin: 'China' },
    variants: [{ label: 'Black', price: 4500, sale: 3990, stock: 10 }, { label: 'Sand', price: 4500, sale: 3990, stock: 6 }] },
  { c: 'electronics', b: 'Soundline', name: 'True Wireless Earbuds', art: [['earbuds', 'earbuds', 'sand']],
    short: 'Pocket-size earbuds with a charging case.', vn: 'Colour',
    attrs: { model: 'SL-E10', specifications: 'Bluetooth: 5.3\nBattery: 6 hours + 24 hours with case\nWater resistance: IPX4', color: 'White', warranty: '6 months service warranty', compatibility: 'Android, iPhone', origin: 'China' },
    variants: [{ label: 'White', price: 2490, stock: 24 }] },
  { c: 'electronics', b: 'Volta', name: 'Active Smart Watch', art: [['smart-watch', 'watch', 'slate']], featured: 1,
    short: 'Fitness tracking, heart rate and notifications.', vn: 'Colour',
    attrs: { model: 'VT-W5', specifications: 'Display: 1.8" AMOLED\nBattery: up to 7 days\nSensors: heart rate, SpO2\nWater resistance: IP68', color: 'Black, Silver', warranty: '1 year service warranty', compatibility: 'Android 8+ and iOS 14+', origin: 'China' },
    variants: [{ label: 'Black', price: 3990, stock: 7 }, { label: 'Silver', price: 3990, stock: 5 }] },
  { c: 'electronics', b: 'Volta', name: 'Power Bank 20000 mAh', art: [['power-bank', 'powerbank', 'graphite']],
    short: 'Fast-charging power bank with USB-C and USB-A.', vn: 'Colour',
    attrs: { model: 'VT-P20', specifications: 'Capacity: 20000 mAh\nOutput: 22.5 W fast charging\nPorts: 1 × USB-C, 2 × USB-A', color: 'Black', warranty: '6 months replacement warranty', compatibility: 'Phones, tablets and earbuds', origin: 'China' },
    variants: [{ label: 'Black', price: 2290, stock: 18 }] },
  { c: 'electronics', b: 'Soundline', name: 'Portable Bluetooth Speaker', art: [['bt-speaker', 'speaker', 'ocean']],
    short: 'Compact speaker with deep bass and a 12-hour battery.', vn: 'Colour',
    attrs: { model: 'SL-S5', specifications: 'Output: 10 W\nBattery: up to 12 hours\nWater resistance: IPX5', color: 'Blue', warranty: '1 year service warranty', compatibility: 'Any Bluetooth device', origin: 'China' },
    variants: [{ label: 'Blue', price: 2990, sale: 2650, stock: 9 }] },
];

const t0 = Date.now();
tx(() => {
  products.forEach((p, i) => {
    const created = new Date(t0 - (products.length - i) * 2 * 864e5).toISOString();
    const pid = Number(q.run(`INSERT INTO products(name, slug, category_id, brand_id, short_description, description, attributes, variant_name, is_featured, is_active, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`,
      p.name, slugify(p.name), cat(p.c), brand(p.b), p.short, `${p.short}\n\n${SAMPLE_NOTE}`, JSON.stringify(p.attrs), p.vn, p.featured ? 1 : 0, created, created).lastInsertRowid);
    p.art.forEach(([name, shape, pal], idx) => q.run('INSERT INTO product_images(product_id, path, alt, sort_order) VALUES (?,?,?,?)', pid, art(name, shape, pal), `${p.name} (sample illustration)`, idx));
    p.variants.forEach((x, idx) => {
      const sku = `${slugify(p.name).split('-').map((w) => w[0]).join('').toUpperCase()}-${slugify(x.label).toUpperCase().replace(/-/g, '')}`.slice(0, 40);
      // Sample orders below use stock; start higher and let them bring it down to the listed figure.
      const vid = Number(q.run(`INSERT INTO variants(product_id, label, sku, price, sale_price, stock, batch_no, expiry_date, sort_order) VALUES (?,?,?,?,?,?,?,?,?)`,
        pid, x.label, sku, x.price, x.sale ?? null, x.stock + 100, x.batch || '', x.expiry || '', idx).lastInsertRowid);
      x.id = vid;
      q.run('INSERT INTO stock_movements(variant_id, change, stock_after, reason, note, created_at) VALUES (?,?,?,?,?,?)', vid, x.stock + 100, x.stock + 100, 'restock', 'Opening stock (sample)', created);
    });
  });

  q.run('INSERT INTO banners(title, subtitle, link_url, link_label, sort_order) VALUES (?,?,?,?,?)',
    'Selected perfumes and audio on offer', 'Sample banner. Edit it in Admin → Content.', '/shop?sale=1', 'See offers', 1);
  q.run('INSERT INTO banners(title, subtitle, link_url, link_label, sort_order) VALUES (?,?,?,?,?)',
    'Skincare for hot, humid days', 'Sample banner. Light serums, sunscreens and cleansers.', '/shop?category=cosmetics', 'Shop cosmetics', 2);
});

saveSettings({
  contact_phone: '01700-000000',
  contact_email: 'hello@example.com',
  contact_address: 'Dhaka, Bangladesh',
  whatsapp_number: '8801700000000',
  business_hours: 'Every day, 10 am – 8 pm',
  facebook_url: 'https://facebook.com/',
  instagram_url: 'https://instagram.com/',
  show_sample_notice: true,
  // Sample offer that ends ten days from now (Dhaka time), so the countdown shows.
  promo_ends_at: new Date(Date.now() + 6 * 3600e3 + 10 * 864e5).toISOString().slice(0, 10) + 'T23:59',
});

// Sample customer account and orders so the dashboard has something to show.
const custPassword = crypto.randomBytes(6).toString('base64url');
const custId = Number(q.run('INSERT INTO users(role, name, email, phone, password_hash, created_at) VALUES (?,?,?,?,?,?)',
  'customer', 'Sample Customer', 'customer@store.local', '01711000001', hashPassword(custPassword), now()).lastInsertRowid);
q.run('INSERT INTO addresses(user_id, label, name, phone, area, city, address_line, is_default, created_at) VALUES (?,?,?,?,?,?,?,1,?)',
  custId, 'Home', 'Sample Customer', '01711000001', 'dhaka', 'Dhaka', 'House 12, Road 5, Dhanmondi', now());

const names = ['Sample Customer', 'Nusrat J.', 'Rahim U.', 'Farhana A.', 'Tanvir H.', 'Sadia K.', 'Imran M.', 'Mitu R.', 'Arif S.', 'Lamia T.'];
const cities = [['dhaka', 'Dhaka', 'Mirpur 10'], ['outside', 'Chattogram', 'GEC Circle'], ['dhaka', 'Dhaka', 'Uttara Sector 7'], ['outside', 'Sylhet', 'Zindabazar'], ['outside', 'Rajshahi', 'Shaheb Bazar']];
const plan = ['delivered', 'delivered', 'delivered', 'shipped', 'delivered', 'confirmed', 'delivered', 'cancelled', 'delivered', 'packed', 'delivered', 'pending', 'delivered', 'delivered', 'shipped', 'pending', 'delivered', 'processing', 'delivered', 'pending'];
const allVariants = products.flatMap((p) => p.variants.filter((x) => x.stock > 3).map((x) => x.id));
const flow = { delivered: ['confirmed', 'packed', 'shipped', 'delivered'], shipped: ['confirmed', 'packed', 'shipped'], packed: ['confirmed', 'packed'], processing: ['confirmed', 'processing'], confirmed: ['confirmed'], cancelled: ['cancelled'], pending: [] };

let seed = 7;
const rand = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };

plan.forEach((final, i) => {
  const ni = i === 0 || i === 6 ? 0 : 1 + rand(names.length - 1);
  const [area, city, line] = ni === 0 ? ['dhaka', 'Dhaka', 'House 12, Road 5, Dhanmondi'] : cities[rand(cities.length)];
  const items = Array.from({ length: 1 + rand(2) }, () => ({ variant_id: allVariants[rand(allVariants.length)], qty: 1 + rand(2) }));
  const order = createOrder({
    items,
    contact: { name: names[ni], phone: ni === 0 ? '01711000001' : `0181${String(1000000 + ni * 7919).slice(-7)}`, email: ni === 0 ? 'customer@store.local' : '' },
    address: { area, city, address_line: line },
    note: '',
    paymentMethod: 'cod',
    userId: ni === 0 ? custId : null,
  });
  for (const s of flow[final]) changeStatus(order.id, s, { note: s === 'cancelled' ? 'Customer changed their mind (sample)' : '', restock: true });
  // Spread the sample orders over the last 30 days.
  const daysAgo = Math.round(((plan.length - i) / plan.length) * 29);
  const at = new Date(t0 - daysAgo * 864e5 - rand(10) * 3600e3).toISOString();
  q.run('UPDATE orders SET created_at = ?, updated_at = ? WHERE id = ?', at, at, order.id);
  q.run('UPDATE order_events SET created_at = ? WHERE order_id = ?', at, order.id);
});

// Bring stock back to the intended sample figures after the sample orders.
for (const p of products) for (const x of p.variants) {
  const cur = q.get('SELECT stock FROM variants WHERE id = ?', x.id).stock;
  if (cur !== x.stock) {
    q.run('UPDATE variants SET stock = ? WHERE id = ?', x.stock, x.id);
    q.run('INSERT INTO stock_movements(variant_id, change, stock_after, reason, note, created_at) VALUES (?,?,?,?,?,?)', x.id, x.stock - cur, x.stock, 'correction', 'Sample stock level', now());
  }
}

const loginFile = path.join(path.dirname(config.dbFile), 'sample-logins.txt');
fs.writeFileSync(loginFile, `Sample customer login (testing only)\nEmail: customer@store.local\nPhone: 01711000001\nPassword: ${custPassword}\n`, { mode: 0o600 });
console.log(`Sample data loaded: ${products.length} products, ${plan.length} orders.`);
console.log(`Sample customer login saved to ${path.relative(process.cwd(), loginFile)}`);
