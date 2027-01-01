import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { signInWithPopup } from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import type { MemoryItem } from './types';

export const MEMORIES_COLLECTION = 'memories';
export const FIRESTORE_MEMORY_UPDATED_EVENT = 'rani:firestore-memory-updated';
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const VALID_CATS = new Set(['profile', 'preference', 'project', 'instruction']);

function sanitizeDocId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return VALID_ID_RE.test(cleaned) ? cleaned : `mem_${Date.now()}`;
}

function toIsoString(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function getTodayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface FirestoreFailureInfo {
  code: string;
  reason: string;
}

export interface VerifiedMemorySaveResult {
  ok: boolean;
  id: string;
  path: string;
  savedValue: string;
  readBackValue: string | null;
  count?: number;
  date?: string;
  errorCode?: string;
  errorReason?: string;
}

export function parseFirestoreFailure(err: unknown): FirestoreFailureInfo {
  if (err && typeof err === 'object') {
    const anyErr = err as { code?: unknown; message?: unknown };
    const rawMsg = typeof anyErr.message === 'string' ? anyErr.message : String(err);
    // Unwrap JSON produced by handleFirestoreError()
    if (rawMsg.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawMsg) as { error?: string; operationType?: string; path?: string };
        const inner = String(parsed.error || rawMsg);
        const codeMatch = inner.match(/\(([a-z0-9/-]+)\)/i) || inner.match(/\b(permission-denied|unauthenticated|unavailable|deadline-exceeded|resource-exhausted|not-found|invalid-argument|failed-precondition)\b/i);
        const code =
          (typeof anyErr.code === 'string' && anyErr.code) ||
          (codeMatch ? codeMatch[1] : 'firestore/write-failed');
        return { code, reason: inner };
      } catch {
        // fall through
      }
    }
    if (typeof anyErr.code === 'string' && anyErr.code) {
      return { code: anyErr.code, reason: rawMsg };
    }
    const codeMatch = rawMsg.match(/\b(permission-denied|unauthenticated|unavailable|deadline-exceeded|resource-exhausted|not-found|invalid-argument|failed-precondition)\b/i);
    return {
      code: codeMatch ? codeMatch[1] : 'firestore/error',
      reason: rawMsg || 'Unknown Firestore error.',
    };
  }
  return { code: 'firestore/unknown', reason: String(err || 'Unknown Firestore error.') };
}

export function emitFirestoreMemoryUpdate(rows: MemoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(FIRESTORE_MEMORY_UPDATED_EVENT, {
        detail: { count: rows.length, memories: rows },
      }),
    );
  } catch {
    // Non-fatal in environments without CustomEvent
  }
}

export async function signInFirebaseForMemory() {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function listFirestoreMemories(uid: string): Promise<MemoryItem[]> {
  try {
    const q = query(
      collection(db, MEMORIES_COLLECTION),
      where('ownerId', '==', uid),
      limit(200),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const cat = String(data.category || 'preference');
        return {
          id: String(data.id || d.id),
          userId: String(data.ownerId || uid),
          key: String(data.key || ''),
          value: String(data.value || ''),
          category: (VALID_CATS.has(cat) ? cat : 'preference') as MemoryItem['category'],
          approved: Boolean(data.approved),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      })
      .sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, MEMORIES_COLLECTION);
  }
}

