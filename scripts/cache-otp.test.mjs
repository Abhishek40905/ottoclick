import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import { otpCheck } from './vercel-otp-check.mjs';
import { pauseSending, remaining, wrongCode, resetErrors } from '../src/lib/otpGuard.js';

process.env.VERCEL_ENV = process.env.OTTOCLICK_RELEASE = 'production';
const { default: commerce } = await import('./vercel-commerce.mjs');
function mockResponse() {
  return { headers: {}, setHeader(name, value) { this.headers[name] = value; },
    writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); return this; },
    end(body) { this.body = body; return this; } };
}

test('only the public Fireguard price can enter the CDN cache', async t => {
  const offer = { product_slug: 'ottoclick-fireguard', payment_mode: 'live', admin_only: false };
  const url = '/api/commerce?action=offer&product=ottoclick-fireguard';
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ offer }));
  const request = async (path, method = 'GET') => {
    const req = Object.assign(Readable.from([]), { method, url: path, headers: {} });
    return commerce(req, mockResponse());
  };
  const price = await request(url);
  assert.equal(price.status, 200);
  assert.equal(price.headers['Vercel-CDN-Cache-Control'], 'public, s-maxage=86400');
  assert.equal(price.headers['Cache-Control'], 'public, max-age=0, must-revalidate');
  for (const path of ['admin-orders', 'orders', 'image', 'offer&product=other', 'offer&product=ottoclick-fireguard&action=admin-orders']) {
    assert.match((await request('/api/commerce?action=' + path)).headers['Cache-Control'], /no-store/);
  }
  for (const path of ['create-order','verify-payment','webhook']) {
    assert.match((await request('/api/commerce?action=' + path, 'POST')).headers['Cache-Control'], /no-store/);
  }
  mock.mock.mockImplementation(async () => Response.json({ offer: null }));
  assert.match((await request(url)).headers['Cache-Control'], /no-store/);
  mock.mock.mockImplementation(async () => Response.json({ error: 'unavailable' }, { status: 503 }));
  assert.match((await request(url)).headers['Cache-Control'], /no-store/);
});

test('OTP preflight validates requests, uses a server-supplied IP and fails closed', async () => {
  const headers = { origin: 'https://ottoclick.in', 'sec-fetch-site': 'same-origin',
    'content-type': 'application/json', 'x-vercel-forwarded-for': '192.0.2.1' };
  const input = {phone: '+919000000001', ip: 'ignored'};
  const check = async (body, overrides = {}, wait = 0) => {
    const req = Object.assign(Readable.from([JSON.stringify(body)]), { method:'POST', headers:{ ...headers, ...overrides } });
    return otpCheck(() => async (phone, ip) => {
      assert.equal(phone, input.phone);
      assert.equal(ip, '192.0.2.1');
      return wait;
    })(req, mockResponse());
  };
  assert.equal((await check(input)).status, 204);
  assert.equal((await check(input, { origin: 'https://other.invalid' })).status, 403);
  assert.equal((await check({ phone: '+10000000000' })).status, 400);
  assert.equal((await check(input, { 'x-vercel-forwarded-for': undefined })).status, 503);
  const blocked = await check(input, {}, 300);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers['Retry-After'], '300');
  assert.match(blocked.headers['Cache-Control'], /no-store/);
});

test('five wrong attempts trigger a 15 minute lock and sends have a five minute timer', t => {
  t.mock.method(Date, 'now', () => 1000);
  pauseSending();
  assert.equal(remaining('send', 1000), 300);
  assert.equal(remaining('send', 301000), 0);
  for (let n = 1; n <= 5; n++) assert.equal(wrongCode(), n === 5);
  assert.equal(remaining('locked', 1000), 900);
  assert.equal(remaining('locked', 901000), 0);
  resetErrors();
  assert.equal(remaining('locked'), 0);
});
