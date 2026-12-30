import { createHmac, timingSafeEqual } from 'node:crypto';
export const FIREGUARD_SLUG = 'ottoclick-fireguard';
export const PRODUCTION_PRICE = 69900;
export function isProductionProject(id) {
  return typeof id === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)
    && !id.startsWith('demo-') && id !== 'ottoclick-staging';
}
const MAX_QUANTITY = 5;
const PACK_QUANTITIES = [1, 2, 5];
const validAmount = amount => Number.isInteger(amount) && amount >= 100 && amount <= 100000000;

function packOptions(offer) {
  if (!offer?.pack_amounts || offer.pack_amounts[1] !== offer.unit_amount) return null;
  const packs = PACK_QUANTITIES.map(quantity => ({
    quantity, amount: offer.pack_amounts[quantity], pack_size: quantity, pack_count: 1,
  }));
  return packs.every(({ amount }) => validAmount(amount)) ? packs : null;
}
const FIREGUARD_TITLE = 'Ottoclick Fireguard';
const orderColumns = ['id', 'product_slug', 'product_title', 'quantity', 'unit_amount', 'amount', 'currency', 'created_at', 'paid_at'];
const projectHistory = order => Object.fromEntries(orderColumns.map(key => [key, order[key] ?? null]));
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const orderIdPattern = /^order_[a-zA-Z0-9]+$/;
const receiptEmailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const paymentIdPattern = /^pay_[a-zA-Z0-9]+$/;

class CommerceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

function fail(status, message) {
  throw new CommerceError(status, message);
}

function matchesSignature(secret, body, signature) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

