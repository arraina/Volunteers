import React, { useMemo, useState } from 'react';
import type { FundraisingPledge, FundraisingPledgePayment } from '../helpers/fundraisingCrm';
import { monthDateRange, pledgePaymentsInPeriod } from '../helpers/pledgePaymentPeriod';
import { toEasternDateTimeInput } from '../helpers/taskDateTime';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export default function PledgePaymentPeriod({ pledges, payments, onOpenPledge }: {
  pledges: FundraisingPledge[]; payments: FundraisingPledgePayment[]; onOpenPledge: (pledge: FundraisingPledge) => void;
}) {
  const [month, setMonth] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const active = Boolean(start || end);
  const invalid = active && (!start || !end || start > end);
  const result = useMemo(() => pledgePaymentsInPeriod(payments, new Set(pledges.map(pledge => pledge.id)), start, end), [payments, pledges, start, end]);
  return <section className="pledge-payment-period" aria-label="Pledge payments by received date">
    <h3>Payments received against pledges</h3>
    <div className="pledge-payment-period-controls">
      <label>Month<input type="month" value={month} onChange={event => { const value = event.target.value; setMonth(value); const range = monthDateRange(value); setStart(range.start); setEnd(range.end); }} /></label>
      <label>Received from<input type="date" value={start} max={end || undefined} onChange={event => { setMonth(''); setStart(event.target.value); }} /></label>
      <label>Received through<input type="date" value={end} min={start || undefined} onChange={event => { setMonth(''); setEnd(event.target.value); }} /></label>
      <button type="button" className="secondary-btn" disabled={!active} onClick={() => { setMonth(''); setStart(''); setEnd(''); }}>Clear dates</button>
    </div>
    <p className="muted small">Choose a month or custom date range. Both dates are included, in Eastern Time. Follows the smart pledge search. Voided payments are excluded. Historical paid totals without individual received dates cannot be assigned to a period. Lifetime pledge totals below are unchanged.</p>
    {invalid && <p role="alert">Enter both dates, with the end date on or after the start date.</p>}
    {active && !invalid && <>
      <p role="status"><strong>Received in selected period: {currency.format(result.total)}</strong> · {result.payments.length} payment(s) across {new Set(result.payments.map(payment => payment.pledgeId)).size} pledge(s)</p>
      {result.payments.length ? <div className="pledge-payment-period-table"><table><thead><tr><th>Pledge / donor</th><th>Date received (Eastern)</th><th>Amount received</th><th>Mode / status</th><th>Reference / comments</th></tr></thead><tbody>{result.payments.map(payment => {
        const pledge = pledges.find(item => item.id === payment.pledgeId)!;
        return <tr key={payment.id}><td><button type="button" className="link-btn" onClick={() => onOpenPledge(pledge)}>{pledge.reconciliationCode || 'Open pledge'} · {[pledge.donorFirstName, pledge.donorLastName].filter(Boolean).join(' ') || 'Unknown donor'}</button>{pledge.status === 'cancelled' && <small> (Cancelled pledge; actual receipt retained)</small>}</td><td>{toEasternDateTimeInput(payment.receivedAt).slice(0, 10)}</td><td>{currency.format(payment.amount)}</td><td>{payment.method} · {payment.status}</td><td>{[payment.reference, payment.comments].filter(Boolean).join(' · ') || '—'}</td></tr>;
      })}</tbody></table></div> : <p>No recorded payments received in this date range for the matching pledges.</p>}
    </>}
  </section>;
}
