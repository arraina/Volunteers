import React, { useState } from 'react';

// Voiding keeps the payment on record; only the pledge totals stop counting it.
const VoidPaymentControl: React.FC<{ amountLabel: string; disabled: boolean; onVoid: (reason: string) => Promise<string> }> = ({ amountLabel, disabled, onVoid }) => {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const close = () => { setOpen(false); setReason(''); setError(''); };
  const confirm = async () => {
    setError('');
    const failure = await onVoid(reason.trim());
    if (failure) setError(failure); else close();
  };
  if (!open) return <button type="button" className="secondary-btn" disabled={disabled} onClick={() => setOpen(true)}>Void payment</button>;
  return <div role="group" aria-label={`Void ${amountLabel} payment`}>
    <p>This takes {amountLabel} out of the paid total. The entry stays visible as voided and this cannot be undone.</p>
    <label><span>Reason for voiding *</span><textarea rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="For example: duplicate of the December 14 check" /></label>
    {error && <p role="alert" className="error-message">{error}</p>}
    <button type="button" className="danger-btn" disabled={disabled || !reason.trim()} onClick={confirm}>Confirm void of {amountLabel}</button>
    <button type="button" className="secondary-btn" disabled={disabled} onClick={close}>Keep payment</button>
  </div>;
};

export default VoidPaymentControl;
