import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronRight, ShoppingBag } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProductImage } from '@/features/products/components/ProductImage';
import { OrderSummary } from '@/features/orders/components/OrderSummary';
import { useCart } from '@/features/cart/context/CartContext';
import { useAuth } from '@/features/auth/context/AuthContext';
import { money } from '@/features/cart/cart-model';
import { placeOrder } from '@/features/orders/services/orderService';
import { processPayment, type PaymentMethod } from '@/features/checkout/services/paymentService';
export const Route = createFileRoute('/checkout')({ head: () => ({ meta: [{ title: 'Checkout — MiniShop' }, { name: 'description', content: 'Review and place your MiniShop order. A simple checkout for your next everyday shoes.' }, { property: 'og:title', content: 'Checkout — MiniShop' }, { property: 'og:description', content: 'A good pair is just a step away.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }), component: CheckoutPage });
const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cash', label: 'Cash on delivery' },
];
export function CheckoutPage() {
 const queryClient = useQueryClient();
 const { items, count, total, clear, ready } = useCart();
 const { user, token } = useAuth();
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [method, setMethod] = useState<PaymentMethod>('card');
 const [confirmation, setConfirmation] = useState<{ id: string | null; status: string; total: number; transactionRef?: string; method?: string } | null>(null);
 const preview = items.some(item => item.product.preview);
 async function submit() {
   if (busy || !ready || !items.length || preview) return;
   if (!token || !user) {
     setError('Please sign in before placing your order.');
     return;
   }
   setBusy(true);
   setError('');
   try {
     const order = await placeOrder(items, token);
     if (!order.id) {
       throw new Error('The Order Service did not return an order ID.');
     }
     const payment = await processPayment(order.id, token, method);
     if (payment.status !== 'paid' || payment.orderStatus !== 'confirmed') {
       throw new Error('Payment was not completed. Your order remains pending.');
     }
     setConfirmation({
       id: order.id,
       status: payment.orderStatus,
       total,
       transactionRef: payment.transactionRef,
       method: payment.method,
     });
     clear();
     void queryClient.invalidateQueries({ queryKey: ['products'] });
     void queryClient.invalidateQueries({ queryKey: ['product'] });
   } catch (err) {
     setError(
       err instanceof Error && !('isAxiosError' in err)
         ? err.message
         : 'We couldn’t place your order. Please check the Order and Payment Service connections and try again. Your bag is safe.'
     );
   } finally {
     setBusy(false);
   }
 }
 if (confirmation) return <section className="success-page" aria-live="polite"><div className="success-icon"><Check size={29} /></div><div className="eyebrow justify-center mb-4">THANK YOU FOR SHOPPING SMALL</div><h1>You’re all set.</h1><p>Your order has been placed successfully.<br />Good shoes. Great days ahead.</p><div className="confirmation-details">{confirmation.id && <div><span>Order ID</span><strong>{confirmation.id}</strong></div>}<div><span>Status</span><strong>{confirmation.status}</strong></div>{confirmation.method && <div><span>Method</span><strong className="capitalize">{confirmation.method.replace('_', ' ')}</strong></div>}{confirmation.transactionRef && <div><span>Payment Ref</span><strong>{confirmation.transactionRef}</strong></div>}<div><span>Order total</span><strong>{money(confirmation.total)}</strong></div></div><div className="flex flex-wrap justify-center gap-3"><Button asChild size="lg"><Link to="/">Back to the collection<ArrowRight /></Link></Button><Button asChild size="lg" variant="outline"><Link to="/account">View payments</Link></Button></div></section>;
 return <div className="inner-page"><div className="breadcrumb"><Link to="/">Shop all</Link><ChevronRight /><Link to="/cart">Your bag</Link><ChevronRight /><span>Checkout</span></div><div className="page-heading"><h1>The final step.</h1><p>Take one last look at your new favorites.</p></div>{!ready ? <div className="loading-block" /> : !items.length ? <div className="collection-status"><ShoppingBag /><h3>Your bag is empty.</h3><p>Add a pair before placing your order.</p><Button asChild><Link to="/">Back to shopping<ArrowLeft /></Link></Button></div> : <div className="cart-layout"><div><div className="checkout-note"><ShoppingBag size={16} /><span>Your order · {count} {count === 1 ? 'item' : 'items'}</span></div>{items.map(({ product, quantity }) => <article className="cart-item" key={product.id}><div className="cart-item-image"><ProductImage src={product.image} name={product.name} /></div><div><p className="cart-item-name">{product.name}</p><p className="cart-item-unit">Quantity: {quantity} · {money(product.price)} each</p></div><strong className="cart-item-subtotal">{money(product.price * quantity)}</strong></article>)}<div className="mt-6 rounded-xl border border-border bg-card p-4"><p className="text-sm font-medium text-foreground mb-3">Payment method</p><div className="flex flex-wrap gap-2">{PAYMENT_METHODS.map(opt => <Button key={opt.value} type="button" size="sm" variant={method === opt.value ? 'default' : 'outline'} onClick={() => setMethod(opt.value)}>{opt.label}</Button>)}</div></div><Button asChild variant="link" className="cart-continue"><Link to="/cart"><ArrowLeft />Edit your bag</Link></Button>{!user && <p className="error-note">Please <Link to="/account" className="underline">sign in</Link> before placing your order.</p>}{preview && <p className="error-note">This bag contains sample products. Return to the live store and add products from your Product Service to place a real order.</p>}{error && <p role="alert" className="error-note">{error}</p>}</div><OrderSummary total={total} count={count} checkout busy={busy} disabled={preview || !ready || !user} onSubmit={submit} /></div>}</div>;
}
