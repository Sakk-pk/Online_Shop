import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Product } from '@/features/products/services/productService';
import { addItem, cartCount, cartTotal, readCart, setQuantity, type CartEntry } from '../cart-model';
import { toast } from 'sonner';
interface CartContextValue { items: CartEntry[]; count: number; total: number; ready: boolean; preview: boolean; setPreview: (preview: boolean) => void; add: (product: Product, quantity?: number) => void; update: (id: string, quantity: number) => void; remove: (id: string) => void; clear: () => void }
const CartContext = createContext<CartContextValue | null>(null);
export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartEntry[]>([]);
  const [ready, setReady] = useState(false);
  const [preview, setPreview] = useState(false);
  useEffect(() => { try { setItems(readCart(localStorage.getItem('minishop-cart-v1'))); } catch { /* Storage can be disabled. */ } setReady(true); }, []);
  useEffect(() => { if (ready) { try { localStorage.setItem('minishop-cart-v1', JSON.stringify(items)); } catch { /* Cart stays usable in memory. */ } } }, [items, ready]);
  return <CartContext.Provider value={{ items, ready, preview, setPreview, count: cartCount(items), total: cartTotal(items), add: (product, quantity = 1) => { setItems(current => addItem(current, product, quantity)); toast.success(`${product.name} added to your bag`); }, update: (id, quantity) => setItems(current => setQuantity(current, id, quantity)), remove: id => setItems(current => current.filter(item => item.product.id !== id)), clear: () => setItems([]) }}>{children}</CartContext.Provider>;
}
export function useCart() { const value = useContext(CartContext); if (!value) throw new Error('CartProvider is required.'); return value; }
