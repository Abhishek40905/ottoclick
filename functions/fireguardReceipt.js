import nodemailer from 'nodemailer';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

const smtpUrl = defineSecret('FIREGUARD_SMTP_URL');
const from = defineString('FIREGUARD_RECEIPT_FROM');
const leaseMs = 120_000;

export const deliverFireguardReceipt = onDocumentCreated({
  document: 'fireguard_receipts/{orderId}',
  region: 'asia-south1',
  secrets: [smtpUrl],
  timeoutSeconds: 60,
  maxInstances: 3,
  retry: true,
}, async event => {
  const receipt = event.data;
  if (!receipt) return;
  const { ref } = receipt;
  const mail = await ref.firestore.runTransaction(async transaction => {
    const job = (await transaction.get(ref)).data();
    if (!job || job.sent_at) return null;
    if (job.lease_expires_at > Date.now()) throw new Error('Receipt delivery is already running.');
    transaction.update(ref, { lease_expires_at: Date.now() + leaseMs });
    return job;
  });
  if (!mail) return;

  try {
    const server = new URL(smtpUrl.value());
    if (!['smtp:', 'smtps:'].includes(server.protocol)) throw new Error('Invalid SMTP URL.');
    const transport = nodemailer.createTransport({
      host: server.hostname,
      port: Number(server.port) || (server.protocol === 'smtps:' ? 465 : 587),
      secure: server.protocol === 'smtps:',
      requireTLS: true,
      auth: { user: decodeURIComponent(server.username), pass: decodeURIComponent(server.password) },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    await transport.sendMail({
      from: from.value(),
      to: mail.to,
      subject: mail.message.subject,
      text: mail.message.text,
      messageId: `<fireguard-${ref.id}@ottoclick.in>`,
    });
  } catch {
    await ref.update({ lease_expires_at: 0 });
    throw new Error('Email provider did not confirm receipt delivery.');
  }
  await ref.update({ sent_at: new Date(), lease_expires_at: 0 });
});
