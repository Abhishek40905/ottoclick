import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { createCommerceHandler, isProductionProject } from './commerce.js';
import { saveInquiry } from './inquiries.js';
export { deliverFireguardReceipt } from './fireguardReceipt.js';

initializeApp();

const region = 'asia-south1';
const productionProject = defineString('OTTOCLICK_PRODUCTION_PROJECT', { default: '' });
const keyId = defineSecret('RAZORPAY_KEY_ID');
const keySecret = defineSecret('RAZORPAY_KEY_SECRET');
const webhookSecret = defineSecret('RAZORPAY_WEBHOOK_SECRET');
const enquiryRateSecret = defineSecret('ENQUIRY_RATE_SECRET');
const enquiryRecipient = defineString('ENQUIRY_RECIPIENT', { default: '' });

export const commerce = onRequest({
  region, cors: true, maxInstances: 5, secrets: [keyId, keySecret, webhookSecret],
}, async (req, res) => {
  const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  const live = isProductionProject(project) && project === productionProject.value()
    && process.env.FUNCTIONS_EMULATOR !== 'true';
  if (!live && project !== 'ottoclick-staging' && process.env.FUNCTIONS_EMULATOR !== 'true') {
    return res.status(503).json({ error: 'Checkout project is not configured.' });
  }
  const handler = createCommerceHandler({
    db: getFirestore(), auth: getAuth(), live,
    env: {
      RAZORPAY_KEY_ID: keyId.value(),
      RAZORPAY_KEY_SECRET: keySecret.value(),
      RAZORPAY_WEBHOOK_SECRET: webhookSecret.value(),
    },
  });
  const query = new URL(req.originalUrl, 'https://ottoclick.invalid');
  const headers = new Headers();
  for (const name of ['authorization', 'x-razorpay-signature']) {
    if (req.get(name)) headers.set(name, req.get(name));
  }
  const response = await handler(new Request(query, {
    method: req.method, headers, ...(req.method === 'POST' && { body: req.rawBody }),
  }));
  res.status(response.status).set(Object.fromEntries(response.headers)).send(await response.text());
});

export const inquiries = onRequest({
  region, cors: true, maxInstances: 5, secrets: [enquiryRateSecret],
}, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const result = await saveInquiry(req, getFirestore(), {
    rateSecret: enquiryRateSecret.value(), recipient: enquiryRecipient.value(),
  });
  if (result.status === 405) res.set('Allow', 'POST');
  if (result.status === 429) res.set('Retry-After', '60');
  res.status(result.status).json({ success: result.status === 201, message: result.message });
});
