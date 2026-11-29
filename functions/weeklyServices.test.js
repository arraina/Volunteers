const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFINITIONS, easternStart, taskId, verifiedPhone, changeSignup } = require('./weeklyServices');
const { createHandlers, GROUP_ID } = require('./weeklyServices');

function fixture() {
  const now = new Date(); now.setUTCDate(now.getUTCDate() + 7 + (7 - now.getUTCDay()) % 7);
  const date = now.toISOString().slice(0, 10); const values = new Map();
  const ref = key => ({ id: key.split('/').pop(), path: key, get: async () => snapshot(key) });
  const snapshot = key => ({ id: key.split('/').pop(), ref: ref(key), exists: values.has(key), data: () => values.get(key) });
  const queryResult = query => ({ docs: [...values.keys()].filter(key => key.startsWith(query.collection + '/') && values.get(key)[query.field] === query.value).map(snapshot) });
  const collection = name => ({ where: (field, op, value) => ({ collection: name, field, value, get: async () => queryResult({ collection: name, field, value }) }) });
  const db = { doc: ref, collection, getAll: async (...refs) => refs.map(item => snapshot(item.path)), runTransaction: async run => run({ get: async item => item.path ? snapshot(item.path) : queryResult(item), create: (item, data) => { if (values.has(item.path)) throw new Error('exists'); values.set(item.path, data); }, update: (item, patch) => values.set(item.path, { ...values.get(item.path), ...patch }) }) };
  values.set('weeklyServiceGroups/' + GROUP_ID, { title: 'Sunday Deity Services', active: true, firstDate: '2020-01-05' });
  for (const definition of DEFINITIONS) values.set('tasks/' + taskId(definition, date), { serviceGroupId: GROUP_ID, serviceSubtaskKey: definition.key, assignedVolunteers: [], serviceAssignments: {}, openForSignup: true });
  values.set('volunteers/offline-alice', { name: 'Alice', phoneNumber: '+12015550123', email: 'private@example.com', participationStatus: 'active' });
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const handlers = createHandlers({ db, admin: { firestore: { FieldValue: { serverTimestamp: () => 'server-time' } } }, HttpsError, enforceRateLimit: async () => {} });
  const request = { auth: { uid: 'phone-auth-alice', token: { phone_number: '+12015550123', firebase: { sign_in_provider: 'phone' } } }, data: { groupId: GROUP_ID, date, subtask: 'morning', slot: 0, action: 'join' } };
  return { values, handlers, request, date };
}

test('callable resolves existing volunteer by verified phone, ignoring a client-supplied volunteer ID', async () => {
  const { values, handlers, request, date } = fixture();
  request.data.volunteerId = 'someone-else';
  await handlers.signup(request);
  const task = values.get('tasks/' + taskId(DEFINITIONS[0], date));
  assert.deepEqual(task.assignedVolunteers, ['offline-alice']);
  assert.equal(values.has('volunteers/phone-auth-alice'), false);
  await assert.rejects(() => handlers.signup({ ...request, auth: { uid: 'bob', token: { phone_number: '+12015550124', firebase: { sign_in_provider: 'phone' } } }, data: { ...request.data, action: 'remove' } }), /only your own/);
  await handlers.signup({ ...request, data: { ...request.data, action: 'remove' } });
  assert.deepEqual(values.get('tasks/' + taskId(DEFINITIONS[0], date)).assignedVolunteers, []);
});
test('public roster returns names but no volunteer IDs, phones or emails', async () => {
  const { handlers, request, values, date } = fixture();
  await handlers.signup(request);
  const publicView = await handlers.get({ data: { groupId: GROUP_ID, date } });
  const text = JSON.stringify(publicView);
  assert.ok(text.includes('Alice'));
  for (const privateValue of ['+12015550123', 'private@example.com', 'offline-alice', 'phone-auth-alice']) assert.ok(!text.includes(privateValue));
  assert.equal(publicView.subtasks[0].slots[0].mine, false);
  const ownView = await handlers.get(request); assert.equal(ownView.subtasks[0].slots[0].mine, true);
  assert.equal(values.size, 7);
});
test('new phone-only volunteers need a name and do not get automatic messaging consent', async () => {
  const { handlers, request, values } = fixture();
  request.auth = { uid: 'bob', token: { phone_number: '+12015550124', firebase: { sign_in_provider: 'phone' } } };
  await assert.rejects(() => handlers.signup(request), /Enter your name/);
  await handlers.signup({ ...request, data: { ...request.data, name: 'Bob' } });
  const profile = values.get('volunteers/bob');
  assert.equal(profile.name, 'Bob'); assert.equal(profile.email, ''); assert.equal(profile.whatsappOptIn, false); assert.equal(profile.whatsappOptOutAt, 'server-time');
});
test('duplicate or inactive profiles and unauthorized callers cannot change signup', async () => {
  const { handlers, request, values } = fixture();
  await assert.rejects(() => handlers.signup({ data: request.data }), /Verify your phone/);
  values.set('volunteers/duplicate', { name: 'Other Alice', phoneNumber: '+12015550123' });
  await assert.rejects(() => handlers.signup(request), /More than one/);
  values.delete('volunteers/duplicate'); values.get('volunteers/offline-alice').participationStatus = 'inactive';
  await assert.rejects(() => handlers.signup(request), /inactive/);
});

