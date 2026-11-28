import { taskEventLink } from './taskEventLink';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../config/firebase';
import { normalizePhoneNumber } from './phone';
import { validateReminderHours } from './reminderValidation';
import { assertTaskStartNotPast } from './taskDateTime';
export {
  MAX_REMINDERS_PER_TASK,
  MIN_REMINDER_LEAD_HOURS,
  MIN_REMINDER_SPACING_HOURS,
  validateReminderHours,
} from './reminderValidation';
import {
  Announcement,
  EventFeedbackRecord,
  HourLog,
  NotificationChannel,
  Reminder,
  RecurrenceFrequency,
  SentMessage,
  TaskStatus,
  TempleEvent,
  VolunteerProfile,
  VolunteerTask,
  effectiveTaskStatus,
  normalizeEvent,
  normalizeTask,
  normalizeVolunteer,
  firestoreTimestampToDate,
} from './types';

export interface FundraisingEntry {
  reconciliationCode?: string;
  id: string;
  firstName: string;
  lastName: string;
  type: 'pledge' | 'loan' | 'donation';
  amount: number;
  comments: string;
}

export interface FundraisingCampaign {
  eventId: string;
  dashboardName: string;
  spotlightThreshold: number;
  spotlightGapSeconds: number;
  targetAmount: number;
  startingCurrentAmount: number;
  entries: FundraisingEntry[];
  updatedBy?: string;
  locked?: boolean;
  lockedAt?: Date | null;
  lockedBy?: string;
}

export function subscribeFundraisingCampaign(
  eventId: string,
  cb: (campaign: FundraisingCampaign | null) => void,
  onError?: (error: Error) => void
) {
  return onSnapshot(doc(db, 'fundraisingCampaigns', eventId), (snapshot) => {
    if (!snapshot.exists()) return cb(null);
    const data = snapshot.data();
    cb({
      eventId,
      dashboardName: String(data.dashboardName || ''),
      spotlightThreshold: Number(data.spotlightThreshold) > 0 ? Number(data.spotlightThreshold) : 15000,
      spotlightGapSeconds: Number(data.spotlightGapSeconds) >= 0 ? Number(data.spotlightGapSeconds) : 18,
      targetAmount: Number(data.targetAmount) || 0,
      startingCurrentAmount: Number(data.startingCurrentAmount) || 0,
      entries: Array.isArray(data.entries) ? data.entries.map((entry: any) => ({
        id: String(entry.id || ''),
        firstName: String(entry.firstName || ''),
        lastName: String(entry.lastName || ''),
        type: ['pledge', 'loan', 'donation'].includes(entry.type) ? entry.type : 'donation',
        amount: Number(entry.amount) || 0,
        comments: String(entry.comments || ''), reconciliationCode: String(entry.reconciliationCode || ''),
      })) : [],
      updatedBy: data.updatedBy || undefined,
      locked: data.locked === true,
      lockedAt: data.lockedAt ? firestoreTimestampToDate(data.lockedAt) : null,
      lockedBy: data.lockedBy || undefined,
    });
  }, (error) => onError?.(error));
}

export async function setFundraisingCampaignLock(eventId: string, locked: boolean): Promise<void> {
  const call = httpsCallable<{ eventId: string; locked: boolean }, { locked: boolean }>(functions, 'setFundraisingCampaignLock');
  await call({ eventId, locked });
}

