import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChevronRight, CreditCard, LogOut, RefreshCw, User } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/features/auth/context/AuthContext';
import { money } from '@/features/cart/cart-model';
import { fetchMyPayments, type PaymentRecord } from '@/features/checkout/services/paymentService';
import { fetchMyOrders, type OrderHistoryRecord } from '@/features/orders/services/orderService';

export const Route = createFileRoute('/account')({
  head: () => ({
    meta: [
      { title: 'Account & Payments — MiniShop' },
      {
        name: 'description',
        content: 'Sign in to your MiniShop account and view stored payments.',
      },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const { user, token, ready, login, register, logout } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [orders, setOrders] = useState<OrderHistoryRecord[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [paymentsError, setPaymentsError] = useState('');
  const [ordersError, setOrdersError] = useState('');

  const loadPayments = useCallback(async () => {
    if (!token) {
      setPayments([]);
      setPaymentsLoading(false);
      return;
    }
    setPaymentsLoading(true);
    setPaymentsError('');
    try {
      const list = await fetchMyPayments(token, 1, 20);
      setPayments(list);
    } catch {
      setPaymentsError('Could not load payments from Payment Service (port 5003).');
    } finally {
      setPaymentsLoading(false);
    }
  }, [token]);

  const loadOrders = useCallback(async () => {
    if (!token) {
      setOrders([]);
      setOrdersLoading(false);
      return;
    }
    setOrdersLoading(true);
    setOrdersError('');
    try {
      const list = await fetchMyOrders(token, 1, 20);
      setOrders(list);
    } catch {
      setOrdersError('Could not load your order history from Order Service (port 5002).');
    } finally {
      setOrdersLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!ready) return;
    void loadOrders();
    void loadPayments();
  }, [ready, loadOrders, loadPayments]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      if (mode === 'login') {
        const loggedIn = await login(email, password);
        toast.success(`Welcome back, ${loggedIn.name}!`);
      } else {
        const created = await register(name, email, password);
        toast.success(`Account created for ${created.name}!`);
      }
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  }

  return (
    <div className="inner-page">
      <div className="breadcrumb">
        <Link to="/">Shop all</Link>
        <ChevronRight />
        <span>Account &amp; Payments</span>
      </div>

      <div className="page-heading">
        <h1>Account &amp; Payments</h1>
        <p>Manage your MiniShop profile and view your own order and payment history.</p>
      </div>

      <div className="grid gap-8 lg:grid-cols-2 items-start">
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <User size={18} />
              <h2 className="text-lg font-semibold">
                {user ? 'Your profile' : mode === 'login' ? 'Sign in' : 'Create account'}
              </h2>
            </div>
            {!user && (
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={mode === 'login' ? 'default' : 'outline'}
                  onClick={() => {
                    setMode('login');
                    setAuthError('');
                  }}
                >
                  Sign in
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={mode === 'register' ? 'default' : 'outline'}
                  onClick={() => {
                    setMode('register');
                    setAuthError('');
                  }}
                >
                  Register
                </Button>
              </div>
            )}
          </div>

          {!ready ? (
            <div className="loading-block" />
          ) : user ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-muted/50 p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">User ID</span>
                  <strong>#{user.id}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Name</span>
                  <strong>{user.name}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Email</span>
                  <strong>{user.email}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Joined</span>
                  <strong>{new Date(user.createdAt).toLocaleDateString()}</strong>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  logout();
                  setOrders([]);
                  setPayments([]);
                  toast.success('Signed out.');
                }}
              >
                <LogOut size={16} />
                Sign out
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="space-y-1.5">
                  <Label htmlFor="account-name">Full name</Label>
                  <Input
                    id="account-name"
                    type="text"
                    required
                    minLength={2}
                    placeholder="Linna Eliza"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="account-email">Email</Label>
                <Input
                  id="account-email"
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="account-password">Password</Label>
                <Input
                  id="account-password"
                  type="password"
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              {authError && (
                <p role="alert" className="error-note">
                  {authError}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={authBusy}>
                {authBusy
                  ? 'Please wait…'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create account'}
              </Button>
            </form>
          )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <CreditCard size={18} />
              <h2 className="text-lg font-semibold">Order history</h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadOrders()}
              disabled={ordersLoading || !user}
            >
              <RefreshCw size={14} />
              Refresh
            </Button>
          </div>

          {!user ? (
            <p className="text-sm text-muted-foreground">
              Sign in to view your personal order history.
            </p>
          ) : ordersLoading ? (
            <div className="loading-block" />
          ) : ordersError ? (
            <p role="alert" className="error-note">
              {ordersError}
            </p>
          ) : !orders.length ? (
            <p className="text-sm text-muted-foreground">
              No orders yet. Place your first order from checkout.
            </p>
          ) : (
            <div className="space-y-3 mb-8">
              {orders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-xl border border-border p-3.5 text-sm flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">Order #{order.id}</p>
                    <p className="text-xs text-muted-foreground">
                      {order.items.length} items · {new Date(order.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold">{money(order.totalAmount)}</p>
                    <p className="text-xs uppercase text-emerald-600 font-medium">{order.status}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <CreditCard size={18} />
              <h2 className="text-lg font-semibold">Your payments</h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadPayments()}
              disabled={paymentsLoading || !user}
            >
              <RefreshCw size={14} />
              Refresh
            </Button>
          </div>

          {!user ? (
            <p className="text-sm text-muted-foreground">
              Sign in to view your personal payment history.
            </p>
          ) : paymentsLoading ? (
            <div className="loading-block" />
          ) : paymentsError ? (
            <p role="alert" className="error-note">
              {paymentsError}
            </p>
          ) : !payments.length ? (
            <p className="text-sm text-muted-foreground">
              No payments recorded yet. Place an order at checkout to see it stored here.
            </p>
          ) : (
            <div className="space-y-3">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-border p-3.5 text-sm flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{p.transactionRef}</p>
                    <p className="text-xs text-muted-foreground">
                      Order #{p.orderId} · {p.method.replace('_', ' ')} ·{' '}
                      {new Date(p.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold">{money(p.amount)}</p>
                    <p className="text-xs uppercase text-emerald-600 font-medium">{p.status}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
