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
): Promise<void> {
  const docId = sanitizeDocId(item.id);
  const path = `${MEMORIES_COLLECTION}/${docId}`;
  const safeCat = VALID_CATS.has(item.category) ? item.category : 'preference';
  const safeDate = (item.date && item.date.trim().slice(0, 40)) || getTodayDateString();
  const payload = {
    id: docId,
    ownerId: uid,
    key: item.key.trim().slice(0, 120),
    value: item.value.trim().slice(0, 600),
    date: safeDate,
    category: safeCat,
    approved: Boolean(item.approved),
    ...(item.legacyUserId ? { legacyUserId: item.legacyUserId.slice(0, 80) } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, MEMORIES_COLLECTION, docId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFirestoreMemory(uid: string, id: string): Promise<void> {
  const docId = sanitizeDocId(id);
  const path = `${MEMORIES_COLLECTION}/${docId}`;
  // uid accepted for signature stability; rules enforce ownerId == request.auth.uid
  void uid;
  try {
    await deleteDoc(doc(db, MEMORIES_COLLECTION, docId));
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
  return { migrated, totalInFirestore: finalRows.length };
}

export async function runFirestoreSaveAndReadTest(uid: string): Promise<{
  ok: boolean;
  savedValue: string;
  readBackValue: string | null;
  path: string;
}> {
  const probeId = `probe_${Date.now()}`;
  const path = `${MEMORIES_COLLECTION}/${probeId}`;
  const savedValue = `Firestore persistence check ${new Date().toISOString()}`;
  await saveFirestoreMemory(uid, {
    id: probeId,
    key: 'Firestore Test Fact',
    value: savedValue,
    date: getTodayDateString(),
    category: 'project',
    approved: true,
  });
  let readBackValue: string | null = null;
  try {
    const snap = await getDocFromServer(doc(db, MEMORIES_COLLECTION, probeId));
    if (snap.exists()) {
      readBackValue = String(snap.data().value ?? '');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  } finally {
    await deleteFirestoreMemory(uid, probeId).catch(() => {});
  }
  return {
    ok: readBackValue === savedValue,
    savedValue,
    readBackValue,
    path,
  };
}
