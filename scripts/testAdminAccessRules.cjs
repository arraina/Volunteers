// Evaluate real Firestore rules through Firebase's simulator with mocked identities.
// Does not write documents, sign in as users, or publish rules.
const fs = require('fs');
const path = require('path');
const auth = require('../node_modules/firebase-tools/lib/auth');
(async () => {
  const project = 'temple-volunteers-8ff23';
  const account = auth.getGlobalDefaultAccount(); if (!account) throw new Error('Firebase login required');
  const token = await auth.getAccessToken(account.tokens.refresh_token, ['https://www.googleapis.com/auth/cloud-platform']);
  const source = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8');
  const fixtures = [
    { name: 'regular admin without MFA', data: { isAdmin: true, role: 'admin' }, mfa: false, admin: true, owner: false },
    { name: 'regular admin with MFA', data: { isAdmin: true, role: 'admin' }, mfa: true, admin: true, owner: false },
    { name: 'legacy admin without role', data: { isAdmin: true }, mfa: false, admin: true, owner: false },
    { name: 'Owner without MFA', data: { isAdmin: true, role: 'owner' }, mfa: false, admin: false, owner: false },
    { name: 'Owner with MFA', data: { isAdmin: true, role: 'owner' }, mfa: true, admin: true, owner: true },
    { name: 'bootstrap Owner without MFA', data: { isAdmin: true, bootstrap: true }, mfa: false, admin: false, owner: false },
    { name: 'bootstrap Owner with MFA', data: { isAdmin: true, bootstrap: true }, mfa: true, admin: true, owner: true },
    { name: 'revoked admin', data: { isAdmin: false, role: 'admin' }, mfa: true, admin: false, owner: false },
    { name: 'unverified admin', data: { isAdmin: true, role: 'admin' }, mfa: false, verified: false, admin: false, owner: false },
    { name: 'volunteer', data: null, mfa: false, admin: false, owner: false },
    { name: 'signed out', data: null, signedOut: true, admin: false, owner: false },
  ];
  const tests = []; const labels = [];
  for (const fixture of fixtures) {
    const uid = 'rules-test-user';
    const user = fixture.signedOut ? null : { uid, token: { email_verified: fixture.verified !== false, firebase: fixture.mfa ? { sign_in_second_factor: 'totp' } : {} } };
    const functionMocks = [
      { function: 'exists', args: [{ anyValue: {} }], result: { value: fixture.data !== null } },
      { function: 'get', args: [{ anyValue: {} }], result: { value: { data: fixture.data || {} } } },
    ];
    const operations = [
      ['read volunteer directory', 'get', 'volunteers/other-person', fixture.admin],
      ['create volunteer profile', 'create', 'volunteers/other-person', fixture.admin],
      ['permanently delete task (Owner only)', 'delete', 'tasks/example-task', fixture.owner],
      ['grant admin access (Owner only)', 'create', 'admins/another-person', fixture.owner],
      ['read tasks', 'get', 'tasks/example-task', !fixture.signedOut && fixture.verified !== false],
      ['read SMS recipient audit (Owner only)', 'get', 'smsAuditLogs/example', fixture.owner],
      ['read anonymized SMS usage', 'get', 'smsDailyUsage/2026-12-02', fixture.admin],
      ['cannot forge SMS audit', 'create', 'smsAuditLogs/example', false],
      ['cannot change SMS usage', 'update', 'smsDailyUsage/2026-12-02', false],
    ];
    for (const [label, method, subpath, allowed] of operations) {
      labels.push(`${fixture.name}: ${label}`);
      tests.push({ expectation: allowed ? 'ALLOW' : 'DENY', request: { auth: user, method, path: '/databases/(default)/documents/' + subpath, resource: { data: { isAdmin: true, role: 'admin' } } }, resource: { data: { title: 'Example', createdBy: 'someone-else' } }, functionMocks });
    }
  }
  const body = { source: { files: [{ name: 'firestore.rules', content: source }] }, testSuite: { testCases: tests } };
  const response = await fetch(`https://firebaserules.googleapis.com/v1/projects/${project}:test`, { method: 'POST', headers: { Authorization: 'Bearer ' + token.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json(); if (!response.ok) throw new Error('Rules simulation failed ' + response.status + ' ' + JSON.stringify(result));
  const errors = (result.issues || []).filter(issue => issue.severity === 'ERROR');
  if (errors.length) throw new Error('Rules compile errors: ' + JSON.stringify(errors));
  const outcomes = (result.testResults || []).map((test, index) => ({ test: labels[index], state: test.state, ...(test.state !== 'SUCCESS' ? { details: test } : {}) }));
  console.log(JSON.stringify({ tests: outcomes.length, passed: outcomes.filter(test => test.state === 'SUCCESS').length, failures: outcomes.filter(test => test.state !== 'SUCCESS') }, null, 2));
  if (outcomes.length !== tests.length || outcomes.some(test => test.state !== 'SUCCESS')) throw new Error('Admin access rules regression test failed');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
