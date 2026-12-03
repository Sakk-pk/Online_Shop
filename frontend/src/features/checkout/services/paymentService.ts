import axios from 'axios';

export type PaymentMethod = 'card' | 'bank_transfer' | 'cash';

export interface PaymentRecord {
  id: number;
  orderId: number;
  amount: number;
  currency: string;
  method: string;
  status: string;
  transactionRef: string;
  createdAt: string;
  updatedAt: string;
}

export const paymentApi = axios.create({
  baseURL: import.meta.env['VITE_PAYMENT_API_URL'] || 'http://localhost:5003/api',
  timeout: 15000,
});

export async function processPayment(
  orderId: string,
  token: string,
  method: PaymentMethod = 'card'
): Promise<{ id: string; status: string; transactionRef: string; method: string }> {
  const { data } = await paymentApi.post('/payments', {
    order_id: Number(orderId),
    method,
  }, {
    headers: { Authorization: `Bearer ${token}` },
  });

  const payment = data?.payment ?? data?.data ?? data;
  if (!payment || typeof payment !== 'object') {
    throw new Error('The Payment Service returned an invalid response.');
  }

  return {
    id: String(payment.id ?? ''),
    status: String(payment.status ?? 'paid'),
    transactionRef: String(payment.transactionRef ?? ''),
    method: String(payment.method ?? method),
  };
}

export async function fetchMyPayments(token: string, page = 1, limit = 20): Promise<PaymentRecord[]> {
  const { data } = await paymentApi.get<{ payments?: PaymentRecord[] }>('/payments/me', {
    params: { page, limit },
    headers: { Authorization: `Bearer ${token}` },
  });
  return Array.isArray(data?.payments) ? data.payments : [];
}
