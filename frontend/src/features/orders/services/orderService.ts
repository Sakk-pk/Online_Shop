import axios from 'axios';
import type { CartEntry } from '@/features/cart/cart-model';
import { cartTotal } from '@/features/cart/cart-model';

export const orderApi = axios.create({ baseURL: import.meta.env['VITE_ORDER_API_URL'] || 'http://localhost:5002/api', timeout: 15000 });
export interface OrderHistoryRecord {
  id: number;
  userId: number;
  status: string;
  totalAmount: number;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    id: number;
    productId: number;
    productName: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export function orderPayload(items: CartEntry[]) {
  if (!items.length) throw new Error('Your bag is empty.');
  if (items.some(item => item.product.preview)) throw new Error('Preview products cannot be ordered. Connect your Product Service to place a real order.');
  return { items: items.map(({ product, quantity }) => ({ product_id: product.id, quantity, price: product.price })), total_amount: cartTotal(items) };
}
export async function placeOrder(items: CartEntry[], token: string): Promise<{ id: string | null; status: string }> {
  try {
    const { data } = await orderApi.post('/orders', orderPayload(items), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!data || typeof data !== 'object') throw new Error('The Order Service returned an invalid confirmation. Your bag has been kept.');
    const order = data.order ?? data.data ?? data;
    if (!order || typeof order !== 'object' || data.success === false) throw new Error('The order was not confirmed. Your bag has been kept.');
    return { id: order.id != null || order.order_id != null ? String(order.id ?? order.order_id) : null, status: String(order.status ?? order.order_status ?? 'Confirmed') };
  } catch (err) {
    if (axios.isAxiosError(err)) {
      const apiError = err.response?.data?.error;
      if (typeof apiError === 'string' && apiError.trim()) {
        throw new Error(apiError);
      }
    }
    throw err;
  }
}

export async function fetchMyOrders(token: string, page = 1, limit = 20): Promise<OrderHistoryRecord[]> {
  const { data } = await orderApi.get<{ orders?: OrderHistoryRecord[] }>('/orders/me', {
    params: { page, limit },
    headers: { Authorization: `Bearer ${token}` },
  });
  return Array.isArray(data?.orders) ? data.orders : [];
}
