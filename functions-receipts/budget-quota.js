// Operate on Ottoclick's one existing daily SMS override only. Never change billing.
const prefix = 'https://serviceusage.googleapis.com/v1beta1/';
const limit = 'projects/462924536055/services/identitytoolkit.googleapis.com/consumerQuotaMetrics/' +
  'identitytoolkit.googleapis.com%2Fsend_verification_code/limits/%2Fd%2Fproject';

export async function setSmsQuota(value, credential, request = fetch) {
  if (![0, 30].includes(value)) throw Error('Unexpected quota');
  const { access_token } = await credential.getAccessToken();
  async function api(path, body) {
    const response = await request(prefix + path, {
      method: body ? 'PATCH' : 'GET',
      headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error('Quota service returned ' + response.status);
    return response.json();
  }
  const read = () => api(limit + '?view=FULL');
  const q = await read();
  const bucket = q.quotaBuckets?.[0];
  if (q.name !== limit || q.quotaBuckets?.length !== 1 || !bucket.consumerOverride?.name?.startsWith(limit + '/consumerOverrides/')) {
    throw Error('Unexpected OTP quota configuration');
  }
  if (String(bucket.effectiveLimit) === String(value)) return;
  if (![0, 30].includes(Number(bucket.consumerOverride.overrideValue))) throw Error('Manual override detected');
  const checks = value === 0 ? '&forceOnly=LIMIT_DECREASE_PERCENTAGE_TOO_HIGH&forceOnly=LIMIT_DECREASE_BELOW_USAGE' : '';
  let op = await api(bucket.consumerOverride.name + '?updateMask=overrideValue' + checks, { overrideValue: String(value) });
  for (let n = 0; !op.done && n < 8; n++) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    if (!op.name?.startsWith('operations/')) throw Error('Unexpected operation');
    op = await api(op.name);
  }
  if (!op.done || op.error || Number((await read()).quotaBuckets?.[0]?.effectiveLimit) !== value) {
    throw Error('SMS quota change not confirmed');
  }
}
