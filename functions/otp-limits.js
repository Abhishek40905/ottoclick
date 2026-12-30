import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

const minute = 60000;
const hour = 60 * minute;
const day = 24 * hour;

// Store only keyed identifiers and short-lived timestamps. The provider supplies
// the address. Never use a client-provided IP from the request body.
export async function reserveSms(db, secret, phone, address, now = Date.now()) {
  if (!secret || !/^\+91[6-9]\d{9}$/.test(phone) || !isIP(address)) throw Error('Invalid SMS context');
  const key = value => createHmac('sha256', secret).update('ottoclick-sms-v1:' + value).digest('hex');
  const ref = value => db.collection('fireguard_otp_limits').doc(key(value));
  const number = ref('number:' + phone);
  const ip = ref('ip:' + address);
  return db.runTransaction(async tx => {
    const [gate, mobile, network] = await tx.getAll(db.collection('operations').doc('monthlyBudget'), number, ip);
    if (gate.data()?.paused) return 'paused';
    const recent = (snap, period) => (snap.data()?.attempts || []).filter(t => t > now - period);
    const sends = recent(mobile, day);
    const requests = recent(network, hour);
    const retryAt = Math.max(
      (sends.at(-1) ?? -Infinity) + 5 * minute,
      sends.length >= 3 ? sends[0] + day : 0,
      requests.length >= 10 ? requests[0] + hour : 0,
    );
    if (retryAt > now) return Math.ceil((retryAt - now) / 1000);
    tx.set(number, { attempts: [...sends, now], expiresAt: new Date(now + day) });
    tx.set(ip, { attempts: [...requests, now], expiresAt: new Date(now + hour) });
    return 0;
  });
}
