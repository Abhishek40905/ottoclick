import { reserveSms } from './otp-limits.js';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { initializeApp as init, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, query, setDoc, where } from 'firebase/firestore';
import { connectStorageEmulator, getStorage, getMetadata, ref, uploadBytes } from 'firebase/storage';
import { initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminDb } from 'firebase-admin/firestore';
import { createCommerceHandler, isProductionProject, PRODUCTION_PRICE } from './commerce.js';
import { saveInquiry } from '../functions-receipts/inquiries.js';

const projectId = 'demo-ottoclick';
function emulatorAddress(name, fallback) {
  const address = process.env[name] || fallback;
  assert.match(address || '', /^127\.0\.0\.1:\d+$/, name + ' must point to a local emulator');
  return address;
}
const authAddress = emulatorAddress('FIREBASE_AUTH_EMULATOR_HOST');
const firestorePort = Number(emulatorAddress('FIRESTORE_EMULATOR_HOST').split(':')[1]);
const storagePort = Number(emulatorAddress('FIREBASE_STORAGE_EMULATOR_HOST', '127.0.0.1:9199').split(':')[1]);
initializeApp({ projectId });

const auth = getAdminAuth();
const db = getAdminDb();
const apps = [];
const password = randomUUID();
const product = 'ottoclick-fireguard';
const id = randomUUID();
const price = 75000;
const gatewayId = 'order_' + randomUUID().replaceAll('-', '');
const paymentId = 'pay_' + randomUUID().replaceAll('-', '');
const orderRef = db.collection('store_orders').doc(id);
const offerRef = db.collection('store_offers').doc(product);
const publishedRef = db.collection('site_content').doc(id);
const draftRef = db.collection('site_content').doc(id + '-draft');
const cleanup = [orderRef, offerRef, publishedRef, draftRef];

async function client(name, isAdmin = false) {
  const app = init({ projectId, apiKey: 'fake-key', storageBucket: projectId + '.appspot.com' }, name);
  apps.push(app);
  const login = getAuth(app);
  const store = getFirestore(app);
  const storage = getStorage(app);
  connectAuthEmulator(login, 'http://' + authAddress, { disableWarnings: true });
  connectFirestoreEmulator(store, '127.0.0.1', firestorePort);
  connectStorageEmulator(storage, '127.0.0.1', storagePort);
  const email = name + '-' + id + '@example.com';
  const user = await auth.createUser({ email, password, emailVerified: true });
  if (isAdmin) await auth.setCustomUserClaims(user.uid, { admin: true });
  return { store, storage, user: (await signInWithEmailAndPassword(login, email, password)).user };
}

const env = {
  RAZORPAY_KEY_ID: 'rzp_test_fixture', RAZORPAY_KEY_SECRET: 'fixture-secret', RAZORPAY_WEBHOOK_SECRET: 'fixture-webhook',
};
const sign = (value, secret) => createHmac('sha256', secret).update(value).digest('hex');
let status = 'authorized';
let gatewayOrders = 0;

const handler = createCommerceHandler({ db, auth, env, fetcher: async (url, options) => {
  if (url.endsWith('/orders')) {
    gatewayOrders += 1;
    assert.equal(JSON.parse(options.body).amount, price);
    return Response.json({ id: gatewayId, amount: price, currency: 'INR' });
  }
  assert.match(url, new RegExp(paymentId + '$'));
  return Response.json({
    id: paymentId, order_id: gatewayId, amount: price, currency: 'INR', status, captured: status === 'captured',
  });
} });

async function call(action, user, body, headers = {}) {
  if (user) headers.Authorization = 'Bearer ' + await user.getIdToken();
  const url = new URL('http://localhost/');
  url.searchParams.set('action', action);
  url.searchParams.set('product', product);
  return handler(new Request(url, {
    headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
  }));
}

