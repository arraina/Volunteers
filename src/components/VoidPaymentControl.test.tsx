import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import VoidPaymentControl from './VoidPaymentControl';

test('requires a reason and an explicit confirmation before voiding', async () => {
  const onVoid = jest.fn().mockResolvedValue('');
  render(<VoidPaymentControl amountLabel="$63,500" disabled={false} onVoid={onVoid} />);
  fireEvent.click(screen.getByText('Void payment'));
  const confirm = screen.getByText('Confirm void of $63,500') as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Duplicate ' } });
  expect(onVoid).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  expect(onVoid).toHaveBeenCalledWith('Duplicate');
  await waitFor(() => expect(screen.getByText('Void payment')).toBeTruthy());
});

test('keeps the form and reason when voiding fails', async () => {
  const onVoid = jest.fn().mockResolvedValue('Permission denied');
  render(<VoidPaymentControl amountLabel="$5" disabled={false} onVoid={onVoid} />);
  fireEvent.click(screen.getByText('Void payment'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Duplicate' } });
  fireEvent.click(screen.getByText('Confirm void of $5'));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Permission denied'));
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Duplicate');
});
