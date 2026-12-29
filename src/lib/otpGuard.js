const prefix = 'fireguard.sms.v1.';
const memory = new Map();
function read(key) {
  try { return Number(localStorage.getItem(prefix + key)) || memory.get(key) || 0; }
  catch { return memory.get(key) || 0; }
}
function save(key, value) {
  memory.set(key, value);
  try { localStorage.setItem(prefix + key, String(value)); } catch { /* Private browsing */ }
}

// No phone numbers, codes, confirmation handles or customer details in storage.
export function remaining(key, now = Date.now()) {
  return Math.max(0, Math.ceil((read(key) - now) / 1000));
}
export function pauseSending(seconds = 300) {
  save('send', Date.now() + seconds * 1000);
}
export function wrongCode() {
  const count = remaining('window') ? read('errors') + 1 : 1;
  save('window', Date.now() + 900000);
  save('errors', count);
  if (count >= 5) save('locked', Date.now() + 900000);
  return count >= 5;
}
export function resetErrors() {
  for (const key of ['errors', 'locked', 'window']) save(key, 0);
}
export function duration(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
