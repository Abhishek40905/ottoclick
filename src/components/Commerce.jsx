import { useEffect, useState } from 'react';
import { Lock, User } from 'lucide-react';
import { signOut as firebaseSignOut } from 'firebase/auth';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { customerAuth, firebaseConfigured, publicDb } from '../lib/firebaseClient.js';
import {
  commerceRequest, formatPrice, loadRazorpay,
  startGoogleSignIn, useCustomerSession, useOffer,
} from '../lib/commerceClient.js';
import PhoneSignIn from './PhoneSignIn.jsx';
import './commerce.css';

const phoneCheckout = import.meta.env.OTTOCLICK_PHONE_CHECKOUT;

const checkoutHref = slug => `/checkout/${encodeURIComponent(slug)}/`;
const productHref = slug => `/product/${encodeURIComponent(slug)}/`;
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });

export function AccountLink() {
  return <a href="/account/" className="nav-search-trigger" aria-label="My account" title="My account"><User size={17} /></a>;
}

export function ProductPurchase({ slug }) {
  const result = useOffer(slug);
  if (!result?.offer) return <p className="commerce-purchase" role="status">{result ? 'Online ordering is currently unavailable.' : 'Checking online availability…'}</p>;
  return <div className="commerce-purchase">
    <strong>{formatPrice(result.offer.unit_amount)}</strong>
    <a className="button" href={checkoutHref(slug)}>Buy now</a>
  </div>;
}

