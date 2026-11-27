import axios from 'axios';
import { queryOptions } from '@tanstack/react-query';

export interface Product { id: string; name: string; price: number; description: string; category: string; image: string; preview?: boolean }
export const productApi = axios.create({ baseURL: import.meta.env['VITE_PRODUCT_API_URL'] || 'http://localhost:5001/api', timeout: 10000 });
function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object') throw new Error('Invalid product response.'); return value as Record<string, unknown>; }
export function normalizeProduct(value: unknown): Product {
  const p = record(value);
  const id = p['id'] ?? p['product_id'];
  const name = p['name'] ?? p['product_name'];
  const price = Number(p['price']);
  if (id == null || typeof name !== 'string' || !Number.isFinite(price) || price < 0) throw new Error('The Product Service returned an invalid product.');
  return { id: String(id), name, price, description: String(p['description'] ?? ''), category: String(p['category'] ?? 'Sneakers'), image: String(p['image'] ?? p['image_url'] ?? p['imageUrl'] ?? '') };
}
export function normalizeProducts(value: unknown): Product[] {
  const payload = Array.isArray(value) ? value : record(value)['products'] ?? record(value)['data'];
  if (!Array.isArray(payload)) throw new Error('The Product Service returned an invalid collection.');
  return payload.map(normalizeProduct);
}
export const productsOptions = queryOptions({ queryKey: ['products'], queryFn: async () => normalizeProducts((await productApi.get('/products')).data), retry: false, staleTime: 60000 });
export const productOptions = (id: string) => queryOptions({ queryKey: ['product', id], queryFn: async () => { const { data } = await productApi.get(`/products/${encodeURIComponent(id)}`); const p = record(data); return normalizeProduct(p['product'] ?? p['data'] ?? data); }, retry: false, staleTime: 60000 });
