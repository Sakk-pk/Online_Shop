import { Link } from '@tanstack/react-router';
import { ArrowUpRight, ShoppingBag, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCart } from '@/features/cart/context/CartContext';
import { useAuth } from '@/features/auth/context/AuthContext';
import type { ReactNode } from 'react';
export function ShopShell({ children }: { children: ReactNode }) {
  const { count } = useCart();
  const { user } = useAuth();
  const accountLabel = user ? user.name.split(' ')[0] : 'Account';
  return <><div className="announcement"><span>GOOD SHOES. GREAT DAYS.</span><span className="announcement-right">A little less ordinary. <ArrowUpRight size={13} /></span></div><header className="site-header"><Link to="/" className="wordmark" aria-label="MiniShop home">minishop<span className="wordmark-dot">.</span></Link><nav aria-label="Main navigation"><Link to="/" search={{ category: 'All' }} activeOptions={{ exact: true }} className="nav-link">Shop all</Link><Link to="/" search={{ category: 'Sneakers' }} className="nav-link">Sneakers</Link><Link to="/" search={{ category: 'Running' }} className="nav-link">Running</Link><Link to="/" search={{ category: 'Lifestyle' }} className="nav-link">Lifestyle</Link></nav><div className="flex items-center gap-2"><Button asChild variant="ghost" className="bag-link"><Link to="/account" aria-label="Account and payments"><User size={19} /><span className="bag-label">{accountLabel}</span></Link></Button><Button asChild variant="ghost" className="bag-link"><Link to="/cart" aria-label={`Shopping bag, ${count} items`}><ShoppingBag size={20} /><span className="bag-label">My bag</span><span className="bag-count">{count}</span></Link></Button></div></header><main>{children}</main><footer className="site-footer"><div><Link to="/" className="wordmark">minishop.</Link><p>For wherever the day takes you.</p></div><div className="footer-end"><span>Less fuss. More good shoes.</span><span>© {new Date().getUTCFullYear()} MiniShop</span></div></footer></>;
}
