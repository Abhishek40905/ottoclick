import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const [projectId, sourceFile, apply, htsFile] = process.argv.slice(2);
if (!projectId || !sourceFile || (apply && apply !== '--apply')) {
  throw new Error('Usage: node functions/import-data.mjs <project-id> <private-export.json> [--apply [hts-export.json]]');
}
const source = JSON.parse((await readFile(sourceFile, 'utf8')).replace(/^\uFEFF/, ''));
for (const key of ['users', 'content', 'offers', 'orders', 'buckets', 'media']) {
  if (!Array.isArray(source[key])) throw new Error('Source export missing array ' + key);
}
if (source.media.length) throw new Error('Copy and verify media before importing source URLs. This export was expected to have an empty bucket.');
const enquiries = htsFile ? JSON.parse(await readFile(htsFile, 'utf8')) : [];
if (!Array.isArray(enquiries)) throw new Error('HTS export must contain an array of path/record entries.');

const owners = new Set(source.users.map(user => user.uid));
const emails = new Set(source.users.map(user => user.email?.toLowerCase()));
if (owners.size !== source.users.length || emails.size !== source.users.length) throw new Error('Duplicate source identities.');
for (const user of source.users) {
  if (!user.uid || !user.email || !Array.isArray(user.providers)
      || user.providers.some(provider => provider.providerId !== 'google.com' || !provider.uid)
      || (user.admin && !user.emailVerified)) throw new Error('Source identity requires manual review.');
  if (user.passwordHash && !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(user.passwordHash)) {
    throw new Error('Source password requires explicit reset policy.');
  }
}
for (const order of source.orders) {
  if (order.user_id && !owners.has(order.user_id)) throw new Error('Source order owner is missing from Auth export.');
}
for (const enquiry of enquiries) {
  if (!enquiry.path || typeof enquiry.record !== 'object' || !enquiry.record) throw new Error('Invalid HTS archive entry.');
}
console.log(JSON.stringify({
  projectId, action: apply ? 'import' : 'validate',
  users: source.users.length,
  admins: source.users.filter(user => user.admin).length,
  content: source.content.length, offers: source.offers.length, orders: source.orders.length,
  media: source.media.length, enquiries: enquiries.length,
}));
if (!apply) process.exit(0);
if (!projectId.startsWith('demo-') && process.env.OTTOCLICK_STAGING_PROJECT !== projectId) {
  throw new Error('Set OTTOCLICK_STAGING_PROJECT to the verified staging project ID before import.');
}

initializeApp({ projectId });
const auth = getAuth();
const db = getFirestore();
async function optional(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error.code !== 'auth/user-not-found') throw error;
    return null;
  }
}

const pending = [];
for (const user of source.users) {
  const existing = await optional(() => auth.getUser(user.uid));
  const byEmail = await optional(() => auth.getUserByEmail(user.email));
  if (byEmail && byEmail.uid !== user.uid) throw new Error('Destination Auth email collision.');
  if (existing) {
    if (existing.email?.toLowerCase() !== user.email.toLowerCase()
        || Boolean(existing.customClaims?.admin) !== user.admin
        || existing.emailVerified !== user.emailVerified
        || existing.disabled !== Boolean(user.disabled)
        || !user.providers.every(provider => existing.providerData.some(
          record => record.uid === provider.uid && record.providerId === provider.providerId,
        ))) throw new Error('Destination Auth identity differs; inspect before retrying.');
    continue;
  }
  pending.push({
    uid: user.uid, email: user.email, emailVerified: user.emailVerified, disabled: Boolean(user.disabled),
    customClaims: user.admin ? { admin: true } : {},
    providerData: user.providers,
    ...(user.passwordHash && { passwordHash: Buffer.from(user.passwordHash.replace(/^\$2y\$/, '$2b$')) }),
  });
}
for (let index = 0; index < pending.length; index += 1000) {
  const result = await auth.importUsers(pending.slice(index, index + 1000), { hash: { algorithm: 'BCRYPT' } });
  if (result.failureCount) throw new Error('Firebase rejected ' + result.failureCount + ' identities. Inspect Auth before retrying.');
}

const contentId = row => encodeURIComponent(JSON.stringify([row.content_type, row.content_key]));
const writes = [
  ...source.content.map(row => ['site_content', contentId(row), row]),
  ...source.offers.map(row => ['store_offers', row.product_slug, row]),
  ...source.orders.map(row => ['store_orders', row.id, {
    ...row, created_at: new Date(row.created_at).toISOString(), paid_at: row.paid_at ? new Date(row.paid_at).toISOString() : null,
  }]),
  ...enquiries.map(({ path, record }) => ['enquiries',
    'hts-' + createHash('sha256').update(path).digest('hex'), { ...record, source: 'hts' }]),
];
for (const [collection, id, record] of writes) {
  const ref = db.collection(collection).doc(id);
  await db.runTransaction(async transaction => {
    const existing = await transaction.get(ref);
    if (!existing.exists) transaction.create(ref, record);
    else if (!isDeepStrictEqual(existing.data(), record)) {
      throw new Error('Destination already contains a changed ' + collection + ' record.');
    }
  });
}
console.log('Verified ' + writes.length + ' Firestore records against the export.');