function GoogleSignIn({ legacy = false }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function signIn() {
    setBusy(true);
    setMessage('');
    try {
      await startGoogleSignIn();
    } catch {
      setMessage('Google sign-in could not start. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!firebaseConfigured) return <p>Customer sign-in is currently unavailable.</p>;
  return <div className="commerce-stack">
    <p>{legacy ? 'Use the Google account you ordered with to view past orders and link your mobile number.' : 'Use your Google account to check out and view your orders.'}</p>
    {message && <p role="alert" className="commerce-error">{message}</p>}
    <button type="button" className="button" onClick={signIn} disabled={busy}>{busy ? 'Opening Google…' : 'Continue with Google'}</button>
  </div>;
}

function OrderHistory({ session }) {
  const [history, setHistory] = useState({ loading: true });
  const [revision, setRevision] = useState(0);
  const [signOutError, setSignOutError] = useState('');
  const [phoneLinked, setPhoneLinked] = useState(false);
  useEffect(() => {
    let active = true;
    if (import.meta.env.OTTOCLICK_LIVE_CHECKOUT) {
      const controller = new AbortController();
      commerceRequest('orders', { session, signal: controller.signal })
        .then(({ orders }) => setHistory({ orders }))
        .catch(() => {
          if (!controller.signal.aborted) setHistory({ error: 'Could not load your orders. Try refreshing.' });
        });
      return () => controller.abort();
    }
    const customerOrders = query(
      collection(publicDb, 'store_orders'),
      where('user_id', '==', session.uid),
      orderBy('created_at', 'desc'),
      limit(50),
    );
    getDocs(customerOrders).then(snapshot => {
      if (!active) return;
      const orders = snapshot.docs.map(record => record.data()).filter(order => order.razorpay_order_id);
      setHistory({ orders });
    }).catch(() => {
      if (active) setHistory({ error: 'Could not load your orders. Try refreshing.' });
    });
    return () => { active = false; };
  }, [session, revision]);

  async function signOut() {
    try {
      await firebaseSignOut(customerAuth);
    } catch {
      setSignOutError('Sign-out could not finish. Please try again.');
    }
  }

  return <div className="commerce-stack">
    <div className="commerce-row">
      <p className="commerce-email">Signed in as <strong>{session.phoneNumber || session.email}</strong></p>
      <button type="button" className="commerce-text-button" onClick={signOut}>Sign out</button>
    </div>
    {phoneLinked && <p role="status">Mobile number linked. You can now sign in with SMS to access these orders.</p>}
    {phoneCheckout && !session.phoneNumber && !phoneLinked && <PhoneSignIn linkUser={session} onLinked={() => setPhoneLinked(true)} />}
    {signOutError && <p className="commerce-error" role="alert">{signOutError}</p>}
    <div className="commerce-row">
      <h2>Your orders</h2>
      <button type="button" className="commerce-text-button" disabled={history.loading} onClick={() => {
        setHistory({ loading: true });
        setRevision(value => value + 1);
      }}>Refresh</button>
    </div>
    {history.loading && <p role="status">Loading your orders…</p>}
    {history.error && <p className="commerce-error" role="alert">{history.error}</p>}
    {history.orders?.length === 0 && <p>You haven’t placed any orders yet. <a href="/product/">Browse products</a></p>}
    {!!history.orders?.length && <ul className="commerce-orders">
      {history.orders.map(order => <li key={order.id}>
        <div>
          <a href={productHref(order.product_slug)}>{order.product_title} × {order.quantity ?? 1}</a>
          <small>{date.format(new Date(order.created_at))} · Order {order.id}</small>
        </div>
        <div><strong>{formatPrice(order.amount)}</strong><small>{order.paid_at ? 'Paid' : 'Awaiting payment confirmation'}</small></div>
      </li>)}
    </ul>}
  </div>;
}

export function AccountPage() {
  const { session, loading } = useCustomerSession();
  return <section className="commerce-page">
    <div className="commerce-panel">
      <h1>My account</h1>
      {loading ? <p role="status">Checking your sign-in…</p>
        : session ? <OrderHistory key={session.uid} session={session} />
          : phoneCheckout ? <div className="commerce-stack">
            <PhoneSignIn />
            <details><summary>Access orders placed with Google</summary><GoogleSignIn legacy /></details>
          </div> : <GoogleSignIn />}
    </div>
  </section>;
}

function DeliveryForm({ product, session, quote }) {
  const [quantity, setQuantity] = useState(1);
  const amount = quote.unit_amount * quantity;
  const [state, setState] = useState('ready');
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState(null);
  const busy = state === 'opening' || state === 'verifying';

  async function pay(event) {
    event.preventDefault();
    if (busy) return;
    const shipping = Object.fromEntries(new FormData(event.currentTarget));
    setState('opening');
    setMessage('');
    try {
      const Razorpay = await loadRazorpay();
      const paymentOrder = order || { ...await commerceRequest('create-order', {
        session,
        body: { id: crypto.randomUUID(), product: product.slug, quantity, expectedAmount: amount, shipping },
      }), recipient: shipping.name, phone: shipping.phone };
      setOrder(paymentOrder);

      let submitted = false;
      let paymentFailed = false;
      const gateway = new Razorpay({
        key: paymentOrder.keyId,
        order_id: paymentOrder.gatewayOrderId,
        amount: paymentOrder.amount,
        currency: paymentOrder.currency,
        name: 'Ottoclick',
        description: `${product.title} × ${quantity}`,
        prefill: { name: paymentOrder.recipient, contact: paymentOrder.phone, email: session.email || undefined },
        theme: { color: '#3e3881' },
        modal: { ondismiss: () => {
          if (!submitted) {
            setState('ready');
            setMessage(paymentFailed ? 'Payment failed. Reopen checkout to retry this order.' : 'Checkout closed. You can reopen payment for this order.');
          }
        } },
        handler: async payment => {
          submitted = true;
          setState('verifying');
          try {
            const result = await commerceRequest('verify-payment', {
              session: customerAuth.currentUser, body: { ...payment, orderId: paymentOrder.orderId },
            });
            setState(result.status === 'paid' ? 'paid' : 'pending');
          } catch {
            setState('pending');
          }
        },
      });
      gateway.on('payment.failed', () => {
        paymentFailed = true;
      });
      gateway.open();
    } catch (error) {
      setState('ready');
      setMessage(error.message || 'Checkout could not open. Please try again.');
    }
  }

  if (state === 'paid' || state === 'pending') {
    return <div className="commerce-stack" role="status">
      <h2>{state === 'paid' ? 'Payment confirmed' : 'Checking your payment'}</h2>
      <p>{state === 'paid' ? 'You can find this order in your account.' : 'Check your order history for confirmation before making another payment.'}</p>
      <a className="button" href="/account/">View my orders</a>
    </div>;
  }

  return <form className="commerce-stack" onSubmit={pay}>
    <div className="commerce-row commerce-quantity">
      <label>Quantity
        <select value={quantity} disabled={busy || Boolean(order)} onChange={event => setQuantity(Number(event.target.value))}>
          {Array.from({ length: quote.max_quantity ?? 1 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      <div className="commerce-total" aria-live="polite"><small>Total</small><strong>{formatPrice(amount)}</strong></div>
    </div>
    <fieldset className="commerce-fields" disabled={Boolean(order) || busy}>
      <legend>Delivery information</legend>
      <label>Full name<input name="name" autoComplete="shipping name" defaultValue={session.displayName || ''} maxLength={100} required /></label>
      <label>Mobile number<input name="phone" type="tel" defaultValue={session.phoneNumber || ''} autoComplete="shipping tel" pattern="(?:\+91)?[6-9][0-9]{9}" placeholder="10-digit Indian mobile number" required /></label>
      <label className="commerce-wide">Street address<textarea name="address" autoComplete="shipping street-address" maxLength={240} rows={3} required /></label>
      <label>City<input name="city" autoComplete="shipping address-level2" maxLength={80} required /></label>
      <label>State or union territory<input name="state" autoComplete="shipping address-level1" maxLength={80} required /></label>
      <label>PIN code<input name="pin" inputMode="numeric" autoComplete="shipping postal-code" pattern="[1-9][0-9]{5}" maxLength={6} required /></label>
      <label>Country<input value="India" autoComplete="shipping country-name" readOnly /></label>
    </fieldset>
    <p className="commerce-email">{phoneCheckout ? 'Verified mobile' : 'Order email'} <strong>{phoneCheckout ? session.phoneNumber : session.email}</strong></p>
    {message && <p role="status">{message}</p>}
    <div>
      <button className="button" type="submit" disabled={busy}><Lock size={16} />{busy ? (state === 'verifying' ? 'Verifying payment…' : 'Opening checkout…') : `Pay ${formatPrice(amount)} with Razorpay`}</button>
    </div>
  </form>;
}

export function CheckoutPage({ product }) {
  const result = useOffer(product.slug);
  const { session, loading, phoneSignedIn } = useCustomerSession();
  const quote = result?.offer;
  return <section className="commerce-page">
    <a className="commerce-back" href={productHref(product.slug)}>← Back to product</a>
    <div className="commerce-panel">
      <h1>Checkout</h1>
      {quote?.payment_mode === 'test' && <p role="status"><strong>Razorpay Test Mode.</strong> No real payment will be collected.</p>}
      {quote?.admin_only && <p role="status"><strong>Live payment preview.</strong> Only approved admins can place an order. Razorpay will charge the actual total.</p>}
      <div className="commerce-summary">
        <img src={product.image} alt="" />
        <div><h2>{product.title}</h2><p>{product.model || 'One item'}</p></div>
        {quote && <div className="commerce-total"><small>Price per unit</small><strong>{formatPrice(quote.unit_amount)}</strong></div>}
      </div>
      {!result ? <p role="status">Checking availability…</p>
        : result.error ? <p className="commerce-error" role="alert">{result.error}</p>
          : !quote ? <p>Online purchase is unavailable for this product. <a href={`/contact-us/?product=${encodeURIComponent(product.title)}`}>Request a quote</a></p>
            : loading ? <p role="status">Checking your sign-in…</p>
              : session && (!phoneCheckout || phoneSignedIn) ? <DeliveryForm key={session.uid} product={product} session={session} quote={quote} />
                : phoneCheckout ? <PhoneSignIn>
                  <a href="/account/">Link a phone to your existing order account</a>
                </PhoneSignIn> : <GoogleSignIn />}
    </div>
  </section>;
}
