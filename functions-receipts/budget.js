import { createHash, randomBytes } from 'node:crypto';

const billingDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});
const month = ms => billingDate.format(ms).slice(0, 7);
const step = 100;
const week = 7 * 86400000;
const digest = token => createHash('sha256').update(token).digest('hex');
const gate = db => db.collection('operations').doc('monthlyBudget');
const nextLimit = state => (Math.floor(state.spent / step) + 1) * step;

// Pub/Sub is at-least-once. Ignore stale months, forecasts and reordered spend reductions.
// A new month resets the amount, but never releases an unapproved pause.
export async function processBudget({ db, attributes, report, budgetId, accountId, send, sync, now = Date.now() }) {
  if (!budgetId || !accountId || attributes?.budgetId !== budgetId ||
      attributes.billingAccountId !== accountId || attributes.schemaVersion !== '1.0' ||
      report?.currencyCode !== 'INR' || report.budgetAmount !== step ||
      report.budgetAmountType !== 'SPECIFIED_AMOUNT' || !Number.isFinite(report.costAmount) ||
      !Number.isFinite(Date.parse(report.costIntervalStart)) ||
      month(Date.parse(report.costIntervalStart)) !== month(now)) return 'ignored';

  const ref = gate(db);
  const token = randomBytes(32).toString('base64url');
  const hash = digest(token);
  const state = await db.runTransaction(async tx => {
    const prev = (await tx.get(ref)).data() || {};
    const same = prev.month === month(now);
    const spent = Math.max(same ? prev.spent : 0, report.costAmount);
    const limit = same ? prev.limit : step;
    const paused = Boolean(prev.paused || spent >= limit);
    const issue = paused && (!prev.paused || !same || prev.expires <= now ||
      (!prev.mailed && prev.lease <= now));
    const data = {
      ...prev, month: month(now), spent, limit, paused, checkedAt: now,
      ...(paused && !prev.paused ? { pausedAt: now, quotaPending: true } : {}),
      ...(issue ? { hash, expires: now + week, lease: now + 120000, mailed: false } : {}),
    };
    tx.set(ref, data);
    return data;
  });

  let quotaError = false;
  if (state.quotaPending || state.paused) {
    try { await sync(); } catch { quotaError = true; }
  }
  if (state.paused && state.hash === hash) {
    let delivered = false;
    try {
      await send({
        subject: 'Ottoclick paused new orders, OTPs and enquiries at ₹' + state.limit,
        text: [
          'Google reported ₹' + state.spent.toFixed(2) + ' of Ottoclick usage for ' + state.month + ' after credits.',
          'New orders, website OTP requests and enquiries are paused. Public pages and payment confirmations are still available.',
          quotaError ? 'The Google SMS quota change is pending. Check the Google Cloud quota if unexpected SMS use continues.' : '',
          'Do you want to resume? The next pause this month will be at ₹' + nextLimit(state) + ' of reported spending. Billing reports can arrive late.',
          'Review and approve here (private, single-use, valid for up to 7 days). Do not forward this email.',
          'https://asia-south1-ottoclick-staging.cloudfunctions.net/reviewOttoclickBudget#' + token,
          'Opening this link changes nothing. If you take no action, the pause stays in place. A fresh link will be sent after expiry if still paused.',
        ].filter(Boolean).join('\n\n'),
      });
      delivered = true;
    } finally {
      await db.runTransaction(async tx => {
        const latest = (await tx.get(ref)).data();
        if (latest?.hash === hash) tx.update(ref, { mailed: delivered, lease: 0 });
      });
    }
  } else if (state.paused && !state.mailed) {
    throw Error('A budget notification is still pending');
  }
  if (quotaError) throw Error('Retry SMS quota change');
  return state.paused ? 'paused' : 'active';
}

// A link preview can only load the page. Approval must quote the same limit
// displayed at review. Sign-off expires on a change of period or a new pause.
export async function decision(db, input, now = Date.now()) {
  if (typeof input?.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.token)) return null;
  const ref = gate(db);
  return db.runTransaction(async tx => {
    const state = (await tx.get(ref)).data();
    if (!state?.paused || state.hash !== digest(input.token) || state.expires <= now ||
        state.month !== month(now)) return null;
    const limit = nextLimit(state);
    if (input.action === 'review') return { month: state.month, spent: state.spent, limit };
    if (input.action !== 'resume' || input.limit !== limit) return null;
    tx.update(ref, { limit, paused: false, approvedAt: now, hash: null, expires: 0, quotaPending: true });
    return { approved: true, limit };
  });
}

export async function syncQuota(db, setQuota) {
  const ref = gate(db);
  for (let attempt = 0; attempt < 3; attempt++) {
    const desired = (await ref.get()).data();
    if (!desired) throw Error('Missing budget state');
    await setQuota(desired.paused ? 0 : 30);
    const done = await db.runTransaction(async tx => {
      const latest = (await tx.get(ref)).data();
      if (latest.paused !== desired.paused) return false;
      if (latest.quotaPending) tx.update(ref, { quotaPending: false });
      return true;
    });
    if (done) return;
  }
  throw Error('Budget state changed during quota update');
}
