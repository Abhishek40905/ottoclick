import { Readable } from 'node:stream';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createCommerceHandler } from '../functions/commerce.js';

const PROJECT_ID = 'ottoclick-staging';
let handleCommerce;

export default async function commerce(req, res) {
  try {
    if (process.env.VERCEL_ENV !== 'preview') {
      return send(res, Response.json({ error: 'Test checkout is only available on Preview.' }, { status: 404 }));
    }
    if (!handleCommerce) {
      const serviceAccount = JSON.parse(process.env.OTTOCLICK_FIREBASE_SERVICE_ACCOUNT || '{}');
      if (serviceAccount.project_id !== PROJECT_ID) {
        return send(res, Response.json({ error: 'Staging checkout credentials are not configured.' }, { status: 503 }));
      }
      const app = initializeApp({ credential: cert(serviceAccount), projectId: PROJECT_ID });
      handleCommerce = createCommerceHandler({ db: getFirestore(app), auth: getAuth(app) });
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
