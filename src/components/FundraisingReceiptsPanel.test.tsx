import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import FundraisingReceiptsPanel from './FundraisingReceiptsPanel';
import { subscribeReceipts } from '../helpers/fundraisingReceipts';
import type { CampaignSummary } from '../helpers/fundraisingCrm';

jest.mock('../helpers/fundraisingReceipts', () => ({
  blankReceipt: (kind: string) => ({ kind, id: '', receivedDate: '', eventId: '', sourceCampaignEntryId: '', donorName: '', notes: '', reference: '', amount: 0, repayments: [], createdAt: null, updatedAt: null }),
  subscribeReceipts: jest.fn(), saveReceipt: jest.fn(), saveLoanRepayment: jest.fn(), cancelLoan: jest.fn(),
}));
jest.mock('../helpers/fundraisingLastUpdated', () => ({
  subscribeFundraisingLastUpdated: () => () => {},
  recordLastUpdated: () => null, compareOptionalDates: () => 0,
}));
jest.mock('./FundraisingAuditHistory', () => ({ FundraisingRecordAudit: () => null }));

const records = [
  { id: 'first', donorName: 'First donor', receivedDate: '2026-09-01', amount: 100.25 },
  { id: 'last', donorName: 'Last donor', receivedDate: '2026-09-30', amount: 50 },
  { id: 'outside', donorName: 'Outside donor', receivedDate: '2026-10-01', amount: 200 },
  { id: 'event', donorName: 'Event donor', receivedDate: '2026-10-10', eventId: 'e', sourceCampaignEntryId: 'linked', amount: 25 },
  { id: 'unknown', donorName: 'Unknown date', receivedDate: '', amount: 20 },
].map(record => ({ eventId: '', sourceCampaignEntryId: '', notes: '', reference: '', dueDate: '', method: 'cash', repayments: [], ...record }));
const props = {
  donors: [], onOpenDonor: jest.fn(),
  events: [{ id: 'e', name: 'September event', createdAt: new Date(), date: new Date('2026-10-01T03:00:00Z') }],
  campaigns: [{ eventId: 'e', name: 'September event', entries: [
    { id: 'linked', type: 'donation', firstName: 'Duplicate', lastName: 'Source', amount: 25 },
    { id: 'unverified', type: 'donation', firstName: 'Dashboard', lastName: 'Donor', amount: 10, comments: '' },
  ] }] as CampaignSummary[],
};
beforeEach(() => {
  (subscribeReceipts as jest.Mock).mockImplementation((_kind, callback) => { callback(records); return () => {}; });
});
test('month filters received dates and event dates, excludes undated rows, and avoids duplicate event entries', () => {
  render(<FundraisingReceiptsPanel kind="donation" {...props} />);
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-09' } });
  const summary = screen.getByRole('status');
  expect(summary.textContent).toContain('$185.25');
  expect(summary.textContent).toContain('Verified received: $175.25');
  expect(summary.textContent).toContain('Awaiting receipt verification: $10.00');
  expect(screen.queryByText('Outside donor')).toBeNull();
  expect(screen.queryByText('Unknown date')).toBeNull();
  expect(screen.getByText('Event donor')).toBeTruthy();
  expect(screen.queryByText('Duplicate Source')).toBeNull();
});
test('custom range, search, invalid ranges and clear dates work together', () => {
  render(<FundraisingReceiptsPanel kind="donation" {...props} />);
  fireEvent.change(screen.getByLabelText('Received from'), { target: { value: '2026-09-01' } });
  expect(screen.getByRole('alert').textContent).toContain('Enter both dates');
  fireEvent.change(screen.getByLabelText('Received through'), { target: { value: '2026-09-01' } });
  expect(screen.getByRole('status').textContent).toContain('$100.25');
  fireEvent.change(screen.getByLabelText('Search donations'), { target: { value: 'No match' } });
  expect(screen.getByRole('status').textContent).toContain('$0.00');
  fireEvent.change(screen.getByLabelText('Search donations'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear dates' }));
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByText('Outside donor')).toBeTruthy();
  expect(screen.getByText('Unknown date')).toBeTruthy();
});
test('date selection is not added to the Loans tab', () => {
  render(<FundraisingReceiptsPanel kind="loan" {...props} />);
  expect(screen.queryByLabelText('Month')).toBeNull();
});
