import { Readable } from 'node:stream';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createCommerceHandler, isProductionProject } from '../functions/commerce.js';

const livePreview = process.env.VERCEL_GIT_COMMIT_REF === 'preview/fireguard-live';
const projectId = livePreview ? process.env.OTTOCLICK_PRODUCTION_PROJECT : 'ottoclick-staging';
let handleCommerce;

export default async function commerce(req, res) {
  try {
    if (process.env.VERCEL_ENV !== 'preview') {
      return send(res, Response.json({ error: 'Test checkout is only available on Preview.' }, { status: 404 }));
    }
    if (!handleCommerce) {
      const serviceAccount = JSON.parse(process.env.OTTOCLICK_FIREBASE_SERVICE_ACCOUNT || '{}');
      if (serviceAccount.project_id !== projectId || (livePreview && (
        !isProductionProject(projectId) || process.env.OTTOCLICK_RELEASE !== 'live-check' ||
        process.env.VITE_FIREBASE_PROJECT_ID !== projectId
      ))) {
        return send(res, Response.json({ error: 'Checkout project credentials are not configured.' }, { status: 503 }));
      }
      const app = initializeApp({ credential: cert(serviceAccount), projectId });
      handleCommerce = createCommerceHandler({
        db: getFirestore(app), auth: getAuth(app), live: livePreview, adminOnly: livePreview,
      });
    }

    const method = req.method;
    const headers = new Headers();
    for (const name of ['authorization', 'x-razorpay-signature']) {
      if (typeof req.headers[name] === 'string') headers.set(name, req.headers[name]);
    }
    const request = new Request(new URL(req.url, 'https://ottoclick.invalid'), {
      method, headers,
      ...(method === 'POST' && { body: Readable.toWeb(req), duplex: 'half' }),
    });
    await send(res, await handleCommerce(request));
  } catch {
    await send(res, Response.json({ error: 'Staging checkout is temporarily unavailable.' }, { status: 503 }));
  }
}

async function send(res, response) {
  const body = await response.text();
  res.writeHead(response.status, { ...Object.fromEntries(response.headers), 'Cache-Control': 'no-store' });
  res.end(body);
}
