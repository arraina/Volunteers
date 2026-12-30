import { pledgeBalance, preservePledgePaymentState } from './pledgeBalance';

test('recorded receipts remain visible when an imported balance was blank', () => {
  const pledge = { pledgedAmount: 100000, paidAmount: 62874, openBalanceKnown: false };
  const before = JSON.stringify(pledge);
  const result = pledgeBalance(pledge);
  expect(result.paid).toBe(62874);
  expect(result.remaining).toBe(37126);
  expect(result.sourceNote).toContain('earlier payments may be missing');
  expect(JSON.stringify(pledge)).toBe(before);
});

test('calculated amounts reconcile in cents, without inventing a historical balance', () => {
  expect(pledgeBalance({ pledgedAmount: 10.10, paidAmount: 0.20, openBalanceKnown: true })).toEqual({ paid: 0.20, remaining: 9.90, sourceNote: '' });
  expect(pledgeBalance({ pledgedAmount: 100, paidAmount: 0, openBalanceKnown: false }).remaining).toBe(100);
});

test('saving stale pledge details preserves the latest received amount and import provenance', () => {
  expect(preservePledgePaymentState({ paidAmount: 63500, openBalanceKnown: false, openBalanceSource: 'blank', status: 'active' }, { pledgedAmount: 201000, status: 'active' }))
    .toEqual({ paidAmount: 63500, openBalanceKnown: false, openBalanceSource: 'blank', status: 'active' });
});

test('cannot lower commitment below concurrent payments or resurrect cancelled pledges', () => {
  expect(() => preservePledgePaymentState({ paidAmount: 80 }, { pledgedAmount: 50, status: 'active' })).toThrow('latest recorded paid total');
  expect(() => preservePledgePaymentState({ paidAmount: 10, status: 'cancelled' }, { pledgedAmount: 100, status: 'active' })).toThrow('already been cancelled');
  expect(preservePledgePaymentState({ paidAmount: 100 }, { pledgedAmount: 100, status: 'active' }).status).toBe('fulfilled');
  expect(preservePledgePaymentState({ paidAmount: 80 }, { pledgedAmount: 100, status: 'fulfilled' }).status).toBe('active');
});
