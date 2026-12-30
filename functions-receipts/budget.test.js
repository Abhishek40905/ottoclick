import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decision, processBudget, syncQuota } from './budget.js';
import { setSmsQuota } from './budget-quota.js';
import { reserveSms } from '../functions/otp-limits.js';

const now = Date.parse('2026-12-30T15:00:00Z');
const jan = Date.parse('2027-01-01T08:00:00Z');
function fixture() {
  let data;
  const mail = [], quotas = [];
  const ref = { get: async () => ({ data: () => data }) };
  const db = { collection: () => ({ doc: () => ref }),
    runTransaction: async fn => fn({
      get: r => r.get(), set: (r, state) => { data = { ...state }; },
      update: (r, patch) => Object.assign(data, patch),
    }),
  };
  const sync = () => syncQuota(db, async value => quotas.push(value));
  const check = (costAmount, options = {}) => processBudget({
    db, budgetId: 'b', accountId: 'a', attributes: { budgetId: 'b', billingAccountId: 'a', schemaVersion: '1.0' },
    report: { budgetAmount: 100, budgetAmountType: 'SPECIFIED_AMOUNT', costAmount,
      costIntervalStart: options.now >= jan ? '2027-01-01T08:00:00Z' : '2026-12-01T08:00:00Z', currencyCode: 'INR' },
    send: async m => mail.push(m), sync, now, ...options,
  });
  const token = () => mail.at(-1).text.split('#')[1].split('\n')[0];
  return { db, check, mail, quotas, sync, token, state: () => data };
}

test('net ₹100 causes one pause, only a matching explicit approval releases it, ₹200 pauses again', async () => {
  const { db, mail, quotas, token, check, sync, state } = fixture();
  assert.equal(await check(105, { attributes: { budgetId: 'wrong' } }), 'ignored');
  assert.equal(await check(99.9999), 'active');
  assert.equal(mail.length, 0);
  assert.equal(await check(100), 'paused');
  await check(100);
  await check(19);
  assert.equal(mail.length, 1);
  assert.equal(quotas.at(-1), 0);
  const body = { token: token(), action: 'review' };
  assert.ok(!JSON.stringify(state()).includes(body.token));
  assert.equal((await decision(db, body, now)).limit, 200);
  assert.ok(state().paused);
  const approve = { ...body, action: 'resume', limit: 200 };
  assert.equal(await decision(db, { ...approve, token: 'z'.repeat(43) }, now), null);
  assert.equal(await decision(db, { ...approve, limit: 300 }, now), null);
  assert.equal((await decision(db, approve, now)).approved, true);
  await sync();
  assert.equal(quotas.at(-1), 30);
  assert.equal(await check(110), 'active');
  assert.equal(await decision(db, approve, now), null);
  assert.equal(await check(200), 'paused');
  assert.equal(await decision(db, approve, now), null);
  assert.equal(mail.length, 2);
  assert.ok(state().paused);
});

test('no automatic reopening on month change or expiry, late and duplicate events are safe', async () => {
  const { db, check, token, state } = fixture();
  await check(100);
  const old = { token: token(), action: 'resume', limit: 200 };
  assert.equal(await check(0, { now: jan }), 'paused');
  assert.equal(await decision(db, old, jan), null);
  const renewed = { token: token(), action: 'resume', limit: 100 };
  assert.equal(await decision(db, renewed, jan + 8 * 86400000), null);
  await check(0, { now: jan + 8 * 86400000 });
  assert.ok(state().paused);
  assert.equal((await decision(db, { ...renewed, token: token() }, jan + 8 * 86400000)).limit, 100);
  assert.equal(await check(0, { now: jan + 8 * 86400000 }), 'active');
});

test('failed delivery retries while the storefront stays paused, quota failures also retry', async () => {
  const { check, mail, state } = fixture();
  await assert.rejects(check(101, { send: async () => { throw Error('offline'); } }));
  assert.ok(state().paused);
  await assert.rejects(check(101, { sync: async () => { throw Error('quota failed'); } }));
  assert.equal(mail.length, 1);
  await check(102);
  assert.equal(mail.length, 1);
});

test('paused OTP attempts cannot consume reservations', async () => {
  const db = { collection: () => ({ doc: () => ({}) }),
    runTransaction: fn => fn({ getAll: () => [{ data: () => ({ paused: true }) }] }) };
  assert.equal(await reserveSms(db, 'mock', '+919000000001', '192.0.2.1'), 'paused');
});

test('provider changes are limited to the existing daily verification override', async () => {
  const cred = { getAccessToken: async () => ({access_token:'fake'}) };
  let q = '30';
  const mock = async (url, options) => {
    assert.ok(url.includes('identitytoolkit.googleapis.com%2Fsend_verification_code/limits/%2Fd%2Fproject'));
    if (options.method === 'PATCH') {
      assert.ok(url.includes('/consumerOverrides/test?'));
      q = JSON.parse(options.body).overrideValue;
      return Response.json({done:true});
    }
    const name = new URL(url).pathname.split('/v1beta1/')[1];
    return Response.json({name,quotaBuckets:[{effectiveLimit:q,consumerOverride:{name:name+'/consumerOverrides/test',overrideValue:q}}]});
  };
  await setSmsQuota(0,cred,mock);
  assert.equal(q,'0');
  await setSmsQuota(30,cred,mock);
  assert.equal(q,'30');
  await assert.rejects(setSmsQuota(100,cred,mock));
});
