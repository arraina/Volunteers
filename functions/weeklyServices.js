const DEFINITIONS = [
  { key: 'morning', title: 'Morning dressing', hour: 5, slots: ['Small GN', 'Big GN', 'Sri SRLH', 'Sri Nathji', 'Srila Prabhupada'] },
  { key: 'raj-bhoga', title: 'Raj bhoga Arati', hour: 12, slots: ['Arati'] },
  { key: 'dhup', title: 'Dhup Arti', hour: 15, slots: ['Arti'] },
  { key: 'sandhya', title: 'Sandhya Arti', hour: 16, slots: ['Arti'] },
  { key: 'evening', title: 'Evening dressing', hour: 18, slots: ['Small GN', 'Big GN', 'Sri SRLH'] },
];
const GROUP_ID = 'sunday-deity-services';

function easternStart(date, hour) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choose a Sunday date.');
  const base = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(base.getTime()) || base.toISOString().slice(0, 10) !== date || base.getUTCDay() !== 0) throw new Error('Choose a valid Sunday date.');
  let value = Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00Z`);
  const target = value;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
    const shown = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    const correction = target - shown; value += correction; if (!correction) break;
  }
  return new Date(value);
}
const taskId = (definition, date) => `${GROUP_ID}_${definition.key}_${easternStart(date, definition.hour).getTime()}`;
const normalize = value => { const digits = String(value || '').replace(/\D/g, ''); return digits.length === 10 ? '+1' + digits : '+' + digits; };
function verifiedPhone(request) {
  const token = request.auth?.token;
  if (!request.auth?.uid || token?.firebase?.sign_in_provider !== 'phone' || !/^\+[1-9]\d{7,14}$/.test(token?.phone_number || '')) throw new Error('Verify your phone number by SMS before changing a signup.');
  return token.phone_number;
}
function changeSignup(task, definition, volunteerId, slotIndex, action) {
  if (!Number.isInteger(slotIndex) || slotIndex < (action === 'remove' ? -1 : 0) || slotIndex >= definition.slots.length || !['join', 'remove'].includes(action)) throw new Error('Choose a valid service slot and action.');
  const assigned = [...new Set(task.assignedVolunteers || [])];
  const assignments = Object.fromEntries(Object.entries(task.serviceAssignments || {}).filter(([key, id]) => /^\d+$/.test(key) && Number(key) < definition.slots.length && assigned.includes(id)));
  const key = String(slotIndex);
  if (action === 'remove') {
    if (slotIndex === -1 && assigned.includes(volunteerId) && !Object.values(assignments).includes(volunteerId)) return { serviceAssignments: assignments, assignedVolunteers: assigned.filter(id => id !== volunteerId) };
    if (assignments[key] !== volunteerId) throw new Error('You can remove only your own signup.');
    delete assignments[key];
    return { serviceAssignments: assignments, assignedVolunteers: assigned.filter(id => id !== volunteerId) };
  }
  if (assignments[key] === volunteerId) return { serviceAssignments: assignments, assignedVolunteers: assigned };
  if (assignments[key]) throw new Error('This slot has just been taken. Refresh and choose another slot.');
  if (Object.values(assignments).includes(volunteerId)) throw new Error('You are already signed up for another role in this subtask.');
  if (!assigned.includes(volunteerId) && assigned.length >= definition.slots.length) throw new Error('This subtask is full.');
  assignments[key] = volunteerId;
  return { serviceAssignments: assignments, assignedVolunteers: assigned.includes(volunteerId) ? assigned : [...assigned, volunteerId] };
}

function createHandlers({ db, admin, HttpsError, enforceRateLimit }) {
  const fail = message => new HttpsError('failed-precondition', message);
  async function context(request) {
    if (request.data?.groupId !== GROUP_ID) throw new HttpsError('not-found', 'Service group not found.');
    const date = String(request.data?.date || '');
    try { easternStart(date, 5); } catch (error) { throw fail(error.message); }
    const group = await db.doc(`weeklyServiceGroups/${GROUP_ID}`).get();
    if (!group.exists || group.data().active !== true) throw new HttpsError('not-found', 'This service signup is not available yet.');
    if (date < group.data().firstDate || easternStart(date, 5).getTime() > Date.now() + 27 * 7 * 86400000) throw fail('Choose a Sunday within the next six months.');
    return { date, group: group.data() };
  }
  // Match phone ownership to an existing profile; never claim an email account.
  async function findProfile(phone, transaction) {
    const query = db.collection('volunteers').where('phoneNumber', '==', phone);
    const result = transaction ? await transaction.get(query) : await query.get();
    const candidates = result.docs.filter(doc => doc.data().deleted !== true);
    if (result.docs.length && !candidates.length) throw fail('This volunteer profile was removed. Please contact an administrator.');
    if (candidates.length > 1) throw fail('More than one volunteer profile uses this phone. Please ask an administrator to resolve it.');
    const profile = candidates[0];
    if (profile?.data().participationStatus === 'inactive') throw fail('Your volunteer profile is inactive. Please contact an administrator.');
    return profile;
  }
  async function get(request) {
    await enforceRateLimit(request, 'serviceRead');
    const { date, group } = await context(request);
    let own;
    if (request.auth?.token?.firebase?.sign_in_provider === 'phone') own = await findProfile(verifiedPhone(request));
    const snapshots = await db.getAll(...DEFINITIONS.map(definition => db.doc(`tasks/${taskId(definition, date)}`)));
    const ids = [...new Set(snapshots.flatMap(doc => doc.data()?.assignedVolunteers || []))];
    const profiles = ids.length ? await db.getAll(...ids.map(id => db.doc(`volunteers/${id}`))) : [];
    const names = new Map(profiles.map(doc => [doc.id, doc.data()?.name || [doc.data()?.firstName, doc.data()?.lastName].filter(Boolean).join(' ') || 'Volunteer']));
    return { groupId: GROUP_ID, title: group.title, firstDate: group.firstDate, date, ownName: own?.data()?.name || '', subtasks: DEFINITIONS.map((definition, index) => {
      const candidate = snapshots[index].data();
      const data = candidate?.serviceGroupId === GROUP_ID && candidate?.serviceSubtaskKey === definition.key ? candidate : undefined;
      const startsAt = data?.startDateTime?.toDate?.() || easternStart(date, definition.hour);
      const assigned = data?.assignedVolunteers || [];
      const assignments = Object.fromEntries(Object.entries(data?.serviceAssignments || {}).filter(([, id]) => assigned.includes(id)));
      return { key: definition.key, title: definition.title, startsAt: startsAt.toISOString(), capacity: definition.slots.length, filled: assigned.length, available: Boolean(data && !data.deleted && data.status !== 'cancelled' && data.openForSignup !== false && startsAt > new Date()), slots: definition.slots.map((label, slot) => ({ label, name: assignments[String(slot)] ? names.get(assignments[String(slot)]) || 'Volunteer' : '', mine: Boolean(own && assignments[String(slot)] === own.id) })), additionalNames: assigned.filter(id => !Object.values(assignments).includes(id)).map(id => names.get(id) || 'Volunteer'), additionalMine: Boolean(own && assigned.includes(own.id) && !Object.values(assignments).includes(own.id)) };
    }) };
  }
  async function signup(request) {
    let phone; try { phone = verifiedPhone(request); } catch (error) { throw new HttpsError('unauthenticated', error.message); }
    await enforceRateLimit(request, 'serviceSignup');
    const { date } = await context(request);
    const definition = DEFINITIONS.find(item => item.key === request.data?.subtask);
    if (!definition) throw fail('Choose a valid subtask.');
    const ref = db.doc(`tasks/${taskId(definition, date)}`);
    const action = request.data?.action; const slot = request.data?.slot;
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(ref);
      const existing = await findProfile(phone, transaction);
      const profileRef = existing?.ref || db.doc(`volunteers/${request.auth.uid}`);
      if (!existing) { const occupied = await transaction.get(profileRef); if (occupied.exists) throw fail('Please contact an administrator to connect your phone profile.'); }
      const data = snapshot.data();
      if (!data || data.serviceGroupId !== GROUP_ID || data.serviceSubtaskKey !== definition.key || data.deleted || data.status === 'cancelled' || data.openForSignup === false || (data.startDateTime?.toDate?.() || easternStart(date, definition.hour)) <= new Date()) throw fail('Signup changes are closed for this subtask.');
      let patch; try { patch = changeSignup(data, definition, profileRef.id, slot, action); } catch (error) { throw fail(error.message); }
      if (!existing) {
        if (action !== 'join') throw fail('You do not have a signup to remove.');
        const name = String(request.data?.name || '').trim(); if (!name || name.length > 100 || /[\r\n<>]/.test(name)) throw fail('Enter your name (up to 100 characters).');
        transaction.create(profileRef, { name, firstName: name, lastName: '', phoneNumber: phone, email: '', skills: [], availability: [], totalHours: 0, participationStatus: 'active', portalRegistrationStatus: 'unclaimed', notificationPrefs: { whatsapp: request.data.whatsappConsent === true, email: false }, whatsappOptIn: request.data.whatsappConsent === true, ...(request.data.whatsappConsent === true ? { whatsappOptInAt: admin.firestore.FieldValue.serverTimestamp(), whatsappOptInSource: 'self', whatsappOptOutAt: null } : { whatsappOptOutAt: admin.firestore.FieldValue.serverTimestamp() }), createdBy: request.auth.uid, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(), joinedDate: admin.firestore.FieldValue.serverTimestamp() });
      } else if (action === 'join' && request.data.whatsappConsent === true && existing.data().whatsappOptIn !== true) {
        transaction.update(profileRef, { whatsappOptIn: true, 'notificationPrefs.whatsapp': true, whatsappOptInSource: 'self', whatsappOptInAt: admin.firestore.FieldValue.serverTimestamp(), whatsappOptOutAt: null, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: request.auth.uid });
      }
      transaction.update(ref, { ...patch, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: request.auth.uid });
    });
    return { updated: true };
  }
  return { get, signup };
}
module.exports = { DEFINITIONS, GROUP_ID, easternStart, taskId, normalize, verifiedPhone, changeSignup, createHandlers };
