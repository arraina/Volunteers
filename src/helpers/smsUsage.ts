import { collection, getDocs, limit, orderBy, query, startAfter, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db } from '../config/firebase';

export interface SmsDailyUsage {
  id: string; day: string; allowedAttempts: number; blockedAttempts: number;
  estimatedCostUsd: number; unpricedAttempts: number;
}
export const SMS_COST_NOTE = 'Pre-send estimates, not confirmed delivery or billing. +1 numbers assume US/Canada at $0.01 per allowed attempt; no daily free allowance is deducted. Other destinations are unpriced. Firebase may reject an attempt after this check.';
export async function getSmsDailyUsage(): Promise<SmsDailyUsage[]> {
  const snapshot = await getDocs(query(collection(db, 'smsDailyUsage'), orderBy('day', 'desc'), limit(2000)));
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as SmsDailyUsage));
}
export async function getSmsAuditPage(cursor?: QueryDocumentSnapshot<DocumentData>) {
  return getDocs(query(collection(db, 'smsAuditLogs'), orderBy('occurredAt', 'desc'),
    ...(cursor ? [startAfter(cursor)] : []), limit(50)));
}
