import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmationResult, onAuthStateChanged, RecaptchaVerifier, signInWithPhoneNumber, signOut, User } from 'firebase/auth';
import { useSearchParams } from 'react-router-dom';
import { loadWeeklyService, upcomingSunday, updateWeeklySignup, WeeklyService, weeklyServiceSession } from '../helpers/weeklyServiceAuth';
import { normalizePhoneNumber } from '../helpers/phone';
import './WeeklyServiceSignup.css';

const WeeklyServiceSignup: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const [date, setDate] = useState(params.get('date') || upcomingSunday());
  const [service, setService] = useState<WeeklyService | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [phone, setPhone] = useState(''); const [code, setCode] = useState(''); const [name, setName] = useState('');
  const [smsConsent, setSmsConsent] = useState(false); const [whatsappConsent, setWhatsappConsent] = useState(false);
  const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [codeSent, setCodeSent] = useState(false); const [resendAt, setResendAt] = useState(0); const [now, setNow] = useState(Date.now());
  const captchaNode = useRef<HTMLDivElement>(null); const verifier = useRef<RecaptchaVerifier | null>(null); const confirmation = useRef<ConfirmationResult | null>(null);
  useEffect(() => {
    const session = weeklyServiceSession();
    const unsubscribe = onAuthStateChanged(session.auth, setUser);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { unsubscribe(); window.clearInterval(timer); verifier.current?.clear(); verifier.current = null; };
  }, []);
  const refresh = useCallback(async () => { const next = await loadWeeklyService(date); setService(next); if (next.ownName) setName(next.ownName); }, [date]);
  useEffect(() => {
    let active = true; setService(null); setError('');
    const load = () => loadWeeklyService(date).then(next => { if (active) { setService(next); if (next.ownName) setName(next.ownName); } }).catch(cause => { if (active) setError(cause.message || 'Could not load the signup.'); });
    load(); const timer = window.setInterval(load, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [date, user]);
  const sendCode = async () => {
    if (!smsConsent || Date.now() < resendAt) return;
    setBusy(true); setError('');
    try {
      const number = normalizePhoneNumber(phone, true);
      verifier.current?.clear(); verifier.current = null;
      if (!captchaNode.current) throw new Error('Verification could not start. Refresh this page.');
      verifier.current = new RecaptchaVerifier(weeklyServiceSession().auth, captchaNode.current, { size: 'normal' });
      confirmation.current = await signInWithPhoneNumber(weeklyServiceSession().auth, number, verifier.current);
      setCodeSent(true); setResendAt(Date.now() + 60000); setMessage('Enter the verification code sent by SMS.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not send the SMS code.'); }
    finally { setBusy(false); }
  };
  const verifyCode = async () => {
    setBusy(true); setError('');
    try { if (!confirmation.current) throw new Error('Request a verification code first.'); const result = await confirmation.current.confirm(code); await result.user.getIdToken(); setUser(result.user); setMessage('Phone verified. Choose a service slot below.'); verifier.current?.clear(); verifier.current = null; }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Verification failed.'); }
    finally { setBusy(false); }
  };
  const signup = async (subtask: string, slot: number, action: 'join' | 'remove') => {
    setBusy(true); setError(''); setMessage('');
    try { await updateWeeklySignup({ date, subtask, slot, action, name, whatsappConsent }); await refresh(); setMessage(action === 'join' ? 'Your signup is saved.' : 'Your signup has been removed.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update your signup.'); await refresh().catch(() => undefined); }
    finally { setBusy(false); }
  };
  const moveWeek = (direction: number) => { const next = new Date(`${date}T12:00:00Z`); if (Number.isNaN(next.getTime())) return; next.setUTCDate(next.getUTCDate() + direction * 7); const key = next.toISOString().slice(0, 10); setDate(key); setParams({ date: key }); };
  return <main className="weekly-service-page"><header><p className="weekly-service-eyebrow">ISKCON Of Parsippany · Weekly volunteer signup</p><h1>{service?.title || 'Sunday Deity Services'}</h1><p>One Sunday, five services. See the roster and choose your own slot. No email needed.</p><button type="button" className="weekly-service-secondary" onClick={async () => { try { const url = new URL(window.location.href); url.search = ''; await navigator.clipboard.writeText(url.toString()); setMessage('Weekly signup link copied. You can paste it into WhatsApp.'); } catch { setError('Copy the link from your browser address bar.'); } }}>Copy weekly signup link</button></header>
    <section className="weekly-service-week" aria-label="Choose Sunday"><button onClick={() => moveWeek(-1)} disabled={busy || Boolean(service && date <= service.firstDate)}>Previous Sunday</button><label>Sunday date<input type="date" value={date} onChange={event => { setDate(event.target.value); setParams({ date: event.target.value }); }} /></label><button onClick={() => moveWeek(1)} disabled={busy}>Next Sunday</button></section>
    <p>All times are Eastern. Default reminders are 24 hours before each subtask and follow the Hub’s WhatsApp quiet-hours policy. Each Sunday has a separate roster.</p>
    <p>Signup names are visible to anyone with this link. Phone numbers and email addresses are not shown on the roster.</p>
    {error && <p role="alert" className="weekly-service-error">{error}</p>}{message && <p role="status" className="weekly-service-success">{message}</p>}
    <section className="weekly-service-identity" aria-label="Verify phone to sign up">{user?.phoneNumber ? <><h2>Phone verified</h2><p>Signed in as {user.phoneNumber}. You can add or remove only your own signup.</p><label>Your name<input value={name} readOnly={Boolean(service?.ownName)} maxLength={100} onChange={event => setName(event.target.value)} placeholder="Enter your name for the roster" /></label><label className="weekly-service-check"><input type="checkbox" checked={whatsappConsent} onChange={event => setWhatsappConsent(event.target.checked)} />Enable WhatsApp reminders for this phone. Existing reminder preferences remain unchanged unless you opt in here.</label><button className="weekly-service-secondary" disabled={busy} onClick={async () => { await signOut(weeklyServiceSession().auth); setName(''); setCode(''); setCodeSent(false); setWhatsappConsent(false); setMessage('Signed out of phone signup.'); }}>Use another phone / sign out</button></> : <><h2>Sign up using your phone</h2><p>You can browse without signing in. Verify the phone you use for WhatsApp to change your signup.</p><label>WhatsApp phone number<input type="tel" autoComplete="tel" value={phone} disabled={busy} onChange={event => { setPhone(event.target.value); confirmation.current = null; setCodeSent(false); setCode(''); }} placeholder="+1 201 555 0123" /></label><label className="weekly-service-check"><input type="checkbox" checked={smsConsent} onChange={event => setSmsConsent(event.target.checked)} />I agree to receive an SMS verification code. Google processes the phone number for authentication and abuse prevention. Carrier charges may apply.</label><div ref={captchaNode} /><button disabled={busy || !smsConsent || now < resendAt} onClick={sendCode}>{busy ? 'Please wait…' : now < resendAt ? `Resend in ${Math.ceil((resendAt - now) / 1000)}s` : codeSent ? 'Resend SMS code' : 'Send SMS code'}</button>{codeSent && <><label>SMS verification code<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} /></label><button disabled={busy || code.length !== 6} onClick={verifyCode}>Verify phone</button></>}</>}</section>
    {!service && !error && <p role="status">Loading this Sunday’s services…</p>}
    <div className="weekly-service-grid">{service?.subtasks.map(task => <section className="weekly-service-card" key={task.key}><div className="weekly-service-card-heading"><div><h2>{task.title}</h2><p>{new Date(task.startsAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })} Eastern</p></div><strong>{task.filled}/{task.capacity} filled</strong></div>{!task.available && <p className="weekly-service-note">Signup is closed or this occurrence is unavailable.</p>}<ul>{task.slots.map((slot, index) => <li key={slot.label}><div><strong>{slot.label}</strong><span>{slot.name || 'Available'}{slot.mine ? ' · You' : ''}</span></div>{slot.mine ? <button disabled={busy || !task.available || !user?.phoneNumber} className="weekly-service-secondary" onClick={() => signup(task.key, index, 'remove')}>Remove my signup</button> : !slot.name && <button disabled={busy || !task.available || !user?.phoneNumber || !name.trim() || task.filled >= task.capacity} onClick={() => signup(task.key, index, 'join')}>Sign me up</button>}</li>)}</ul>{task.additionalNames.length > 0 && <p>Also assigned: {task.additionalNames.join(', ')}</p>}{task.additionalMine && <button disabled={busy || !task.available || !user?.phoneNumber} className="weekly-service-secondary" onClick={() => signup(task.key, -1, 'remove')}>Remove my signup</button>}</section>)}</div>
  </main>;
};
export default WeeklyServiceSignup;
