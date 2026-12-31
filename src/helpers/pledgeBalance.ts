// Source completeness is provenance, not permission to hide recorded receipts.
export function pledgeBalance(pledge: { pledgedAmount: number; paidAmount: number; openBalanceKnown: boolean }) {
  const pledged = Math.round(pledge.pledgedAmount * 100);
  const paid = Math.round(pledge.paidAmount * 100);
  return { paid: paid / 100, remaining: (pledged - paid) / 100,
    sourceNote: pledge.openBalanceKnown ? '' : 'The imported opening balance was not supplied. These figures use the paid total recorded in the Hub; earlier payments may be missing.' };
}

// A metadata editor may be older than another admin's payment transaction.
// Only the payment workflow can change an existing pledge's paid total.
export function preservePledgePaymentState(
  latest: { paidAmount?: unknown; status?: unknown; openBalanceKnown?: unknown; openBalanceSource?: unknown },
  requested: { pledgedAmount: number; status: string },
) {
  const paidAmount = latest.paidAmount == null ? 0 : Number(latest.paidAmount);
  if (!Number.isFinite(paidAmount) || paidAmount < 0 || !Number.isFinite(requested.pledgedAmount) || requested.pledgedAmount <= 0 || Math.round(requested.pledgedAmount * 100) < Math.round(paidAmount * 100)) {
    throw new Error('The pledged amount cannot be less than the latest recorded paid total. Refresh the pledge and try again.');
  }
  if (latest.status === 'cancelled' && requested.status !== 'cancelled') throw new Error('This pledge has already been cancelled. Refresh before making changes.');
  return { paidAmount, openBalanceKnown: latest.openBalanceKnown !== false, openBalanceSource: String(latest.openBalanceSource || ''),
    status: requested.status === 'cancelled' ? 'cancelled' : Math.round(paidAmount * 100) >= Math.round(requested.pledgedAmount * 100) ? 'fulfilled' : requested.status === 'on-hold' ? 'on-hold' : 'active' };
}

export function pledgeAfterVoid(
  pledge: { pledgedAmount?: unknown; paidAmount?: unknown; status?: unknown },
  payment: { amount?: unknown; voidedAt?: unknown },
  reason: string,
): { paidAmount: number; status: 'active' | 'fulfilled' | 'on-hold' } {
  if (!reason.trim()) throw new Error('Enter a reason for voiding this payment.');
  if (payment.voidedAt) throw new Error('This payment has already been voided.');
  if (pledge.status === 'cancelled') throw new Error('Payments on a cancelled pledge cannot be changed.');
  const paidCents = Math.round(Number(pledge.paidAmount) * 100) - Math.round(Number(payment.amount) * 100);
  if (!Number.isFinite(paidCents) || paidCents < 0) throw new Error('The pledge paid total is lower than this payment. Review the pledge before voiding.');
  return { paidAmount: paidCents / 100, status: paidCents >= Math.round(Number(pledge.pledgedAmount) * 100) ? 'fulfilled' : pledge.status === 'on-hold' ? 'on-hold' : 'active' };
}
