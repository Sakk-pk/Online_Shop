import type { Product } from '@/features/products/services/productService';
export interface CartEntry { product: Product; quantity: number }
export const money = (value: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
export const cartTotal = (items: CartEntry[]) => Math.round(items.reduce((sum, item) => sum + item.product.price * item.quantity, 0) * 100) / 100;
export const cartCount = (items: CartEntry[]) => items.reduce((sum, item) => sum + item.quantity, 0);
export function addItem(items: CartEntry[], product: Product, quantity: number): CartEntry[] {
  if (!Number.isInteger(quantity) || quantity < 1) return items;
  const existing = items.find(item => item.product.id === product.id && Boolean(item.product.preview) === Boolean(product.preview));
  return existing ? items.map(item => item === existing ? { ...item, quantity: item.quantity + quantity } : item) : [...items, { product, quantity }];
}
export function setQuantity(items: CartEntry[], id: string, quantity: number): CartEntry[] {
  if (!Number.isInteger(quantity) || quantity < 1) return items;
  return items.map(item => item.product.id === id ? { ...item, quantity } : item);
}
export function readCart(value: string | null): CartEntry[] {
  if (!value) return [];
  try { const entries: unknown = JSON.parse(value); if (!Array.isArray(entries)) return [];
    return entries.filter((entry): entry is CartEntry => {
      if (!entry || typeof entry !== 'object') return false;
      const { product, quantity } = entry;
      return product && typeof product.id === 'string' && typeof product.name === 'string' && typeof product.image === 'string' && typeof product.category === 'string' && typeof product.description === 'string' && typeof product.price === 'number' && Number.isFinite(product.price) && product.price >= 0 && Number.isInteger(quantity) && quantity > 0 && (product.preview === undefined || typeof product.preview === 'boolean');
    });
  } catch { return []; }
}
