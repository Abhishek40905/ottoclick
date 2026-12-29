// Used by the checkout form and the server before reserving an SMS attempt.
export function checkoutDetails(input) {
  const source = input?.shipping;
  const shipping = {};
  for (const [field, limit] of Object.entries({ name: 100, phone: 16, address: 240, city: 80, state: 80, pin: 6 })) {
    const value = typeof source?.[field] === 'string' ? source[field].trim() : '';
    if (!value || value.length > limit) return { error: 'Please complete all required delivery fields.' };
    shipping[field] = value;
  }
  if (![shipping.name, shipping.city, shipping.state].every(value => /\p{L}/u.test(value)) ||
      !/[\p{L}\p{N}]/u.test(shipping.address)) {
    return { error: 'Check your name, street address, city and state.' };
  }
  if (!/^(?:\+91)?[6-9]\d{9}$/.test(shipping.phone)) return { error: 'Enter a valid Indian mobile number.' };
  if (!/^[1-9]\d{5}$/.test(shipping.pin)) return { error: 'Enter a valid six-digit PIN code.' };
  shipping.phone = '+91' + shipping.phone.slice(-10);
  const email = typeof input.email === 'string' ? input.email.trim() : '';
  if ((input.email != null && typeof input.email !== 'string') ||
      (email && (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)))) {
    return { error: 'Enter a valid email address or leave it blank.' };
  }
  return { shipping, email: email || undefined };
}
