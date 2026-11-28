import axios from 'axios';
import type { CartEntry } from '@/features/cart/cart-model';
import { cartTotal } from '@/features/cart/cart-model';

export const orderApi = axios.create({ baseURL: import.meta.env['VITE_ORDER_API_URL'] || 'http://localhost:5002/api', timeout: 15000 });
export function orderPayload(items: CartEntry[]) {
  if (!items.length) throw new Error('Your bag is empty.');
  if (items.some(item => item.product.preview)) throw new Error('Preview products cannot be ordered. Connect your Product Service to place a real order.');
  return { items: items.map(({ product, quantity }) => ({ product_id: product.id, quantity, price: product.price })), total_amount: cartTotal(items) };
}
export async function placeOrder(items: CartEntry[]): Promise<{ id: string | null; status: string }> {
  const { data } = await orderApi.post('/orders', orderPayload(items));
  if (!data || typeof data !== 'object') throw new Error('The Order Service returned an invalid confirmation. Your bag has been kept.');
  const order = data.order ?? data.data ?? data;
  if (!order || typeof order !== 'object' || data.success === false) throw new Error('The order was not confirmed. Your bag has been kept.');
  return { id: order.id != null || order.order_id != null ? String(order.id ?? order.order_id) : null, status: String(order.status ?? order.order_status ?? 'Confirmed') };
}