async function requestBody(request) {
  const reader = request.body?.getReader();
  if (!reader) fail(400, 'Missing request body.');
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 64 * 1024) {
      await reader.cancel();
      fail(413, 'Request body is too large.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

function parseBody(body) {
  try {
    const data = JSON.parse(body.toString('utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Return the same validation error for malformed JSON and invalid body types.
  }
  fail(400, 'Invalid request body.');
}

function shippingAddress(input) {
  const fields = { name: 100, phone: 16, address: 240, city: 80, state: 80, pin: 6 };
  const address = { country: 'India' };
  for (const [name, maxLength] of Object.entries(fields)) {
    const value = typeof input?.[name] === 'string' ? input[name].trim() : '';
    if (!value || value.length > maxLength) fail(400, 'Enter a complete delivery address.');
    address[name] = value;
  }
  if (!/^(?:\+91)?[6-9]\d{9}$/.test(address.phone) || !/^[1-9]\d{5}$/.test(address.pin)) {
    fail(400, 'Enter an Indian mobile number and six-digit PIN code.');
  }
  return address;
}

export function createCommerceHandler({ db, auth, env = process.env, fetcher = fetch, live = false, adminOnly = false, phoneCheckout = false }) {
  const { RAZORPAY_KEY_ID: keyId, RAZORPAY_KEY_SECRET: keySecret, RAZORPAY_WEBHOOK_SECRET: webhookSecret } = env;
  const paymentMode = live ? 'live' : 'test';
  const keyPattern = live ? /^rzp_live_[a-zA-Z0-9]+$/ : /^rzp_test_[a-zA-Z0-9]+$/;
  const configured = keyPattern.test(keyId || '') &&
    Boolean(keySecret?.trim() && webhookSecret?.trim());
  const orders = db.collection(live ? 'live_store_orders' : 'store_orders');
  const offers = db.collection(live ? 'live_store_offers' : 'store_offers');

  async function customer(request, { checkout = false, admin = adminOnly } = {}) {
    const match = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') || '');
    if (!match) fail(401, 'Sign in to continue.');
    let token;
    try {
      token = await auth.verifyIdToken(match[1], true);
    } catch {
      fail(401, 'Sign in again to continue.');
    }
    const verifiedEmail = Boolean(token.email && token.email_verified === true);
    const verifiedPhone = /^\+91[6-9]\d{9}$/.test(token.phone_number || '') && token.firebase?.sign_in_provider === 'phone';
    if (admin && (!verifiedEmail || token.admin !== true)) fail(403, 'Site admin access is required.');
    if (phoneCheckout && checkout && !verifiedPhone) fail(401, 'Sign in with a mobile number and SMS code to check out.');
    if (!verifiedEmail && !(phoneCheckout && verifiedPhone)) fail(401, 'Sign in with a verified account to continue.');
    return token;
  }

  async function razorpay(path, body) {
    const response = await fetcher(`https://api.razorpay.com/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    }).catch(() => fail(502, 'Razorpay is temporarily unavailable. Try again shortly.'));
    if (!response.ok) fail(502, 'Razorpay could not process the request. Try again shortly.');
    return response.json();
  }

  async function offer(slug) {
    if (slug !== FIREGUARD_SLUG) return null;
    const selected = (await offers.doc(slug).get()).data();
    if (selected?.active !== true || !validAmount(selected.unit_amount)) return null;
    const packs = packOptions(selected);
    if (live && !packs && (selected.pack_amounts != null || selected.unit_amount !== PRODUCTION_PRICE)) return null;
    return {
      product_slug: slug, unit_amount: selected.unit_amount, title: FIREGUARD_TITLE,
      payment_mode: paymentMode, max_quantity: MAX_QUANTITY, admin_only: adminOnly,
      individual_options: Array.from({ length: MAX_QUANTITY }, (_, index) => ({
        quantity: index + 1, amount: selected.unit_amount * (index + 1),
      })),
      // Keep the single-unit entry for checkout pages opened before the update.
      ...(packs && { pack_options: packs }),
    };
  }

  async function markPaid(ref, payment) {
    return db.runTransaction(async transaction => {
      const order = (await transaction.get(ref)).data();
      if (!order || !paymentIdPattern.test(payment?.id || '')
          || payment.order_id !== order.razorpay_order_id
          || payment.amount !== order.amount || payment.currency !== order.currency) {
        fail(409, 'Payment details do not match the order.');
      }
      if (order.paid_at) {
        if (order.razorpay_payment_id !== payment.id) fail(409, 'The order already has a confirmed payment.');
        return 'paid';
      }
      if (payment.status !== 'captured' || payment.captured !== true) return 'pending';
      transaction.update(ref, { paid_at: new Date().toISOString(), razorpay_payment_id: payment.id });
      if (live && order.receipt_email) {
        const total = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(order.amount / 100);
        transaction.create(db.collection('fireguard_receipts').doc(ref.id), {
          to: [order.receipt_email],
          message: {
            subject: 'Your Ottoclick Fireguard purchase is confirmed',
            text: [
              'Thank you for purchasing Ottoclick Fireguard.',
              `Order: ${ref.id}`,
              `Quantity: ${order.quantity}`,
              ...(order.purchase_type ? [order.purchase_type === 'pack' ? `Pack of ${order.pack_size}` : 'Individual units'] : []),
              `Amount paid: ${total}`,
            ].join('\n'),
          },
        });
      }
      return 'paid';
    });
  }

  const actions = {
    'prepare-offer': ['POST', async request => {
      if (!live || !adminOnly) fail(404, 'Setup is only available on the live preview.');
      const user = await customer(request);
      if (user.admin !== true) fail(403, 'Admin access required.');
      const ref = offers.doc(FIREGUARD_SLUG);
      return db.runTransaction(async transaction => {
        const existing = (await transaction.get(ref)).data();
        if (existing && !packOptions(existing) && (existing.pack_amounts != null || existing.unit_amount !== PRODUCTION_PRICE)) {
          fail(409, 'Review the existing live price in Firestore.');
        }
        if (!existing) transaction.create(ref, { active: false, unit_amount: PRODUCTION_PRICE });
        return { active: existing?.active === true, unit_amount: existing?.unit_amount ?? PRODUCTION_PRICE };
      });
    }],
    offer: ['GET', async (request, url) => {
      return { offer: configured ? await offer(url.searchParams.get('product')) : null };
    }],
    orders: ['GET', async request => {
      if (phoneCheckout) fail(404, 'Customer order history is unavailable.');
      const user = await customer(request);
      const own = orders.where('user_id', '==', user.uid);
      const snapshot = await (live ? own : own.orderBy('created_at', 'desc').limit(50)).get();
      if (live) return { orders: snapshot.docs.map(doc => doc.data()).filter(order => order.razorpay_order_id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 50).map(projectHistory) };
      return { orders: snapshot.docs.map(doc => doc.data()).filter(order => order.razorpay_order_id).map(projectHistory) };
    }],
    'admin-orders': ['GET', async (request, url) => {
      await customer(request, { admin: true });
      const page = Number(url.searchParams.get('page') || 0);
      if (!Number.isInteger(page) || page < 0 || page > 200) fail(400, 'Invalid page.');
      const pageSize = 25;
      const snapshot = await orders.orderBy('created_at', 'desc').offset(page * pageSize).limit(pageSize + 1).get();
      return { orders: snapshot.docs.slice(0, pageSize).map(doc => doc.data()), more: snapshot.size > pageSize };
    }],
    'create-order': ['POST', async request => {
      if (!configured) fail(503, 'Online checkout is not available yet.');
      const user = await customer(request, { checkout: true });
      const body = parseBody(await requestBody(request));
      if (body.product !== FIREGUARD_SLUG) fail(404, 'Online checkout is available for Ottoclick Fireguard.');
      const quantity = body.quantity === undefined ? 1 : body.quantity;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
        fail(400, `Choose between 1 and ${MAX_QUANTITY} Fireguards.`);
      }
      const { purchaseType } = body;
      if (purchaseType !== undefined && !['individual', 'pack'].includes(purchaseType)) {
        fail(400, 'Choose individual units or a pack.');
      }
      if (typeof body.id !== 'string' || !uuidPattern.test(body.id)) fail(400, 'Invalid checkout reference.');
      const receiptEmail = typeof body.email === 'string' ? body.email.trim() : '';
      if ((body.email != null && typeof body.email !== 'string') ||
          (receiptEmail && (receiptEmail.length > 254 || !receiptEmailPattern.test(receiptEmail)))) {
        fail(400, 'Enter a valid email address.');
      }
      const ref = orders.doc(body.id);
      const existing = (await ref.get()).data();
      if (existing) {
        if (existing.user_id !== user.uid || existing.product_slug !== FIREGUARD_SLUG || existing.paid_at ||
            (existing.payment_mode ?? 'test') !== paymentMode ||
            (purchaseType !== undefined && purchaseType !== (existing.purchase_type ?? (existing.pack_size > 1 ? 'pack' : 'individual'))) ||
            (existing.quantity ?? 1) !== quantity || existing.amount !== body.expectedAmount ||
            (existing.receipt_email ?? '') !== receiptEmail) {
          fail(409, 'This checkout reference cannot be reused.');
        }
        if (!existing.razorpay_order_id) fail(409, 'This checkout attempt is incomplete. Start a new attempt.');
        return { orderId: existing.id, gatewayOrderId: existing.razorpay_order_id, amount: existing.amount, currency: existing.currency, keyId };
      }
      const selected = await offer(body.product);
      if (!selected) fail(404, 'This product is available by quote.');
      // Older clients only sent quantity for single units and fixed packs.
      const type = purchaseType ?? (selected.pack_options && quantity > 1 ? 'pack' : 'individual');
      const options = type === 'pack' ? selected.pack_options : selected.individual_options;
      const option = options?.find(item => item.quantity === quantity && (type !== 'pack' || item.pack_size > 1));
      if (!option) fail(400, 'This purchase option is currently unavailable.');
      const { amount } = option;
      if (body.expectedAmount !== amount) fail(409, 'The price changed. Reload checkout to confirm the new total.');
      const address = shippingAddress(body.shipping);
      try {
        const record = {
          id: body.id, user_id: user.uid, customer_email: user.email_verified === true ? user.email : null,
          ...(receiptEmail && { receipt_email: receiptEmail }),
          ...(phoneCheckout && { customer_phone: user.phone_number }), product_slug: body.product,
          product_title: selected.title, quantity, purchase_type: type,
          ...(type === 'pack' && { pack_size: option.pack_size, pack_count: option.pack_count }),
          unit_amount: selected.unit_amount, amount, payment_mode: paymentMode, shipping_address: address,
          currency: 'INR', created_at: new Date().toISOString(), paid_at: null,
          razorpay_order_id: null, razorpay_payment_id: null,
        };
        if (live) {
          await db.runTransaction(async tx => {
            const gate = await tx.get(db.collection('operations').doc('monthlyBudget'));
            if (gate.data()?.paused) fail(503, 'New orders are temporarily paused. Please try again later.');
            tx.create(ref, record);
          });
        } else {
          await ref.create(record);
        }
      } catch (error) {
        if (error.code === 6) fail(409, 'This checkout reference is already in use.');
        throw error;
      }
      const gatewayOrder = await razorpay('orders', {
        amount, currency: 'INR', receipt: body.id,
      });
      if (!orderIdPattern.test(gatewayOrder.id || '') || gatewayOrder.amount !== amount || gatewayOrder.currency !== 'INR') {
        fail(502, 'Razorpay returned an unexpected order.');
      }
      await ref.update({ razorpay_order_id: gatewayOrder.id });
      return { orderId: body.id, gatewayOrderId: gatewayOrder.id, amount, currency: 'INR', keyId };
    }],
    'verify-payment': ['POST', async request => {
      if (!configured) fail(503, 'Payment verification is unavailable.');
      const user = await customer(request);
      const { orderId, razorpay_order_id: gatewayId, razorpay_payment_id: paymentId, razorpay_signature: signature } =
        parseBody(await requestBody(request));
      if (typeof orderId !== 'string' || !uuidPattern.test(orderId) || !paymentIdPattern.test(paymentId || '')) {
        fail(400, 'Invalid payment details.');
      }
      const ref = orders.doc(orderId);
      const order = (await ref.get()).data();
      if (!order?.razorpay_order_id || order.user_id !== user.uid) fail(404, 'Order not found.');
      if (order.razorpay_order_id !== gatewayId || !matchesSignature(keySecret, `${order.razorpay_order_id}|${paymentId}`, signature)) {
        fail(400, 'Payment signature could not be verified.');
      }
      const payment = await razorpay(`payments/${paymentId}`);
      if (payment.id !== paymentId) fail(409, 'Payment details do not match the order.');
      return { status: await markPaid(ref, payment) };
    }],
    webhook: ['POST', async request => {
      if (!configured) fail(503, 'Payment notifications are unavailable.');
      const raw = await requestBody(request);
      if (!matchesSignature(webhookSecret, raw, request.headers.get('x-razorpay-signature'))) {
        fail(401, 'Invalid webhook signature.');
      }
      const event = parseBody(raw);
      if (event.event === 'order.paid') {
        const payment = event.payload?.payment?.entity;
        const gatewayId = event.payload?.order?.entity?.id;
        if (!orderIdPattern.test(gatewayId || '')) fail(400, 'Invalid webhook order.');
        const match = await orders.where('razorpay_order_id', '==', gatewayId).limit(1).get();
        if (!match.empty) await markPaid(match.docs[0].ref, payment);
      }
      return { received: true };
    }],
  };

  return async request => {
    const url = new URL(request.url);
    const name = url.searchParams.get('action');
    if (!Object.hasOwn(actions, name)) return json({ error: 'Unknown checkout action.' }, 404);
    const [method, handle] = actions[name];
    if (request.method !== method) return json({ error: 'Method not allowed.' }, 405);

    try {
      return json(await handle(request, url));
    } catch (error) {
      if (error instanceof CommerceError) return json({ error: error.message }, error.status);
      console.error('Commerce request failed', name, error.message);
      return json({ error: 'Online checkout is temporarily unavailable.' }, 503);
    }
  };
}