test('five subtasks have the requested times, roles, and capacities', () => {
  assert.deepEqual(DEFINITIONS.map(item => item.slots.length), [5, 1, 1, 1, 3]);
  assert.deepEqual(DEFINITIONS.map(item => item.hour), [5, 12, 15, 16, 18]);
  assert.equal(DEFINITIONS.reduce((sum, item) => sum + item.slots.length, 0), 11);
});
test('Sunday times stay Eastern through daylight-saving changes', () => {
  assert.equal(easternStart('2026-11-29', 5).toISOString(), '2026-11-29T10:00:00.000Z');
  assert.equal(easternStart('2026-11-29', 18).toISOString(), '2026-11-29T23:00:00.000Z');
  assert.equal(easternStart('2027-03-07', 5).toISOString(), '2027-03-07T10:00:00.000Z');
  assert.equal(easternStart('2027-03-14', 5).toISOString(), '2027-03-14T09:00:00.000Z');
  assert.equal(easternStart('2027-11-07', 18).toISOString(), '2027-11-07T23:00:00.000Z');
  for (const date of ['2026-11-28', '2026-02-30', 'invalid']) assert.throws(() => easternStart(date, 5));
  assert.notEqual(taskId(DEFINITIONS[0], '2026-11-29'), taskId(DEFINITIONS[0], '2026-12-06'));
});
test('a typed phone, email login, or missing authentication cannot authorize signup changes', () => {
  assert.throws(() => verifiedPhone({ data: { phone: '+12015550123' } }));
  assert.throws(() => verifiedPhone({ auth: { uid: 'a', token: { phone_number: '+12015550123', firebase: { sign_in_provider: 'password' } } } }));
  assert.equal(verifiedPhone({ auth: { uid: 'a', token: { phone_number: '+12015550123', firebase: { sign_in_provider: 'phone' } } } }), '+12015550123');
});
test('signups are idempotent, capacity-safe, and allow only self-removal', () => {
  const definition = DEFINITIONS[1]; const empty = { assignedVolunteers: [], serviceAssignments: {} };
  const joined = changeSignup(empty, definition, 'alice', 0, 'join');
  assert.deepEqual(joined, { assignedVolunteers: ['alice'], serviceAssignments: { 0: 'alice' } });
  assert.deepEqual(changeSignup(joined, definition, 'alice', 0, 'join'), joined);
  assert.throws(() => changeSignup(joined, definition, 'bob', 0, 'join'));
  assert.throws(() => changeSignup(joined, definition, 'bob', 0, 'remove'));
  assert.deepEqual(changeSignup(joined, definition, 'alice', 0, 'remove'), empty);
  assert.deepEqual(empty.assignedVolunteers, []);
});
test('invalid slots/actions and multiple roles in the same subtask are rejected', () => {
  const task = { assignedVolunteers: ['alice'], serviceAssignments: { 0: 'alice' } };
  for (const index of [-1, 5, 0.5, '0']) assert.throws(() => changeSignup(task, DEFINITIONS[0], 'bob', index, 'join'));
  assert.throws(() => changeSignup(task, DEFINITIONS[0], 'alice', 1, 'join'));
  assert.throws(() => changeSignup(task, DEFINITIONS[0], 'bob', 1, 'delete-all'));
});
test('admin-assigned people count toward capacity and stale roles are not exposed as occupied', () => {
  assert.deepEqual(changeSignup({ assignedVolunteers: ['alice'], serviceAssignments: {} }, DEFINITIONS[1], 'alice', -1, 'remove'), { assignedVolunteers: [], serviceAssignments: {} });
  assert.throws(() => changeSignup({ assignedVolunteers: ['alice'], serviceAssignments: {} }, DEFINITIONS[1], 'bob', -1, 'remove'));
  assert.throws(() => changeSignup({ assignedVolunteers: ['alice'], serviceAssignments: {} }, DEFINITIONS[1], 'bob', 0, 'join'));
  assert.deepEqual(changeSignup({ assignedVolunteers: [], serviceAssignments: { 0: 'removed-person' } }, DEFINITIONS[1], 'bob', 0, 'join'), { assignedVolunteers: ['bob'], serviceAssignments: { 0: 'bob' } });
});
