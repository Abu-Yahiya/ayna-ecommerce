// Key/value store settings with typed defaults.
import { q } from './db.js';

export const DEFAULT_SETTINGS = {
  store_name: 'Ayna',
  store_tagline: 'Perfume, beauty and electronics',
  hero_title: 'Fragrance, beauty and gadgets. Pay when it arrives.',
  hero_text: 'Order online and pay cash on delivery anywhere in Bangladesh.',
  contact_phone: '',
  contact_email: '',
  contact_address: '',
  whatsapp_number: '',
  business_hours: '',
  facebook_url: '',
  instagram_url: '',
  youtube_url: '',
  tiktok_url: '',
  delivery_fee_dhaka: 70,
  delivery_fee_outside: 130,
  delivery_days_dhaka: '1–2 days',
  delivery_days_outside: '3–5 days',
  free_delivery_min: 0, // 0 = disabled
  cod_enabled: true,
  online_payment_enabled: true,
  low_stock_threshold: 5,
  max_qty_per_item: 10,
  show_sample_notice: true,
  currency_symbol: '৳',
  // Appearance. Empty image = the built-in artwork.
  logo_image: '',
  hero_image: '',
  // Special offer banner on the home page.
  promo_enabled: true,
  promo_label: 'Limited-time offer',
  promo_title: 'The season sale is on',
  promo_text: 'Selected perfumes, skincare and gadgets at reduced prices, while stock lasts.',
  promo_button: 'Shop the sale',
  promo_link: '/shop?sale=1',
  promo_image: '',
  promo_ends_at: '', // YYYY-MM-DDTHH:MM in Dhaka time; the banner hides itself after this
};

const NUMBER_KEYS = new Set(['delivery_fee_dhaka', 'delivery_fee_outside', 'free_delivery_min', 'low_stock_threshold', 'max_qty_per_item']);
const BOOL_KEYS = new Set(['cod_enabled', 'online_payment_enabled', 'show_sample_notice', 'promo_enabled']);
const IMAGE_KEYS = new Set(['logo_image', 'hero_image', 'promo_image']);
const isLocalImage = (v) => /^\/(uploads|assets\/img)\/[\w\-/]+\.(jpg|jpeg|png|webp|svg)$/.test(v) && !v.includes('..');
const isLocalLink = (v) => /^\/(?!\/)[^\s]*$/.test(v) || /^https?:\/\/[^\s]+$/.test(v);

function decode(key, value) {
  if (NUMBER_KEYS.has(key)) return Number(value) || 0;
  if (BOOL_KEYS.has(key)) return value === '1' || value === 'true';
  return value;
}

export function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const row of q.all('SELECT key, value FROM settings')) {
    if (row.key in DEFAULT_SETTINGS) out[row.key] = decode(row.key, row.value);
  }
  return out;
}

export function getSetting(key) {
  return getSettings()[key];
}

export function saveSettings(patch) {
  for (const [key, raw] of Object.entries(patch)) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    let value;
    if (NUMBER_KEYS.has(key)) value = String(Math.max(0, Math.round(Number(raw) || 0)));
    else if (BOOL_KEYS.has(key)) value = raw === true || raw === 'true' || raw === 1 || raw === '1' ? '1' : '0';
    else value = String(raw ?? '').trim().slice(0, 2000);
    if (IMAGE_KEYS.has(key) && value && !isLocalImage(value)) value = '';
    if (key === 'promo_link' && value && !isLocalLink(value)) value = '/shop?sale=1';
    if (key === 'promo_ends_at' && value && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) value = '';
    q.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
  }
  return getSettings();
}
