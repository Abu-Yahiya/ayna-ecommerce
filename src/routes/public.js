// Storefront API: store info, catalogue, cart pricing, checkout and order tracking.
import { q } from '../db.js';
import { bad, notFound, HttpError, rateLimit, clientIp } from '../http.js';
import { v } from '../validate.js';
import { getSettings } from '../settings.js';
import { listProducts, listFacets, listCategories, getProduct, ATTRIBUTE_FIELDS } from '../catalog.js';
import { quoteCart, createOrder, loadOrder, changeStatus } from '../orders.js';
import { currentUser } from '../auth.js';
import { initPayment, paymentOptions } from '../sslcommerz.js';

export function publicStoreInfo() {
  const s = getSettings();
  return {
    name: s.store_name,
    tagline: s.store_tagline,
    hero_title: s.hero_title,
    hero_text: s.hero_text,
    logo: s.logo_image || null,
    hero_image: s.hero_image || '/assets/img/hero-bg.svg',
    promo: promoInfo(s),
    contact: {
      phone: s.contact_phone, email: s.contact_email, address: s.contact_address,
      whatsapp: s.whatsapp_number, hours: s.business_hours,
    },
    social: { facebook: s.facebook_url, instagram: s.instagram_url, youtube: s.youtube_url, tiktok: s.tiktok_url },
    delivery: {
      dhaka: s.delivery_fee_dhaka, outside: s.delivery_fee_outside,
      dhaka_days: s.delivery_days_dhaka, outside_days: s.delivery_days_outside,
      free_min: s.free_delivery_min,
    },
    payment_methods: paymentOptions(),
    max_qty_per_item: s.max_qty_per_item,
    currency: s.currency_symbol,
    show_sample_notice: s.show_sample_notice,
    categories: listCategories().map((c) => ({ name: c.name, slug: c.slug, kind: c.kind, description: c.description, image: c.image, product_count: c.product_count })),
  };
}

function promoInfo(s) {
  if (!s.promo_enabled || !s.promo_title) return null;
  // promo_ends_at is entered in Dhaka time (UTC+6).
  const ends = s.promo_ends_at ? new Date(`${s.promo_ends_at}:00+06:00`) : null;
  if (ends && ends.getTime() <= Date.now()) return null;
  return {
    label: s.promo_label, title: s.promo_title, text: s.promo_text,
    button: s.promo_button || 'Shop now', link: s.promo_link || '/shop?sale=1',
    image: s.promo_image || null, ends_at: ends ? ends.toISOString() : null,
  };
}

function parseListQuery(query) {
  const num = (x) => (x === null || x === '' || x === undefined ? undefined : Number(x));
  return {
    q: (query.get('q') || '').slice(0, 100),
    category: query.get('category') || undefined,
    brands: (query.get('brand') || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20),
    min: num(query.get('min')),
    max: num(query.get('max')),
    sort: query.get('sort') || 'relevance',
    page: num(query.get('page')) || 1,
    limit: num(query.get('limit')) || 24,
    onSale: query.get('sale') === '1',
    inStock: query.get('in_stock') === '1',
    featured: query.get('featured') === '1',
  };
}

function checkoutInput(body) {
  const contact = v(body.contact).str('name', { label: 'Full name', required: true, min: 2, max: 100 }).phone('phone', { label: 'Mobile number' }).email('email');
  const address = v(body.address)
    .oneOf('area', ['dhaka', 'outside'], { label: 'Delivery area' })
    .str('city', { label: 'City / district', required: true, max: 80 })
    .str('address_line', { label: 'Full address', required: true, min: 6, max: 300 });
  const rest = v(body).str('note', { max: 500 }).oneOf('payment_method', ['cod', 'sslcommerz'], { label: 'Payment method' }).bool('save_address');
  // Report every invalid field at once.
  const errors = { ...contact.errors, ...address.errors, ...rest.errors };
  if (Object.keys(errors).length) throw bad(Object.values(errors)[0], errors);
  return { contact: contact.out, address: address.out, ...rest.out };
}

