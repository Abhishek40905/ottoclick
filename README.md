# Ottoclick website

The React storefront runs on Vercel. The existing Firebase project named `ottoclick-staging` serves **live customers**. Treat its orders, accounts, content and enquiries as production data.

## Local development

Use Node.js 24. Keep the Firebase web settings from `.env.example` in an ignored `.env.development.local` file. Use emulators for write tests.

~~~sh
npm ci
npm ci --prefix functions
npm ci --prefix functions-receipts
npm run dev
~~~

## Checks

~~~sh
npm run lint
node scripts/test-fireguard-pricing.mjs
node --test scripts/cache-otp.test.mjs functions-receipts/index.test.js functions-receipts/inquiries.test.js
npm run build:vercel
~~~

## Deployment

Pushing to main deploys the site on Vercel. Only production builds with `OTTOCLICK_RELEASE=production` enable the live routes. Vercel uses the four public Firebase web settings and a server-only `OTTOCLICK_FIREBASE_SERVICE_ACCOUNT` for private Fireguard OTP counters. Preserve the legacy URL redirects for search and bookmarks.

Firebase Functions deploy separately in asia-south1. The commerce endpoint forwards payments to `fireguardPayments`. The `deliverFireguardReceipt` function handles confirmation emails. The contact endpoint sends new submissions to `inquiries`, which stores them in Firestore and notifies support@ottoclick.in.

Keep Razorpay credentials, the mail password and the enquiry rate secret in Firebase Secret Manager. Keep mail configuration in the ignored `functions-receipts/.env.ottoclick-staging` file. Never put secrets in client settings or commit local credentials.

## Catalogue and caching

The storefront and search metadata compile from public/catalogue.json. It contains published product, category, blog and FAQ data only. Keep private records out of public. Fireguard is added separately from src/data/fireguard.js.

Admins can download a local catalogue draft. Save it as public/catalogue.json, put new images in public, check existing URLs and deploy through main. Old browser tabs keep their current release until reloaded. The build versions media URLs and bundles for the new deployment.

Vercel caches successful public Fireguard offers for 24 hours. When prices or availability change, clear the cached offer on Vercel to display the update immediately. Creating an order checks the current Firestore offer, selection and price again. Keep all payment, customer and admin responses private.

## Phone checkout

The Vercel OTP endpoint reserves each attempt before the storefront calls Firebase. A reservation counts even if SMS delivery fails. Each mobile number has a five-minute cooldown and three reservations per rolling 24 hours. Each client IP gets ten per rolling hour. Private counters use keyed identifiers and expire via Firestore TTL on fireguard_otp_limits.expiresAt. Five incorrect codes pause this browser for fifteen minutes.

Firebase verifies reCAPTCHA, limits SMS destinations to India and enforces its own quotas. The store's additional checks apply to the website flow. Direct Firebase Authentication traffic requires provider-level blocking functions for the same custom limits.
