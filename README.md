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
node --test functions-receipts/index.test.js functions-receipts/inquiries.test.js
npm run build:vercel
~~~

## Deployment

Pushing to main deploys the site on Vercel. Only production builds with `OTTOCLICK_RELEASE=production` enable the live routes. Vercel uses the four public Firebase web settings and a server-only `OTTOCLICK_FIREBASE_SERVICE_ACCOUNT` for admin images. Preserve the legacy URL redirects for search and bookmarks.

Firebase Functions deploy separately in asia-south1. The commerce endpoint forwards payments to `fireguardPayments`. The `deliverFireguardReceipt` function handles confirmation emails. The contact endpoint sends new submissions to `inquiries`, which stores them in Firestore and notifies support@ottoclick.in.

Keep Razorpay credentials, the mail password and the enquiry rate secret in Firebase Secret Manager. Keep mail configuration in the ignored `functions-receipts/.env.ottoclick-staging` file. Never put secrets in client settings or commit local credentials.
