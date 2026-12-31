import { monthDateRange, pledgePaymentsInPeriod } from './pledgePaymentPeriod';
import type { FundraisingPledgePayment } from './fundraisingCrm';

const payment = (id: string, receivedAt: string, amount = 10, extra = {}) => ({ id, pledgeId: 'p1', receivedAt: new Date(receivedAt), amount, ...extra } as FundraisingPledgePayment);
test('month shortcuts include the last day, including leap years', () => {
  expect(monthDateRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
  expect(monthDateRange('2026-12').end).toBe('2026-12-31');
  expect(monthDateRange('')).toEqual({ start: '', end: '' });
});
test('uses inclusive received dates in Eastern, not UTC or pledge dates', () => {
  const result = pledgePaymentsInPeriod([
    payment('before', '2026-12-01T04:59:59Z'),
    payment('first', '2026-12-01T05:00:00Z', 63.50),
    payment('last', '2027-01-01T04:59:59Z', 10.01),
    payment('after', '2027-01-01T05:00:00Z'),
    payment('void', '2026-12-15T12:00:00Z', 100, { voidedAt: new Date() }),
    payment('other', '2026-12-15T12:00:00Z', 100, { pledgeId: 'other' }),
    payment('invalid', 'invalid'),
  ], new Set(['p1']), '2026-12-01', '2026-12-31');
  expect(result.payments.map(item => item.id)).toEqual(['last', 'first']);
  expect(result.total).toBe(73.51);
});
test('empty, incomplete and reversed ranges do not silently produce totals', () => {
  const rows = [payment('a', '2026-12-15T12:00:00Z')];
  for (const [start, end] of [['', ''], ['2026-12-01', ''], ['2026-12-31', '2026-12-01']]) {
    expect(pledgePaymentsInPeriod(rows, new Set(['p1']), start, end)).toEqual({ payments: [], total: 0 });
  }
});
