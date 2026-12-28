# Fireguard launch checklist

## Optional live payment check before Blaze

Use the `preview/fireguard-live` branch on Vercel. The checkout requires a verified Firebase account with the admin claim. A successful payment charges real money. The preview accepts a ₹699 unit price only. Keep the existing `staging/firebase` Test Mode configuration separate.

1. Use the separate production Firebase project on Spark for now. Configure Firestore, the repository rules and indexes, Google sign-in, and a verified admin with the server-issued admin claim. Add the preview hostname to Firebase Authentication → Authorized domains. Create the Fireguard offer as described below. Set `active` to true when ready to test.
2. In Vercel → Ottoclick → Environment Variables, select **Preview → preview/fireguard-live** for every variable. Set the Firebase web values from `.env.example` for the new project, `OTTOCLICK_PRODUCTION_PROJECT` to its project ID and `OTTOCLICK_RELEASE` to `live-check`. Leave both Functions URL overrides and `OTTOCLICK_FUNCTIONS_BASE_URL` unset. Enable Vercel system variables.
3. Add four server-side Secret variables for that same branch. Set `OTTOCLICK_FIREBASE_SERVICE_ACCOUNT` to the JSON for a dedicated account in the new project with Cloud Datastore User and Firebase Authentication Viewer. Set `RAZORPAY_KEY_ID` to the live ID, `RAZORPAY_KEY_SECRET` to its matching secret and `RAZORPAY_WEBHOOK_SECRET` to a separate random value. Redeploy the preview after saving.
4. Register the preview's `/api/commerce?action=webhook` endpoint in Razorpay Live Mode for `order.paid` with the matching webhook secret. Use [Vercel automation access](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation) for protected previews. Keep that URL private. Verify the preview hostname is eligible for checkout with Razorpay.
5. Sign in with the approved Google admin account at checkout. Verify the live warning and ₹699 total for one unit. Only proceed with an authorized real payment. Match the capture, webhook, Firestore order and both order views. Disable the offer after the check. When moving to Blaze, configure the Firebase secrets and switch the webhook to the deployed function before retiring preview credentials.

The staging branch uses Firebase Spark and a Vercel payment function that accepts test keys only. The live domain currently serves the HTS release through Vercel. Use a separate production Firebase project on Blaze for this launch.

## 1. Verify staging

Open [Fireguard](https://ottoclick-git-staging-firebase-abhisheks-projects-e114946f.vercel.app/product/ottoclick-fireguard/), click **Buy now** and sign in. Select 1, 2 and 5 units. With the ₹10 test offer, expect ₹10, ₹20 and ₹50. Complete a five-unit payment using Razorpay Test Mode → Netbanking → a bank → Success.

Match the captured payment in Razorpay with the Firestore `store_orders` document. Check `quantity: 5`, `unit_amount: 1000`, `amount: 5000`, `paid_at` and `razorpay_payment_id`. Check My account and Admin → Orders. Confirm an `order.paid` webhook returned 2xx. Repeat with a failed payment and check that it remains unpaid. Verify another customer cannot see the first order.

## 2. Prepare production Firebase

Create a separate project, enable Blaze, set billing alerts, register a web app and enable Google and email/password sign-in. Add `ottoclick.in` to Authentication → Authorized domains. Create Firestore and Storage. Deploy the repository rules and indexes using the explicit production project ID. Check the production admin identities, verified email and server-issued admin claims. Import current catalog and media from a fresh export, verify counts and check for changes since the staging migration. Keep test orders and test prices in staging.

In production Firestore create `store_offers/ottoclick-fireguard` with boolean `active` set to false and integer `unit_amount` set to 69900. This is ₹699 per unit and ₹3,495 for five. Confirm this is the final price including any applicable delivery and tax. You can also initialize the inactive offer from the repository root with Google Application Default Credentials for the production project. The script refuses to overwrite an existing offer.

```powershell
$env:OTTOCLICK_PRODUCTION_PROJECT = 'PROJECT_ID'
node functions/prepare-fireguard.mjs $env:OTTOCLICK_PRODUCTION_PROJECT
```

## 3. Prepare a production release branch

Start from current remote main and integrate the reviewed React source, retaining the live redirects, sitemap and 404 behavior. Keep the archived deployment available for rollback.

- In `functions/.env.PROJECT_ID` set `OTTOCLICK_PRODUCTION_PROJECT=PROJECT_ID` using the same actual production Firebase project ID in both places. This non-secret setting is read during Firebase deployment. The optional PowerShell variable above applies to the price script only. The function accepts live keys only when its runtime project matches that setting. Staging and emulators accept test keys only.
- Configure the Firebase enquiry function, its rate-limit secret, recipient and email delivery. Verify storage and delivery using an approved test inbox. Keep the current HTS handler available through the rollback period.
- In Razorpay Live Mode, verify activation and the approved domain. Set automatic capture. Store the live Key ID, Key Secret and a separate live webhook secret in production Firebase Secret Manager using interactive prompts. Use the production ID in place of PROJECT_ID.

```powershell
firebase functions:secrets:set RAZORPAY_KEY_ID --project PROJECT_ID
firebase functions:secrets:set RAZORPAY_KEY_SECRET --project PROJECT_ID
firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET --project PROJECT_ID
firebase deploy --only functions:commerce --project PROJECT_ID
```

Register the deployed commerce HTTPS URL with `?action=webhook` in Razorpay Live Mode for `order.paid`. Use the same live webhook secret. Confirm the endpoint accepts signed events and rejects unsigned ones. Deploy the separately configured enquiry function before switching the website.

## 4. Stage and promote

In Vercel → Settings → Environments → Production, disable Auto-assign Custom Production Domains before merging. Set Production variables from the production Firebase web app using `.env.example`, plus `OTTOCLICK_RELEASE=production` and `OTTOCLICK_FUNCTIONS_BASE_URL=https://asia-south1-PROJECT_ID.cloudfunctions.net`. Leave `OTTOCLICK_COMMERCE_FUNCTION_URL` and `VITE_FIREBASE_FUNCTIONS_URL` unset. Keep payment secrets in Firebase. Verify that no stale staging credentials are scoped to Production.

Build from the reviewed release and test the unique staged production URL. Check Google sign-in, admin access, product pages, redirects, canonical links, sitemap, missing-page status and enquiries. Verify both API routes reach production Firebase. After approval, activate the production offer and confirm the displayed price and quantities. Promote the tested deployment in Vercel. The domain already points to Vercel.

Check the first authorized live purchase against Razorpay, Firestore, customer history, admin orders and webhook delivery. If checkout fails, disable the offer and use Vercel Instant Rollback to the previous deployment. Keep the webhook running for outstanding orders and reconcile payments before retrying.
