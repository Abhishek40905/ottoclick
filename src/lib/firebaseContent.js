import {
  collection, doc, getDocs, query, runTransaction, where, writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { adminDb, adminStorage, publicDb } from './firebaseClient.js';

export const contentId = (type, key) => encodeURIComponent(JSON.stringify([type, key]));

export async function readSiteContent({ admin = false } = {}) {
  const db = admin ? adminDb : publicDb;
  if (!db) return [];
  const rows = collection(db, 'site_content');
  const snapshot = await getDocs(admin ? rows : query(rows, where('is_published', '==', true)));
  return snapshot.docs.map(record => ({ ...record.data(), id: record.id }))
    .sort((a, b) => a.content_type.localeCompare(b.content_type)
      || a.sort_order - b.sort_order || a.content_key.localeCompare(b.content_key));
}

function contentRef(type, key) {
  return doc(adminDb, 'site_content', contentId(type, key));
}

export async function seedSiteContent(rows) {
  const batch = writeBatch(adminDb);
  for (const row of rows) batch.set(contentRef(row.content_type, row.content_key), row);
  await batch.commit();
}

export async function saveSiteContent(row, originalKey) {
  const target = contentRef(row.content_type, row.content_key);
  const source = originalKey && contentRef(row.content_type, originalKey);
  await runTransaction(adminDb, async transaction => {
    if ((!source || source.id !== target.id) && (await transaction.get(target)).exists()) {
      throw new Error('A record already uses this URL key.');
    }
    if (source && !(await transaction.get(source)).exists()) throw new Error('This record no longer exists.');
    transaction.set(target, row);
    if (source && source.id !== target.id) transaction.delete(source);
  });
}

export async function deleteSiteContent(row) {
  const batch = writeBatch(adminDb);
  batch.delete(contentRef(row.content_type, row.content_key));
  await batch.commit();
}

export async function uploadSiteImage(type, file) {
  const name = file.name.toLowerCase().replace(/[^a-z0-9.-]+/g, '-');
  const target = ref(adminStorage, `site-assets/${type}/${crypto.randomUUID()}-${name}`);
  await uploadBytes(target, file, { contentType: file.type, cacheControl: 'public,max-age=3600' });
  return getDownloadURL(target);
}
