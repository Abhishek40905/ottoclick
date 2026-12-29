import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import nodemailer from 'nodemailer';
import { deliverFireguardReceipt } from './index.js';

Object.assign(process.env, {
  FIREGUARD_SMTP_HOST: 'smtp.gmail.com',
  FIREGUARD_SMTP_USERNAME: 'fixture@example.org',
  FIREGUARD_RECEIPT_FROM: 'Ottoclick <fixture@example.org>',
  FIREGUARD_SMTP_PASSWORD: 'abcd efgh ijkl mnop',
});

function fixture() {
  const job = { to: ['buyer@example.org'], message: { subject: 'Test', text: 'Mock receipt' } };
  const ref = {
    id: 'example',
    firestore: {
      runTransaction: async fn => fn({
        get: async () => ({ data: () => job }),
        update: (_, patch) => Object.assign(job, patch),
      }),
    },
    update: async patch => Object.assign(job, patch),
  };
  return { job, run: () => deliverFireguardReceipt.run({ data: { ref } }) };
}

test('format Gmail credentials and skip already accepted receipts', async t => {
  const { job, run } = fixture();
  const sendMail = mock.fn(async () => {});
  t.mock.method(nodemailer, 'createTransport', config => {
    assert.equal(config.auth.pass, 'abcdefghijklmnop');
    assert.equal(config.host, 'smtp.gmail.com');
    assert.equal(config.secure, true);
    assert.equal(config.port, 465);
    return { sendMail };
  });
  await run();
  await run();
  assert.equal(sendMail.mock.callCount(), 1);
  const [mail] = sendMail.mock.calls[0].arguments;
  assert.deepEqual(mail.to, job.to);
  assert.equal(mail.from, process.env.FIREGUARD_RECEIPT_FROM);
  assert.ok(mail.text.includes('https://wa.me/918004745572'));
  assert.ok(mail.html.includes('href="https://wa.me/918004745572"'));
  assert.ok(mail.text.includes('Email receipts are optional.'));
  assert.ok(mail.html.includes('Email receipts are optional.'));
  assert.ok(job.sent_at);
});

test('stop repeated SMTP failures after five attempts', async t => {
  const { job, run } = fixture();
  const sendMail = mock.fn(async () => { throw new Error('simulated failure'); });
  t.mock.method(nodemailer, 'createTransport', () => ({ sendMail }));
  for (let i = 0; i < 5; i++) await assert.rejects(run(), /did not confirm/);
  await run();
  assert.equal(sendMail.mock.callCount(), 5);
  assert.ok(job.failed_at);
  assert.ok(!job.sent_at);
});
