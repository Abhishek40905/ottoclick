import { createHmac } from 'node:crypto';

const fields = {
  name: [120, true], email: [150, true], phone: [30, true],
  company: [150, false], city: [100, false], project_type: [120, false],
  solution_required: [120, false], budget: [100, false], message: [3000, false],
};
const minuteMs = 60_000;

export async function saveInquiry(req, db, { rateSecret, notify }) {
  if (req.method !== 'POST') return { status: 405, message: 'Submit enquiries using the contact form.' };
  if (!req.is('application/json')) return { status: 415, message: 'The enquiry must be sent as JSON.' };
  if (req.rawBody?.length > 16_384) return { status: 413, message: 'The enquiry is too large.' };
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return { status: 400, message: 'The enquiry must be a JSON object.' };
  }

  if (Object.keys(req.body).some(key => !Object.hasOwn(fields, key))) {
    return { status: 422, message: 'The enquiry contains an unexpected field.' };
  }
  const record = {};
  for (const [key, [max, required]] of Object.entries(fields)) {
    const input = req.body[key];
    const value = typeof input === 'string' ? input.trim() : '';
    if ((input != null && typeof input !== 'string') || value.length > max || (required && !value)) {
      return { status: 422, message: 'Check the enquiry fields and try again.' };
    }
    record[key] = value;
  }
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(record.email) ||
      !/^\+?[0-9 ().-]+$/.test(record.phone) || !/^\d{7,15}$/.test(record.phone.replace(/\D/g, ''))) {
    return { status: 422, message: 'Enter a valid email address and phone number.' };
  }
  if (!rateSecret) return { status: 503, message: 'The enquiry service is temporarily unavailable.' };

  const now = Date.now();
  const rateKey = createHmac('sha256', rateSecret).update(req.ip || 'unknown').digest('hex');
  const rate = db.collection('enquiry_limits').doc(rateKey);
  const entry = db.collection('enquiries').doc();
  try {
    const saved = await db.runTransaction(async transaction => {
      const gate = await transaction.get(db.collection('operations').doc('monthlyBudget'));
      if (gate.data()?.paused) return 'paused';
      const current = (await transaction.get(rate)).data();
      const recent = current?.window === Math.floor(now / minuteMs) ? current.count : 0;
      if (recent >= 5) return false;
      transaction.set(rate, {
        window: Math.floor(now / minuteMs), count: recent + 1, expires_at: new Date(now + minuteMs),
      });
      transaction.create(entry, { ...record, created_at: new Date(now).toISOString(), source: 'website' });
      return true;
    });
    if (saved === 'paused') return { status: 503, message: 'Online enquiries are temporarily paused. Please contact us by phone.' };
    if (!saved) return { status: 429, message: 'Please wait before submitting another enquiry.' };
  } catch (error) {
    console.error('Enquiry write failed', error.code || 'unknown');
    return { status: 503, message: 'The enquiry could not be saved. Please try again or contact us by phone.' };
  }
  // A notification failure must not cause a duplicate form submission.
  try {
    await notify({
      to: 'support@ottoclick.in',
      replyTo: { address: record.email, name: '' },
      subject: 'New Ottoclick website enquiry',
      text: Object.entries(record).map(([field, value]) => `${field}: ${value}`).join('\n'),
    });
  } catch {
    console.error('Enquiry saved but notification failed', entry.id);
  }
  return { status: 201, message: 'Your enquiry has been received.' };
}