export async function saveFirestoreMemory(
  uid: string,
  item: Pick<MemoryItem, 'id' | 'key' | 'value' | 'category' | 'approved'> & {
    legacyUserId?: string;
    date?: string;
  },
): Promise<string> {
  const docId = sanitizeDocId(item.id);
  const path = `${MEMORIES_COLLECTION}/${docId}`;
  const cleanKey = item.key.trim().slice(0, 120);
  const cleanValue = item.value.trim().slice(0, 600);
  if (!cleanKey || !cleanValue) {
    throw Object.assign(new Error('Memory key and value cannot be empty.'), {
      code: 'invalid-argument',
    });
  }
  const safeCat = VALID_CATS.has(item.category) ? item.category : 'preference';
  const safeDate = (item.date && item.date.trim().slice(0, 40)) || getTodayDateString();
  const ref = doc(db, MEMORIES_COLLECTION, docId);
  let exists = false;

  try {
    // Check if document already exists so updates do NOT overwrite immutable createdAt
    // (firestore.rules enforces incoming().createdAt == existing().createdAt on update).
    try {
      const existingSnap = await getDocFromServer(ref);
      exists = existingSnap.exists();
    } catch {
      exists = false;
    }

    if (exists) {
      await updateDoc(ref, {
        key: cleanKey,
        value: cleanValue,
        date: safeDate,
        category: safeCat,
        approved: Boolean(item.approved),
        ...(item.legacyUserId ? { legacyUserId: item.legacyUserId.slice(0, 80) } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: docId,
        ownerId: uid,
        key: cleanKey,
        value: cleanValue,
        date: safeDate,
        category: safeCat,
        approved: Boolean(item.approved),
        ...(item.legacyUserId ? { legacyUserId: item.legacyUserId.slice(0, 80) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

/**
 * Writes a memory to Firestore "memories" collection and IMMEDIATELY reads it back
 * from the server via getDocFromServer() to prove the write succeeded.
 * Never swallows errors — always returns exact errorCode & errorReason on failure.
 */
export async function saveAndVerifyFirestoreMemory(
  item: Pick<MemoryItem, 'key' | 'value' | 'category' | 'approved'> & {
    id?: string;
    legacyUserId?: string;
    date?: string;
  },
): Promise<VerifiedMemorySaveResult> {
  const cleanValue = item.value.trim().slice(0, 600);
  const cleanKey = item.key.trim().slice(0, 120) || 'Remembered Fact';
  const safeDate = (item.date && item.date.trim().slice(0, 40)) || getTodayDateString();
  const docId = sanitizeDocId(item.id || `mem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
  const path = `${MEMORIES_COLLECTION}/${docId}`;

  const fbUser = auth.currentUser;
  if (!fbUser?.uid) {
    return {
      ok: false,
      id: docId,
      path,
      savedValue: cleanValue,
      readBackValue: null,
      date: safeDate,
      errorCode: 'auth/not-signed-in',
      errorReason:
        'Cloud Firestore Google session is not connected. Sign in with Google on this app to save memories permanently.',
    };
  }
  if (!fbUser.emailVerified) {
    return {
      ok: false,
      id: docId,
      path,
      savedValue: cleanValue,
      readBackValue: null,
      date: safeDate,
      errorCode: 'auth/email-not-verified',
      errorReason:
        'Google account email is not verified. Owner-only Firestore security rules require a verified email.',
    };
  }
  if (!cleanValue) {
    return {
      ok: false,
      id: docId,
      path,
      savedValue: cleanValue,
      readBackValue: null,
      date: safeDate,
      errorCode: 'invalid-argument',
      errorReason: 'Cannot save an empty memory fact.',
    };
  }

  try {
    await saveFirestoreMemory(fbUser.uid, {
      id: docId,
      key: cleanKey,
      value: cleanValue,
      date: safeDate,
      category: item.category,
      approved: item.approved,
      legacyUserId: item.legacyUserId,
    });

    const snap = await getDocFromServer(doc(db, MEMORIES_COLLECTION, docId));
    if (!snap.exists()) {
      return {
        ok: false,
        id: docId,
        path,
        savedValue: cleanValue,
        readBackValue: null,
        date: safeDate,
        errorCode: 'firestore/readback-missing',
        errorReason: 'Write returned without error, but reading the record back from Firestore found nothing.',
      };
    }

    const readBackValue = String(snap.data().value ?? '').trim();
    if (readBackValue !== cleanValue) {
      return {
        ok: false,
        id: docId,
        path,
        savedValue: cleanValue,
        readBackValue,
        date: safeDate,
        errorCode: 'firestore/readback-mismatch',
        errorReason: `Read-back value did not match saved fact (got "${readBackValue.slice(0, 80)}").`,
      };
    }

    const allRows = await listFirestoreMemories(fbUser.uid);
    emitFirestoreMemoryUpdate(allRows);

    return {
      ok: true,
      id: docId,
      path,
      savedValue: cleanValue,
      readBackValue,
      date: safeDate,
      count: allRows.length,
    };
  } catch (err) {
    const failure = parseFirestoreFailure(err);
    return {
      ok: false,
      id: docId,
      path,
      savedValue: cleanValue,
      readBackValue: null,
      date: safeDate,
      errorCode: failure.code,
      errorReason: failure.reason,
    };
  }
}

export async function updateFirestoreMemory(
  uid: string,
  id: string,
  patch: Partial<Pick<MemoryItem, 'key' | 'value' | 'category' | 'approved'>>,
): Promise<void> {
  const docId = sanitizeDocId(id);
  const path = `${MEMORIES_COLLECTION}/${docId}`;
  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
    date: getTodayDateString(),
  };
  if (typeof patch.key === 'string') updatePayload.key = patch.key.trim().slice(0, 120);
  if (typeof patch.value === 'string') updatePayload.value = patch.value.trim().slice(0, 600);
  if (patch.category && VALID_CATS.has(patch.category)) updatePayload.category = patch.category;
  if (typeof patch.approved === 'boolean') updatePayload.approved = patch.approved;
  try {
    await updateDoc(doc(db, MEMORIES_COLLECTION, docId), updatePayload);
    const rows = await listFirestoreMemories(uid).catch(() => null);
    if (rows) emitFirestoreMemoryUpdate(rows);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFirestoreMemory(uid: string, id: string): Promise<void> {
  const docId = sanitizeDocId(id);
  const path = `${MEMORIES_COLLECTION}/${docId}`;
  try {
    await deleteDoc(doc(db, MEMORIES_COLLECTION, docId));
    const rows = await listFirestoreMemories(uid).catch(() => null);
    if (rows) emitFirestoreMemoryUpdate(rows);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncLegacyMemoriesToFirestore(
  uid: string,
  legacyMemories: MemoryItem[],
): Promise<{ migrated: number; totalInFirestore: number }> {
  const existing = await listFirestoreMemories(uid);
  const existingIds = new Set(existing.map((m) => m.id));
  let migrated = 0;
  for (const mem of legacyMemories) {
    if (!mem.key?.trim() || !mem.value?.trim()) continue;
    const docId = sanitizeDocId(mem.id);
    if (existingIds.has(docId)) continue;
    await saveFirestoreMemory(uid, {
      id: docId,
      key: mem.key,
      value: mem.value,
      date: (mem.createdAt || '').slice(0, 10) || getTodayDateString(),
      category: mem.category,
      approved: mem.approved,
      legacyUserId: mem.userId,
    });
    migrated += 1;
  }
  const finalRows = await listFirestoreMemories(uid);
  emitFirestoreMemoryUpdate(finalRows);
  return { migrated, totalInFirestore: finalRows.length };
}

export async function runFirestoreSaveAndReadTest(
  uid: string,
  opts?: { value?: string; key?: string; keep?: boolean },
): Promise<{
  ok: boolean;
  savedValue: string;
  readBackValue: string | null;
  path: string;
  count: number;
  errorCode?: string;
  errorReason?: string;
}> {
  const probeId = opts?.keep ? `test_fact_${Date.now()}` : `probe_${Date.now()}`;
  const path = `${MEMORIES_COLLECTION}/${probeId}`;
  const savedValue = (opts?.value || `Firestore persistence check ${new Date().toISOString()}`).trim();
  const key = (opts?.key || 'Firestore Test Fact').trim();

  try {
    await saveFirestoreMemory(uid, {
      id: probeId,
      key,
      value: savedValue,
      date: getTodayDateString(),
      category: opts?.keep ? 'preference' : 'project',
      approved: true,
    });
    const snap = await getDocFromServer(doc(db, MEMORIES_COLLECTION, probeId));
    const readBackValue = snap.exists() ? String(snap.data().value ?? '').trim() : null;
    if (!opts?.keep) {
      await deleteFirestoreMemory(uid, probeId).catch(() => {});
    }
    const rows = await listFirestoreMemories(uid);
    emitFirestoreMemoryUpdate(rows);
    return {
      ok: readBackValue === savedValue,
      savedValue,
      readBackValue,
      path,
      count: rows.length,
    };
  } catch (err) {
    const failure = parseFirestoreFailure(err);
    return {
      ok: false,
      savedValue,
      readBackValue: null,
      path,
      count: 0,
      errorCode: failure.code,
      errorReason: failure.reason,
    };
  }
}
