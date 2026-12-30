import React from 'react';
import { pledgeBalance } from '../helpers/pledgeBalance';

const PledgeBalanceFields: React.FC<{ pledge: { pledgedAmount: number; paidAmount: number; openBalanceKnown: boolean } }> = ({ pledge }) => {
  const balance = pledgeBalance(pledge);
  return <>
    <label><span>Amount paid</span><div className="money-input"><span>$</span><input aria-label="Amount paid" readOnly value={balance.paid} /></div><small className="muted">Read-only: updated from payment history. Edit or record received payments below.</small></label>
    <label><span>Remaining balance</span><div className="money-input"><span>$</span><input aria-label="Remaining balance" readOnly value={balance.remaining} /></div><small className="muted">Calculated automatically from pledged and recorded paid amounts.</small></label>
    {balance.sourceNote && <p className="full muted small" role="note">{balance.sourceNote}</p>}
  </>;
};
export default PledgeBalanceFields;
