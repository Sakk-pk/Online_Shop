import axios from 'axios';

export const paymentApi = axios.create({
  baseURL: import.meta.env['VITE_PAYMENT_API_URL'] || 'http://localhost:5003/api',
  timeout: 15000,
});

export async function processPayment(
  orderId: string,
  method = 'card'
): Promise<{ id: string; status: string; transactionRef: string }> {
  const { data } = await paymentApi.post('/payments', {
    order_id: Number(orderId),
    method,
  });

  const payment = data?.payment ?? data?.data ?? data;
  if (!payment || typeof payment !== 'object') {
    throw new Error('The Payment Service returned an invalid response.');
  }

  return {
    id: String(payment.id ?? ''),
    status: String(payment.status ?? 'paid'),
    transactionRef: String(payment.transactionRef ?? ''),
  };
}
