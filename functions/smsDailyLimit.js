// Reserve before sending: failed/retried requests also consume capacity. Never
// override an existing reCAPTCHA verdict with ALLOW. Recipient phone numbers are
// stored only in the owner-readable audit, never codes, credentials or raw events.
const { randomUUID } = require('crypto');
const DAILY_LIMIT = 20;
function easternDay(now) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const value = key => parts.find(part => part.type === key).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function createSmsDailyLimit({ db, serverTimestamp, now = () => new Date() }) {
  return async (event = {}) => {
    const day = easternDay(now());
    const ref = db.doc(`securityRateLimits/sms_daily_${day}`);
    const usageRef = db.doc(`smsDailyUsage/${day}`);
    const auditRef = db.doc(`smsAuditLogs/${randomUUID()}`);
    const rawPhone = event.additionalUserInfo?.phoneNumber || event.data?.phoneNumber || '';
    const recipient = /^\+[1-9]\d{6,14}$/.test(rawPhone) ? rawPhone : '';
    const allowed = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(ref);
      const usageSnapshot = await transaction.get(usageRef);
      const usage = usageSnapshot.data() || {};
      const count = snapshot.exists ? snapshot.data().count : 0;
      // Corrupt state must fail closed, not reset the allowance.
      const permitted = Number.isSafeInteger(count) && count >= 0 && count < DAILY_LIMIT;
      const reason = permitted ? 'Within daily cap' : count >= DAILY_LIMIT ? 'Daily cap reached' : 'Invalid cap counter';
      // Conservative +1 estimate only; destination country and the provider's
      // daily free allowance aren't known here. Other destinations are unpriced.
      const rateKnown = /^\+1\d{10}$/.test(recipient);
      const estimatedCostUsd = permitted ? (rateKnown ? 0.01 : null) : 0;
      transaction.set(auditRef, {
        occurredAt: serverTimestamp(), day, recipient,
        authUserId: typeof event.data?.uid === 'string' ? event.data.uid : null,
        smsType: typeof event.smsType === 'string' ? event.smsType.slice(0, 80) : 'UNKNOWN',
        capDecision: permitted ? 'allowed' : 'blocked', reason,
        deliveryStatus: permitted ? 'unknown' : 'not_sent_by_cap',
        verificationStatus: 'unknown', estimatedCostUsd,
        costBasis: 'Pre-send attempt estimate; +1 assumes US/Canada $0.01; no free allowance deducted. Not an invoice.',
      });
      const number = key => Number.isFinite(usage[key]) ? usage[key] : 0;
      transaction.set(usageRef, {
        day, updatedAt: serverTimestamp(),
        allowedAttempts: number('allowedAttempts') + (permitted ? 1 : 0),
        blockedAttempts: number('blockedAttempts') + (permitted ? 0 : 1),
        estimatedCostUsd: Math.round((number('estimatedCostUsd') + (estimatedCostUsd || 0)) * 100) / 100,
        unpricedAttempts: number('unpricedAttempts') + (permitted && !rateKnown ? 1 : 0),
      });
      if (permitted) transaction.set(ref, {
        category: 'smsDaily', day, timeZone: 'America/New_York',
        count: count + 1, limit: DAILY_LIMIT, updatedAt: serverTimestamp(),
      });
      return permitted;
    });
    if (!allowed) return { recaptchaActionOverride: 'BLOCK' };
    // No override: Firebase's own anti-abuse checks still apply.
    return undefined;
  };
}
module.exports = { DAILY_LIMIT, easternDay, createSmsDailyLimit };
