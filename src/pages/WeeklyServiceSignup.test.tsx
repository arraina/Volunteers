import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { onAuthStateChanged, RecaptchaVerifier, signInWithPhoneNumber } from 'firebase/auth';
import WeeklyServiceSignup from './WeeklyServiceSignup';
import { updateWeeklySignup } from '../helpers/weeklyServiceAuth';

jest.mock('firebase/auth', () => ({ onAuthStateChanged: jest.fn((auth, callback) => { callback(null); return jest.fn(); }), signOut: jest.fn(), RecaptchaVerifier: jest.fn(), signInWithPhoneNumber: jest.fn() }));
jest.mock('../helpers/weeklyServiceAuth', () => ({
  weeklyServiceSession: () => ({ auth: {} }), upcomingSunday: () => '2026-11-29', updateWeeklySignup: jest.fn(async () => {}),
  loadWeeklyService: async () => ({ title: 'Sunday Deity Services', firstDate: '2026-11-29', date: '2026-11-29', ownName: 'Alice', subtasks: [{ key: 'morning', title: 'Morning dressing', startsAt: '2026-11-29T10:00:00Z', capacity: 5, filled: 1, available: true, slots: [{ label: 'Small GN', name: 'Bob', mine: false }, { label: 'Big GN', name: '', mine: false }], additionalNames: [] }, { key: 'evening', title: 'Evening dressing', startsAt: '2026-11-29T23:00:00Z', capacity: 3, filled: 1, available: true, slots: [{ label: 'Small GN', name: 'Alice', mine: true }], additionalNames: [] }] }),
}));
beforeEach(() => {
  (onAuthStateChanged as jest.Mock).mockImplementation((auth, callback) => { callback(null); return jest.fn(); });
  (updateWeeklySignup as jest.Mock).mockResolvedValue(undefined);
  (RecaptchaVerifier as unknown as jest.Mock).mockImplementation(() => ({ clear: jest.fn() }));
});
test('public link shows roster without requiring email and does not allow unverified signup', async () => {
  render(<MemoryRouter><WeeklyServiceSignup /></MemoryRouter>);
  expect(await screen.findByText('Bob')).toBeTruthy();
  expect(screen.queryByLabelText(/email/i)).toBeNull();
  expect((screen.getByRole('button', { name: 'Sign me up' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: /Remove Bob/ })).toBeNull();
});
test('verified user can submit only self-signup and self-removal actions', async () => {
  (onAuthStateChanged as jest.Mock).mockImplementationOnce((auth, callback) => { callback({ phoneNumber: '+12015550123' }); return jest.fn(); });
  render(<MemoryRouter><WeeklyServiceSignup /></MemoryRouter>);
  await screen.findByText('Bob');
  fireEvent.click(screen.getByRole('button', { name: 'Sign me up' }));
  await waitFor(() => expect(updateWeeklySignup).toHaveBeenCalledWith({ date: '2026-11-29', subtask: 'morning', slot: 1, action: 'join', name: 'Alice', whatsappConsent: false }));
  await screen.findByText('Your signup is saved.');
  fireEvent.click(screen.getByRole('button', { name: 'Remove my signup' }));
  await waitFor(() => expect(updateWeeklySignup).toHaveBeenCalledWith(expect.objectContaining({ subtask: 'evening', slot: 0, action: 'remove' })));
});

test('SMS consent and a valid verification code are required before phone sign-in', async () => {
  const confirm = jest.fn(async () => ({ user: { phoneNumber: '+12015550123', getIdToken: async () => 'test-token' } }));
  (signInWithPhoneNumber as jest.Mock).mockResolvedValue({ confirm });
  render(<MemoryRouter><WeeklyServiceSignup /></MemoryRouter>);
  await screen.findByText('Bob');
  const send = screen.getByRole('button', { name: 'Send SMS code' }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('WhatsApp phone number'), { target: { value: '2015550123' } });
  fireEvent.click(screen.getByLabelText(/I agree to receive an SMS verification code/));
  fireEvent.click(send);
  const input = await screen.findByLabelText('SMS verification code');
  expect(signInWithPhoneNumber).toHaveBeenCalledWith(expect.anything(), '+12015550123', expect.anything());
  expect((screen.getByRole('button', { name: 'Verify phone' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify phone' }));
  expect(await screen.findByRole('heading', { name: 'Phone verified' })).toBeTruthy();
  expect(confirm).toHaveBeenCalledWith('123456');
});
