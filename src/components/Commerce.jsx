import { checkoutDetails } from '../lib/checkoutDetails.js';
import { useState } from 'react';
import { Lock, Minus, Plus } from 'lucide-react';
import { customerAuth } from '../lib/firebaseClient.js';
import {
  commerceRequest, formatPrice, loadRazorpay,
  useCustomerSession, useOffer,
} from '../lib/commerceClient.js';
import PhoneSignIn from './PhoneSignIn.jsx';
import { whatsappSupport } from '../../functions-receipts/support.js';
import './commerce.css';

const productHref = slug => `/product/${encodeURIComponent(slug)}/`;
function selectionLabel({ quantity, pack_size: size }) {
  if (size > 1) return `Pack of ${size}`;
  return `${quantity} individual ${quantity === 1 ? 'unit' : 'units'}`;
}

function packsFor(offer) {
  return offer.pack_options?.filter(option => option.pack_size > 1) ?? [];
}

function checkoutSelection(offer, search) {
  const params = new URLSearchParams(search);
  const quantity = Number(params.get('quantity') ?? 1);
  const type = params.get('type');
  const pack = packsFor(offer).find(option => option.quantity === quantity);
  // Preserve links from the previous page where quantities 2 and 5 meant packs.
  if (type === 'pack' || (type === null && pack)) return pack;
  if (type === 'individual' || type === null) {
    return offer.individual_options?.find(option => option.quantity === quantity);
  }
}

export function ProductPurchase({ slug }) {
  const result = useOffer(slug);
  const [quantity, setQuantity] = useState(1);
  const [packSize, setPackSize] = useState(null);
  const offer = result?.offer;
  if (!offer?.individual_options?.length) return <p className="commerce-purchase" role="status">{result ? 'Online ordering is currently unavailable.' : 'Checking online availability…'}</p>;
  const packs = packsFor(offer);
  const pack = packs.find(option => option.pack_size === packSize);
  const selected = pack ?? offer.individual_options.find(option => option.quantity === quantity);
  const query = new URLSearchParams({ type: pack ? 'pack' : 'individual', quantity: selected.quantity });
  return <div className="commerce-purchase">
    <fieldset className="fireguard-packs">
      <legend>Choose how to buy</legend>
      <div className="fireguard-pack fireguard-individual">
        <label>
          <input type="radio" name="fireguard-option" checked={!pack} onChange={() => setPackSize(null)} />
          <span>Individual units (1–{offer.max_quantity})<strong>{formatPrice(offer.unit_amount)} each</strong></span>
        </label>
        {!pack && <div className="fireguard-stepper" role="group" aria-label="Individual quantity">
          <button type="button" aria-label="Decrease quantity" disabled={quantity === 1} onClick={() => setQuantity(quantity - 1)}>
            <Minus size={16} aria-hidden="true" />
          </button>
          <span aria-live="polite">{quantity}</span>
          <button type="button" aria-label="Increase quantity" disabled={quantity === offer.max_quantity} onClick={() => setQuantity(quantity + 1)}>
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>}
      </div>
      {packs.length > 0 && <div className="fireguard-pack-options">
        {packs.map(option => <label className="fireguard-pack" key={option.pack_size}>
          <input type="radio" name="fireguard-option" checked={option === pack}
            onChange={() => setPackSize(option.pack_size)} />
          <span>{selectionLabel(option)}<strong>{formatPrice(option.amount)}</strong></span>
        </label>)}
      </div>}
    </fieldset>
    <div className="fireguard-buy-row">
      <div aria-live="polite" aria-atomic="true">
        <span>{selectionLabel(selected)}</span>
        <strong>Total {formatPrice(selected.amount)}</strong>
      </div>
      <a className="button" href={`/checkout/${encodeURIComponent(slug)}/?${query}`}>Buy now</a>
    </div>
  </div>;
}

