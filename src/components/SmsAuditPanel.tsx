import React, { useState } from 'react';
import { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { getSmsAuditPage } from '../helpers/smsUsage';
import { VolunteerProfile } from '../helpers/types';

export default function SmsAuditPanel({ volunteers }: { volunteers: VolunteerProfile[] }) {
  const [rows, setRows] = useState<QueryDocumentSnapshot<DocumentData>[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = async (append = false) => {
    setBusy(true); setError('');
    try {
      const page = await getSmsAuditPage(append ? rows[rows.length - 1] : undefined);
      setRows(previous => append ? [...previous, ...page.docs] : page.docs);
      setMore(page.docs.length === 50); setLoaded(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load SMS audit.'); }
    finally { setBusy(false); }
  };
  const digits = (phone: string) => {
    const value = phone.replace(/\D/g, '');
    return value.length === 10 ? `1${value}` : value;
  };
  return <section className="panel">
    <div className="panel-head"><h2>SMS verification audit (Owner only)</h2><button className="secondary-btn" disabled={busy} onClick={() => load()}>{loaded ? 'Refresh SMS audit' : 'Load SMS audit'}</button></div>
    <p className="muted small">Recipient numbers are restricted to Owners. An allowed request is not proof that an SMS arrived or that this person requested it. No verification codes are stored. Tracking begins with this feature; older recipient history is unavailable. Times below are Eastern.</p>
    {error && <div role="alert" className="error-message">{error}</div>}
    {loaded && !rows.length && <p>No SMS attempts recorded yet.</p>}
    {rows.length > 0 && <div className="table-scroll"><table className="report-table"><thead><tr><th>Requested (ET)</th><th>Recipient / matching profile</th><th>Purpose</th><th>Cap decision</th><th>Delivery / verification</th><th>Estimated cost</th></tr></thead><tbody>{rows.map(row => {
      const item = row.data();
      const matches = item.recipient ? volunteers.filter(person => digits(person.phoneNumber || '') === digits(item.recipient)) : [];
      const date = item.occurredAt?.toDate?.();
      return <tr key={row.id}><td>{date ? date.toLocaleString('en-US', { timeZone: 'America/New_York' }) : 'Pending timestamp'}</td><td>{item.recipient || 'Recipient unavailable'}<div className="muted small">{matches.length ? matches.map(person => person.name).join(' / ') : 'No matching volunteer profile'}{matches.length > 1 ? ' (multiple matches)' : ''}</div>{item.authUserId && <div className="muted small">Auth user: {item.authUserId}</div>}</td><td>{item.smsType}</td><td>{item.capDecision}<div className="muted small">{item.reason}</div></td><td>{item.capDecision === 'blocked' ? 'Not sent: blocked by cap' : 'Delivery unknown; verification unknown'}</td><td>{item.estimatedCostUsd == null ? 'Unpriced destination' : `$${Number(item.estimatedCostUsd).toFixed(2)}`}</td></tr>;
    })}</tbody></table></div>}
    {more && <button className="secondary-btn" disabled={busy} onClick={() => load(true)}>Load older SMS attempts</button>}
  </section>;
}
