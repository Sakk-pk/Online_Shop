import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addItem, setQuantity, cartTotal, cartCount, readCart } from '@/features/cart/cart-model';
import { normalizeProducts, normalizeProduct, type Product } from '@/features/products/services/productService';
import { orderPayload, orderApi, placeOrder } from '@/features/orders/services/orderService';
import { paymentApi, processPayment } from '@/features/checkout/services/paymentService';

const clearCartMock = vi.fn();

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (opts: unknown) => opts,
  Link: ({ children, to }: { children: React.ReactNode; to?: string }) =>
    React.createElement('a', { href: to ?? '/' }, children),
}));

vi.mock('@/features/cart/context/CartContext', () => ({
  useCart: () => ({
    items: [
      {
        product: {
          id: '1',
          name: 'Court Classic',
          price: 95,
          image: '/shoe.jpg',
          description: 'A shoe',
          category: 'Sneakers',
        },
        quantity: 1,
      },
    ],
    count: 1,
    total: 95,
    clear: clearCartMock,
    ready: true,
  }),
}));

vi.mock('@/features/auth/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 101, name: 'Liza', email: 'liza@example.com' },
    token: 'test-token',
  }),
}));

import { CheckoutPage } from '@/routes/checkout';

function renderCheckout(client = new QueryClient()) {
  return render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(CheckoutPage)
    )
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearCartMock.mockReset();
});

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

  it('extracts orderStatus from the payment response', async () => {
    const payRequest = vi.spyOn(paymentApi, 'post').mockResolvedValueOnce({
      data: {
        payment: {
          id: 9,
          status: 'paid',
          transactionRef: 'TXN-9',
          method: 'card',
        },
        orderStatus: 'confirmed',
      },
    });

    await expect(processPayment('42', 'test-token', 'card')).resolves.toEqual({
      id: '9',
      status: 'paid',
      transactionRef: 'TXN-9',
      method: 'card',
      orderStatus: 'confirmed',
    });
    payRequest.mockRestore();
  });

  it('defaults missing payment status to pending rather than paid', async () => {
    const payRequest = vi.spyOn(paymentApi, 'post').mockResolvedValueOnce({
      data: { payment: { id: 10 } },
    });

    await expect(processPayment('42', 'test-token', 'card')).resolves.toMatchObject({
      status: 'pending',
      orderStatus: 'pending',
    });
    payRequest.mockRestore();
  });

  it('displays confirmed checkout UI only after payment succeeds and refreshes product queries', async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    vi.spyOn(orderApi, 'post').mockResolvedValueOnce({
      data: { order: { id: 42, status: 'pending' } },
    });
    vi.spyOn(paymentApi, 'post').mockResolvedValueOnce({
      data: {
        payment: {
          id: 9,
          status: 'paid',
          transactionRef: 'TXN-42',
          method: 'card',
        },
        orderStatus: 'confirmed',
      },
    });

    renderCheckout(queryClient);
    fireEvent.click(screen.getByRole('button', { name: /place order/i }));

    await waitFor(() => {
      expect(screen.getByText('You’re all set.')).toBeInTheDocument();
    });
    expect(screen.getByText('confirmed')).toBeInTheDocument();
    expect(screen.getByText('TXN-42')).toBeInTheDocument();
    expect(clearCartMock).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['products'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['product'] });
  });

  it('does not show confirmation or clear bag when payment fails after pending order creation', async () => {
    vi.spyOn(orderApi, 'post').mockResolvedValueOnce({
      data: { order: { id: 43, status: 'pending' } },
    });
    vi.spyOn(paymentApi, 'post').mockRejectedValueOnce(new Error('Payment declined'));

    renderCheckout();
    fireEvent.click(screen.getByRole('button', { name: /place order/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Payment declined');
    });
    expect(screen.queryByText('You’re all set.')).not.toBeInTheDocument();
    expect(clearCartMock).not.toHaveBeenCalled();
  });

  it('surfaces backend API error messages such as 409 Insufficient stock during checkout', async () => {
    vi.spyOn(orderApi, 'post').mockResolvedValueOnce({
      data: { order: { id: 45, status: 'pending' } },
    });
    vi.spyOn(paymentApi, 'post').mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 409,
        data: { error: 'Insufficient stock for Court Classic. Available: 0.' },
      },
    });

    renderCheckout();
    fireEvent.click(screen.getByRole('button', { name: /place order/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Insufficient stock for Court Classic. Available: 0.'
      );
    });
    expect(screen.queryByText('You’re all set.')).not.toBeInTheDocument();
    expect(clearCartMock).not.toHaveBeenCalled();
  });

  it('does not show confirmation if payment returns a non-paid or pending orderStatus', async () => {
    vi.spyOn(orderApi, 'post').mockResolvedValueOnce({
      data: { order: { id: 44, status: 'pending' } },
    });
    vi.spyOn(paymentApi, 'post').mockResolvedValueOnce({
      data: {
        payment: { id: 11, status: 'failed', transactionRef: 'TXN-44', method: 'card' },
        orderStatus: 'pending',
      },
    });

    renderCheckout();
    fireEvent.click(screen.getByRole('button', { name: /place order/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Payment was not completed');
    });
    expect(screen.queryByText('You’re all set.')).not.toBeInTheDocument();
    expect(clearCartMock).not.toHaveBeenCalled();
  });
});