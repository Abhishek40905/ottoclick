import { useEffect, useRef, useState } from 'react';
import { RecaptchaVerifier, linkWithPhoneNumber, signInWithPhoneNumber } from 'firebase/auth';
import { customerAuth } from '../lib/firebaseClient.js';

const messages = {
  'auth/invalid-verification-code': 'That code is incorrect. Check the SMS and try again.',
  'auth/code-expired': 'This code has expired. Request a new one.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes before trying again.',
  'auth/credential-already-in-use': 'This number belongs to another account. Your existing orders are still available here.',
  'auth/provider-already-linked': 'A phone number is already linked to this account.',
  'auth/requires-recent-login': 'Sign out and sign in again before linking your number.',
  'auth/quota-exceeded': 'The SMS limit has been reached. Please try again later.',
};

export default function PhoneSignIn({ linkUser, onLinked, children }) {
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const captcha = useRef(null);
  const verifier = useRef(null);

  useEffect(() => () => verifier.current?.clear(), []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (confirmation) {
        await confirmation.confirm(code);
        if (linkUser) onLinked();
      } else {
        verifier.current ??= new RecaptchaVerifier(customerAuth, captcha.current, { size: 'invisible' });
        const phone = '+91' + number;
        setConfirmation(linkUser
          ? await linkWithPhoneNumber(linkUser, phone, verifier.current)
          : await signInWithPhoneNumber(customerAuth, phone, verifier.current));
      }
    } catch (error) {
      setMessage(messages[error.code] || (confirmation ? 'Could not verify the code. Try again.' : 'Could not send an SMS. Try again.'));
      if (!confirmation) {
        verifier.current?.clear();
        verifier.current = null;
      }
    } finally {
      setBusy(false);
    }
  }

  function requestNewCode() {
    setConfirmation(null);
    setCode('');
    setMessage('');
    verifier.current?.clear();
    verifier.current = null;
  }

  if (!customerAuth) return <p>Customer sign-in is currently unavailable.</p>;
  return <form className="commerce-stack" onSubmit={submit}>
    {confirmation
      ? <p>Enter the six-digit code sent to <strong>+91 {number}</strong>.</p>
      : <p>{linkUser ? 'Verify a mobile number to keep your existing orders when you switch to SMS sign-in.' : 'Enter your Indian mobile number to receive a sign-in code by SMS.'}</p>}
    <fieldset className="commerce-fields" disabled={busy}>
      {confirmation
        ? <label>One-time code<input key="code" name="code" value={code} onChange={event => setCode(event.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
        : <label>Mobile number (+91)<input key="number" name="mobile" value={number} onChange={event => setNumber(event.target.value)} type="tel" inputMode="numeric" autoComplete="tel-national" pattern="[6-9][0-9]{9}" maxLength={10} required /></label>}
    </fieldset>
    {!confirmation && <p>Google processes your phone number for SMS verification and abuse prevention.</p>}
    <div ref={captcha} />
    {message && <p role="alert" className="commerce-error">{message}</p>}
    <div className="commerce-row">
      <button type="submit" className="button" disabled={busy}>
        {confirmation ? (busy ? 'Verifying…' : 'Verify code') : (busy ? 'Sending…' : 'Send code')}
      </button>
      {confirmation && <button type="button" className="commerce-text-button" disabled={busy} onClick={requestNewCode}>Change number or resend</button>}
    </div>
    {children}
  </form>;
}
