import { ArrowRight } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { money } from '@/features/cart/cart-model';
export function OrderSummary({ total, count, checkout = false, busy = false, disabled = false, onSubmit }: { total: number; count: number; checkout?: boolean; busy?: boolean; disabled?: boolean; onSubmit?: () => void }) {
 return <aside className="order-summary"><h2>Order summary</h2><div className="summary-line"><span>Subtotal ({count} {count === 1 ? 'item' : 'items'})</span><span>{money(total)}</span></div><div className="summary-total"><span>Total</span><strong>{money(total)}</strong></div>{checkout ? <Button size="lg" className="w-full" onClick={onSubmit} disabled={disabled || busy}>{busy ? 'Placing your order…' : 'Place order'}<ArrowRight /></Button> : <Button asChild size="lg" className="w-full"><Link to="/checkout">Proceed to checkout<ArrowRight /></Link></Button>}<p className="summary-note">{checkout ? 'No payment is collected at checkout.' : 'A good pair is just a step away.'}</p></aside>;
}
