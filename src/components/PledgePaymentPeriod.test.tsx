import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import PledgePaymentPeriod from './PledgePaymentPeriod';
import type { FundraisingPledge, FundraisingPledgePayment } from '../helpers/fundraisingCrm';

const pledge = { id: 'p1', reconciliationCode: 'PLG-0032', donorFirstName: 'John', donorLastName: 'Doe', status: 'active' } as FundraisingPledge;
const payments = [{ id: 'one', pledgeId: 'p1', receivedAt: new Date('2026-12-10T05:00:00Z'), amount: 100.25, method: 'zelle', status: 'received' }, { id: 'two', pledgeId: 'p1', receivedAt: new Date('2026-12-20T05:00:00Z'), amount: 50, method: 'check', status: 'deposited' }] as FundraisingPledgePayment[];
test('selects month, custom range, opens pledge, and clears filter', () => {
  const open = jest.fn();
  render(<PledgePaymentPeriod pledges={[pledge]} payments={payments} onOpenPledge={open} />);
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-12' } });
  expect(screen.getByRole('status').textContent).toContain('$150.25');
  expect(screen.getByRole('status').textContent).toContain('2 payment(s)');
  fireEvent.click(screen.getAllByRole('button', { name: /PLG-0032/ })[0]);
  expect(open).toHaveBeenCalledWith(pledge);
  fireEvent.change(screen.getByLabelText('Received through'), { target: { value: '2026-12-15' } });
  expect(screen.getByRole('status').textContent).toContain('$100.25');
  expect((screen.getByLabelText('Month') as HTMLInputElement).value).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Clear dates' }));
  expect(screen.queryByRole('status')).toBeNull();
});
test('reports invalid ranges and recalculates when search removes matching pledges', () => {
  const { rerender } = render(<PledgePaymentPeriod pledges={[pledge]} payments={payments} onOpenPledge={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Received from'), { target: { value: '2026-12-01' } });
  expect(screen.getByRole('alert').textContent).toContain('Enter both dates');
  fireEvent.change(screen.getByLabelText('Received through'), { target: { value: '2026-12-31' } });
  rerender(<PledgePaymentPeriod pledges={[]} payments={payments} onOpenPledge={jest.fn()} />);
  expect(screen.getByRole('status').textContent).toContain('$0.00');
  expect(screen.getByText(/No recorded payments received/)).toBeTruthy();
});
