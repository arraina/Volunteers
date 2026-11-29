import { getApps, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { firebaseConfig } from '../config/firebase';

let session: ReturnType<typeof initializeSession> | undefined;
function initializeSession() {
  const existing = getApps().find(app => app.name === 'weekly-service-phone');
  const app = existing || initializeApp(firebaseConfig, 'weekly-service-phone');
  if (!existing) initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(process.env.REACT_APP_FIREBASE_APP_CHECK_SITE_KEY || '6Lc_nN4tAAAAANTcJSDLinCKTjQYfss9YvqbRIvW'), isTokenAutoRefreshEnabled: true });
  return { auth: getAuth(app), functions: getFunctions(app, 'us-central1') };
}
export const weeklyServiceSession = () => session || (session = initializeSession());
export interface WeeklyService {
  groupId: string; title: string; date: string; firstDate: string; ownName: string;
  subtasks: Array<{ key: string; title: string; startsAt: string; capacity: number; filled: number; available: boolean; slots: Array<{ label: string; name: string; mine: boolean }>; additionalNames: string[]; additionalMine?: boolean }>;
}
export async function loadWeeklyService(date: string): Promise<WeeklyService> {
  const call = httpsCallable<{ groupId: string; date: string }, WeeklyService>(weeklyServiceSession().functions, 'getWeeklyService');
  return (await call({ groupId: 'sunday-deity-services', date })).data;
}
export async function updateWeeklySignup(input: { date: string; subtask: string; slot: number; action: 'join' | 'remove'; name: string; whatsappConsent: boolean }): Promise<void> {
  const call = httpsCallable(weeklyServiceSession().functions, 'signupWeeklyService');
  await call({ ...input, groupId: 'sunday-deity-services' });
}
export function upcomingSunday(now = new Date()): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(part => [part.type, part.value]));
  const key = `${parts.year}-${parts.month}-${parts.day}`;
  const day = new Date(`${key}T12:00:00Z`); day.setUTCDate(day.getUTCDate() + (7 - day.getUTCDay()) % 7);
  return day.toISOString().slice(0, 10);
}
