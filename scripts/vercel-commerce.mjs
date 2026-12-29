import { Readable } from 'node:stream';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createCommerceHandler } from '../functions/commerce.js';

const livePreview = process.env.VERCEL_GIT_COMMIT_REF === 'preview/fireguard-live';
const projectId = 'ottoclick-staging';
const production = process.env.VERCEL_ENV === 'production' && process.env.OTTOCLICK_RELEASE === 'production';
const firebasePayments = production && process.env.OTTOCLICK_FIREBASE_PAYMENTS === '1';
const paymentsUrl = `https://asia-south1-${projectId}.cloudfunctions.net/fireguardPayments`;
let handleCommerce;
let database;
let auth;

async function imageRequest(req, res, url) {
  const images = database.collection('site_images');
  if (req.method === 'GET' && url.searchParams.get('action') === 'image') {
    const id = url.searchParams.get('id');
    if (!/^[a-zA-Z0-9]{20}$/.test(id || '')) return res.writeHead(404).end();
    const image = (await images.doc(id).get()).data();
    if (!image?.bytes) return res.writeHead(404).end();
    return res.writeHead(200, { 'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400, immutable' }).end(image.bytes);
  }
  if (req.method !== 'POST' || url.searchParams.get('action') !== 'upload-image') return res.writeHead(405).end();
  const token = await auth.verifyIdToken(req.headers.authorization?.split('Bearer ')[1], true).catch(() => null);
  if (!token?.email_verified || token.admin !== true) return res.writeHead(403).end();
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 900000) return res.writeHead(413).end();
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
    return res.writeHead(415).end();
  }
  const ref = await images.add({ bytes });
  return send(res, Response.json({ url: '/api/commerce?action=image&id=' + ref.id }));
}

export default async function commerce(req, res) {
  try {
    if (!production && process.env.VERCEL_ENV !== 'preview') {
      return send(res, Response.json({ error: 'Checkout is unavailable for this deployment.' }, { status: 404 }));
    }
    const method = req.method;
    const url = new URL(req.url, 'https://ottoclick.invalid');
    const isImageRequest = ['image', 'upload-image'].includes(url.searchParams.get('action'));
    if (firebasePayments && !isImageRequest) {
      const upstream = new URL(paymentsUrl);
      upstream.search = url.search;
      const headers = new Headers();
      for (const name of ['authorization', 'content-type', 'x-razorpay-signature']) {
        if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
      }
      const response = await fetch(upstream, {
        method,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
        ...(method === 'POST' && { body: Readable.toWeb(req), duplex: 'half' }),
      });
      const body = await response.text();
      res.writeHead(response.status, { 'Content-Type': response.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    if (!handleCommerce) {
      const serviceAccount = JSON.parse(process.env.OTTOCLICK_FIREBASE_SERVICE_ACCOUNT || '{}');
      if (serviceAccount.project_id !== projectId || process.env.VITE_FIREBASE_PROJECT_ID !== projectId ||
          (livePreview && process.env.OTTOCLICK_RELEASE !== 'live-check')) {
        return send(res, Response.json({ error: 'Checkout project credentials are not configured.' }, { status: 503 }));
      }
      const app = initializeApp({ credential: cert(serviceAccount), projectId });
      database = getFirestore(app);
      auth = getAuth(app);
      handleCommerce = createCommerceHandler({
        db: database, auth, live: production || livePreview, adminOnly: livePreview,
        phoneCheckout: process.env.OTTOCLICK_PHONE_CHECKOUT === '1',
      });
    }

    if (isImageRequest) {
      return await imageRequest(req, res, url);
    }
    const headers = new Headers();
    for (const name of ['authorization', 'x-razorpay-signature']) {
      if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
    }
    const request = new Request(url, {
      method, headers,
      ...(method === 'POST' && { body: Readable.toWeb(req), duplex: 'half' }),
    });
    await send(res, await handleCommerce(request));
  } catch {
    await send(res, Response.json({ error: 'Checkout is temporarily unavailable.' }, { status: 503 }));
  }
}

async function send(res, response) {
  const body = await response.text();
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), 'Cache-Control': 'no-store' });
  res.end(body);
}
