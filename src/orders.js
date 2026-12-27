// Order pricing, creation, status workflow and stock movements.
import crypto from 'node:crypto';
import { q, tx, now } from './db.js';
import { HttpError, bad } from './http.js';
import { getSettings } from './settings.js';

export const STATUSES = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  packed: 'Packed',
  shipped: 'Shipped',
  delivered: 'Delivered',
  failed_delivery: 'Failed delivery',
  cancelled: 'Cancelled',
  returned: 'Returned',
  refunded: 'Refunded',
};

// Allowed next statuses for each status.
export const TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'packed', 'shipped', 'cancelled'],
  processing: ['packed', 'shipped', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'failed_delivery', 'returned'],
  failed_delivery: ['shipped', 'returned', 'cancelled'],
  delivered: ['returned'],
  returned: ['refunded'],
  cancelled: [],
  refunded: [],
};

export const PAYMENT_STATUSES = { unpaid: 'Unpaid', pending: 'Awaiting payment', paid: 'Paid', failed: 'Failed', refunded: 'Refunded' };

// Statuses whose stock has left the shelf (stock is deducted on confirmation).
const STOCK_OUT = new Set(['confirmed', 'processing', 'packed', 'shipped', 'delivered', 'failed_delivery']);

export function deliveryFee(area, subtotal, settings = getSettings()) {
  if (settings.free_delivery_min > 0 && subtotal >= settings.free_delivery_min) return 0;
  return area === 'outside' ? settings.delivery_fee_outside : settings.delivery_fee_dhaka;
}

/**
 * Prices a cart from the database. Never trusts client prices.
 * Returns { lines, problems, subtotal, delivery_fee, total }.
 */
export function quoteCart(items, area = 'dhaka') {
  const settings = getSettings();
  if (!Array.isArray(items)) throw bad('Cart is not valid');
  const merged = new Map();
  for (const it of items.slice(0, 50)) {
    const id = Number(it?.variant_id);
    const qty = Math.floor(Number(it?.qty));
    if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
    merged.set(id, (merged.get(id) || 0) + qty);
  }
  const lines = [];
  const problems = [];
  for (const [variantId, wanted] of merged) {
    const row = q.get(
      `SELECT v.*, p.name AS product_name, p.slug, p.is_active AS product_active, p.variant_name,
              (SELECT path FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort_order, i.id LIMIT 1) AS product_image
         FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`, variantId);
    if (!row || !row.is_active || !row.product_active) {
      problems.push({ variant_id: variantId, message: 'This item is no longer available and was removed.' });
      continue;
    }
    const price = row.sale_price !== null && row.sale_price < row.price ? row.sale_price : row.price;
    const maxQty = Math.min(settings.max_qty_per_item || 10, Math.max(0, row.stock));
    if (maxQty <= 0) {
      problems.push({ variant_id: variantId, message: `${row.product_name}${row.label ? ` (${row.label})` : ''} is out of stock.` });
    }
    const qty = Math.min(wanted, Math.max(maxQty, 0));
    if (qty > 0 && qty < wanted) {
      problems.push({ variant_id: variantId, message: `Only ${qty} of ${row.product_name}${row.label ? ` (${row.label})` : ''} available. Quantity updated.` });
    }
    lines.push({
      variant_id: row.id,
      product_id: row.product_id,
      slug: row.slug,
      name: row.product_name,
      variant_label: row.label,
      variant_name: row.variant_name,
      sku: row.sku || '',
      image: row.image || row.product_image,
      price,
      regular_price: row.price,
      qty,
      requested_qty: wanted,
      max_qty: maxQty,
      line_total: price * qty,
    });
  }
  const subtotal = lines.reduce((s, l) => s + l.line_total, 0);
  const fee = lines.some((l) => l.qty > 0) ? deliveryFee(area, subtotal, settings) : 0;
  return {
    lines,
    problems,
    subtotal,
    delivery_fee: fee,
    discount: 0,
    total: subtotal + fee,
    free_delivery_min: settings.free_delivery_min,
  };
}

export function addEvent(orderId, { status = null, note = '', isPublic = true, userId = null } = {}) {
  q.run('INSERT INTO order_events(order_id, status, note, is_public, created_by, created_at) VALUES (?,?,?,?,?,?)',
    orderId, status, note, isPublic ? 1 : 0, userId, now());
}

