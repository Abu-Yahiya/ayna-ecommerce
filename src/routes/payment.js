// SSLCommerz browser callbacks (form POSTs from the gateway) and IPN.
import { redirect, sendText } from '../http.js';
import { validatePayment, markPaymentFailed, sslEnabled } from '../sslcommerz.js';

const orderLink = (order, flag) => (order ? `/order?no=${order.order_no}&t=${order.access_token}&payment=${flag}` : '/');

export default function register(r) {
  r.post('/payment/sslcommerz/success', async ({ res, body }) => {
    if (!sslEnabled()) return redirect(res, '/');
    try {
      const order = await validatePayment({ val_id: body.val_id, tran_id: body.tran_id });
      return redirect(res, orderLink(order, order?.payment_status === 'paid' ? 'success' : 'unverified'));
    } catch (err) {
      console.error('[sslcommerz] validation error:', err.message);
      return redirect(res, '/');
    }
  });

  r.post('/payment/sslcommerz/fail', ({ res, body }) => redirect(res, orderLink(markPaymentFailed(body.tran_id, 'failed'), 'failed')));
  r.post('/payment/sslcommerz/cancel', ({ res, body }) => redirect(res, orderLink(markPaymentFailed(body.tran_id, 'cancelled'), 'cancelled')));

  // Server-to-server notification; the source of truth even if the customer closes the browser.
  r.post('/payment/sslcommerz/ipn', async ({ res, body }) => {
    if (!sslEnabled()) return sendText(res, 404, 'Not found');
    try {
      if (body.status === 'VALID' || body.status === 'VALIDATED') await validatePayment({ val_id: body.val_id, tran_id: body.tran_id });
      else if (body.tran_id) markPaymentFailed(body.tran_id, String(body.status || 'failed').toLowerCase().slice(0, 20));
    } catch (err) {
      console.error('[sslcommerz] IPN error:', err.message);
    }
    return sendText(res, 200, 'OK');
  });
}
