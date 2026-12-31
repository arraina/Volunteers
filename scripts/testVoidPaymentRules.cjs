// Evaluate pledge payment rules in Firebase's simulator with mocked data.
// Does not write documents or publish rules. The simulator cannot receive
// timestamps as JSON, so times are compared as ISO strings in this test only.
const fs = require('fs');
const path = require('path');
const auth = require('../node_modules/firebase-tools/lib/auth');
(async () => {
  const account = auth.getGlobalDefaultAccount(); if (!account) throw new Error('Firebase login required');
  const token = await auth.getAccessToken(account.tokens.refresh_token, ['https://www.googleapis.com/auth/cloud-platform']);
  const source = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8')
    // Isolate the void guards: payment field checks are reduced to the sign-in check.
    .replace(/(function validPayment\(\) \{\s*return [^\n]*)[\s\S]*?;/, '$1;')
    .replace(/request\.time/g, 'request.auth.token.testNow').replace(/is timestamp/g, 'is string');
  const now = '2026-12-30T22:00:00Z'; const root = '/databases/(default)/documents/';
  const payment = { pledgeId: 'p1', amount: 63500, receivedAt: '2026-12-01T05:00:00Z', method: 'other', status: 'received', receivedBy: '', depositedAt: null, receiptNumber: '', designation: '', reference: '', comments: '', createdBy: 'someone', createdAt: '2026-12-02T05:00:00Z' };
  const stamp = { updatedBy: 'u1', updatedAt: now, correctionRevisionId: 'r1' };
  const voided = { ...payment, ...stamp, voidedAt: now, voidedBy: 'u1', voidReason: 'Duplicate' };
  const edited = { ...payment, ...stamp, amount: 60000 };
  const cases = [
    ['department admin voids', { after: voided, paid: 73500 }, true],
    ['Owner with MFA voids', { after: voided, paid: 73500, who: 'owner' }, true],
    ['department member cannot void', { after: voided, paid: 73500, who: 'member' }, false],
    ['void must reduce the pledge total', { after: voided, paid: 137000 }, false],
    ['void cannot reduce too much', { after: voided, paid: 10000 }, false],
    ['void needs a reason', { after: { ...voided, voidReason: '' }, paid: 73500 }, false],
    ['void cannot change the amount', { after: { ...voided, amount: 1 }, paid: 73500 }, false],
    ['void cannot name another user', { after: { ...voided, voidedBy: 'x' }, paid: 73500 }, false],
    ['void needs the original kept in history', { after: voided, paid: 73500, revision: { ...payment, amount: 1 } }, false],
    ['cancelled pledge cannot be changed', { after: voided, paid: 73500, status: 'cancelled' }, false],
    ['cannot void twice', { before: voided, after: { ...voided, voidReason: 'Again' }, paid: 73500 }, false],
    ['cannot edit a voided payment', { before: voided, after: { ...voided, amount: 60000 }, paid: 133500 }, false],
    ['cannot un-void', { before: voided, after: { ...payment, ...stamp }, paid: 200500 }, false],
    ['normal edit still works', { after: edited, paid: 133500 }, true],
    ['normal create still works', { method: 'create', after: { ...payment, createdBy: 'u1' }, paid: 200500 }, true],
    ['cannot create an already voided payment', { method: 'create', after: { ...voided, createdBy: 'u1' }, paid: 137000 }, false],
  ];
  const tests = cases.map(([, c, allowed]) => {
    const who = c.who || 'admin'; const before = c.before || payment; const status = c.status || 'active';
    const mock = (fn, target, value) => ({ function: fn, args: [{ exactValue: root + target }], result: { value } });
    const member = { active: true, role: who === 'admin' ? 'admin' : 'member', departmentId: 'fundraising', uid: 'u1' };
    return { expectation: allowed ? 'ALLOW' : 'DENY',
      request: { auth: { uid: 'u1', token: { email_verified: true, testNow: now, firebase: { sign_in_second_factor: 'totp' } } }, method: c.method || 'update', path: root + 'fundraisingPledgePayments/pay1', resource: { data: c.after } },
      ...(c.method === 'create' ? {} : { resource: { data: before } }),
      functionMocks: [
        mock('exists', 'admins/u1', who === 'owner'), mock('get', 'admins/u1', { data: who === 'owner' ? { isAdmin: true, role: 'owner' } : {} }),
        mock('get', 'fundraisingPledges/p1', { data: { status, paidAmount: 137000, pledgedAmount: 201000 } }),
        mock('getAfter', 'fundraisingPledges/p1', { data: { status, paidAmount: c.paid, pledgedAmount: 201000 } }),
        mock('getAfter', 'fundraisingPledgePayments/pay1/revisions/r1', { data: { previous: c.revision || before, updatedAt: now } }),
        mock('exists', 'departmentMemberships/fundraising_u1', who !== 'owner'), mock('get', 'departmentMemberships/fundraising_u1', { data: member }),
      ] };
  });
  const response = await fetch('https://firebaserules.googleapis.com/v1/projects/temple-volunteers-8ff23:test', { method: 'POST', headers: { Authorization: 'Bearer ' + token.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content: source }] }, testSuite: { testCases: tests } }), signal: AbortSignal.timeout(50000) });
  const result = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(result));
  const errors = (result.issues || []).filter(issue => issue.severity === 'ERROR'); if (errors.length) throw new Error(JSON.stringify(errors));
  const outcomes = (result.testResults || []).map((r, i) => [cases[i][0], r.state, r]);
  outcomes.forEach(([name, state]) => console.log(state, name));
  const failed = outcomes.filter(o => o[1] !== 'SUCCESS');
  if (outcomes.length !== cases.length || failed.length) throw new Error('Payment rules test failed ' + JSON.stringify(failed[0]?.[2] || {}).slice(0, 1500));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