export async function saveFundraisingCampaign(campaign: FundraisingCampaign): Promise<void> {
  await setDoc(doc(db, 'fundraisingCampaigns', campaign.eventId), {
    eventId: campaign.eventId,
    dashboardName: campaign.dashboardName.trim(),
    spotlightThreshold: Math.max(1, campaign.spotlightThreshold),
    spotlightGapSeconds: Math.max(0, campaign.spotlightGapSeconds),
    targetAmount: Math.max(0, campaign.targetAmount),
    startingCurrentAmount: Math.max(0, campaign.startingCurrentAmount),
    entries: campaign.entries.map((entry) => ({
      id: entry.id,
      firstName: entry.firstName.trim(),
      lastName: entry.lastName.trim(),
      type: entry.type,
      amount: Math.max(0, entry.amount),
      comments: entry.comments.trim(),
      ...(entry.reconciliationCode ? { reconciliationCode: entry.reconciliationCode } : {}),
    })),
    updatedBy: campaign.updatedBy || null,
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export async function createEvent(input: {
  name: string;
  date?: Date | null;
  endDate?: Date | null;
  allDay?: boolean;
  owner?: string;
  description?: string;
  location?: string;
  color?: string;
  status?: TempleEvent['status'];
  whatsappReminderEnabled?: boolean;
  reminderHoursBefore?: number[];
  createdBy?: string;
}): Promise<string> {
  if (input.date) assertTaskStartNotPast(input.date);
  const ref = await addDoc(collection(db, 'events'), {
    name: input.name.trim(),
    date: input.date ? Timestamp.fromDate(input.date) : null,
    endDate: input.endDate ? Timestamp.fromDate(input.endDate) : null,
    allDay: input.allDay === true,
    owner: (input.owner || '').trim(),
    description: (input.description || '').trim(),
    location: (input.location || '').trim(),
    color: input.color || '#2f7d32',
    status: input.status || 'planned',
    createdBy: input.createdBy || null,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateEventCalendarFields(
  eventId: string,
  fields: Partial<Pick<TempleEvent, 'name' | 'date' | 'endDate' | 'allDay' | 'owner' | 'description' | 'location' | 'color' | 'status'>>
): Promise<void> {
  if (fields.date !== undefined) assertTaskStartNotPast(fields.date);
  const payload: Record<string, any> = { updatedAt: serverTimestamp() };
  if (typeof fields.name === 'string' && fields.name.trim()) payload.name = fields.name.trim();
  if (fields.date instanceof Date) payload.date = Timestamp.fromDate(fields.date);
  if (fields.endDate instanceof Date) payload.endDate = Timestamp.fromDate(fields.endDate);
  if (fields.endDate === undefined && Object.prototype.hasOwnProperty.call(fields, 'endDate')) payload.endDate = null;
  if (typeof fields.allDay === 'boolean') payload.allDay = fields.allDay;
  if (typeof fields.owner === 'string') payload.owner = fields.owner.trim();
  if (typeof fields.description === 'string') payload.description = fields.description.trim();
  if (typeof fields.location === 'string') payload.location = fields.location.trim();
  if (typeof fields.color === 'string') payload.color = fields.color;
  if (fields.status) payload.status = fields.status;
  if (fields.date !== undefined) payload.reminderVersion = increment(1);
  await updateDoc(doc(db, 'events', eventId), payload);
}

export function subscribeEvents(cb: (e: TempleEvent[]) => void, onError?: (error: Error) => void) {
  const q = query(collection(db, 'events'), orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.filter((d) => d.data().deleted !== true).map((d) => normalizeEvent(d.id, d.data())));
  }, onError);
}

export async function getEvents(): Promise<TempleEvent[]> {
  const snap = await getDocs(collection(db, 'events'));
  return snap.docs.filter((d) => d.data().deleted !== true).map((d) => normalizeEvent(d.id, d.data()));
}

// ---------------------------------------------------------------------------
// Volunteers
// ---------------------------------------------------------------------------

export async function getVolunteers(): Promise<VolunteerProfile[]> {
  const snap = await getDocs(collection(db, 'volunteers'));
  return snap.docs.filter((d) => d.data().deleted !== true).map((d) => normalizeVolunteer(d.id, d.data()));
}

export function subscribeVolunteers(cb: (v: VolunteerProfile[]) => void, onError?: (error: Error) => void) {
  return onSnapshot(collection(db, 'volunteers'), (snap) => {
    cb(snap.docs.filter((d) => d.data().deleted !== true).map((d) => normalizeVolunteer(d.id, d.data())));
  }, onError);
}

export async function getVolunteer(uid: string): Promise<VolunteerProfile | null> {
  const d = await getDoc(doc(db, 'volunteers', uid));
  return d.exists() ? normalizeVolunteer(d.id, d.data()) : null;
}

export interface VolunteerInput {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  whatsappOptIn?: boolean;
  skills?: string[];
  availability?: string[];
}

/** Admin-created volunteer (no auth account; id is auto-generated). */
export async function createVolunteer(input: VolunteerInput): Promise<string> {
  const phoneNumber = normalizePhoneNumber(input.phoneNumber, true);
  const ref = await addDoc(collection(db, 'volunteers'), {
    ...buildVolunteerDoc({ ...input, phoneNumber }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    joinedDate: serverTimestamp(),
  });
  return ref.id;
}

/** Self-registered volunteer whose doc id equals their auth uid. */
export async function createVolunteerProfile(uid: string, input: VolunteerInput): Promise<void> {
  const whatsappOptIn = input.whatsappOptIn !== false;
  await setDoc(doc(db, 'volunteers', uid), {
    ...buildVolunteerDoc({ ...input, whatsappOptIn }),
    whatsappOptIn,
    whatsappOptInAt: whatsappOptIn ? serverTimestamp() : null,
    whatsappOptOutAt: null,
    whatsappOptInSource: whatsappOptIn ? 'self' : null,
    participationStatus: whatsappOptIn && Boolean(input.phoneNumber) ? 'active' : 'inactive',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    joinedDate: serverTimestamp(),
  });
}

/** Admin-created profile linked to a Firebase Authentication invitation. */
export async function createInvitedVolunteerProfile(
  uid: string,
  input: VolunteerInput,
  whatsappOptIn: boolean
): Promise<void> {
  const phoneNumber = normalizePhoneNumber(input.phoneNumber, true);
  await setDoc(doc(db, 'volunteers', uid), {
    ...buildVolunteerDoc({ ...input, phoneNumber }),
    notificationPrefs: { whatsapp: whatsappOptIn, email: true },
    whatsappOptIn,
    whatsappOptInAt: whatsappOptIn ? serverTimestamp() : null,
    whatsappOptOutAt: whatsappOptIn ? null : serverTimestamp(),
    whatsappOptInSource: whatsappOptIn ? 'admin-confirmed' : null,
    invitationStatus: 'invited',
    participationStatus: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    joinedDate: serverTimestamp(),
  });
}

export async function recordInvitationSent(uid: string): Promise<void> {
  await setDoc(
    doc(db, 'volunteers', uid),
    {
      invitationLastSentAt: serverTimestamp(),
      invitationSendCount: increment(1),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function createOfflineVolunteer(input: VolunteerInput): Promise<string> {
  const call = httpsCallable<VolunteerInput, { volunteerId: string }>(functions, 'createOfflineVolunteer');
  const result = await call(input);
  return result.data.volunteerId;
}

export async function assertVolunteerPhoneAvailable(phoneNumber: string, excludeUid = ''): Promise<void> {
  const normalizedPhone = normalizePhoneNumber(phoneNumber, true);
  const call = httpsCallable<{ phoneNumber: string; excludeUid: string }, { available: boolean }>(
    functions,
    'assertVolunteerPhoneAvailable'
  );
  await call({ phoneNumber: normalizedPhone, excludeUid });
}

export async function beginVolunteerSignup(
  phoneNumber: string,
  email: string
): Promise<{ existingProfile: boolean; inviteSent?: boolean; recentlySent?: boolean }> {
  const call = httpsCallable<
    { phoneNumber: string; email: string },
    { existingProfile: boolean; inviteSent?: boolean; recentlySent?: boolean }
  >(functions, 'beginVolunteerSignup');
  const result = await call({ phoneNumber: normalizePhoneNumber(phoneNumber, true), email: email.trim().toLowerCase() });
  return result.data;
}

export interface PortalInviteSettings {
  enabled: boolean;
  templateName: string;
  language: string;
}

export function subscribePortalInviteSettings(cb: (settings: PortalInviteSettings) => void) {
  return onSnapshot(doc(db, 'notificationSettings', 'portalInvitations'), (snapshot) => {
    const data = snapshot.data();
    cb({ enabled: data?.enabled === true, templateName: data?.templateName || 'volunteer_portal_invite_v1', language: data?.language || 'en' });
  });
}

export async function setPortalInviteSending(enabled: boolean): Promise<void> {
  const call = httpsCallable<{ enabled: boolean }, { enabled: boolean }>(functions, 'setPortalInviteSending');
  await call({ enabled });
}

export async function sendPortalInvites(volunteerIds?: string[]): Promise<{ attempted: number; sent: number; failed: number }> {
  const call = httpsCallable<{ volunteerIds?: string[] }, { attempted: number; sent: number; failed: number }>(functions, 'sendPortalInvites');
  const result = await call(volunteerIds ? { volunteerIds } : {});
  return result.data;
}

function buildVolunteerDoc(input: VolunteerInput) {
  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  return {
    firstName,
    lastName,
    name: `${firstName} ${lastName}`.trim(),
    email: input.email.trim().toLowerCase(),
    phoneNumber: normalizePhoneNumber(input.phoneNumber),
    skills: input.skills || [],
    availability: input.availability || [],
    notificationPrefs: { whatsapp: input.whatsappOptIn !== false, email: true },
    totalHours: 0,
  };
}

export async function updateVolunteer(
  uid: string,
  data: Partial<VolunteerProfile>
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (data.firstName !== undefined) payload.firstName = data.firstName;
  if (data.lastName !== undefined) payload.lastName = data.lastName;
  if (data.email !== undefined) payload.email = data.email.trim().toLowerCase();
  if (data.phoneNumber !== undefined) {
    payload.phoneNumber = normalizePhoneNumber(data.phoneNumber);
  }
  if (data.skills !== undefined) payload.skills = data.skills;
  if (data.availability !== undefined) payload.availability = data.availability;
  if (data.notificationPrefs !== undefined) {
    payload.notificationPrefs = data.notificationPrefs;
    payload.whatsappOptIn = data.notificationPrefs.whatsapp;
    payload.whatsappOptInAt = data.notificationPrefs.whatsapp ? serverTimestamp() : null;
    payload.whatsappOptOutAt = data.notificationPrefs.whatsapp ? null : serverTimestamp();
    payload.whatsappOptInSource = data.notificationPrefs.whatsapp ? 'self' : null;
    payload.participationStatus = data.notificationPrefs.whatsapp ? 'active' : 'inactive';
  }
  if (data.invitationStatus !== undefined) payload.invitationStatus = data.invitationStatus;
  if (data.firstName !== undefined || data.lastName !== undefined) {
    payload.name = `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim();
  }
  await setDoc(doc(db, 'volunteers', uid), payload, { merge: true });
}

/**
 * Import volunteers from parsed CSV rows. Expected columns:
 * firstName, lastName, email, phone. Skips rows with a duplicate email.
 * Returns { added, skipped }.
 */
export async function bulkImportVolunteers(
  rows: VolunteerInput[]
): Promise<{ added: number; skipped: number }> {
  const existing = await getVolunteers();
  const existingEmails = new Set(existing.map((v) => v.email.toLowerCase()));
  let added = 0;
  let skipped = 0;
  for (const row of rows) {
    const email = (row.email || '').trim().toLowerCase();
    if (
      !row.firstName?.trim() ||
      !row.lastName?.trim() ||
      !email ||
      !row.phoneNumber?.trim() ||
      existingEmails.has(email)
    ) {
      skipped += 1;
      continue;
    }
    try {
      await createVolunteer(row);
      existingEmails.add(email);
      added += 1;
    } catch {
      skipped += 1;
    }
  }
  return { added, skipped };
}

export async function deleteVolunteerProfile(uid: string): Promise<void> {
  // Used only to roll back a failed invitation before it becomes user data.
  await deleteDoc(doc(db, 'volunteers', uid));
}

export type TrashCollection =
  | 'volunteers' | 'events' | 'eventMeetings' | 'eventTemplates'
  | 'eventFeedback' | 'eventActionItems' | 'hourLogs' | 'announcements' | 'admins' | 'costEntries';

export interface TrashRecord {
  id: string;
  collection: TrashCollection;
  label: string;
  deletedAt?: Date;
  deletedBy?: string;
}

const trashCollections: TrashCollection[] = [
  'volunteers', 'events', 'eventMeetings', 'eventTemplates',
  'eventFeedback', 'eventActionItems', 'hourLogs', 'announcements', 'admins', 'costEntries',
];

function trashLabel(collectionName: TrashCollection, id: string, data: Record<string, any>) {
  if (collectionName === 'volunteers') return data.name || data.email || id;
  if (collectionName === 'admins') return data.email || id;
  if (collectionName === 'eventFeedback') return `Feedback for ${data.eventName || data.eventId || 'event'}`;
  if (collectionName === 'hourLogs') return `${data.volunteerName || 'Volunteer'} hours`;
  if (collectionName === 'costEntries') return data.description || `${data.category || 'Other'} cost`;
  return data.title || data.name || id;
}

/** Subscribe to every non-task object moved to Trash. */
export function subscribeDeletedRecords(cb: (records: TrashRecord[]) => void) {
  const byCollection = new Map<TrashCollection, TrashRecord[]>();
  const publish = () => cb(Array.from(byCollection.values()).flat().sort((a, b) =>
    (b.deletedAt?.getTime() || 0) - (a.deletedAt?.getTime() || 0)
  ));
  const unsubs = trashCollections.map((collectionName) => onSnapshot(
    query(collection(db, collectionName), where('deleted', '==', true)),
    (snap) => {
      byCollection.set(collectionName, snap.docs.map((item) => ({
        id: item.id,
        collection: collectionName,
        label: trashLabel(collectionName, item.id, item.data()),
        deletedAt: item.data().deletedAt ? firestoreTimestampToDate(item.data().deletedAt) : undefined,
        deletedBy: item.data().deletedBy || undefined,
      })));
      publish();
    }
  ));
  return () => unsubs.forEach((unsubscribe) => unsubscribe());
}

/** Admin soft-delete. Owner-only rules protect restoring and permanent deletion. */
export async function trashRecord(collectionName: TrashCollection, id: string, deletedBy?: string) {
  const payload: Record<string, any> = {
    deleted: true,
    deletedAt: serverTimestamp(),
    deletedBy: deletedBy || null,
    updatedAt: serverTimestamp(),
  };
  if (collectionName === 'volunteers') payload.participationStatus = 'inactive';
  if (collectionName === 'admins') payload.isAdmin = false;
  await updateDoc(doc(db, collectionName, id), payload);
}

export async function restoreTrashRecord(record: TrashRecord) {
  const payload: Record<string, any> = {
    deleted: false,
    deletedAt: null,
    deletedBy: null,
    updatedAt: serverTimestamp(),
  };
  if (record.collection === 'volunteers') payload.participationStatus = 'active';
  if (record.collection === 'admins') payload.isAdmin = true;
  await updateDoc(doc(db, record.collection, record.id), payload);
}

export async function permanentlyDeleteTrashRecord(record: TrashRecord) {
  await deleteDoc(doc(db, record.collection, record.id));
}

/** Securely delete another user's Auth account and remove/anonymize their data. */
export async function deleteVolunteerAccount(uid: string): Promise<void> {
  const removeAccount = httpsCallable<{ uid: string }, { deleted: boolean }>(functions, 'deleteVolunteerAccount');
  await removeAccount({ uid });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

/**
 * Subscribe to tasks within a bounded window so a multi-year recurring series
 * never loads thousands of docs into the dashboards. Defaults: from 7 days ago
 * up to `aheadWeeks` in the future. Volunteers/admin browse the near horizon;
 * far-future occurrences still exist and become visible as the window rolls.
 */
export function subscribeTasks(
  cb: (t: VolunteerTask[]) => void,
  aheadWeeks = 26,
  backWeeks = 4,
  onError?: (error: Error) => void
) {
  const from = Timestamp.fromDate(new Date(Date.now() - backWeeks * 7 * 86400_000));
  const to = Timestamp.fromDate(new Date(Date.now() + aheadWeeks * 7 * 86400_000));
  const q = query(
    collection(db, 'tasks'),
    where('startDateTime', '>=', from),
    where('startDateTime', '<=', to),
    orderBy('startDateTime', 'asc')
  );
  return onSnapshot(q, (snap) => {
    cb(snap.docs.filter((d) => d.data().deleted !== true).map((d) => normalizeTask(d.id, d.data())));
  }, onError);
}

export function subscribeDeletedTasks(cb: (tasks: VolunteerTask[]) => void) {
  const q = query(collection(db, 'tasks'), where('deleted', '==', true));
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => normalizeTask(d.id, d.data())).sort((a, b) =>
      (b.deletedAt?.getTime() || 0) - (a.deletedAt?.getTime() || 0)
    ));
  });
}

export async function getTasks(): Promise<VolunteerTask[]> {
  const snap = await getDocs(query(collection(db, 'tasks'), orderBy('startDateTime', 'asc')));
  return snap.docs.filter((d) => d.data().deleted !== true).map((d) => normalizeTask(d.id, d.data()));
}

export async function getTask(taskId: string): Promise<VolunteerTask | null> {
  const snapshot = await getDoc(doc(db, 'tasks', taskId));
  if (!snapshot.exists() || snapshot.data().deleted === true) return null;
  return normalizeTask(snapshot.id, snapshot.data());
}

/**
 * Fetch past tasks (started before now), most recent first, for the History
 * view. Bounded by `limitCount` to stay light on reads.
 */
export async function getPastTasks(limitCount = 300): Promise<VolunteerTask[]> {
  const now = Timestamp.fromDate(new Date());
  const snap = await getDocs(
    query(
      collection(db, 'tasks'),
      where('startDateTime', '<', now),
      orderBy('startDateTime', 'desc'),
      limit(limitCount)
    )
  );
  return snap.docs.filter((d) => d.data().deleted !== true).map((d) => normalizeTask(d.id, d.data()));
}

/** Complete task history used only by the Owner's monthly value reports. */
export async function getReportingTasks(): Promise<VolunteerTask[]> {
  const snap = await getDocs(query(collection(db, 'tasks'), orderBy('startDateTime', 'asc')));
  return snap.docs.filter((item) => item.data().deleted !== true).map((item) => normalizeTask(item.id, item.data()));
}

export interface TaskInput {
  title: string;
  description?: string;
  startDateTime: Date;
  endDateTime?: Date | null;
  location?: string;
  skillsNeeded?: string[];
  volunteersNeeded: number;
  openForSignup: boolean;
  recurrence: RecurrenceFrequency;
  reminderHoursBefore: number[];
  /** How many weeks ahead to generate occurrences for a recurring task. */
  horizonWeeks?: number;
  eventId?: string;
  eventName?: string;
  createdBy?: string;
}

// Safety cap: never generate more than this many occurrence docs in one call.
// The scheduled job tops up the rest over time (see reminder-sender).
export const MAX_OCCURRENCES_PER_CREATE = 750;
export const DEFAULT_HORIZON_WEEKS = 52;

/** Advance a date by one recurrence step. */
export function advanceDate(date: Date, frequency: RecurrenceFrequency): Date | null {
  const next = new Date(date);
  if (frequency === 'daily') next.setDate(next.getDate() + 1);
  else if (frequency === 'weekly') next.setDate(next.getDate() + 7);
  else if (frequency === 'monthly') next.setMonth(next.getMonth() + 1);
  else return null;
  return next;
}

/**
 * Build the base document for one occurrence. Occurrence docs use a
 * deterministic id (`seriesId_<startMillis>`) so top-up runs never duplicate.
 */
function occurrenceDoc(input: TaskInput, seriesId: string, start: Date, index: number) {
  const durationMs = input.endDateTime
    ? input.endDateTime.getTime() - input.startDateTime.getTime()
    : 0;
  return {
    title: input.title.trim(),
    description: (input.description || '').trim(),
    eventId: input.eventId || null,
    eventName: input.eventName || null,
    startDateTime: Timestamp.fromDate(start),
    endDateTime: durationMs ? Timestamp.fromDate(new Date(start.getTime() + durationMs)) : null,
    location: (input.location || '').trim(),
    skillsNeeded: input.skillsNeeded || [],
    volunteersNeeded: input.volunteersNeeded,
    assignedVolunteers: [],
    openForSignup: true,
    status: 'open' as TaskStatus,
    recurrence: input.recurrence,
    seriesId,
    occurrenceIndex: index,
    reminderHoursBefore: input.reminderHoursBefore,
    createdBy: input.createdBy || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/**
 * Create a task. For a one-off (recurrence 'none') it's a single doc. For a
 * recurring task it generates dated occurrences up to the horizon (capped), each
 * independently assignable. Returns the seriesId (or single task id).
 */
export async function createTask(input: TaskInput): Promise<string> {
  assertTaskStartNotPast(input.startDateTime);
  input = { ...input, reminderHoursBefore: validateReminderHours(input.reminderHoursBefore) };
  if (input.eventId && input.recurrence === 'none') {
    const call = httpsCallable<Record<string, unknown>, { taskId: string }>(functions, 'createEventTask');
    const result = await call({
      title: input.title, description: input.description || '', eventId: input.eventId,
      eventName: input.eventName || '', startMillis: input.startDateTime.getTime(),
      endMillis: input.endDateTime?.getTime() ?? null, location: input.location || '',
      skillsNeeded: input.skillsNeeded || [], volunteersNeeded: input.volunteersNeeded,
      reminderHoursBefore: input.reminderHoursBefore,
    });
    return result.data.taskId;
  }
  if (input.recurrence === 'none') {
    const ref = await addDoc(collection(db, 'tasks'), {
      ...occurrenceDoc(input, '', input.startDateTime, 0),
      seriesId: null,
    });
    return ref.id;
  }

  // Recurring: seriesId is the id of the first occurrence.
  const seriesId = doc(collection(db, 'tasks')).id;
  const horizonWeeks = Math.max(1, input.horizonWeeks || DEFAULT_HORIZON_WEEKS);
  const horizonEnd = new Date(input.startDateTime.getTime() + horizonWeeks * 7 * 86400_000);

  const dates: Date[] = [];
  let cursor: Date | null = new Date(input.startDateTime);
  while (cursor && cursor <= horizonEnd && dates.length < MAX_OCCURRENCES_PER_CREATE) {
    dates.push(cursor);
    cursor = advanceDate(cursor, input.recurrence);
  }

  // Firestore batches are limited to 500 writes; chunk accordingly.
  for (let i = 0; i < dates.length; i += 450) {
    const batch = writeBatch(db);
    const slice = dates.slice(i, i + 450);
    slice.forEach((start, j) => {
      const index = i + j;
      const id = index === 0 ? seriesId : `${seriesId}_${start.getTime()}`;
      batch.set(doc(db, 'tasks', id), occurrenceDoc(input, seriesId, start, index));
    });
    await batch.commit();
  }

  return seriesId;
}

export async function updateTaskStatus(taskId: string, status: TaskStatus): Promise<void> {
  await updateDoc(doc(db, 'tasks', taskId), { status, updatedAt: serverTimestamp() });
}

/** Move a volunteer-created task to Trash. Security rules verify ownership. */
export async function trashOwnTask(taskId: string, volunteerId: string): Promise<void> {
  void volunteerId;
  const call = httpsCallable<{ taskId: string; scope: SeriesScope }, { batchId: string; affected: number }>(functions, 'trashTask');
  await call({ taskId, scope: 'one' });
}

async function resolveTaskEventLink(eventId: string | null | undefined) {
  if (!eventId) return taskEventLink(eventId);
  if (!/^[\w-]{1,180}$/.test(eventId)) throw new Error('Invalid event selection.');
  const event = await getDoc(doc(db, 'events', eventId));
  return taskEventLink(eventId, event.exists() ? { name: String(event.data().name || '') } : undefined);
}

export interface TaskManagementFields {
  eventId?: string | null;
  title?: string;
  description?: string;
  startDateTime?: Date;
  endDateTime?: Date | null;
  location?: string;
  volunteersNeeded?: number;
  openForSignup?: boolean;
  reminderHoursBefore?: number[];
}

/** Update the allow-listed fields proposed by the AI management preview. */
export async function updateTaskManagementFields(
  taskId: string,
  fields: TaskManagementFields
): Promise<void> {
  if (fields.startDateTime !== undefined) assertTaskStartNotPast(fields.startDateTime);
  const patch: Record<string, any> = { updatedAt: serverTimestamp(), ...await resolveTaskEventLink(fields.eventId) };
  if (typeof fields.title === 'string' && fields.title.trim()) patch.title = fields.title.trim();
  if (typeof fields.description === 'string') patch.description = fields.description.trim();
  if (fields.startDateTime instanceof Date && !Number.isNaN(fields.startDateTime.getTime())) {
    patch.startDateTime = Timestamp.fromDate(fields.startDateTime);
  }
  if (fields.endDateTime === null) patch.endDateTime = null;
  else if (fields.endDateTime instanceof Date && !Number.isNaN(fields.endDateTime.getTime())) {
    patch.endDateTime = Timestamp.fromDate(fields.endDateTime);
  }
  if (typeof fields.location === 'string') patch.location = fields.location.trim();
  if (typeof fields.volunteersNeeded === 'number' && Number.isFinite(fields.volunteersNeeded)) {
    patch.volunteersNeeded = Math.max(1, Math.floor(fields.volunteersNeeded));
  }
  patch.openForSignup = true;
  if (Array.isArray(fields.reminderHoursBefore)) {
    patch.reminderHoursBefore = validateReminderHours(fields.reminderHoursBefore);
  }
  if (fields.startDateTime !== undefined || fields.reminderHoursBefore !== undefined) {
    patch.reminderVersion = increment(1);
  }
  await updateDoc(doc(db, 'tasks', taskId), patch);
}

/** Apply manual edits to one task or to this and all future occurrences. */
export async function updateTaskManagementFieldsScoped(
  task: VolunteerTask,
  fields: TaskManagementFields,
  scope: SeriesScope
): Promise<void> {
  if (fields.startDateTime !== undefined) assertTaskStartNotPast(fields.startDateTime);
  if (!task.seriesId || scope === 'one') {
    if (fields.volunteersNeeded !== undefined && fields.volunteersNeeded < task.assignedVolunteers.length) {
      throw new Error(`Volunteers needed cannot be below the ${task.assignedVolunteers.length} already assigned.`);
    }
    await updateTaskManagementFields(task.id, fields);
    return;
  }

  const occurrences = await seriesOccurrences(task.seriesId);
  const cutoff = task.startDateTime.getTime();
  const targets = occurrences.filter((item) => {
    const data = item.data();
    const start = data.startDateTime?.toDate?.()?.getTime?.() ?? 0;
    return data.deleted !== true && start >= cutoff;
  });
  if (fields.volunteersNeeded !== undefined) {
    const overCapacity = targets.find((item) => (item.data().assignedVolunteers || []).length > fields.volunteersNeeded!);
    if (overCapacity) throw new Error('The new volunteer count is below the number already assigned on one or more future dates.');
  }

  const newSelectedStart = fields.startDateTime || task.startDateTime;
  const eventLink = await resolveTaskEventLink(fields.eventId);
  const startDelta = fields.startDateTime ? fields.startDateTime.getTime() - task.startDateTime.getTime() : 0;
  const newDuration = fields.endDateTime instanceof Date
    ? fields.endDateTime.getTime() - newSelectedStart.getTime()
    : null;

  for (let i = 0; i < targets.length; i += 400) {
    const batch = writeBatch(db);
    targets.slice(i, i + 400).forEach((item) => {
      const data = item.data();
      const originalStart: Date = data.startDateTime.toDate();
      const shiftedStart = new Date(originalStart.getTime() + startDelta);
      const patch: Record<string, any> = { updatedAt: serverTimestamp(), ...eventLink };
      if (typeof fields.title === 'string' && fields.title.trim()) patch.title = fields.title.trim();
      if (typeof fields.description === 'string') patch.description = fields.description.trim();
      if (typeof fields.location === 'string') patch.location = fields.location.trim();
      if (typeof fields.volunteersNeeded === 'number') patch.volunteersNeeded = Math.max(1, Math.floor(fields.volunteersNeeded));
      patch.openForSignup = true;
      if (Array.isArray(fields.reminderHoursBefore)) patch.reminderHoursBefore = validateReminderHours(fields.reminderHoursBefore);
      if (fields.startDateTime) patch.startDateTime = Timestamp.fromDate(shiftedStart);
      if (fields.endDateTime === null) patch.endDateTime = null;
      else if (newDuration !== null) patch.endDateTime = Timestamp.fromDate(new Date(shiftedStart.getTime() + newDuration));
      if (fields.startDateTime !== undefined || fields.reminderHoursBefore !== undefined) patch.reminderVersion = increment(1);
      batch.update(item.ref, patch);
    });
    await batch.commit();
  }
}

export async function deleteTask(taskId: string): Promise<void> {
  await deleteDoc(doc(db, 'tasks', taskId));
}

export type SeriesScope = 'one' | 'future';

/** All occurrences in a series (by seriesId), fetched fresh. */
async function seriesOccurrences(seriesId: string) {
  const snap = await getDocs(query(collection(db, 'tasks'), where('seriesId', '==', seriesId)));
  return snap.docs;
}

/**
 * Delete a recurring occurrence. scope 'one' deletes just this date; 'future'
 * deletes this date and all later occurrences in the series.
 */
export async function trashTaskScoped(
  task: VolunteerTask,
  scope: SeriesScope,
  deletedBy?: string
): Promise<{ batchId: string; affected: number }> {
  void deletedBy;
  const call = httpsCallable<{ taskId: string; scope: SeriesScope }, { batchId: string; affected: number }>(functions, 'trashTask');
  const result = await call({ taskId: task.id, scope });
  return result.data;
}

export async function restoreDeletedTaskBatch(batchId: string): Promise<void> {
  const snap = await getDocs(query(collection(db, 'tasks'), where('deletedBatchId', '==', batchId)));
  const seriesIds = new Set<string>();
  snap.docs.forEach((item) => { if (item.data().seriesId) seriesIds.add(item.data().seriesId); });
  for (let i = 0; i < snap.docs.length; i += 450) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 450).forEach((item) => batch.update(item.ref, {
      deleted: false, deletedAt: null, deletedBy: null, deletedBatchId: null, deletedScope: null,
      updatedAt: serverTimestamp(),
    }));
    await batch.commit();
  }
  for (const seriesId of Array.from(seriesIds)) {
    const marker = doc(db, 'taskSeries', seriesId);
    const markerSnap = await getDoc(marker);
    if (markerSnap.data()?.deletedBatchId === batchId) await deleteDoc(marker);
  }
}

export async function permanentlyDeleteTaskBatch(batchId: string): Promise<void> {
  const snap = await getDocs(query(collection(db, 'tasks'), where('deletedBatchId', '==', batchId)));
  for (let i = 0; i < snap.docs.length; i += 450) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 450).forEach((item) => batch.delete(item.ref));
    await batch.commit();
  }
}

/** Change status on one occurrence or this-and-future occurrences. */
export async function updateTaskStatusScoped(
  task: VolunteerTask,
  status: TaskStatus,
  scope: SeriesScope
): Promise<void> {
  if (!task.seriesId || scope === 'one') {
    await updateTaskStatus(task.id, status);
    return;
  }
  const docs = await seriesOccurrences(task.seriesId);
  const cutoff = task.startDateTime.getTime();
  const targets = docs.filter((d) => {
    const start = d.data().startDateTime?.toDate?.()?.getTime?.() ?? 0;
    return start >= cutoff;
  });
  for (let i = 0; i < targets.length; i += 450) {
    const batch = writeBatch(db);
    targets.slice(i, i + 450).forEach((d) =>
      batch.update(d.ref, { status, updatedAt: serverTimestamp() })
    );
    await batch.commit();
  }
}

export interface TaskEditableFields {
  title: string;
  description?: string;
  location?: string;
  volunteersNeeded: number;
  skillsNeeded: string[];
  openForSignup: boolean;
  reminderHoursBefore: number[];
}

/** Edit fields on one occurrence or this-and-future occurrences (times unchanged). */
export async function updateTaskDetailsScoped(
  task: VolunteerTask,
  fields: TaskEditableFields,
  scope: SeriesScope
): Promise<void> {
  const payload = {
    title: fields.title.trim(),
    description: (fields.description || '').trim(),
    location: (fields.location || '').trim(),
    volunteersNeeded: fields.volunteersNeeded,
    skillsNeeded: fields.skillsNeeded,
    openForSignup: fields.openForSignup,
    reminderHoursBefore: fields.reminderHoursBefore,
    updatedAt: serverTimestamp(),
  };
  if (!task.seriesId || scope === 'one') {
    await updateDoc(doc(db, 'tasks', task.id), payload);
    return;
  }
  const docs = await seriesOccurrences(task.seriesId);
  const cutoff = task.startDateTime.getTime();
  const targets = docs.filter((d) => {
    const start = d.data().startDateTime?.toDate?.()?.getTime?.() ?? 0;
    return start >= cutoff;
  });
  for (let i = 0; i < targets.length; i += 450) {
    const batch = writeBatch(db);
    targets.slice(i, i + 450).forEach((d) => batch.update(d.ref, payload));
    await batch.commit();
  }
}

export interface TaskSeriesGroup {
  seriesId: string | null;
  title: string;
  recurrence: RecurrenceFrequency;
  occurrences: VolunteerTask[];
}

/** Group tasks into series (single tasks become their own one-item group). */
export function groupTasksBySeries(tasks: VolunteerTask[]): TaskSeriesGroup[] {
  const groups = new Map<string, TaskSeriesGroup>();
  for (const task of tasks) {
    const key = task.recurrence !== 'none' && task.seriesId ? task.seriesId : `single:${task.id}`;
    if (!groups.has(key)) {
      groups.set(key, {
        seriesId: task.seriesId || null,
        title: task.title,
        recurrence: task.recurrence,
        occurrences: [],
      });
    }
    groups.get(key)!.occurrences.push(task);
  }
  const result = Array.from(groups.values());
  result.forEach((g) =>
    g.occurrences.sort((a, b) => a.startDateTime.getTime() - b.startDateTime.getTime())
  );
  // Sort groups by their earliest upcoming occurrence.
  result.sort(
    (a, b) => a.occurrences[0].startDateTime.getTime() - b.occurrences[0].startDateTime.getTime()
  );
  return result;
}

/**
 * Add a volunteer to a task, enforcing capacity in a transaction. Also queues
 * reminders for that volunteer. Used by both admin-assign and self-signup.
 */
export async function assignVolunteerToTask(
  task: VolunteerTask,
  volunteer: VolunteerProfile
): Promise<void> {
  const taskStatus = effectiveTaskStatus(task);
  if (taskStatus === 'cancelled' || taskStatus === 'completed') {
    throw new Error(`Volunteers cannot be assigned to a ${taskStatus} task.`);
  }
  if (
    volunteer.whatsappOptIn !== true ||
    volunteer.participationStatus === 'inactive' ||
    !volunteer.phoneNumber
  ) {
    throw new Error('This volunteer is inactive until WhatsApp reminders and a phone number are enabled.');
  }
  const taskRef = doc(db, 'tasks', task.id);

  await runTransaction(db, async (tx) => {
    const fresh = await tx.get(taskRef);
    if (!fresh.exists()) throw new Error('Task no longer exists.');
    const data = fresh.data();
    const freshStart = firestoreTimestampToDate(data.startDateTime);
    if (data.deleted === true || data.openForSignup === false
      || data.status === 'cancelled' || data.status === 'completed' || freshStart <= new Date()) {
      throw new Error('Signup is closed for this task.');
    }
    const assigned: string[] = Array.isArray(data.assignedVolunteers)
      ? data.assignedVolunteers
      : [];
    if (assigned.includes(volunteer.uid)) return; // already signed up
    if (assigned.length >= (data.volunteersNeeded || 1)) {
      throw new Error('This task is already full.');
    }
    tx.update(taskRef, {
      assignedVolunteers: arrayUnion(volunteer.uid),
      updatedAt: serverTimestamp(),
    });
  });

  await queueRemindersForAssignment(task, volunteer);
}

export async function removeVolunteerFromTask(
  task: VolunteerTask,
  volunteerId: string
): Promise<void> {
  const taskRef = doc(db, 'tasks', task.id);
  await runTransaction(db, async (tx) => {
    const fresh = await tx.get(taskRef);
    if (!fresh.exists()) return;
    const data = fresh.data();
    const assigned: string[] = Array.isArray(data.assignedVolunteers)
      ? data.assignedVolunteers
      : [];
    tx.update(taskRef, {
      assignedVolunteers: arrayRemove(volunteerId),
      updatedAt: serverTimestamp(),
    });
  });
}

export interface VolunteerDirectoryEntry {
  uid: string;
  name: string;
}

export async function getVolunteerDirectory(purpose: 'task' | 'department' = 'task'): Promise<VolunteerDirectoryEntry[]> {
  const call = httpsCallable<{ purpose: 'task' | 'department' }, { volunteers: VolunteerDirectoryEntry[] }>(functions, 'getVolunteerDirectory');
  const result = await call({ purpose });
  return result.data.volunteers;
}

export async function manageVolunteerTaskAssignment(
  taskId: string,
  volunteerId: string,
  action: 'add' | 'remove'
): Promise<void> {
  const call = httpsCallable<{ taskId: string; volunteerId: string; action: 'add' | 'remove' }, { updated: boolean }>(functions, 'manageVolunteerTaskAssignment');
  await call({ taskId, volunteerId, action });
}

// ---------------------------------------------------------------------------
// Reminders (write-only from client; consumed by the scheduled sender)
// ---------------------------------------------------------------------------

/**
 * NOTE: Firestore rules make `reminders` server-only, so the client cannot write
 * them directly. Reminders are generated by the Firebase scheduled sender, which
 * scans tasks + assignments and computes due reminders. This function is kept
 * as the single definition of "which reminders a given assignment implies" so
 * the sender and any future Cloud Function share the same logic.
 */
export function computeRemindersForAssignment(
  task: VolunteerTask,
  volunteer: VolunteerProfile
): Omit<Reminder, 'id' | 'createdAt' | 'status'>[] {
  const reminders: Omit<Reminder, 'id' | 'createdAt' | 'status'>[] = [];
  const channels: NotificationChannel[] = [];
  if (volunteer.notificationPrefs.whatsapp && volunteer.phoneNumber) channels.push('whatsapp');
  if (volunteer.notificationPrefs.email && volunteer.email) channels.push('email');

  const hoursList = task.reminderHoursBefore.length ? task.reminderHoursBefore : [];
  for (const hours of hoursList) {
    const sendAt = new Date(task.startDateTime.getTime() - hours * 3600 * 1000);
    for (const channel of channels) {
      reminders.push({
        taskId: task.id,
        volunteerId: volunteer.uid,
        channel,
        destination: channel === 'whatsapp' ? volunteer.phoneNumber : volunteer.email,
        message: `Reminder: "${task.title}" on ${task.startDateTime.toLocaleString()}${
          task.location ? ` at ${task.location}` : ''
        }.`,
        templateParams: [
          volunteer.firstName || volunteer.name,
          task.title,
          task.startDateTime.toLocaleString(),
          task.location || 'the temple',
        ],
        sendAt,
      });
    }
  }
  return reminders;
}

/**
 * The client cannot write reminders (server-only). This is a no-op placeholder
 * kept so callers read clearly; the actual queueing is done server-side by the
 * Firebase scheduled sender which recomputes from tasks + assignments each run.
 */
async function queueRemindersForAssignment(
  _task: VolunteerTask,
  _volunteer: VolunteerProfile
): Promise<void> {
  // Intentionally empty: reminders are generated server-side. See
  // reminder-sender/ and computeRemindersForAssignment above.
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

export async function createAnnouncement(
  input: Omit<Announcement, 'id' | 'createdAt'>
): Promise<string> {
  const ref = await addDoc(collection(db, 'announcements'), {
    ...input,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export function subscribeAnnouncements(cb: (a: Announcement[]) => void) {
  const q = query(collection(db, 'announcements'), orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snap) => {
    cb(
      snap.docs.filter((d) => d.data().deleted !== true).map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Announcement, 'id' | 'createdAt'>),
        createdAt: firestoreTimestampToDate(d.data().createdAt),
      }))
    );
  });
}

// ---------------------------------------------------------------------------
// Hour tracking (check-in / check-out)
// ---------------------------------------------------------------------------

export async function checkIn(task: VolunteerTask, volunteer: VolunteerProfile): Promise<string> {
  const ref = await addDoc(collection(db, 'hourLogs'), {
    taskId: task.id,
    volunteerId: volunteer.uid,
    volunteerName: volunteer.name,
    checkIn: serverTimestamp(),
    checkOut: null,
    hours: null,
  });
  return ref.id;
}

export async function checkOut(logId: string, checkInTime: Date): Promise<number> {
  const now = new Date();
  const hours = Math.round(((now.getTime() - checkInTime.getTime()) / 3600000) * 100) / 100;
  const logSnap = await getDoc(doc(db, 'hourLogs', logId));
  await updateDoc(doc(db, 'hourLogs', logId), {
    checkOut: serverTimestamp(),
    hours,
  });
  const volunteerId = logSnap.data()?.volunteerId;
  if (volunteerId) {
    await updateDoc(doc(db, 'volunteers', volunteerId), { totalHours: increment(hours) });
  }
  return hours;
}

export async function getHourLogs(): Promise<HourLog[]> {
  const snap = await getDocs(collection(db, 'hourLogs'));
  return snap.docs.filter((d) => d.data().deleted !== true).map((d) => {
    const data = d.data();
    return {
      id: d.id,
      taskId: data.taskId,
      volunteerId: data.volunteerId,
      volunteerName: data.volunteerName,
      checkIn: firestoreTimestampToDate(data.checkIn),
      checkOut: data.checkOut ? firestoreTimestampToDate(data.checkOut) : undefined,
      hours: typeof data.hours === 'number' ? data.hours : undefined,
    };
  });
}

/** Recent reminder delivery outcomes for the admin analytics dashboard. */
export async function getSentMessages(limitCount = 1000): Promise<SentMessage[]> {
  const snap = await getDocs(
    query(collection(db, 'sentMessages'), orderBy('sentAt', 'desc'), limit(limitCount))
  );
  return snap.docs.filter((d) => d.data().deleted !== true).map((d) => {
    const data = d.data();
    return {
      id: d.id,
      reminderId: data.reminderId || undefined,
      taskId: data.taskId || undefined,
      volunteerId: data.volunteerId,
      channel: data.channel,
      destination: data.destination || '',
      status: data.status,
      providerId: data.providerId || undefined,
      failureReason: data.failureReason || undefined,
      skipReason: data.skipReason || undefined,
      billingCategory: data.billingCategory || undefined,
      estimatedCostUsd: typeof data.estimatedCostUsd === 'number' ? data.estimatedCostUsd : undefined,
      sentAt: firestoreTimestampToDate(data.sentAt),
      acceptedAt: data.acceptedAt ? firestoreTimestampToDate(data.acceptedAt) : undefined,
      deliveredAt: data.deliveredAt ? firestoreTimestampToDate(data.deliveredAt) : undefined,
      readAt: data.readAt ? firestoreTimestampToDate(data.readAt) : undefined,
      failedAt: data.failedAt ? firestoreTimestampToDate(data.failedAt) : undefined,
      webhookReceivedAt: data.webhookReceivedAt ? firestoreTimestampToDate(data.webhookReceivedAt) : undefined,
      failureCode: data.failureCode || undefined,
    } as SentMessage;
  });
}

export interface WhatsAppNotificationSettings {
  paused: boolean;
  pauseReason?: string;
  pausedAt?: Date;
  pausedBy?: string;
  resumedAt?: Date;
  resumedBy?: string;
}

export function subscribeWhatsAppNotificationSettings(cb: (settings: WhatsAppNotificationSettings) => void) {
  return onSnapshot(doc(db, 'notificationSettings', 'whatsapp'), (snapshot) => {
    const data = snapshot.data();
    cb({
      paused: data?.paused === true,
      pauseReason: data?.pauseReason || undefined,
      pausedAt: data?.pausedAt ? firestoreTimestampToDate(data.pausedAt) : undefined,
      pausedBy: data?.pausedBy || undefined,
      resumedAt: data?.resumedAt ? firestoreTimestampToDate(data.resumedAt) : undefined,
      resumedBy: data?.resumedBy || undefined,
    });
  });
}

export async function setWhatsAppPaused(paused: boolean, actorId: string, pauseReason?: string) {
  await setDoc(doc(db, 'notificationSettings', 'whatsapp'), {
    paused,
    pauseReason: paused ? (pauseReason?.trim() || 'Paused by Owner') : null,
    ...(paused
      ? { pausedAt: serverTimestamp(), pausedBy: actorId }
      : { resumedAt: serverTimestamp(), resumedBy: actorId }),
    updatedAt: serverTimestamp(),
    updatedBy: actorId,
  }, { merge: true });
}

export type CostCategory = 'whatsapp' | 'sms' | 'firebase' | 'email' | 'ai_api'
  | 'software' | 'food_supplies' | 'rental_printing' | 'transport_reimbursement' | 'other';

export interface CostEntry {
  id: string;
  category: CostCategory;
  description: string;
  amountUsd: number;
  incurredAt: Date;
  eventId?: string;
  vendor?: string;
  notes?: string;
  status: 'estimated' | 'confirmed';
  recurring: boolean;
  source: 'manual' | 'imported';
  createdBy?: string;
}

export function subscribeCostEntries(cb: (entries: CostEntry[]) => void) {
  return onSnapshot(query(collection(db, 'costEntries'), orderBy('incurredAt', 'desc')), (snap) => {
    cb(snap.docs.filter((item) => item.data().deleted !== true).map((item) => {
      const data = item.data();
      return {
        id: item.id, category: data.category, description: data.description || '',
        amountUsd: typeof data.amountUsd === 'number' ? data.amountUsd : 0,
        incurredAt: firestoreTimestampToDate(data.incurredAt), eventId: data.eventId || undefined,
        vendor: data.vendor || undefined, notes: data.notes || undefined,
        status: data.status === 'confirmed' ? 'confirmed' : 'estimated',
        recurring: data.recurring === true, source: data.source === 'imported' ? 'imported' : 'manual',
        createdBy: data.createdBy || undefined,
      } as CostEntry;
    }));
  });
}

export async function createCostEntry(input: Omit<CostEntry, 'id' | 'source'>) {
  await addDoc(collection(db, 'costEntries'), {
    ...input, description: input.description.trim(), vendor: (input.vendor || '').trim(),
    notes: (input.notes || '').trim(), eventId: input.eventId || null,
    incurredAt: Timestamp.fromDate(input.incurredAt), source: 'manual',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
}

export async function confirmCostEntry(id: string) {
  await updateDoc(doc(db, 'costEntries', id), { status: 'confirmed', updatedAt: serverTimestamp() });
}

export interface AuditLog {
  id: string;
  event: 'login' | 'activity';
  actorId: string;
  email: string;
  role: 'owner' | 'admin' | 'volunteer' | 'system';
  occurredAt: Date;
  category?: string;
  action?: string;
  summary?: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  changedFields?: string[];
  source?: string;
  userAgent?: string;
  platform?: string;
  timezone?: string;
}

export interface AppValueReport {
  id: string;
  month: string;
  generatedAt?: Date;
  volunteerHourlyValue: number;
  adminHourlyValue: number;
  manualMinutesPerReminder: number;
  eventsSupported: number;
  tasksScheduled: number;
  completedTasks: number;
  requiredPositions: number;
  assignedPositions: number;
  staffingRate: number;
  volunteerHours: number;
  attendedSessions: number;
  expectedAttendance: number;
  attendanceRate: number;
  newVolunteers: number;
  remindersDelivered: number;
  reminderFailures: number;
  whatsappCost: number;
  adminHoursSaved: number;
  volunteerServiceValue: number;
  adminTimeValue: number;
  totalValue: number;
  netValue: number;
}

export async function getAppValueReports(): Promise<AppValueReport[]> {
  const snap = await getDocs(query(collection(db, 'appValueReports'), orderBy('month', 'desc')));
  return snap.docs.map((item) => {
    const data = item.data();
    return {
      id: item.id,
      ...data,
      generatedAt: data.generatedAt ? firestoreTimestampToDate(data.generatedAt) : undefined,
    } as AppValueReport;
  });
}

export async function saveAppValueReport(report: Omit<AppValueReport, 'id' | 'generatedAt'>): Promise<void> {
  await setDoc(doc(db, 'appValueReports', report.month), {
    ...report,
    generatedAt: serverTimestamp(),
  });
}

/** Record a verified successful login. Audit writes are append-only. */
export async function recordLoginAudit(
  actorId: string,
  email: string,
  role: AuditLog['role']
): Promise<void> {
  await addDoc(collection(db, 'auditLogs'), {
    event: 'login',
    actorId,
    // Firestore rules compare this value with the authenticated Firebase
    // email. Preserve Firebase's exact value so mixed-case legacy accounts
    // are audited instead of having the write rejected.
    email: email.trim(),
    role,
    occurredAt: serverTimestamp(),
    userAgent: navigator.userAgent.slice(0, 500),
    platform: navigator.platform || '',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  });
}

/** Owner-only immutable application activity history. */
export async function getAuditLogs(limitCount = 5000): Promise<AuditLog[]> {
  const snap = await getDocs(query(collection(db, 'auditLogs'), orderBy('occurredAt', 'desc'), limit(limitCount)));
  return snap.docs.map((item) => {
    const data = item.data();
    return {
      id: item.id,
      event: data.event === 'activity' ? 'activity' : 'login',
      actorId: data.actorId || '',
      email: data.email || '',
      role: data.role === 'owner' ? 'owner' : data.role === 'admin' ? 'admin' : data.role === 'system' ? 'system' : 'volunteer',
      occurredAt: firestoreTimestampToDate(data.occurredAt),
      category: data.category || (data.event === 'login' ? 'Authentication' : 'Other'),
      action: data.action || (data.event === 'login' ? 'user.login' : ''),
      summary: data.summary || (data.event === 'login' ? 'Successful verified login' : ''),
      targetType: data.targetType || undefined,
      targetId: data.targetId || undefined,
      targetLabel: data.targetLabel || undefined,
      changedFields: Array.isArray(data.changedFields) ? data.changedFields : [],
      source: data.source || undefined,
      userAgent: data.userAgent || undefined,
      platform: data.platform || undefined,
      timezone: data.timezone || undefined,
    };
  });
}

/** Event feedback counts/text metadata used for aggregate comparisons. */
export async function getEventFeedbackRecords(): Promise<EventFeedbackRecord[]> {
  const snap = await getDocs(collection(db, 'eventFeedback'));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      eventId: data.eventId || '',
      volunteerId: data.volunteerId || '',
      feedbackText: data.feedbackText || data.comments || '',
      anonymous: data.anonymous === true,
      submittedAt: data.submittedAt ? firestoreTimestampToDate(data.submittedAt) : undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// Admin bootstrap
// ---------------------------------------------------------------------------

export interface AdminAccess {
  uid: string;
  email: string;
  role: 'owner' | 'admin';
  createdAt?: Date;
}

export function subscribeAdmins(cb: (admins: AdminAccess[]) => void) {
  return onSnapshot(collection(db, 'admins'), (snap) => {
    cb(snap.docs
      .filter((item) => item.data().isAdmin === true && item.data().deleted !== true)
      .map((item) => ({
        uid: item.id,
        email: item.data().email || '',
        role: (item.data().role === 'owner' || item.data().bootstrap === true ? 'owner' : 'admin') as AdminAccess['role'],
        createdAt: item.data().createdAt ? firestoreTimestampToDate(item.data().createdAt) : undefined,
      }))
      .sort((a, b) => a.role === b.role ? a.email.localeCompare(b.email) : a.role === 'owner' ? -1 : 1));
  });
}

export async function grantAdminAccess(volunteer: VolunteerProfile, grantedBy: string): Promise<void> {
  await setDoc(doc(db, 'admins', volunteer.uid), {
    isAdmin: true,
    role: 'admin',
    email: volunteer.email.trim().toLowerCase(),
    createdAt: serverTimestamp(),
    grantedBy,
  });
}

export async function revokeAdminAccess(uid: string, removedBy?: string): Promise<void> {
  await trashRecord('admins', uid, removedBy);
}
