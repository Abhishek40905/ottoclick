import { readFileSync } from 'node:fs';
import { onMessagePublished } from 'firebase-functions/v2/pubsub';
import { processBudget, decision, syncQuota } from './budget.js';
import { setSmsQuota } from './budget-quota.js';
import { getApps, getApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { saveInquiry } from './inquiries.js';
import nodemailer from 'nodemailer';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { whatsappSupport } from './support.js';

const smtpPassword = defineSecret('FIREGUARD_SMTP_PASSWORD');
const smtpHost = defineString('FIREGUARD_SMTP_HOST');
const smtpUser = defineString('FIREGUARD_SMTP_USERNAME');
const from = defineString('FIREGUARD_RECEIPT_FROM');
const leaseMs = 120_000;
const maxAttempts = 5;

function createTransport() {
  const host = smtpHost.value();
  // Google displays app passwords in groups separated by spaces.
  const pass = host === 'smtp.gmail.com' ? smtpPassword.value().replace(/\s/g, '') : smtpPassword.value();
  return nodemailer.createTransport({
    host,
    port: 465,
    secure: true,
    auth: { user: smtpUser.value(), pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

const rateSecret = defineSecret('ENQUIRY_RATE_SECRET');
let enquiryDb;
export const inquiries = onRequest({
  region: 'asia-south1', invoker: 'public', maxInstances: 5, secrets: [rateSecret, smtpPassword],
}, async (req, res) => {
  enquiryDb ??= getFirestore(adminApp());
  res.set('Cache-Control', 'no-store');
  const result = await saveInquiry(req, enquiryDb, {
    rateSecret: rateSecret.value(),
    notify: message => createTransport().sendMail({ from: from.value(), ...message }),
  });
  if (result.status === 405) res.set('Allow', 'POST');
  if (result.status === 429) res.set('Retry-After', '60');
  res.status(result.status).json({ success: result.status === 201, message: result.message });
});

export const deliverFireguardReceipt = onDocumentCreated({
  document: 'fireguard_receipts/{orderId}',
  region: 'asia-south1',
  secrets: [smtpPassword],
  timeoutSeconds: 60,
  maxInstances: 3,
  retry: true,
}, async event => {
  const receipt = event.data;
  if (!receipt) return;
  const { ref } = receipt;
  const mail = await ref.firestore.runTransaction(async transaction => {
    const job = (await transaction.get(ref)).data();
    if (!job || job.sent_at || job.failed_at) return null;
    if (job.lease_expires_at > Date.now()) throw new Error('Receipt delivery is already running.');
    const attempts = job.attempts ?? 0;
    if (attempts >= maxAttempts) {
      transaction.update(ref, { failed_at: new Date(), lease_expires_at: 0 });
      return null;
    }
    transaction.update(ref, { attempts: attempts + 1, lease_expires_at: Date.now() + leaseMs });
    return job;
  });
  if (!mail) return;

  try {
    const transport = createTransport();
    const body = mail.message.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\n', '<br>');
    await transport.sendMail({
      from: from.value(),
      to: mail.to,
      subject: mail.message.subject,
      text: `${mail.message.text}\n\nFor order support, contact us on WhatsApp.\n${whatsappSupport}`,
      html: `<p>${body}</p><p><a href="${whatsappSupport}">Contact order support on WhatsApp</a></p>`,
      messageId: `<fireguard-${ref.id}@ottoclick.in>`,
    });
  } catch {
    await ref.update({ lease_expires_at: 0 });
    throw new Error('Email provider did not confirm receipt delivery.');
  }
  await ref.update({ sent_at: new Date(), lease_expires_at: 0 });
});

function adminApp() {
  return getApps().length ? getApp() : initializeApp();
}

const budgetId = defineString('OTTOCLICK_BUDGET_ID');
const accountId = defineString('OTTOCLICK_BILLING_ACCOUNT');
const owner = defineString('OTTOCLICK_BUDGET_EMAIL');
const region = 'asia-south1';
const project = 'ottoclick-staging';
const sync = () => syncQuota(getFirestore(adminApp()), limit => setSmsQuota(limit, adminApp().options.credential));

export const watchOttoclickBudget = onMessagePublished({
  topic: 'ottoclick-monthly-guard', region, secrets: [smtpPassword],
  timeoutSeconds: 120, maxInstances: 1, concurrency: 1, retry: true,
}, async event => {
  if (process.env.GCLOUD_PROJECT !== project || process.env.FUNCTIONS_EMULATOR === 'true') return;
  const { message } = event.data;
  if (message.attributes?.budgetId !== budgetId.value() || message.attributes?.billingAccountId !== accountId.value()) return;
  const result = await processBudget({
    db: getFirestore(adminApp()), budgetId: budgetId.value(), accountId: accountId.value(),
    attributes: message.attributes, report: message.json, sync,
    send: async mail => {
      const result = await createTransport().sendMail({ ...mail, to: owner.value(), from: from.value() });
      if (!result.accepted?.length) throw Error('Approval email was not accepted');
    },
  });
  console.info('Monthly budget check', result);
});

const reviewPage = readFileSync(new URL('./budget-review.html', import.meta.url), 'utf8');
export const reviewOttoclickBudget = onRequest({
  region, invoker: 'public', timeoutSeconds: 60, maxInstances: 2,
}, async (req, res) => {
  res.set({
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    'X-Robots-Tag': 'noindex, nofollow',
  });
  if (process.env.GCLOUD_PROJECT !== project) return res.sendStatus(404);
  if (req.method === 'GET') return res.type('html').send(reviewPage);
  if (req.method !== 'POST' || !req.is('application/json') || req.rawBody?.length > 512) return res.sendStatus(403);
  const result = await decision(getFirestore(adminApp()), req.body);
  if (!result) return res.sendStatus(403);
  if (result.approved) {
    try { await sync(); }
    catch {
      console.error('Budget approved. Retry SMS restoration on next billing notification.');
      result.pending = true;
    }
  }
  return res.json(result);
});