try {
  const [owner, other, admin] = await Promise.all([client('owner'), client('other'), client('admin', true)]);
  await offerRef.set({ unit_amount: price / 5, active: true });
  await publishedRef.set({ is_published: true, title: 'Published' });
  await draftRef.set({ is_published: false, title: 'Draft' });
  await assert.rejects(getDocs(query(collection(other.store, 'site_content'), where('is_published', '==', true))), { code: 'permission-denied' });
  await assert.rejects(getDoc(doc(other.store, 'site_content', draftRef.id)), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(other.store, 'site_content', draftRef.id), { is_published: true }), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(other.store, 'site_admins', other.user.uid), { admin: true }), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(admin.store, 'site_content', draftRef.id), { is_published: true }), { code: 'permission-denied' });
  await assert.rejects(getDoc(doc(other.store, 'fireguard_otp_limits', id)), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(admin.store, 'fireguard_otp_limits', id), { attempts: [] }), { code: 'permission-denied' });
  const mediaPath = 'site-assets/test/' + id + '.png';
  await assert.rejects(uploadBytes(ref(other.storage, mediaPath), Uint8Array.of(1), { contentType: 'image/png' }), { code: 'storage/unauthorized' });
  await uploadBytes(ref(admin.storage, mediaPath), Uint8Array.of(1), { contentType: 'image/png' });
  assert.equal((await getMetadata(ref(other.storage, mediaPath))).contentType, 'image/png');

  // Two concurrent submissions for the same mobile can only reserve one SMS.
  const sms = (number, address, time) => reserveSms(db, id, number, address, time);
  const now = Date.now();
  const mobile = '+919000000001';
  const ip = '192.0.2.1';
  const duplicate = await Promise.all([sms(mobile, ip, now), sms(mobile, ip, now)]);
  assert.deepEqual(duplicate.sort((a,b) => a-b), [0, 300]);
  assert.equal(await sms(mobile, '192.0.2.2', now + 299000), 1);
  assert.equal(await sms(mobile, ip, now + 300000), 0);
  assert.equal(await sms(mobile, ip, now + 600000), 0);
  assert.equal(await sms(mobile, ip, now + 900000), 85500);
  for (let n = 2; n <= 8; n++) assert.equal(await sms('+91900000000' + n, ip, now + 900000), 0);
  assert.equal(await sms('+919000000009', ip, now + 900000), 2700);
  assert.equal(await sms('+919000000009', ip, now + 3600000), 0);
  assert.equal(await sms(mobile, ip, now + 86400000), 0);
  console.log('Passed atomic SMS cooldown, rolling per-number and IP limits, and expiry checks.');

  const shipping = { name: 'Staging Fixture', phone: '9876543210', address: 'Fixture Road', city: 'Kanpur', state: 'UP', pin: '208024' };
  const order = { id, product, quantity: 5, expectedAmount: price, shipping };
  const offer = (await (await call('offer')).json()).offer;
  assert.equal(offer.payment_mode, 'test');
  assert.equal(offer.unit_amount, price / 5);
  assert.equal(offer.max_quantity, 5);
  for (const quantity of [0, 6, 1.5, '2', null]) {
    assert.equal((await call('create-order', owner.user, { ...order, quantity })).status, 400);
  }
  assert.equal((await call('create-order', owner.user, { ...order, expectedAmount: price / 5 })).status, 409);
  const unconfiguredHandler = createCommerceHandler({
    db, auth, env: { ...env, RAZORPAY_KEY_ID: 'rzp_live_fixture' },
    fetcher: () => assert.fail('Live keys must never reach Razorpay from staging'),
  });
  const offerUrl = 'http://localhost/?action=offer&product=' + product;
  assert.equal(isProductionProject('ottoclick-staging'), false);
  assert.equal(isProductionProject(projectId), false);
  const wrongMode = createCommerceHandler({ db, auth, env, live: true });
  assert.deepEqual(await (await wrongMode(new Request(offerUrl))).json(), { offer: null });
  const liveFixture = createCommerceHandler({
    db, auth, live: true, adminOnly: true, env: { ...env, RAZORPAY_KEY_ID: 'rzp_live_fixture' },
    fetcher: () => assert.fail('The live fixture must never make a network request'),
  });
  const liveRef = db.collection('live_store_offers').doc(product);
  cleanup.push(liveRef);
  const setup = user => user.getIdToken().then(token => liveFixture(new Request('http://localhost/?action=prepare-offer', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: '{}',
  })));
  assert.equal((await setup(owner.user)).status, 403);
  assert.deepEqual(await (await setup(admin.user)).json(), { active: false, unit_amount: PRODUCTION_PRICE });
  assert.deepEqual(await (await liveFixture(new Request(offerUrl))).json(), { offer: null });
  await liveRef.update({ active: true });
  assert.deepEqual(await (await setup(admin.user)).json(), { active: true, unit_amount: PRODUCTION_PRICE });
  const liveOffer = (await (await liveFixture(new Request(offerUrl))).json()).offer;
  assert.equal(liveOffer.payment_mode, 'live');
  assert.equal(liveOffer.unit_amount, 69900);
  assert.equal(liveOffer.unit_amount * liveOffer.max_quantity, 349500);
  assert.equal(liveOffer.admin_only, true);
  const denied = await liveFixture(new Request('http://localhost/?action=create-order', {
    method: 'POST', headers: { Authorization: 'Bearer ' + await owner.user.getIdToken() },
    body: JSON.stringify({ ...order, expectedAmount: 349500 }),
  }));
  assert.equal(denied.status, 403);
  assert.equal((await orderRef.get()).exists, false);
  await offerRef.set({ active: true, unit_amount: price / 5 });
  assert.deepEqual(await (await unconfiguredHandler(new Request(offerUrl))).json(), { offer: null });
  assert.equal((await unconfiguredHandler(new Request('http://localhost/?action=create-order', {
    method: 'POST', body: JSON.stringify(order),
  }))).status, 503);
  assert.equal((await call('create-order', null, order)).status, 401);
  assert.equal((await call('create-order', owner.user, { ...order, product: 'another-product' })).status, 404);
  assert.equal((await call('create-order', owner.user, { ...order, expectedAmount: 100 })).status, 409);
  assert.equal((await call('create-order', owner.user, order)).status, 200);
  assert.equal((await call('create-order', owner.user, order)).status, 200);
  assert.equal(gatewayOrders, 1);
  assert.equal((await call('create-order', owner.user, { ...order, quantity: 1 })).status, 409);
  assert.equal((await orderRef.get()).data().unit_amount, price / 5);
  const orderIn = user => doc(user.store, 'store_orders', id);
  assert((await getDoc(orderIn(owner))).exists());
  assert((await getDoc(orderIn(admin))).exists());
  await assert.rejects(getDoc(orderIn(other)), { code: 'permission-denied' });
  await assert.rejects(setDoc(orderIn(owner), { paid_at: 'now' }, { merge: true }), { code: 'permission-denied' });
  assert.equal((await call('admin-orders', other.user)).status, 403);
  assert.equal((await (await call('admin-orders', admin.user)).json()).orders.some(row => row.id === id), true);
  assert.equal((await (await call('orders', other.user)).json()).orders.length, 0);
  const payment = {
    orderId: id, razorpay_order_id: gatewayId, razorpay_payment_id: paymentId,
    razorpay_signature: sign(gatewayId + '|' + paymentId, env.RAZORPAY_KEY_SECRET),
  };
  assert.equal((await call('verify-payment', other.user, payment)).status, 404);
  assert.equal((await call('verify-payment', owner.user, { ...payment, razorpay_signature: '0'.repeat(64) })).status, 400);
  assert.equal((await (await call('verify-payment', owner.user, payment)).json()).status, 'pending');
  assert.equal((await orderRef.get()).data().paid_at, null);
  status = 'captured';
  const event = { event: 'order.paid', payload: {
    order: { entity: { id: gatewayId } },
    payment: { entity: { id: paymentId, order_id: gatewayId, amount: price, currency: 'INR', status, captured: true } },
  } };
  assert.equal((await call('webhook', null, event)).status, 401);
  const wrongAmount = structuredClone(event);
  wrongAmount.payload.payment.entity.amount -= 100;
  const wrongAmountHeaders = { 'X-Razorpay-Signature': sign(JSON.stringify(wrongAmount), env.RAZORPAY_WEBHOOK_SECRET) };
  assert.equal((await call('webhook', null, wrongAmount, wrongAmountHeaders)).status, 409);
  assert.equal((await orderRef.get()).data().paid_at, null);
  const hookHeaders = { 'X-Razorpay-Signature': sign(JSON.stringify(event), env.RAZORPAY_WEBHOOK_SECRET) };
  const results = await Promise.all([
    call('webhook', null, event, hookHeaders),
    call('verify-payment', owner.user, payment),
  ]);
  assert.deepEqual(results.map(response => response.status), [200, 200]);
  assert.equal((await call('webhook', null, event, hookHeaders)).status, 200);
  const history = (await (await call('orders', owner.user)).json()).orders.find(row => row.id === id);
  assert(history.paid_at);
  assert.equal(history.quantity, 5);
  assert.equal(history.amount, price);
  assert.equal(history.customer_email, undefined);

  const request = {
    method: 'POST', is: type => type === 'application/json', ip: id,
    body: { name: 'Staging Fixture', email: id + '@example.com', phone: '9876543210' },
  };
  const messages = [];
  const notifications = { rateSecret: 'local-test-only', notify: async message => messages.push(message) };
  assert.equal((await saveInquiry({ ...request, body: {} }, db, notifications)).status, 422);
  for (let index = 0; index < 5; index += 1) assert.equal((await saveInquiry(request, db, notifications)).status, 201);
  assert.equal((await saveInquiry(request, db, notifications)).status, 429);
  const inquiries = await db.collection('enquiries').where('email', '==', request.body.email).get();
  assert.equal(inquiries.size, 5);
  assert.equal(messages.length, 5);
  for (const entry of inquiries.docs) {
    cleanup.push(entry.ref);
    await assert.rejects(getDoc(doc(other.store, 'enquiries', entry.id)), { code: 'permission-denied' });
    assert((await getDoc(doc(admin.store, 'enquiries', entry.id))).exists());
  }
  console.log('Passed Firebase Auth, Firestore and Storage isolation, checkout, concurrent payment confirmation, order visibility, and private enquiries.');
  await Promise.all([owner, other, admin].map(client => auth.deleteUser(client.user.uid)));
} finally {
  await Promise.all(cleanup.map(document => document.delete()));
  await Promise.all(apps.map(app => deleteApp(app)));
  await db.terminate();
}