/** Creates an order from a validated checkout payload. */
export function createOrder({ items, contact, address, note, paymentMethod, userId }) {
  return tx(() => {
    const quote = quoteCart(items, address.area);
    const lines = quote.lines.filter((l) => l.qty > 0);
    if (!lines.length) throw bad(quote.problems[0]?.message || 'Your cart is empty');
    // If any quantity changed (stock/price), make the customer review before placing.
    const changed = quote.problems.length > 0 || lines.length !== quote.lines.length;
    if (changed) {
      const err = new HttpError(409, quote.problems[0]?.message || 'Your cart changed. Please review it.');
      err.fields = { cart: 'changed' };
      throw err;
    }
    const t = now();
    const token = crypto.randomBytes(18).toString('base64url');
    const info = q.run(
      `INSERT INTO orders(access_token, user_id, customer_name, phone, email, area, city, address_line, customer_note,
                          subtotal, delivery_fee, discount, total, payment_method, payment_status, status, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      token, userId || null, contact.name, contact.phone, contact.email || '', address.area, address.city, address.address_line,
      note || '', quote.subtotal, quote.delivery_fee, 0, quote.total, paymentMethod,
      paymentMethod === 'cod' ? 'unpaid' : 'pending', 'pending', t, t,
    );
    const orderId = Number(info.lastInsertRowid);
    const orderNo = String(100000 + orderId);
    q.run('UPDATE orders SET order_no = ? WHERE id = ?', orderNo, orderId);
    for (const l of lines) {
      q.run(
        `INSERT INTO order_items(order_id, product_id, variant_id, product_name, variant_label, sku, image, unit_price, qty, line_total)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        orderId, l.product_id, l.variant_id, l.name, l.variant_label || '', l.sku, l.image, l.price, l.qty, l.line_total,
      );
    }
    addEvent(orderId, { status: 'pending', note: 'Order placed' });
    return { id: orderId, order_no: orderNo, access_token: token, total: quote.total };
  });
}

function moveStock(variantId, change, reason, { orderId = null, userId = null, note = '' } = {}) {
  const v = q.get('SELECT stock FROM variants WHERE id = ?', variantId);
  if (!v) return;
  const after = v.stock + change;
  q.run('UPDATE variants SET stock = ? WHERE id = ?', after, variantId);
  q.run('INSERT INTO stock_movements(variant_id, change, stock_after, reason, note, order_id, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
    variantId, change, after, reason, note, orderId, userId, now());
}

export function adjustStock(variantId, change, reason, opts) {
  return tx(() => moveStock(variantId, change, reason, opts));
}

