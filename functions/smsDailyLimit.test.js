const test = require('node:test');
const assert = require('node:assert/strict');
const { easternDay, createSmsDailyLimit } = require('./smsDailyLimit');

function fixture() {
  const records = new Map();
  let queue = Promise.resolve();
  let clock = new Date('2026-12-02T17:00:00Z');
  const db = {
    doc: path => path,
    runTransaction: handler => {
      const result = queue.then(() => handler({
        get: async ref => ({ exists: records.has(ref), data: () => records.get(ref) }),
        set: (ref, value) => records.set(ref, value),
      }));
      queue = result.catch(() => {});
      return result;
    },
  };
  return { records, setClock: value => { clock = new Date(value); },
    send: createSmsDailyLimit({ db, now: () => clock, serverTimestamp: () => 'server-time' }) };
}
test('only 20 concurrent requests reserve capacity, including resends; no ALLOW override', async () => {
  const f = fixture();
  const results = await Promise.all(Array.from({ length: 40 }, () => f.send()));
  assert.equal(results.filter(result => result === undefined).length, 20);
  assert.equal(results.filter(result => result?.recaptchaActionOverride === 'BLOCK').length, 20);
  assert.equal(f.records.get('securityRateLimits/sms_daily_2026-12-02').count, 20);
});
test('new Eastern day gets a new allowance, not UTC midnight', async () => {
  const f = fixture();
  await Promise.all(Array.from({ length: 20 }, () => f.send()));
  f.setClock('2026-12-03T04:59:59Z');
  assert.deepEqual(await f.send(), { recaptchaActionOverride: 'BLOCK' });
  f.setClock('2026-12-03T05:00:00Z');
  assert.equal(await f.send(), undefined);
});
test('Eastern date handles summer and DST boundaries', () => {
  assert.equal(easternDay(new Date('2027-07-02T03:59:59Z')), '2027-07-01');
  assert.equal(easternDay(new Date('2027-07-02T04:00:00Z')), '2027-07-02');
  assert.equal(easternDay(new Date('2027-03-14T07:00:00Z')), '2027-03-14');
});
test('corrupt counters block, and storage failure rejects rather than allowing SMS', async () => {
  const f = fixture();
  f.records.set('securityRateLimits/sms_daily_2026-12-02', { count: 'bad' });
  assert.deepEqual(await f.send(), { recaptchaActionOverride: 'BLOCK' });
  const send = createSmsDailyLimit({ db: { doc: () => 'ref', runTransaction: async () => { throw new Error('offline'); } } });
  await assert.rejects(send(), /offline/);
});

test('audit records recipient, purpose and cap decision, not secrets or confirmed delivery', async () => {
  const f = fixture();
  await f.send({ additionalUserInfo: { phoneNumber: '+12015550123' }, smsType: 'SIGN_IN_OR_SIGN_UP',
    data: { uid: 'auth-123' }, credential: { secret: 'never-store' }, code: '123456' });
  const audit = [...f.records.entries()].find(([key]) => key.startsWith('smsAuditLogs/'))[1];
  assert.equal(audit.recipient, '+12015550123');
  assert.equal(audit.authUserId, 'auth-123');
  assert.equal(audit.smsType, 'SIGN_IN_OR_SIGN_UP');
  assert.equal(audit.capDecision, 'allowed');
  assert.equal(audit.deliveryStatus, 'unknown');
  assert.equal(audit.verificationStatus, 'unknown');
  assert.equal(audit.estimatedCostUsd, 0.01);
  assert.equal(JSON.stringify(audit).includes('never-store'), false);
  assert.equal(JSON.stringify(audit).includes('123456'), false);
  const summary = f.records.get('smsDailyUsage/2026-12-02');
  assert.equal(summary.allowedAttempts, 1);
  assert.equal(JSON.stringify(summary).includes('+12015550123'), false);
});

test('blocked requests add no SMS cost and unpriced destinations remain explicit', async () => {
  const f = fixture();
  await f.send({ additionalUserInfo: { phoneNumber: '+919876543210' } });
  await Promise.all(Array.from({ length: 20 }, () => f.send({ additionalUserInfo: { phoneNumber: '+12015550123' } })));
  const summary = f.records.get('smsDailyUsage/2026-12-02');
  assert.equal(summary.allowedAttempts, 20);
  assert.equal(summary.blockedAttempts, 1);
  assert.equal(summary.unpricedAttempts, 1);
  assert.equal(summary.estimatedCostUsd, 0.19);
  const audits = [...f.records.entries()].filter(([key]) => key.startsWith('smsAuditLogs/')).map(([, value]) => value);
  assert.equal(audits.length, 21);
  assert.equal(audits.find(a => a.capDecision === 'blocked').estimatedCostUsd, 0);
  assert.equal(audits.find(a => a.recipient.startsWith('+91')).estimatedCostUsd, null);
});
