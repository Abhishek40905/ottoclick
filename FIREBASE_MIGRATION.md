# Firebase staging migration

Production runs the verified HTS archive on Vercel. The current deployment is
[Production deployment](https://vercel.com/abhisheks-projects-e114946f/ottoclick/BsrDBz8CoX5ApXdJBwwbrwuEKJaZ),
built from [b01defd](https://github.com/Abhishek40905/ottoclick/commit/b01defdc51b06adfd05cf307daadd3ae56598641).
The original React work is in its existing working folder. This worktree is based on its source commit
61ee2e5 and includes the newer Fireguard, Google sign-in, checkout and Orders UI.

| Component | Staging implementation | How to check |
| --- | --- | --- |
| Frontend | Vercel builds HTML from React and serves the assets and explicit route table. Preview responses carry a noindex header. | View an existing product or blog URL, page-source canonical, /sitemap.xml, /contact redirect, and a missing URL. |
| Accounts | Firebase Auth has separate customer and admin browser sessions. Customers sign in with Google. Admins can use Google or a Firebase password. The admin page and Firestore rules require a verified email and a server-issued admin claim. | Open the staging admin page in a private window, sign in and check that the content manager loads. |
| Site content | Firestore site_content holds products, categories, blogs, FAQs and initialization. The React app reads published records. Admins can edit and upload through /admin/. Fireguard visuals and the initial Fireguard product come from React. | Check Firestore and the catalogue, blog and FAQ pages. |
| Media | Vercel serves release assets at their existing paths. Firebase Storage holds new public site uploads under site-assets. Only verified admins can upload or remove them. | Inspect the Storage bucket and the image URL saved on the relevant content record. |
| Fireguard commerce | Firebase Functions reads the Fireguard offer from Firestore, creates a Razorpay order, confirms captured payments and processes signed webhooks. Order documents keep the original customer UID. | Compare account history and admin Orders against Firestore and Razorpay Test Mode. |
| Enquiries | The Firebase function writes the private enquiry and its email job in the same Firestore transaction. Firebase Trigger Email uses an approved SMTP account and a staging recipient. | Check enquiries and mail in the console, then confirm the staging inbox received the email. |

## Verified on Spark

The Vercel Preview for the Git branch `staging/firebase` uses Firebase project
`ottoclick-staging`. Open the [staging admin page](https://ottoclick-git-staging-firebase-abhisheks-projects-e114946f.vercel.app/admin/).
Vercel may ask for team sign-in before showing the Ottoclick login.

All 219 imported Firestore content documents matched the source field by field.
Both imported admins kept their original UIDs. Google sign-in opened the content
manager for one admin. A fresh email/password sign-in for the other returned the
original UID, a verified email and the admin claim. That session read both site
content and the admin-only enquiries collection. Anonymous access to enquiries
was denied. Customer order history reads Firestore directly on Spark.

The Functions and Storage steps below are pending a billing decision. Existing
site images are served by Vercel. New media uploads, live Razorpay test checkout,
payment webhooks and enquiry notifications still need cloud verification.

## Source and backup

The source has 128 products, 11 categories, 32 blogs, 47 FAQs and one configuration row. It has two
confirmed email admins, zero Google identities, zero pricing rows and zero orders. Its only Storage
bucket, site-assets, has zero objects. The static release and local React assets are the source for
existing media. The live Vercel enquiry proxy posts to the original HTS PHP endpoint. That handler
writes private JSON files under ottoclick-private-inquiries and attempts a support email. The hosting
folder and any older enquiry archives still need an authenticated inventory.

The backup directory is under the local account's LocalAppData, at OttoclickMigration/20261227,
outside this Git repository. It holds the original Supabase CSV, the public content JSON and
the private JSON prepared for a password-reset import. The full CSV SHA-256 is
65A96F6D4F67838A039B154F2EF4B96F9BCF35133811689CF45645A50871B32F.
Run scripts/export-private-source.sql for a fresh, read-only source snapshot. The CSV has one
row with an export_json field. The migration script accepts that field as a standalone JSON file.
Keep credentials, hashes, private JSON/CSV, and HTS enquiry copies outside Git.

Both admins retain their original UID. The import omitted password hashes.
Supabase sessions expire independently, so users sign back in to Firebase. There are currently
no Google identities or existing customer order links to migrate. The importer checks UID/email
collisions and only applies the admin claim to identities marked admin in the source snapshot.

## Staging setup

1. Use a dedicated Firebase project with Blaze billing for deployed Functions and Storage. Create
   Firestore and the Storage bucket, enable Email/Password and Google sign-in, register a web app,
   and authorize the stable Vercel Preview hostname under Authentication settings.
2. Provide the web config from .env.example as Preview-only Vercel variables. Set
   OTTOCLICK_FUNCTIONS_BASE_URL to the staging cloudfunctions.net regional prefix so Vercel
   forwards only the two API paths. Use Application Default Credentials for a staging deployment
   or the authenticated Firebase CLI. Keep server secrets in Secret Manager.
3. Install dependencies using npm ci in this worktree and its functions folder.
   Deploy firestore rules and indexes, storage rules, and the Functions to the explicit staging
   project ID. Set ENQUIRY_RATE_SECRET and staging Razorpay secrets using the Firebase secret
   prompt or Secret Manager. Set ENQUIRY_RECIPIENT to an approved test inbox. Configure a Firestore
   TTL policy on enquiry_limits.expires_at.
4. Deploy the Firebase Trigger Email extension with mail as its document collection. Configure a
   verified sender and staging SMTP credentials. Imported HTS records do not enqueue emails.
5. Run functions/import-data.mjs first without --apply to validate the snapshot. To apply, set
   OTTOCLICK_STAGING_PROJECT to the verified project ID and run
   node functions/import-data.mjs PROJECT PRIVATE_EXPORT_JSON --apply [HTS_EXPORT_JSON].
   The optional HTS JSON is an array of path and record pairs derived from the private backup.
   Each source record uses a stable document ID. An unchanged import can be rerun. The importer
   stops if a destination record has changed. Do comparisons before any staging edits or tests
   create real records. Existing uploaded assets discovered in a newer source inventory require
   a copy and URL mapping before that newer snapshot can be applied.
6. Set an active staging offer at store_offers/ottoclick-fireguard with unit_amount in paise
   after selecting a test price. Register the Razorpay Test Mode webhook at the Firebase commerce
   URL with action=webhook and the order.paid event. Cloud Functions intentionally accept test
   keys only in this staging branch. Publish a fresh Vercel Preview to pick up the web config.
7. Verify both approved admin access and denied cross-account access, then walk through checkout
   with a test customer and confirm history, admin visibility, and a private enquiry and email.
   When the catalogue gains new product or blog slugs, update the render input and rebuild before
   expecting those slugs to appear as indexable HTTP pages. Existing content updates populate after
   the frontend loads Firestore.

## Razorpay Test Mode on Firebase Spark and Vercel

The `staging/firebase` Vercel Preview builds a Node.js function at `/api/commerce`.
It uses the same checkout code as Firebase Functions and writes to the
`ottoclick-staging` Firestore database. It accepts Razorpay Test Mode keys and
refuses to run in a Vercel Production deployment. Keep the existing Vercel
Firebase web configuration. Leave `OTTOCLICK_COMMERCE_FUNCTION_URL` and
`OTTOCLICK_FUNCTIONS_BASE_URL` unset on this branch while testing on Spark.

1. In Google Cloud IAM for `ottoclick-staging`, use a dedicated service account
   with **Cloud Datastore User** and **Firebase Authentication Viewer**. It reads
   the Fireguard offer and verifies the signed-in user, then writes payment
   records. Save its service-account JSON as the value of the server-only
   `OTTOCLICK_FIREBASE_SERVICE_ACCOUNT` variable in Vercel. This credential is
   separate from the Firebase web API key.
2. In the Ottoclick Vercel project's **Environment Variables**, add
   `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`.
   Use the `rzp_test_` key ID and its matching Test Mode secret. Choose a separate
   webhook secret. Scope these three values and the service-account JSON to
   **Preview**, specifically the `staging/firebase` branch, then redeploy Preview.
   The function returns only the public key ID to Checkout.
3. In staging Firestore, create or update `store_offers/ottoclick-fireguard`
   with boolean `active: true` and integer `unit_amount` in paise. A ₹100 test
   price is `10000`.
4. In Razorpay Test Mode, enable automatic capture and subscribe to `order.paid`
   at the preview URL ending in `/api/commerce?action=webhook`. Use the webhook
   secret from step 2. A protected preview requires a Vercel-supported
   [automation access configuration](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)
   for Razorpay's server requests. If using a query parameter, enter it directly
   in Razorpay and keep the URL private. Keep preview protection enabled.
5. Use Razorpay test payment details on the Fireguard preview. Confirm the
   captured payment, Firestore order, customer order history and admin Orders.
   Check the Razorpay webhook delivery status separately.

## Local verification

### Razorpay Test Mode setup

In the Firebase project `ottoclick-staging`, save these values using the interactive Firebase CLI prompts. Run the commands from this worktree after signing in to the Firebase CLI. The Test Key ID starts with `rzp_test_`. The webhook secret is a separate value you choose for the Razorpay webhook. Use the same webhook secret in both dashboards.

```powershell
firebase functions:secrets:set RAZORPAY_KEY_ID --project ottoclick-staging
firebase functions:secrets:set RAZORPAY_KEY_SECRET --project ottoclick-staging
firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET --project ottoclick-staging
```

Keep the checkout Key ID and both secrets in Firebase Secret Manager. The commerce function returns the public Key ID to Checkout when it creates an order. Keep all three values out of Vercel variables, frontend `VITE_` variables, Git and chat.

1. Deploy just the checkout function with `firebase deploy --only functions:commerce --project ottoclick-staging`. A deployed second-generation function requires the Firebase Blaze plan. Redeploy the function after updating any of its secrets.
2. In Razorpay **Test Mode**, set automatic capture and register the URL reported by the Firebase deploy with `?action=webhook` appended. Subscribe to `order.paid`. Enter the same value as `RAZORPAY_WEBHOOK_SECRET`. [Webhook validation](https://razorpay.com/docs/webhooks/validate-test/)
3. In staging Firestore, set `store_offers/ottoclick-fireguard` with `active` as boolean `true` and `unit_amount` as an integer in paise. For example, `10000` is ₹100 for a test.
4. Scope the Vercel variable `OTTOCLICK_COMMERCE_FUNCTION_URL` to the `staging/firebase` preview branch and set it to the deployed commerce URL without a query string. Redeploy the preview so `/api/commerce` reaches that function. This variable allows checkout to be enabled independently of enquiries.
5. On the Vercel preview, buy Fireguard using a test payment method from Razorpay. Verify the captured payment in Razorpay, the paid Firestore order and payment reference, and the entry in both **My account** and **Admin → Orders**. Also verify that a failed payment stays unpaid and that the webhook can confirm payment when the buyer closes the page.

### Emulator and build tests

#### Test Razorpay Checkout locally on Spark

Firebase Spark blocks the cloud Secret Manager commands and deployment of the
checkout function. To use real Razorpay Test Mode credentials locally, create
`functions/.secret.local` in this worktree. It is ignored by Git.

```dotenv
RAZORPAY_KEY_ID=your_rzp_test_key_id
RAZORPAY_KEY_SECRET=your_test_key_secret
RAZORPAY_WEBHOOK_SECRET=your_separate_local_webhook_secret
```

Use the `demo-ottoclick` emulator project so the test stays separate from cloud
data. Start the Functions, Auth, and Firestore emulators with
`firebase emulators:start --config firebase.json --only "functions,auth,firestore" --project demo-ottoclick`.
In the emulator UI at `http://localhost:4000`, create the Fireguard offer described above
in the emulated Firestore. For the Vite process, point `VITE_FIREBASE_FUNCTIONS_URL`
to `http://127.0.0.1:5001/demo-ottoclick/asia-south1` and use
`VITE_FIREBASE_PROJECT_ID=demo-ottoclick`, `VITE_FIREBASE_EMULATORS=true`,
`VITE_FIREBASE_AUTH_DOMAIN=demo-ottoclick.firebaseapp.com`,
`VITE_FIREBASE_API_KEY=demo-key`, and `VITE_FIREBASE_APP_ID=demo-app`.
Run `npm run dev`, open Fireguard, and use the Auth emulator's Google sign-in flow
with a test identity. Complete a Razorpay test payment and verify the browser
callback and the local Firestore order. This setup verifies checkout and payment
confirmation. Razorpay webhook delivery still needs a publicly reachable HTTPS endpoint.

#### Automated checks

Use Node 24 for the Vercel build and a Firebase CLI with support for the configured Node runtime.
Run npm run build:vercel to generate the Vercel Build Output API package from React.

Start the three emulators with
firebase emulators:start --config firebase.json --only "auth,firestore,storage" --project demo-ottoclick.
Then set FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 and FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
in the test shell and run node functions/staging.test.mjs. The test uses a Razorpay fixture and
checks the Firestore mail queue. Live OAuth, gateway delivery and SMTP are cloud staging sign-off items.

## Production cutover and rollback

Request approval only after staging sign-off. Refresh source and HTS exports, check for new records,
compare the final destination, configure the separate production Firebase project and verify its
provider settings, mail delivery and Razorpay live webhook. Prepare a production build with the
production web config and Function URLs with OTTOCLICK_RELEASE=production, then promote only after
approval. Check the home page, contact redirect, sitemap, real 404, a consultation, a Fireguard
payment and its order visibility. DNS remains with the existing Vercel setup.

Roll back through [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback) to deployment
BsrDBz8CoX5ApXdJBwwbrwuEKJaZ. Keep HTS and Supabase available over the rollback window.
Stop creating new Firebase checkout orders during rollback. Keep Firebase and its webhook running
for outstanding checkout confirmations and reconcile Firebase orders, enquiries and payment IDs
created after cutover before any further migration or service retirement. Verify the restored home
page, contact redirect, live sitemap and enquiry proxy.