function DeliveryForm({ product, session, selection }) {
  const { quantity, amount } = selection;
  const purchaseType = selection.pack_size > 1 ? 'pack' : 'individual';
  const [state, setState] = useState('ready');
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState(null);
  const busy = state === 'opening' || state === 'verifying';

  const [details, setDetails] = useState(null);
  const [editing, setEditing] = useState(true);
  const verified = Boolean(session && details && session.phoneNumber === details.shipping.phone);

  function review(event) {
    event.preventDefault();
    const { email, ...shipping } = Object.fromEntries(new FormData(event.currentTarget));
    const result = checkoutDetails({ shipping, email });
    if (result.error) {
      setMessage(result.error);
      return;
    }
    setDetails(result);
    setMessage('');
    setEditing(false);
  }

  function edit() {
    setMessage('');
    setEditing(true);
  }

  async function pay() {
    if (busy || !verified) return;
    const { shipping, email } = details;
    setState('opening');
    setMessage('');
    try {
      const Razorpay = await loadRazorpay();
      const paymentOrder = order || { ...await commerceRequest('create-order', {
        session,
        body: { id: crypto.randomUUID(), product: product.slug, purchaseType, quantity, expectedAmount: amount, shipping, email },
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
        description: `${product.title} · ${selectionLabel(selection)}`,
        prefill: { name: paymentOrder.recipient, contact: paymentOrder.phone, ...(paymentOrder.email && { email: paymentOrder.email }) },
        hidden: { email: true },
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
      <a href={whatsappSupport} target="_blank" rel="noopener noreferrer">Contact order support on WhatsApp</a>
    </div>;
  }

  const delivery = details?.shipping;
  if (editing) return <form className="commerce-stack" onSubmit={review}>
    <fieldset className="commerce-fields">
      <legend>Delivery information</legend>
      <label>Full name<input name="name" autoComplete="shipping name" defaultValue={delivery?.name ?? session?.displayName ?? ''} maxLength={100} required /></label>
      <label>Mobile number<input name="phone" type="tel" defaultValue={delivery?.phone ?? session?.phoneNumber ?? ''} autoComplete="shipping tel" pattern="(?:\+91)?[6-9][0-9]{9}" placeholder="10-digit Indian mobile number" required /></label>
      <label className="commerce-wide">Street address<textarea name="address" defaultValue={delivery?.address} autoComplete="shipping street-address" maxLength={240} rows={3} required /></label>
      <label>City<input name="city" defaultValue={delivery?.city} autoComplete="shipping address-level2" maxLength={80} required /></label>
      <label>State or union territory<input name="state" defaultValue={delivery?.state} autoComplete="shipping address-level1" maxLength={80} required /></label>
      <label>PIN code<input name="pin" defaultValue={delivery?.pin} inputMode="numeric" autoComplete="shipping postal-code" pattern="[1-9][0-9]{5}" maxLength={6} required /></label>
      <label>Email for receipt (optional)<input name="email" defaultValue={details?.email} type="email" autoComplete="email" maxLength={254} /></label>
      <label>Country<input value="India" autoComplete="shipping country-name" readOnly /></label>
    </fieldset>
    {message && <p role="alert" className="commerce-error">{message}</p>}
    <p>We’ll ask you to verify your mobile number by SMS if needed.</p>
    <button className="button" type="submit">Review delivery details</button>
  </form>;

  return <div className="commerce-stack">
    <div className="commerce-email">
      <h2>Deliver to {delivery.name}</h2>
      <p>{delivery.address}, {delivery.city}, {delivery.state} {delivery.pin}, India</p>
      {details.email && <p>Receipt email: {details.email}</p>}
    </div>
    {!verified ? <PhoneSignIn details={details} onEdit={order ? undefined : edit} /> : <>
      <p>Verified mobile <strong>{delivery.phone}</strong></p>
      {message && <p role="status">{message}</p>}
      <div className="commerce-row">
        <button className="button" type="button" onClick={pay} disabled={busy}><Lock size={16} />{busy ? (state === 'verifying' ? 'Verifying payment…' : 'Opening checkout…') : `Pay ${formatPrice(amount)} with Razorpay`}</button>
        {!order && <button type="button" className="commerce-text-button" disabled={busy} onClick={edit}>Edit delivery details</button>}
      </div>
    </>}
  </div>;
}

export function CheckoutPage({ product }) {
  const result = useOffer(product.slug);
  const { session, loading, phoneSignedIn } = useCustomerSession();
  const quote = result?.offer;
  const selection = quote && checkoutSelection(quote, window.location.search);
  return <section className="commerce-page">
    <a className="commerce-back" href={productHref(product.slug)}>← Back to product</a>
    <div className="commerce-panel">
      <h1>Checkout</h1>
      {quote?.payment_mode === 'test' && <p role="status"><strong>Razorpay Test Mode.</strong> No real payment will be collected.</p>}
      {quote?.admin_only && <p role="status"><strong>Live payment preview.</strong> Only approved admins can place an order. Razorpay will charge the actual total.</p>}
      <div className="commerce-summary">
        <img src={product.image} alt="" />
        <div><h2>{product.title}</h2>{selection && <p>{selectionLabel(selection)}</p>}</div>
        {selection && <div className="commerce-total"><small>Total</small><strong>{formatPrice(selection.amount)}</strong></div>}
      </div>
      {!result ? <p role="status">Checking availability…</p>
        : result.error ? <p className="commerce-error" role="alert">{result.error}</p>
          : !quote ? <p>Online purchase is unavailable for this product. <a href={`/contact-us/?product=${encodeURIComponent(product.title)}`}>Request a quote</a></p>
            : !selection ? <p role="alert">This option is unavailable. <a href={productHref(product.slug)}>Choose individual units or a pack</a></p>
              : loading ? <p role="status">Checking your sign-in…</p>
                : <DeliveryForm key={product.slug} product={product} session={phoneSignedIn ? session : null} selection={selection} />}
    </div>
  </section>;
}
