import { useEffect, useRef, useState } from 'react';
import { RecaptchaVerifier, signInWithPhoneNumber } from 'firebase/auth';
import { customerAuth } from '../lib/firebaseClient.js';
import { duration, pauseSending, remaining, resetErrors, wrongCode } from '../lib/otpGuard.js';

export default function PhoneSignIn({ details, onEdit }) {
  const { phone } = details.shipping;
  const [code, setCode] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [clock, setClock] = useState(Date.now);
  const captcha = useRef(null);
  const verifier = useRef(null);
  const pending = useRef(false);
  const locked = remaining('locked', clock);
  const cooldown = remaining('send', clock);
  const blocked = locked || (!confirmation && cooldown);

  useEffect(() => {
    const tick = () => setClock(Date.now());
    const timer = setInterval(tick, 1000);
    window.addEventListener('storage', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', tick);
      verifier.current?.clear();
    };
  }, []);

  function startOver() {
    setConfirmation(null);
    setCode('');
    setMessage('');
    verifier.current?.clear();
    verifier.current = null;
  }

  async function submit(event) {
    event.preventDefault();
    if (pending.current || remaining('locked') || (!confirmation && remaining('send'))) return;
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      if (confirmation) {
        await confirmation.confirm(code);
        resetErrors();
      } else {
        verifier.current ??= new RecaptchaVerifier(customerAuth, captcha.current, { size: 'invisible' });
        await verifier.current.verify();
        if (remaining('send') || remaining('locked')) return;
        const response = await fetch('/api/otp-check', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(details), cache: 'no-store',
        });
        if (response.status === 429) {
          pauseSending(Math.min(300, Number(response.headers.get('Retry-After')) || 300));
          throw new Error('limited');
        }
        if (response.status === 503 && response.headers.get('X-Checkout-Paused') === '1') {
          startOver();
          setMessage('New orders are temporarily paused. Please try again later.');
          return;
        }
        if (response.status !== 204) throw new Error('unavailable');
        const result = await signInWithPhoneNumber(customerAuth, phone, verifier.current);
        pauseSending();
        setConfirmation(result);
      }
    } catch (error) {
      if (!confirmation) startOver();
      if (error.code === 'auth/invalid-verification-code') {
        if (wrongCode()) startOver();
        else setMessage('That code is incorrect. Check the SMS and try again.');
      } else if (['auth/code-expired', 'auth/session-expired'].includes(error.code)) {
        startOver();
        setMessage('This code has expired. Request a new code when the timer ends.');
      } else if (error.message === 'limited' || ['auth/too-many-requests', 'auth/quota-exceeded'].includes(error.code)) {
        setMessage('SMS limit reached. Please try again later or contact support.');
      } else {
        setMessage(confirmation ? 'Could not verify the code. Try again.' : 'Could not send an SMS. Please try again later.');
      }
    } finally {
      pending.current = false;
      setClock(Date.now());
      setBusy(false);
    }
  }

  if (!customerAuth) return <p>Customer sign-in is currently unavailable.</p>;
  return <form className="commerce-stack" onSubmit={submit}>
    {confirmation
      ? <p>Enter the six-digit code sent to <strong>{phone}</strong>.</p>
      : <p>Verify your delivery mobile number <strong>{phone}</strong> by SMS.</p>}
    {confirmation && <fieldset className="commerce-fields" disabled={busy || Boolean(locked)}>
      <label>One-time code<input name="code" value={code} onChange={event => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
    </fieldset>}
    {!confirmation && <p>Google processes your phone number for SMS verification and abuse prevention.</p>}
    <div ref={captcha} />
    {message && <p role="alert" className="commerce-error">{message}</p>}
    {locked > 0 ? <p>Too many incorrect codes. Try again in {duration(locked)}.</p>
      : cooldown > 0 && <p>You can request another code in {duration(cooldown)}.</p>}
    <div className="commerce-row">
      <button type="submit" className="button" disabled={busy || Boolean(blocked)}>
        {confirmation ? (busy ? 'Verifying…' : 'Verify code') : (busy ? 'Sending…' : 'Send code')}
      </button>
      {confirmation && <button type="button" className="commerce-text-button" disabled={busy || Boolean(cooldown)} onClick={startOver}>Request a new code</button>}
      {onEdit && (!confirmation || !cooldown) && <button type="button" className="commerce-text-button" disabled={busy} onClick={onEdit}>Edit delivery details</button>}
    </div>
  </form>;
}
