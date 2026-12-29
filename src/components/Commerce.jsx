import { useState } from 'react';
import { Lock, Minus, Plus } from 'lucide-react';
import { customerAuth, firebaseConfigured } from '../lib/firebaseClient.js';
import {
  commerceRequest, formatPrice, loadRazorpay,
  startGoogleSignIn, useCustomerSession, useOffer,
} from '../lib/commerceClient.js';
import PhoneSignIn from './PhoneSignIn.jsx';
import './commerce.css';

const phoneCheckout = import.meta.env.OTTOCLICK_PHONE_CHECKOUT;

const checkoutHref = (slug, quantity) => `/checkout/${encodeURIComponent(slug)}/?quantity=${quantity}`;
const productHref = slug => `/product/${encodeURIComponent(slug)}/`;
function packLabel({ quantity, pack_size: size, pack_count: count }) {
  if (quantity === 1) return 'Single unit';
  if (count > 1 && size > 1) return `${quantity} units (${count} packs of ${size})`;
  if (size > 1 || quantity === 2 || quantity === 5) return `Pack of ${quantity}`;
  return `${quantity} individual units`;
}

function availablePacks(offer) {
  return offer.pack_options ?? Array.from({ length: offer.max_quantity ?? 1 }, (_, index) => ({
    quantity: index + 1, amount: offer.unit_amount * (index + 1),
  }));
}

export function ProductPurchase({ slug }) {
  const result = useOffer(slug);
  const [quantity, setQuantity] = useState(1);
  if (!result?.offer) return <p className="commerce-purchase" role="status">{result ? 'Online ordering is currently unavailable.' : 'Checking online availability…'}</p>;
  const packs = availablePacks(result.offer);
  const selectedIndex = Math.max(0, packs.findIndex(pack => pack.quantity === quantity));
  const selected = packs[selectedIndex];
  const previous = packs[selectedIndex - 1];
  const next = packs[selectedIndex + 1];
  return <div className="commerce-purchase">
    <fieldset className="fireguard-packs">
      <legend>Choose quantity</legend>
      <div className="fireguard-pack-options">
        {packs.map(pack => <label className="fireguard-pack" key={pack.quantity}>
          <input type="radio" name="fireguard-pack" checked={pack.quantity === selected.quantity}
            onChange={() => setQuantity(pack.quantity)} />
          <span>{packLabel(pack)}<strong>{formatPrice(pack.amount)}</strong></span>
        </label>)}
      </div>
    </fieldset>
    <div className="fireguard-buy-row">
      <div className="fireguard-stepper" role="group" aria-label="Fireguard quantity">
        <button type="button" aria-label="Decrease quantity" disabled={!previous} onClick={() => setQuantity(previous.quantity)}>
          <Minus size={16} aria-hidden="true" />
        </button>
        <span aria-live="polite" aria-atomic="true" aria-label={`${selected.quantity} Fireguards`}>{selected.quantity}</span>
        <button type="button" aria-label="Increase quantity" disabled={!next} onClick={() => setQuantity(next.quantity)}>
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
      <a className="button" href={checkoutHref(slug, selected.quantity)}>Buy now</a>
    </div>
  </div>;
}

function GoogleSignIn() {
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
    <p>Use your Google account to check out.</p>
    {message && <p role="alert" className="commerce-error">{message}</p>}
    <button type="button" className="button" onClick={signIn} disabled={busy}>{busy ? 'Opening Google…' : 'Continue with Google'}</button>
  </div>;
}

function DeliveryForm({ product, session, pack }) {
  const { quantity, amount } = pack;
  const [state, setState] = useState('ready');
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState(null);
  const busy = state === 'opening' || state === 'verifying';

  async function pay(event) {
    event.preventDefault();
    if (busy) return;
    const { email, ...shipping } = Object.fromEntries(new FormData(event.currentTarget));
    setState('opening');
    setMessage('');
    try {
      const Razorpay = await loadRazorpay();
      const paymentOrder = order || { ...await commerceRequest('create-order', {
        session,
        body: { id: crypto.randomUUID(), product: product.slug, quantity, expectedAmount: amount, shipping, email },
      }), recipient: shipping.name, phone: shipping.phone, email };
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
        prefill: { name: paymentOrder.recipient, contact: paymentOrder.phone, email: paymentOrder.email },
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
      <p>{state === 'paid' ? 'Thank you for purchasing Ottoclick Fireguard.' : 'Please wait for your payment to be confirmed before trying again.'}</p>
      <p>Order reference <strong>{order.orderId}</strong></p>
    </div>;
  }

  return <form className="commerce-stack" onSubmit={pay}>
    <fieldset className="commerce-fields" disabled={Boolean(order) || busy}>
      <legend>Delivery information</legend>
      <label>Full name<input name="name" autoComplete="shipping name" defaultValue={session.displayName || ''} maxLength={100} required /></label>
      <label>Mobile number<input name="phone" type="tel" defaultValue={session.phoneNumber || ''} autoComplete="shipping tel" pattern="(?:\+91)?[6-9][0-9]{9}" placeholder="10-digit Indian mobile number" required /></label>
      <label className="commerce-wide">Street address<textarea name="address" autoComplete="shipping street-address" maxLength={240} rows={3} required /></label>
      <label>City<input name="city" autoComplete="shipping address-level2" maxLength={80} required /></label>
      <label>State or union territory<input name="state" autoComplete="shipping address-level1" maxLength={80} required /></label>
      <label>PIN code<input name="pin" inputMode="numeric" autoComplete="shipping postal-code" pattern="[1-9][0-9]{5}" maxLength={6} required /></label>
      <label>Email address<input name="email" type="email" autoComplete="email" defaultValue={session.email || ''} maxLength={254} required /></label>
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
  const quantity = typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('quantity')) : 1;
  const packs = quote && availablePacks(quote);
  const pack = packs && (packs.find(option => option.quantity === quantity) ?? packs[0]);
  return <section className="commerce-page">
    <a className="commerce-back" href={productHref(product.slug)}>← Back to product</a>
    <div className="commerce-panel">
      <h1>Checkout</h1>
      {quote?.payment_mode === 'test' && <p role="status"><strong>Razorpay Test Mode.</strong> No real payment will be collected.</p>}
      {quote?.admin_only && <p role="status"><strong>Live payment preview.</strong> Only approved admins can place an order. Razorpay will charge the actual total.</p>}
      <div className="commerce-summary">
        <img src={product.image} alt="" />
        <div><h2>{product.title}</h2>{pack && <p>{packLabel(pack)}</p>}</div>
        {pack && <div className="commerce-total"><small>Total</small><strong>{formatPrice(pack.amount)}</strong></div>}
      </div>
      {!result ? <p role="status">Checking availability…</p>
        : result.error ? <p className="commerce-error" role="alert">{result.error}</p>
          : !quote ? <p>Online purchase is unavailable for this product. <a href={`/contact-us/?product=${encodeURIComponent(product.title)}`}>Request a quote</a></p>
            : loading ? <p role="status">Checking your sign-in…</p>
              : session && (!phoneCheckout || phoneSignedIn) ? <DeliveryForm key={session.uid} product={product} session={session} pack={pack} />
                : phoneCheckout ? <PhoneSignIn /> : <GoogleSignIn />}
    </div>
  </section>;
}
