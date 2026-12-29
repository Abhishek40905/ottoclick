import { Readable } from 'node:stream';

const paymentsUrl = 'https://asia-south1-ottoclick-staging.cloudfunctions.net/fireguardPayments';
const production = process.env.VERCEL_ENV === 'production' && process.env.OTTOCLICK_RELEASE === 'production';
const product = 'ottoclick-fireguard';

export default async function commerce(req, res) {
  const privateHeaders = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' };
  try {
    if (!production) return res.writeHead(404, privateHeaders).end('{"error":"Checkout is unavailable."}');
    const method = req.method;
    const url = new URL(req.url, 'https://ottoclick.in');
    const action = url.searchParams.get('action');
    const publicOffer = method === 'GET' && action === 'offer' &&
      url.searchParams.get('product') === product && url.searchParams.size === 2;
    if (!publicOffer && !(method === 'GET' && action === 'admin-orders') &&
        !(method === 'POST' && ['create-order', 'verify-payment', 'webhook'].includes(action))) {
      return res.writeHead(404, privateHeaders).end('{"error":"Unknown checkout action."}');
    }
    const upstream = new URL(paymentsUrl);
    upstream.search = url.search;
    const headers = new Headers();
    if (!publicOffer) {
      for (const name of ['authorization', 'content-type', 'x-razorpay-signature']) {
        if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
      }
    }
    const response = await fetch(upstream, {
      method, headers, redirect: 'error', signal: AbortSignal.timeout(25000),
      ...(method === 'POST' && { body: Readable.toWeb(req), duplex: 'half' }),
    });
    const body = await response.text();
    if (publicOffer && response.status === 200) {
      const { offer } = JSON.parse(body);
      if (offer?.product_slug === product && offer.payment_mode === 'live' && offer.admin_only === false) {
        return res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=86400',
        }).end(JSON.stringify({ offer }));
      }
    }
    return res.writeHead(response.status, privateHeaders).end(body);
  } catch {
    return res.writeHead(503, privateHeaders).end('{"error":"Checkout is temporarily unavailable."}');
  }
}
