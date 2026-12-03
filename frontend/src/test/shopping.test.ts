import { describe, expect, it, vi } from 'vitest';
import { addItem, setQuantity, cartTotal, cartCount, readCart } from '@/features/cart/cart-model';
import { normalizeProducts, normalizeProduct, type Product } from '@/features/products/services/productService';
import { orderPayload, orderApi, placeOrder } from '@/features/orders/services/orderService';

const product: Product = { id: '1', name: 'Court Classic', price: 95, image: '/shoe.jpg', description: 'A shoe', category: 'Sneakers' };
describe('Shopping rules', () => {
  it('merges repeat additions and counts all selected quantities', () => {
    const cart = addItem(addItem([], product, 1), product, 2);
    expect(cart).toHaveLength(1);
    expect(cartCount(cart)).toBe(3);
  });
  it('calculates item quantities into the total', () => {
    expect(cartTotal([{ product, quantity: 2 }, { product: { ...product, id: '2', price: 120 }, quantity: 1 }])).toBe(310);
  });
  it('does not decrease quantity below one', () => {
    const cart = [{ product, quantity: 1 }];
    expect(setQuantity(cart, '1', 0)[0]?.quantity).toBe(1);
  });
  it('restores the saved cart and discards invalid storage', () => {
    expect(readCart(JSON.stringify([{ product, quantity: 2 }]))[0]?.quantity).toBe(2);
    expect(readCart('not json')).toEqual([]);
    expect(readCart(JSON.stringify([{ product, quantity: -1 }]))).toEqual([]);
  });
  it('uses product service values and accepts the service envelopes', () => {
    expect(normalizeProducts({ products: [{ id: 8, name: 'Live Shoe', price: '79.50', image_url: 'https://example.com/shoe.jpg' }] })[0]).toEqual({ id: '8', name: 'Live Shoe', price: 79.5, image: 'https://example.com/shoe.jpg', description: '', category: 'Sneakers' });
    expect(() => normalizeProduct({ id: 1, name: 'Bad shoe', price: -10 })).toThrow();
  });
  it('sends order item quantities and total amount', () => {
    expect(orderPayload([{ product, quantity: 2 }])).toEqual({ items: [{ product_id: '1', quantity: 2, price: 95 }], total_amount: 190 });
  });
  it('rejects preview products instead of creating fake orders', () => {
    expect(() => orderPayload([{ product: { ...product, preview: true }, quantity: 1 }])).toThrow('Preview products cannot be ordered');
  });
  it('rejects an empty checkout', () => { expect(() => orderPayload([])).toThrow('Your bag is empty'); });
  it('reads the returned order ID and status', async () => {
    const request = vi.spyOn(orderApi, 'post').mockResolvedValueOnce({ data: { order: { order_id: 42, status: 'pending' } } });
    expect(await placeOrder([{ product, quantity: 1 }], 'test-token')).toEqual({ id: '42', status: 'pending' });
    expect(request).toHaveBeenCalledWith('/orders', { items: [{ product_id: '1', quantity: 1, price: 95 }], total_amount: 95 }, { headers: { Authorization: 'Bearer test-token' } });
    request.mockRestore();
  });
  it('does not accept explicit order failure as confirmation', async () => {
    const request = vi.spyOn(orderApi, 'post').mockResolvedValueOnce({ data: { success: false, message: 'Failed' } });
    await expect(placeOrder([{ product, quantity: 1 }], 'test-token')).rejects.toThrow('not confirmed');
    request.mockRestore();
  });
});