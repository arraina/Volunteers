import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import SmsAuditPanel from './SmsAuditPanel';
import { getSmsAuditPage } from '../helpers/smsUsage';

jest.mock('../helpers/smsUsage', () => ({ getSmsAuditPage: jest.fn() }));

test('loads audit only on demand and never describes allowed attempts as delivered', async () => {
  (getSmsAuditPage as jest.Mock).mockResolvedValue({ docs: [{ id: 'a', data: () => ({
    recipient: '+12015550123', smsType: 'SIGN_IN_OR_SIGN_UP', capDecision: 'allowed',
    reason: 'Within daily cap', estimatedCostUsd: 0.01,
    occurredAt: { toDate: () => new Date('2026-12-02T17:00:00Z') },
  }) }] });
  render(<SmsAuditPanel volunteers={[]} />);
  expect(getSmsAuditPage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Load SMS audit' }));
  expect(await screen.findByText('+12015550123')).toBeTruthy();
  expect(screen.getByText('Delivery unknown; verification unknown')).toBeTruthy();
  expect(screen.getByText('$0.01')).toBeTruthy();
});

test('shows blocked outcomes as not sent with zero cost', async () => {
  (getSmsAuditPage as jest.Mock).mockResolvedValue({ docs: [{ id: 'b', data: () => ({
    recipient: '+12015550123', smsType: 'UNKNOWN', capDecision: 'blocked',
    reason: 'Daily cap reached', estimatedCostUsd: 0,
  }) }] });
  render(<SmsAuditPanel volunteers={[]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Load SMS audit' }));
  expect(await screen.findByText('Not sent: blocked by cap')).toBeTruthy();
  expect(screen.getByText('$0.00')).toBeTruthy();
});
