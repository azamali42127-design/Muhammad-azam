import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Cloud, CheckCircle2, AlertTriangle, RefreshCw, Play } from 'lucide-react';
import { auth } from '../firebase';
import {
  listFirestoreMemories,
  runFirestoreSaveAndReadTest,
  signInFirebaseForMemory,
  syncLegacyMemoriesToFirestore,
} from '../firestoreMemory';
import { apiFetch } from '../api';
import type { MemoryItem } from '../types';

interface FirestoreMemoryCardProps {
  serverMemories: MemoryItem[];
  onMergedMemories: (memories: MemoryItem[]) => void;
}

export function FirestoreMemoryCard({
  serverMemories,
  onMergedMemories,
}: FirestoreMemoryCardProps) {
  const [fbUser, setFbUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cloudCount, setCloudCount] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    savedValue: string;
    readBackValue: string | null;
    path: string;
    errorCode?: string;
    errorReason?: string;
  } | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !fbUser?.uid) {
      setCloudCount(null);
      return;
    }
    let active = true;
    listFirestoreMemories(fbUser.uid)
      .then((rows) => {
        if (active) setCloudCount(rows.length);
      })
      .catch(() => {
        // Shown explicitly when the user clicks Sync or Test
      });
    return () => {
      active = false;
    };
  }, [authReady, fbUser?.uid]);

  const handleSignIn = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const user = await signInFirebaseForMemory();
      setFbUser(user);
      setMessage(`Connected to Firestore as ${user.email || user.uid}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    if (!fbUser?.uid) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const { migrated, totalInFirestore } = await syncLegacyMemoriesToFirestore(
        fbUser.uid,
        serverMemories,
      );
      const cloudRows = await listFirestoreMemories(fbUser.uid);
      setCloudCount(totalInFirestore);
      if (cloudRows.length > 0) {
        const res = await apiFetch<{ memories: MemoryItem[] }>('/api/memory/sync', {
          method: 'POST',
          body: JSON.stringify({ memories: cloudRows }),
        });
        onMergedMemories(res.memories);
      }
      setMessage(
        `Sync complete: ${migrated} legacy record(s) copied to Firestore (${totalInFirestore} total in cloud).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Firestore sync failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunTest = async () => {
    if (!fbUser?.uid) return;
    setBusy(true);
    setError(null);
    setTestResult(null);
    try {
      const res = await runFirestoreSaveAndReadTest(fbUser.uid);
      setTestResult(res);
      if (res.ok) {
        setCloudCount(res.count);
      } else {
        setError(`[${res.errorCode || 'firestore/error'}] ${res.errorReason || 'Save & read-back verification failed.'}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Firestore save/read test failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-3 dark:border-indigo-500/30 dark:bg-indigo-950/30">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Cloud className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Firestore Cloud Memory Backup (Free Tier)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {fbUser
                ? `Connected as ${fbUser.email || fbUser.uid}${cloudCount !== null ? ` · ${cloudCount} saved in Firestore` : ''}`
                : 'Sign in with Google to migrate .data/rani_db.json memories into Firestore so they survive Railway redeploys.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!fbUser ? (
            <button
              type="button"
              disabled={busy || !authReady}
              onClick={() => void handleSignIn()}
              className="min-h-[38px] px-3.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500 disabled:opacity-50"
            >
              Sign in with Google
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSync()}
                className="inline-flex min-h-[38px] items-center gap-1.5 px-3 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-500 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>Migrate & Sync</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunTest()}
                className="inline-flex min-h-[38px] items-center gap-1.5 px-3 rounded-xl border border-indigo-300 bg-white text-indigo-700 text-xs font-semibold hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/50 dark:bg-slate-900 dark:text-indigo-200"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Save & Read Test</span>
              </button>
            </>
          )}
        </div>
      </div>

      {message && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 break-words">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {testResult && (
        <div
          className={`rounded-xl px-3 py-2 text-xs space-y-1 ${
            testResult.ok
              ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-100'
              : 'bg-rose-50 text-rose-900 dark:bg-rose-950/60 dark:text-rose-100'
          }`}
        >
          <div className="font-semibold">
            {testResult.ok ? 'PASS · ho gaya, yaad rakh liya' : `FAIL · [${testResult.errorCode || 'error'}]`} · {testResult.path}
          </div>
          <div>Saved: {testResult.savedValue}</div>
          <div>Read back: {testResult.readBackValue ?? 'null'}</div>
          {testResult.errorReason && <div>Reason: {testResult.errorReason}</div>}
        </div>
      )}
    </div>
  );
}
