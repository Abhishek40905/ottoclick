import { checkoutDetails } from '../src/lib/checkoutDetails.js';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { reserveSms } from '../functions/otp-limits.js';

let service;

function getService() {
  if (!service) {
    const account = JSON.parse(process.env.OTTOCLICK_FIREBASE_SERVICE_ACCOUNT || '{}');
    if (account.project_id !== 'ottoclick-staging') throw new Error('Unexpected project');
    const db = getFirestore(initializeApp({ credential: cert(account), projectId: account.project_id }));
    service = (phone, ip) => reserveSms(db, account.private_key, phone, ip);
  }
  return service;
}

// This protects the storefront flow. Firebase separately verifies reCAPTCHA,
// the allowed SMS region and provider quotas on the actual send.
export function otpCheck(resolveService) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'POST') return res.writeHead(405).end();
    if (process.env.VERCEL_ENV !== 'production' || process.env.OTTOCLICK_RELEASE !== 'production' ||
        !['https://ottoclick.in', 'https://www.ottoclick.in'].includes(req.headers.origin) ||
        req.headers['sec-fetch-site'] !== 'same-origin') return res.writeHead(403).end();
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return res.writeHead(415).end();
    let phone;
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        const bytes = Buffer.from(chunk);
        size += bytes.length;
        if (size > 4096) return res.writeHead(413).end();
        chunks.push(bytes);
      }
      const details = checkoutDetails(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      if (details.error) return res.writeHead(400).end();
      phone = details.shipping.phone;
    } catch {
      return res.writeHead(400).end();
    }
    try {
      const ip = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'];
      if (!ip) throw Error('Missing client address');
      const wait = await resolveService()(phone, ip);
      if (wait === 'paused') return res.writeHead(503, { 'X-Checkout-Paused': '1' }).end();
      if (wait) return res.writeHead(429, { 'Retry-After': String(wait) }).end();
      return res.writeHead(204).end();
    } catch {
      return res.writeHead(503).end();
    }
  };
}

export default otpCheck(getService);
