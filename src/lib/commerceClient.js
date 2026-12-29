import { useEffect, useState } from 'react';
import { GoogleAuthProvider, onIdTokenChanged, signInWithPopup } from 'firebase/auth';
import { customerAuth, firebaseConfigured } from './firebaseClient.js';

let checkoutScript;

export function startGoogleSignIn() {
  return signInWithPopup(customerAuth, new GoogleAuthProvider());
}

export function useCustomerSession() {
  const [state, setState] = useState({ session: null, loading: firebaseConfigured, phoneSignedIn: false });
  useEffect(() => {
    if (!customerAuth) return undefined;
    let revision = 0;
    const unsubscribe = onIdTokenChanged(customerAuth, async session => {
      const current = ++revision;
      const token = session?.phoneNumber ? await session.getIdTokenResult().catch(() => null) : null;
      if (current === revision) setState({ session, loading: false, phoneSignedIn: token?.signInProvider === 'phone' });
    });
    return () => {
      revision++;
      unsubscribe();
    };
  }, []);
  return state;
}

export function functionsEndpoint(name) {
  const base = import.meta.env.VITE_FIREBASE_FUNCTIONS_URL?.replace(/\/$/, '');
  return base ? base + '/' + name : '/api/' + name;
}

export async function commerceRequest(action, { product, body, session, signal, page } = {}) {
  const query = new URLSearchParams({ action });
  if (product) query.set('product', product);
  if (page !== undefined) query.set('page', page);
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${await session.getIdToken()}`;
  const response = await fetch(functionsEndpoint('commerce') + '?' + query, {
    method: body ? 'POST' : 'GET',
    headers, body: body && JSON.stringify(body), signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Online checkout is temporarily unavailable.');
  return data;
}

export function useOffer(slug) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    commerceRequest('offer', { product: slug, signal: controller.signal })
      .then(({ offer }) => setResult({ slug, offer }))
      .catch(error => {
        if (!controller.signal.aborted) setResult({ slug, error: error.message });
      });
    return () => controller.abort();
  }, [slug]);
  return result?.slug === slug ? result : null;
}

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const formatPrice = amount => money.format(amount / 100);

export function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  checkoutScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => {
      if (window.Razorpay) resolve(window.Razorpay);
      else reject(new Error('Razorpay checkout could not load. Try again.'));
    };
    script.onerror = () => reject(new Error('Razorpay checkout could not load. Try again.'));
    document.head.append(script);
  }).catch(error => {
    checkoutScript = null;
    throw error;
  });
  return checkoutScript;
}
