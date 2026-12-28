import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { FIREGUARD_SLUG, PRODUCTION_PRICE, isProductionProject } from './commerce.js';

const projectId = process.argv[2];
if (!isProductionProject(projectId) || projectId !== process.env.OTTOCLICK_PRODUCTION_PROJECT ||
    process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Specify the same production Firebase project ID in OTTOCLICK_PRODUCTION_PROJECT and the command.');
}
const db = getFirestore(initializeApp({ projectId }));
const ref = db.collection('store_offers').doc(FIREGUARD_SLUG);
try {
  const result = await db.runTransaction(async transaction => {
    const existing = (await transaction.get(ref)).data();
    if (existing) {
      if (existing.active !== false || existing.unit_amount !== PRODUCTION_PRICE) {
        throw new Error('Existing offer differs. Review it manually in Firestore.');
      }
      return 'Verified';
    }
    transaction.create(ref, { active: false, unit_amount: PRODUCTION_PRICE });
    return 'Created';
  });
  console.log(result, projectId, ref.path, '₹699 per unit, inactive');
} finally {
  await db.terminate();
}
