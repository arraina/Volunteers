import React from 'react';
import { render, screen } from '@testing-library/react';
import PledgeBalanceFields from './PledgeBalanceFields';

test('shows imported pledge receipts rather than Not provided, and updates after payment', () => {
  const { rerender } = render(<PledgeBalanceFields pledge={{ pledgedAmount: 100000, paidAmount: 62874, openBalanceKnown: false }} />);
  expect((screen.getByLabelText('Amount paid') as HTMLInputElement).value).toBe('62874');
  expect((screen.getByLabelText('Remaining balance') as HTMLInputElement).value).toBe('37126');
  expect((screen.getByLabelText('Amount paid') as HTMLInputElement).readOnly).toBe(true);
  expect(screen.queryByPlaceholderText('Not provided')).toBeNull();
  expect(screen.getByRole('note').textContent).toContain('earlier payments may be missing');
  rerender(<PledgeBalanceFields pledge={{ pledgedAmount: 100000, paidAmount: 65000, openBalanceKnown: false }} />);
  expect((screen.getByLabelText('Amount paid') as HTMLInputElement).value).toBe('65000');
  expect((screen.getByLabelText('Remaining balance') as HTMLInputElement).value).toBe('35000');
});
