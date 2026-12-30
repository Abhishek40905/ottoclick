import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { createCommerceHandler, PRODUCTION_PRICE } from '../functions/commerce.js';
let settings = { active: true, unit_amount: PRODUCTION_PRICE };
const orders = new Map();
const receipts = new Map();
let charged = [];
let paused = false;
const db = {
  collection: (name) => ({
    doc: (id) => ({
      id, name,
      get: async () => ({ data: () => (name === 'live_store_offers' ? settings : name === 'operations' ? { paused } : orders.get(id)) }),
      create: async (data) => orders.set(id, data),
      update: async (data) => Object.assign(orders.get(id), data),
    }),
  }),
  runTransaction: async (run) => run({
    get: (ref) => ref.get(),
    update: (ref, data) => Object.assign(orders.get(ref.id), data),
    create: (ref, mail) => {
      if (ref.name === 'live_store_orders') return orders.set(ref.id, mail);
      assert.equal(ref.name, 'fireguard_receipts');
      assert.ok(!receipts.has(ref.id));
      receipts.set(ref.id, mail);
    },
  }),
};
const handler = createCommerceHandler({
  db,
  live: true,
  phoneCheckout: true,
  auth: {
    verifyIdToken: async () => ({
      uid: 'fixture',
      phone_number: '+919000000123',
      firebase: { sign_in_provider: 'phone' },
    }),
  },
  env: {
    RAZORPAY_KEY_ID: 'rzp_live_fixture',
    RAZORPAY_KEY_SECRET: 'fixture-key',
    RAZORPAY_WEBHOOK_SECRET: 'fixture-hook',
  },
  fetcher: async (_url, req) => {
    if (req.method === 'GET') return Response.json({
      id: 'pay_example', order_id: 'order_example', amount: 79900, currency: 'INR', captured: true, status: 'captured',
    });
    const { amount } = JSON.parse(req.body);
    charged.push(amount);
    return Response.json({ id: 'order_example', amount, currency: 'INR' });
  },
});
const execute = (action, body) =>
  handler(
    new Request('https://example.com/?' + new URLSearchParams({ action, product: 'ottoclick-fireguard' }), {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer fixture' },
      body: body && JSON.stringify(body),
    }),
  );
const payload = (quantity, expectedAmount) => ({
  product: 'ottoclick-fireguard',
  id: randomUUID(),
  quantity,
  expectedAmount,
  email: 'buyer@example.com',
  shipping: {
    name: 'Buyer',
    phone: '9000000123',
    address: 'Example Street',
    city: 'Kanpur',
    state: 'UP',
    pin: '208024',
  },
});
assert.equal((await (await execute('offer')).json()).offer.unit_amount, 69900);
const old = payload(3, 209700);
assert.equal((await execute('create-order', old)).status, 200);
settings = { active: true, unit_amount: 79900, pack_amounts: { 1: 79900, 2: 114900, 5: 299900 } };
const { offer } = await (await execute('offer')).json();
assert.deepEqual(
  offer.individual_options.map((item) => item.amount),
  [79900, 159800, 239700, 319600, 399500],
);
assert.equal((await execute('create-order', old)).status, 200);
for (const [purchaseType, prices] of [
  [
    'individual',
    [
      [1, 79900],
      [2, 159800],
      [3, 239700],
      [4, 319600],
      [5, 399500],
    ],
  ],
  [
    'pack',
    [
      [2, 114900],
      [5, 299900],
    ],
  ],
]) {
  for (const [quantity, amount] of prices) {
    const request = { ...payload(quantity, amount), purchaseType };
    const response = await execute('create-order', request);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).amount, amount);
    const order = orders.get(request.id);
    assert.equal(order.amount, amount);
    assert.equal(order.quantity, quantity);
    assert.equal(order.purchase_type, purchaseType);
    assert.equal(order.pack_size, purchaseType === 'pack' ? quantity : undefined);
    assert.equal(order.pack_count, purchaseType === 'pack' ? 1 : undefined);
    assert.equal((await execute('create-order', request)).status, 200);
    const switched = { ...request, purchaseType: purchaseType === 'pack' ? 'individual' : 'pack' };
    assert.equal((await execute('create-order', switched)).status, 409);
  }
}
for (const quantity of [0, 6, 2.5, '2']) {
  assert.equal(
    (await execute('create-order', { ...payload(quantity, 79900), purchaseType: 'individual' })).status,
    400,
  );
}
for (const [purchaseType, quantity, amount, status] of [
  ['pack', 1, 79900, 400],
  ['pack', 3, 239700, 400],
  ['pack', 4, 229800, 400],
  ['other', 2, 114900, 400],
  ['individual', 2, 114900, 409],
  ['individual', 5, 299900, 409],
  ['pack', 2, 159800, 409],
  ['pack', 5, 399500, 409],
])
  assert.equal((await execute('create-order', { ...payload(quantity, amount), purchaseType })).status, status);
assert.equal((await execute('create-order', payload(2, 114900))).status, 200);
assert.deepEqual(charged, [209700, 79900, 159800, 239700, 319600, 399500, 114900, 299900, 114900]);
for (const email of ['bad-address', 'a@b.com,c@d.com', 42, []]) {
  assert.equal((await execute('create-order', { ...payload(1, 79900), email })).status, 400);
}
for (const email of [undefined, null, '', '   ', ' buyer@example.org ']) {
  const request = { ...payload(1, 79900), email };
  const address = email?.trim() || undefined;
  assert.equal((await execute('create-order', request)).status, 200);
  assert.equal(orders.get(request.id).receipt_email, address);
  assert.equal((await execute('create-order', { ...request, email: address ? '' : 'other@example.org' })).status, 409);
  assert.ok(!receipts.has(request.id));
  const payment = {
    orderId: request.id, razorpay_payment_id: 'pay_example', razorpay_order_id: 'order_example',
    razorpay_signature: createHmac('sha256', 'fixture-key').update('order_example|pay_example').digest('hex'),
  };
  paused = true;
  const before = charged.length;
  assert.equal((await execute('create-order', payload(1, 79900))).status, 503);
  assert.equal(charged.length, before);
  assert.equal((await execute('offer')).status, 200);
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await (await execute('verify-payment', payment)).json()).status, 'paid');
  }
  paused = false;
  assert.equal(receipts.has(request.id), Boolean(address));
  if (address) assert.deepEqual(receipts.get(request.id).to, [address]);
}
assert.equal(receipts.size, 1);
console.log('Optional receipt, invalid address rejection and repeated payment verification passed.');
settings = { active: true, unit_amount: 79900, pack_amounts: { 1: 79900, 2: 114900 } };
assert.equal((await (await execute('offer')).json()).offer, null);
console.log('All seven prices, order details, retries, legacy checkout, and invalid selections passed.');