/** Changes order status, handling stock deduction/restoration and sales counts. */
export function changeStatus(orderId, to, { note = '', restock = false, userId = null, force = false } = {}) {
  return tx(() => {
    const order = q.get('SELECT * FROM orders WHERE id = ?', orderId);
    if (!order) throw new HttpError(404, 'Order not found');
    if (!STATUSES[to]) throw bad('Unknown status');
    if (order.status === to) throw bad(`Order is already ${STATUSES[to].toLowerCase()}`);
    if (!force && !TRANSITIONS[order.status].includes(to)) {
      throw bad(`Cannot change status from ${STATUSES[order.status]} to ${STATUSES[to]}`);
    }
    const items = q.all('SELECT * FROM order_items WHERE order_id = ?', orderId);

    // Deduct stock the first time the order is confirmed (or moved past pending).
    if (STOCK_OUT.has(to) && !order.stock_deducted) {
      const short = [];
      for (const it of items) {
        const v = it.variant_id && q.get('SELECT stock FROM variants WHERE id = ?', it.variant_id);
        if (v && v.stock < it.qty) short.push(`${it.product_name}${it.variant_label ? ` (${it.variant_label})` : ''}: ${v.stock} in stock, ${it.qty} needed`);
      }
      if (short.length) throw bad(`Not enough stock to confirm. ${short.join('; ')}. Update stock first.`);
      for (const it of items) {
        if (it.variant_id && q.get('SELECT 1 FROM variants WHERE id = ?', it.variant_id)) {
          moveStock(it.variant_id, -it.qty, 'order', { orderId, userId, note: `Order #${order.order_no}` });
        }
        if (it.product_id) q.run('UPDATE products SET sold_count = sold_count + ? WHERE id = ?', it.qty, it.product_id);
      }
      q.run('UPDATE orders SET stock_deducted = 1 WHERE id = ?', orderId);
    }

    // Put stock back when cancelling/returning, only if the admin asks (items may be damaged).
    if ((to === 'cancelled' || to === 'returned') && order.stock_deducted) {
      for (const it of items) {
        if (it.product_id) q.run('UPDATE products SET sold_count = MAX(sold_count - ?, 0) WHERE id = ?', it.qty, it.product_id);
        if (restock && it.variant_id && q.get('SELECT 1 FROM variants WHERE id = ?', it.variant_id)) {
          moveStock(it.variant_id, it.qty, to === 'cancelled' ? 'cancel' : 'return', { orderId, userId, note: `Order #${order.order_no}` });
        }
      }
      q.run('UPDATE orders SET stock_deducted = 0 WHERE id = ?', orderId);
    }

    q.run('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?', to, now(), orderId);

    // Cash on delivery is collected on delivery.
    if (to === 'delivered' && order.payment_method === 'cod' && order.payment_status !== 'paid') {
      q.run("UPDATE orders SET payment_status = 'paid' WHERE id = ?", orderId);
      q.run(`INSERT INTO payments(order_id, method, amount, status, note, created_at, updated_at) VALUES (?, 'cod', ?, 'paid', 'Cash collected on delivery', ?, ?)`,
        orderId, order.total, now(), now());
    }
    if (to === 'refunded' && order.payment_status === 'paid') {
      q.run("UPDATE orders SET payment_status = 'refunded' WHERE id = ?", orderId);
    }
    if (to === 'cancelled' && order.payment_status === 'pending') {
      q.run("UPDATE orders SET payment_status = 'unpaid' WHERE id = ?", orderId);
    }

    addEvent(orderId, { status: to, note, userId });
    return q.get('SELECT * FROM orders WHERE id = ?', orderId);
  });
}

/** Loads an order with items and events. */
export function loadOrder(where, param, { admin = false } = {}) {
  const order = q.get(`SELECT * FROM orders WHERE ${where}`, param);
  if (!order) return null;
  const items = q.all(
    `SELECT oi.*, p.slug FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.id`, order.id);
  const events = q.all(
    `SELECT e.status, e.note, e.created_at, e.is_public, u.name AS by_name FROM order_events e LEFT JOIN users u ON u.id = e.created_by
      WHERE e.order_id = ? ${admin ? '' : 'AND e.is_public = 1'} ORDER BY e.id`, order.id);
  const out = {
    order_no: order.order_no,
    status: order.status,
    status_label: STATUSES[order.status],
    payment_method: order.payment_method,
    payment_status: order.payment_status,
    payment_status_label: PAYMENT_STATUSES[order.payment_status],
    customer_name: order.customer_name,
    phone: order.phone,
    email: order.email,
    area: order.area,
    city: order.city,
    address_line: order.address_line,
    customer_note: order.customer_note,
    subtotal: order.subtotal,
    delivery_fee: order.delivery_fee,
    discount: order.discount,
    total: order.total,
    courier: order.courier,
    tracking_code: order.tracking_code,
    created_at: order.created_at,
    updated_at: order.updated_at,
    can_cancel: order.status === 'pending',
    items: items.map((i) => ({
      id: i.id, product_name: i.product_name, variant_label: i.variant_label, sku: i.sku, image: i.image, slug: i.slug,
      unit_price: i.unit_price, qty: i.qty, line_total: i.line_total, ...(admin ? { serials: i.serials, variant_id: i.variant_id, product_id: i.product_id } : {}),
    })),
    events: events.map((e) => ({ status: e.status, status_label: e.status ? STATUSES[e.status] : null, note: e.note, created_at: e.created_at, ...(admin ? { is_public: !!e.is_public, by: e.by_name } : {}) })),
  };
  if (admin) {
    out.id = order.id;
    out.user_id = order.user_id;
    out.admin_note = order.admin_note;
    out.stock_deducted = !!order.stock_deducted;
    out.next_statuses = TRANSITIONS[order.status].map((s) => ({ value: s, label: STATUSES[s] }));
    out.payments = q.all('SELECT id, method, amount, status, tran_id, val_id, bank_tran_id, card_type, note, created_at FROM payments WHERE order_id = ? ORDER BY id', order.id);
  }
  return out;
}