export default function register(r) {
  r.get('/api/store', () => publicStoreInfo());

  r.get('/api/home', () => {
    const banners = q.all('SELECT title, subtitle, link_url, link_label, image FROM banners WHERE is_active = 1 ORDER BY sort_order, id');
    const categories = listCategories().filter((c) => c.product_count > 0).map((c) => ({
      name: c.name, slug: c.slug, description: c.description, product_count: c.product_count,
      image: c.image || q.get(`SELECT i.path FROM product_images i JOIN products p ON p.id = i.product_id
                                WHERE p.category_id = ? AND p.is_active = 1 ORDER BY p.is_featured DESC, p.sold_count DESC, i.sort_order LIMIT 1`, c.id)?.path || null,
    }));
    return {
      banners,
      categories,
      featured: listProducts({ featured: true, limit: 8, sort: 'relevance' }).items,
      new_arrivals: listProducts({ sort: 'newest', limit: 8 }).items,
      best_sellers: listProducts({ sort: 'popular', limit: 8 }).items.filter((p) => p.sold_count > 0),
      offers: listProducts({ onSale: true, limit: 8, sort: 'popular' }).items,
    };
  });

  r.get('/api/products', ({ query }) => {
    const opts = parseListQuery(query);
    const result = listProducts(opts);
    return { ...result, facets: listFacets(opts.category) };
  });

  r.get('/api/products/:slug', ({ params }) => {
    const p = getProduct(params.slug);
    if (!p) throw notFound('This product is not available');
    return p;
  });

  r.get('/api/categories', () => listCategories());
  r.get('/api/attribute-fields', () => ATTRIBUTE_FIELDS);

  r.get('/api/pages', () => q.all('SELECT slug, title FROM pages ORDER BY slug'));

  r.get('/api/pages/:slug', ({ params }) => {
    const page = q.get('SELECT slug, title, body, updated_at FROM pages WHERE slug = ?', params.slug);
    if (!page) throw notFound('Page not found');
    return page;
  });

  r.post('/api/cart/quote', ({ body }) => {
    const area = body.area === 'outside' ? 'outside' : 'dhaka';
    return quoteCart(body.items || [], area);
  });

  r.post('/api/checkout', async ({ req, body }) => {
    rateLimit(`checkout:${clientIp(req)}`, 20, 15 * 60_000);
    const input = checkoutInput(body);
    const methods = paymentOptions().map((m) => m.value);
    if (!methods.includes(input.payment_method)) throw bad('This payment method is not available', { payment_method: 'Choose another payment method' });
    const user = currentUser(req);
    if (user && user.role !== 'customer') throw bad('Admin accounts cannot place orders. Log out or use a customer account.');

    const order = createOrder({
      items: body.items, contact: input.contact, address: input.address, note: input.note,
      paymentMethod: input.payment_method, userId: user?.id,
    });

    if (user && input.save_address) {
      const exists = q.get('SELECT id FROM addresses WHERE user_id = ? AND address_line = ? AND city = ?', user.id, input.address.address_line, input.address.city);
      if (!exists) {
        const hasDefault = q.get('SELECT 1 FROM addresses WHERE user_id = ? AND is_default = 1', user.id);
        q.run('INSERT INTO addresses(user_id, label, name, phone, area, city, address_line, is_default, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
          user.id, 'Home', input.contact.name, input.contact.phone, input.address.area, input.address.city, input.address.address_line, hasDefault ? 0 : 1, new Date().toISOString());
      }
    }

    const orderUrl = `/order?no=${order.order_no}&t=${order.access_token}`;
    if (input.payment_method === 'sslcommerz') {
      try {
        const gateway = await initPayment(order.id);
        return { order_no: order.order_no, token: order.access_token, redirect: gateway };
      } catch (err) {
        console.error(err.message);
        return { order_no: order.order_no, token: order.access_token, redirect: `${orderUrl}&payment=error` };
      }
    }
    return { order_no: order.order_no, token: order.access_token, redirect: `${orderUrl}&placed=1` };
  });

  // View an order: owner (logged in) or anyone holding the private link token.
  r.get('/api/orders/:no', ({ req, params, query }) => {
    const row = q.get('SELECT id, user_id, access_token FROM orders WHERE order_no = ?', params.no);
    const user = currentUser(req);
    const ok = row && ((query.get('t') && query.get('t') === row.access_token) || (user && row.user_id === user.id) || user?.role === 'admin');
    if (!ok) throw notFound('Order not found');
    const order = loadOrder('id = ?', row.id);
    if (order.payment_method === 'sslcommerz' && ['pending', 'failed'].includes(order.payment_status) && order.status === 'pending') {
      order.can_retry_payment = paymentOptions().some((m) => m.value === 'sslcommerz');
    }
    return order;
  });

  r.post('/api/orders/:no/cancel', ({ req, params, body }) => {
    const row = q.get('SELECT id, user_id, access_token, status FROM orders WHERE order_no = ?', params.no);
    const user = currentUser(req);
    const ok = row && ((body.t && body.t === row.access_token) || (user && row.user_id === user.id));
    if (!ok) throw notFound('Order not found');
    if (row.status !== 'pending') throw bad('This order is already being prepared. Please contact us to cancel it.');
    const reason = String(body.reason || '').trim().slice(0, 300);
    changeStatus(row.id, 'cancelled', { note: `Cancelled by customer${reason ? `: ${reason}` : ''}`, userId: user?.id });
    return loadOrder('id = ?', row.id);
  });

  r.post('/api/orders/:no/pay', async ({ req, params, body }) => {
    rateLimit(`pay:${clientIp(req)}`, 10, 15 * 60_000);
    const row = q.get('SELECT * FROM orders WHERE order_no = ?', params.no);
    const user = currentUser(req);
    const ok = row && ((body.t && body.t === row.access_token) || (user && row.user_id === user.id));
    if (!ok) throw notFound('Order not found');
    if (row.payment_method !== 'sslcommerz' || row.status !== 'pending' || row.payment_status === 'paid') throw bad('This order cannot be paid online now');
    try {
      return { redirect: await initPayment(row.id) };
    } catch (err) {
      console.error(err.message);
      throw new HttpError(502, 'The payment gateway is not responding. Please try again in a few minutes.');
    }
  });

  // Guest tracking with order number + phone.
  r.post('/api/track', ({ req, body }) => {
    rateLimit(`track:${clientIp(req)}`, 20, 15 * 60_000);
    const input = v(body).str('order_no', { label: 'Order number', required: true, max: 20 }).phone('phone').done();
    const row = q.get('SELECT order_no, access_token FROM orders WHERE order_no = ? AND phone = ?', input.order_no.replace(/^#/, ''), input.phone);
    if (!row) throw notFound('We could not find an order with that number and phone');
    return { order_no: row.order_no, token: row.access_token };
  });
}
