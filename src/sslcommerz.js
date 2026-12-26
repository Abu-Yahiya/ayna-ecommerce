// SSLCommerz hosted-checkout integration (API v4).
// Docs: https://developer.sslcommerz.com/doc/v4/
import crypto from 'node:crypto';
import { config } from './config.js';
import { q, tx, now } from './db.js';
import { addEvent } from './orders.js';
import { getSettings } from './settings.js';

export const sslEnabled = () => config.sslcommerz.enabled;

/** Starts a payment session and returns the gateway URL to redirect the customer to. */
export async function initPayment(orderId) {
  const order = q.get('SELECT * FROM orders WHERE id = ?', orderId);
  const items = q.all('SELECT product_name, qty FROM order_items WHERE order_id = ?', orderId);
  const tranId = `${order.order_no}-${crypto.randomBytes(4).toString('hex')}`;
  q.run(`INSERT INTO payments(order_id, method, amount, status, tran_id, created_at, updated_at) VALUES (?, 'sslcommerz', ?, 'initiated', ?, ?, ?)`,
    orderId, order.total, tranId, now(), now());

  const host = new URL(config.baseUrl).hostname;
  const cb = `${config.baseUrl}/payment/sslcommerz`;
  const body = new URLSearchParams({
    store_id: config.sslcommerz.storeId,
    store_passwd: config.sslcommerz.storePassword,
    total_amount: order.total.toFixed(2),
    currency: 'BDT',
    tran_id: tranId,
    success_url: `${cb}/success`,
    fail_url: `${cb}/fail`,
    cancel_url: `${cb}/cancel`,
    ipn_url: `${cb}/ipn`,
    value_a: order.order_no,
    cus_name: order.customer_name,
    cus_email: order.email || `customer@${host}`,
    cus_phone: order.phone,
    cus_add1: order.address_line,
    cus_city: order.city,
    cus_country: 'Bangladesh',
    shipping_method: 'Courier',
    num_of_item: String(items.reduce((s, i) => s + i.qty, 0)),
    ship_name: order.customer_name,
    ship_add1: order.address_line,
    ship_city: order.city,
    ship_postcode: '1000',
    ship_country: 'Bangladesh',
    product_name: items.map((i) => i.product_name).join(', ').slice(0, 250),
    product_category: 'General',
    product_profile: 'general',
  });
  const res = await fetch(`${config.sslcommerz.apiBase}/gwprocess/v4/api.php`, { method: 'POST', body, signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (data.status !== 'SUCCESS' || !data.GatewayPageURL) {
    q.run(`UPDATE payments SET status = 'failed', note = ?, updated_at = ? WHERE tran_id = ?`, String(data.failedreason || 'Gateway error').slice(0, 300), now(), tranId);
    throw new Error(`SSLCommerz: ${data.failedreason || 'could not start payment'}`);
  }
  return data.GatewayPageURL;
}

/** Validates a val_id with SSLCommerz and records the payment. Returns the order row. */
export async function validatePayment({ val_id, tran_id }) {
  const payment = tran_id && q.get('SELECT * FROM payments WHERE tran_id = ?', tran_id);
  if (!payment) return null;
  const order = q.get('SELECT * FROM orders WHERE id = ?', payment.order_id);
  if (payment.status === 'paid') return order;
  if (!val_id) return order;

  const url = new URL(`${config.sslcommerz.apiBase}/validator/api/validationserverAPI.php`);
  url.search = new URLSearchParams({ val_id, store_id: config.sslcommerz.storeId, store_passwd: config.sslcommerz.storePassword, format: 'json' });
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  const valid = (data.status === 'VALID' || data.status === 'VALIDATED')
    && data.tran_id === tran_id
    && data.currency_type === 'BDT'
    && Math.abs(Number(data.currency_amount) - payment.amount) < 0.01;

  tx(() => {
    const fresh = q.get('SELECT status FROM payments WHERE id = ?', payment.id);
    if (fresh.status === 'paid') return;
    q.run(`UPDATE payments SET status = ?, val_id = ?, bank_tran_id = ?, card_type = ?, raw = ?, updated_at = ? WHERE id = ?`,
      valid ? 'paid' : 'failed', val_id, data.bank_tran_id || '', data.card_type || '', JSON.stringify(data).slice(0, 8000), now(), payment.id);
    if (valid) {
      q.run(`UPDATE orders SET payment_status = 'paid', updated_at = ? WHERE id = ?`, now(), order.id);
      addEvent(order.id, { note: `Online payment received (${data.card_type || 'SSLCommerz'})` });
    } else {
      addEvent(order.id, { note: 'Online payment could not be verified', isPublic: false });
    }
  });
  return q.get('SELECT * FROM orders WHERE id = ?', order.id);
}

export function markPaymentFailed(tran_id, reason) {
  const payment = tran_id && q.get('SELECT * FROM payments WHERE tran_id = ?', tran_id);
  if (!payment || payment.status === 'paid') return payment ? q.get('SELECT * FROM orders WHERE id = ?', payment.order_id) : null;
  q.run(`UPDATE payments SET status = ?, updated_at = ? WHERE id = ?`, reason, now(), payment.id);
  const order = q.get('SELECT * FROM orders WHERE id = ?', payment.order_id);
  if (order.payment_status !== 'paid') q.run(`UPDATE orders SET payment_status = 'failed', updated_at = ? WHERE id = ?`, now(), order.id);
  return order;
}

export function paymentOptions() {
  const s = getSettings();
  const out = [];
  if (s.cod_enabled) out.push({ value: 'cod', label: 'Cash on delivery', note: 'Pay in cash when you receive your order.' });
  if (s.online_payment_enabled && sslEnabled()) out.push({ value: 'sslcommerz', label: 'Pay online', note: 'bKash, Nagad, Rocket, Visa, Mastercard and more through SSLCommerz.' });
  return out;
}
