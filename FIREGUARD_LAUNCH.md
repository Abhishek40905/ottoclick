# Fireguard launch checklist

## Optional live payment check before Blaze

Use the `preview/fireguard-live` branch on Vercel. The checkout requires a verified Firebase account with the admin claim. A successful payment charges real money. The preview accepts a ₹699 unit price only. Keep the existing `staging/firebase` Test Mode configuration separate.

1. Use the existing ottoclick-staging Firebase project on Spark. Configure Firestore, the repository rules and indexes, Google sign-in, and a verified admin with the server-issued admin claim. Add the preview hostname to Firebase Authentication → Authorized domains. The live offer is already saved in live_store_offers/ottoclick-fireguard at 69900 paise. Set `active` to true when ready to test.
2. In Vercel → Ottoclick → Environment Variables, select **Preview → preview/fireguard-live** for every variable. Set the Firebase web values from `.env.example` for ottoclick-staging and `OTTOCLICK_RELEASE` to `live-check`. Leave both Functions URL overrides and `OTTOCLICK_FUNCTIONS_BASE_URL` unset. Enable Vercel system variables.
3. Add four server-side Secret variables for that same branch. Set `OTTOCLICK_FIREBASE_SERVICE_ACCOUNT` to the JSON for a dedicated account in ottoclick-staging with Cloud Datastore User and Firebase Authentication Viewer. Set `RAZORPAY_KEY_ID` to the live ID, `RAZORPAY_KEY_SECRET` to its matching secret and `RAZORPAY_WEBHOOK_SECRET` to a separate random value. Redeploy the preview after saving.
4. Register the preview's `/api/commerce?action=webhook` endpoint in Razorpay Live Mode for `order.paid` with the matching webhook secret. Use [Vercel automation access](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation) for protected previews. Keep that URL private. Verify the preview hostname is eligible for checkout with Razorpay.
5. Sign in with the approved Google admin account at checkout. Verify the live warning and ₹699 total for one unit. Only proceed with an authorized real payment. Match the capture, webhook, Firestore order and both order views. Disable the offer after the check. Keep the live order records in live_store_orders.

The staging branch uses Firebase Spark and a Vercel payment function that accepts test keys only. The live domain currently serves the HTS release through Vercel. The live preview and production use the same Firebase project with separate live collections.

## 1. Verify staging

Open [Fireguard](https://ottoclick-git-staging-firebase-abhisheks-projects-e114946f.vercel.app/product/ottoclick-fireguard/), click **Buy now** and sign in. Select 1, 2 and 5 units. With the ₹10 test offer, expect ₹10, ₹20 and ₹50. Complete a five-unit payment using Razorpay Test Mode → Netbanking → a bank → Success.

Match the captured payment in Razorpay with the Firestore `store_orders` document. Check `quantity: 5`, `unit_amount: 1000`, `amount: 5000`, `paid_at` and `razorpay_payment_id`. Check My account and Admin → Orders. Confirm an `order.paid` webhook returned 2xx. Repeat with a failed payment and check that it remains unpaid. Verify another customer cannot see the first order.

## 2. Production release on Vercel

Use the existing Firebase project. The public site is authorized for sign-in. The live offer is disabled until launch. Keep the test offer in store_offers separate. All live orders use live_store_orders. Vercel handles checkout, admin image uploads and the enquiry proxy. Keep the HTS enquiry origin active.

1. Disable automatic assignment of production domains before merging. Preserve the current deployment for rollback. Integrate the reviewed React branch into current main.
2. Scope the Firebase web settings, service account JSON, live Razorpay credentials and webhook secret to Production. Set OTTOCLICK_RELEASE=production. Leave the Functions URL overrides unset. Do not expose server credentials in VITE variables.
3. Check the staged deployment for the catalog, account access, admin permissions, server validation, sitemap, redirects and 404 handling. Verify that the checkout endpoint responds with an inactive offer. Verify the test account cannot see any other customer's orders.
4. Promote the validated build, switch the Razorpay Live Mode order.paid webhook to https://ottoclick.in/api/commerce?action=webhook and verify delivery. Activate live_store_offers/ottoclick-fireguard only when ready for real sales. Verify the first authorized payment against Firestore and both order views.
5. If necessary, disable the offer, revert to the previous Vercel deployment and reconcile outstanding payments. Preserve webhook delivery during rollback.
