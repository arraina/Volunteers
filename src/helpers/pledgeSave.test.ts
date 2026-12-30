import { saveFundraisingPledge } from './fundraisingCrm';
import { runTransaction } from 'firebase/firestore';

jest.mock('../config/firebase', () => ({ db: {}, functions: {} }));
jest.mock('./reconciliationCodes', () => ({ allocateReconciliationCode: async () => 'PLG-TEST' }));
jest.mock('firebase/functions', () => ({ httpsCallable: jest.fn() }));
jest.mock('firebase/firestore', () => ({
  doc: () => ({ id: 'pledge' }), collection: jest.fn(), serverTimestamp: () => 'timestamp',
  runTransaction: jest.fn(), updateDoc: jest.fn(),
}));

test('metadata saves transact against current payment totals, not the stale form total', async () => {
  const update = jest.fn();
  const get = jest.fn(async () => ({ exists: () => true, data: () => ({ paidAmount: 62874, openBalanceKnown: false, openBalanceSource: 'blank', status: 'active' }) }));
  (runTransaction as jest.Mock).mockImplementation(async (_db, callback) => callback({ get, update }));
  await saveFundraisingPledge({ id: 'pledge', eventId: '', donorId: 'donor', donorFirstName: 'Donor', donorLastName: '',
    sourceCampaignEntryId: '', purpose: '', pledgedAmount: 100000, paidAmount: 0, openBalanceKnown: false, openBalanceSource: 'blank',
    pledgeDate: null, dueDate: null, nextPaymentDate: null, frequency: 'custom', status: 'active',
    cancellationReason: '', cancelledAt: null, cancelledBy: '', notes: 'Updated note' }, 'admin');
  expect(get).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ paidAmount: 62874, notes: 'Updated note', openBalanceKnown: false, updatedBy: 'admin' }));
});
