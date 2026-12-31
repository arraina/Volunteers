import type { FundraisingPledgePayment } from './fundraisingCrm';
import { toEasternDateTimeInput } from './taskDateTime';

export function monthDateRange(month: string): { start: string; end: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { start: '', end: '' };
  const [year, number] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${days}` };
}

export function pledgePaymentsInPeriod(payments: FundraisingPledgePayment[], pledgeIds: Set<string>, start: string, end: string) {
  if (!start || !end || start > end) return { payments: [], total: 0 };
  const matching = payments.filter(payment => {
    if (payment.voidedAt || !pledgeIds.has(payment.pledgeId) || !Number.isFinite(payment.receivedAt?.getTime())) return false;
    const day = toEasternDateTimeInput(payment.receivedAt).slice(0, 10);
    return day >= start && day <= end;
  }).sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime() || a.id.localeCompare(b.id));
  return { payments: matching, total: matching.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0) / 100 };
}
