// Reserve before sending: failed/retried requests also consume capacity. Never
// override an existing reCAPTCHA verdict with ALLOW or store phone numbers/codes.
const DAILY_LIMIT = 20;
function easternDay(now) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const value = key => parts.find(part => part.type === key).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function createSmsDailyLimit({ db, serverTimestamp, now = () => new Date() }) {
  return async () => {
    const day = easternDay(now());
    const ref = db.doc(`securityRateLimits/sms_daily_${day}`);
    const allowed = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(ref);
      const count = snapshot.exists ? snapshot.data().count : 0;
      // Corrupt state must fail closed, not reset the allowance.
      if (!Number.isSafeInteger(count) || count < 0 || count >= DAILY_LIMIT) return false;
      transaction.set(ref, {
        category: 'smsDaily', day, timeZone: 'America/New_York',
        count: count + 1, limit: DAILY_LIMIT, updatedAt: serverTimestamp(),
      });
      return true;
    });
    if (!allowed) return { recaptchaActionOverride: 'BLOCK' };
    // No override: Firebase's own anti-abuse checks still apply.
    return undefined;
  };
}
module.exports = { DAILY_LIMIT, easternDay, createSmsDailyLimit };
