import assert from 'node:assert/strict';
import { test } from 'node:test';
import { saveInquiry } from './inquiries.js';

test('store valid enquiries privately, notify only support, and reject invalid or excessive submissions', async t => {
  t.mock.method(Date, 'now', () => 1725000000000);
  const saved = [], sent = [];
  let limit, paused = true;
  const db = {
    collection: name => ({ doc: id => ({ name, id }) }),
    runTransaction: fn => fn({
      get: ref => ({ data: () => ref.name === 'operations' ? { paused } : limit }),
      set: (_, value) => { limit = value; },
      create: (ref, data) => saved.push([ref.name, data]),
    }),
  };
  const body = { name: 'Test', phone: '9000000123', email: 'fixture@example.org' };
  const submit = data => saveInquiry({
    method: 'POST', is: () => true, body: data, ip: '192.0.2.1',
  }, db, { rateSecret: 'fixture', notify: async mail => sent.push(mail) });
  for (const invalid of [{}, { ...body, phone: '...' }, { ...body, to: 'other@example.com' }]) {
    assert.equal((await submit(invalid)).status, 422);
  }
  assert.equal((await submit(body)).status, 503);
  assert.equal(saved.length + sent.length, 0);
  paused = false;
  for (let i = 0; i < 5; i++) assert.equal((await submit(body)).status, 201);
  assert.equal((await submit(body)).status, 429);
  assert.equal(saved.length, 5);
  assert.equal(saved[0][0], 'enquiries');
  assert.equal(sent.length, 5);
  assert.equal(sent[0].to, 'support@ottoclick.in');
  assert.equal(sent[0].replyTo.address, body.email);
});
