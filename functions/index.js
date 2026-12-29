import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { createCommerceHandler } from './commerce.js';

initializeApp();

const region = 'asia-south1';
const liveKeyId = 'FIREGUARD_LIVE_RAZORPAY_KEY_ID';
const liveKeySecret = 'FIREGUARD_LIVE_RAZORPAY_KEY_SECRET';
const liveWebhookSecret = 'FIREGUARD_LIVE_RAZORPAY_WEBHOOK_SECRET';

export const fireguardPayments = onRequest({
  region,
  invoker: 'public',
  maxInstances: 5,
  secrets: [liveKeyId, liveKeySecret, liveWebhookSecret],
}, (req, res) => {
  const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  if (project !== 'ottoclick-staging' || process.env.FUNCTIONS_EMULATOR === 'true') {
    return res.status(503).set('Cache-Control', 'no-store').json({ error: 'Checkout project is not configured.' });
  }
  return serveCommerce(req, res, { live: true, phoneCheckout: true }, liveKeyId, liveKeySecret, liveWebhookSecret);
});

async function serveCommerce(req, res, options, id, secret, hook) {
  const handler = createCommerceHandler({
    db: getFirestore(), auth: getAuth(), ...options,
    env: {
      RAZORPAY_KEY_ID: process.env[id],
      RAZORPAY_KEY_SECRET: process.env[secret],
      RAZORPAY_WEBHOOK_SECRET: process.env[hook],
    },
  });
  const query = new URL(req.originalUrl, 'https://ottoclick.invalid');
  const headers = new Headers();
  for (const name of ['authorization', 'content-type', 'x-razorpay-signature']) {
    if (req.get(name)) headers.set(name, req.get(name));
  }
  const response = await handler(new Request(query, {
    method: req.method, headers, ...(req.method === 'POST' && { body: req.rawBody }),
  }));
  res.status(response.status).set(Object.fromEntries(response.headers)).send(await response.text());
}
