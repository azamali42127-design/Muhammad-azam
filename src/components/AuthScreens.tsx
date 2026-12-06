import { useEffect, useState } from 'react';
import { ArrowRight, KeyRound, Lock, Mail, User, UserPlus } from 'lucide-react';
import { apiFetch, setStoredToken } from '../api';
import { RANI_BACKDROP_PATH, ScreenId, UserProfile } from '../types';
import { RaniAvatar } from './RaniAvatar';

interface AuthScreensProps {
  screen: 'splash' | 'welcome' | 'login' | 'register';
  onNavigate: (screen: ScreenId) => void;
  onAuthenticated: (user: UserProfile, isReturning: boolean) => void;
}

export function AuthScreens({ screen, onNavigate, onAuthenticated }: AuthScreensProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (screen !== 'splash') return;
    const timer = setTimeout(() => {
      onNavigate('welcome');
    }, 1600);
    return () => clearTimeout(timer);
  }, [screen, onNavigate]);

  const handleGuestEntry = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; isReturning: boolean }>('/api/auth/guest', {
        method: 'POST',
        body: JSON.stringify({ name: 'Friend' }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.isReturning);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start guest session.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; isReturning: boolean }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.isReturning);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/recover', {
        method: 'POST',
        body: JSON.stringify({ email, newPassword }),
      });
      setInfo(res.message);
      setRecoveryMode(false);
      setPassword('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password recovery failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile; isReturning: boolean }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  if (screen === 'splash') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 bg-slate-950 text-slate-100 relative overflow-hidden">
        <img
          src={RANI_BACKDROP_PATH}
          alt="RANI AI Studio Backdrop"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-25"
        />
        <div className="relative z-10 flex flex-col items-center text-center max-w-md">
          <RaniAvatar state="idle" size="xl" />
          <h1 className="mt-6 text-4xl font-bold tracking-tight text-white">RANI AI</h1>
          <p className="mt-2 text-sm text-slate-300">MASTER MIND Personal Assistant System</p>
          <p className="mt-4 font-urdu text-base text-amber-300">خوش آمدید — رانی آپ کی مدد کے لیے تیار ہے</p>
          <button
            onClick={() => onNavigate('welcome')}
            className="mt-8 min-h-[44px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium transition-colors"
          >
            Continue
          </button>
        </div>
      </div>
    );
  }

  if (screen === 'welcome') {
    return (
      <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <div className="relative hidden lg:flex flex-col justify-between p-12 bg-slate-900 text-white overflow-hidden">
          <img
            src={RANI_BACKDROP_PATH}
            alt="RANI Studio"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-35"
          />
          <div className="relative z-10">
            <span className="text-lg font-bold tracking-tight">RANI AI</span>
          </div>
          <div className="relative z-10 max-w-lg space-y-5">
            <RaniAvatar state="idle" size="lg" />
            <h2 className="text-4xl font-bold leading-tight text-balance">
              Thoughtful multilingual assistance, built around your voice and consent.
            </h2>
            <p className="text-slate-300 text-base leading-relaxed">
              Communicate naturally in Urdu, Roman Urdu, Hindi, or English. Analyze documents and photos, manage reminders, and coordinate tasks through MASTER MIND.
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span>Urdu RTL</span>
              <span aria-hidden="true">·</span>
              <span>Roman Urdu</span>
              <span aria-hidden="true">·</span>
              <span>Hindi</span>
              <span aria-hidden="true">·</span>
              <span>English</span>
              <span aria-hidden="true">·</span>
              <span>Live Voice Call</span>
            </div>
          </div>
          <div className="relative z-10 text-xs text-slate-400">
            RANI AI · Native Android Kotlin &amp; Full-Stack Edition
          </div>
        </div>

        <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
          <div className="w-full max-w-md mx-auto space-y-8">
            <div className="flex flex-col items-center lg:items-start text-center lg:text-left">
              <div className="lg:hidden mb-5">
                <RaniAvatar state="idle" size="lg" />
              </div>
              <h1 className="text-3xl font-bold tracking-tight">Welcome to RANI AI</h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Assalamu Alaikum / Namaste — Choose how you would like to begin.
              </p>
            </div>

            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="space-y-3">
              <button
                onClick={() => onNavigate('login')}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm flex items-center justify-between transition-colors"
              >
                <span>Sign In to Your Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => onNavigate('register')}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 text-slate-900 dark:text-slate-100 font-medium text-sm flex items-center justify-between transition-colors"
              >
                <span>Create New RANI Account</span>
                <UserPlus className="w-4 h-4 text-slate-500" />
              </button>

              <button
                onClick={handleGuestEntry}
                disabled={loading}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-slate-100 dark:bg-slate-900/60 hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-sm transition-colors disabled:opacity-60"
              >
                {loading ? 'Starting Session...' : 'Continue as Guest'}
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <p>Consent-first memory: RANI only saves personal details you approve.</p>
              <p>Server-secured AI requests: API credentials stay protected on the backend.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'login') {
    return (
      <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {recoveryMode ? 'Reset Password' : 'Sign In'}
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {recoveryMode
                  ? 'Enter your registered email and a new password.'
                  : 'Welcome back to RANI AI.'}
              </p>
            </div>
            <RaniAvatar state="idle" size="sm" />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {info && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-700 dark:text-emerald-300">
              {info}
            </div>
          )}

          {!recoveryMode ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm transition-colors disabled:opacity-60"
              >
                {loading ? 'Signing In...' : 'Sign In'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRecover} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Registered Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  New Password (min 6 characters)
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password"
                    className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[46px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm transition-colors disabled:opacity-60"
              >
                {loading ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-slate-500 dark:text-slate-400">
            <button
              type="button"
              onClick={() => {
                setRecoveryMode(!recoveryMode);
                setError(null);
              }}
              className="hover:text-indigo-600 dark:hover:text-indigo-400 min-h-[36px]"
            >
              {recoveryMode ? 'Back to Sign In' : 'Forgot Password?'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('register')}
              className="hover:text-indigo-600 dark:hover:text-indigo-400 min-h-[36px]"
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => onNavigate('welcome')}
              className="hover:text-slate-900 dark:hover:text-slate-200 min-h-[36px]"
            >
              Back
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Create Account</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Set up your personal RANI AI workspace.
            </p>
          </div>
          <RaniAvatar state="idle" size="sm" />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Full Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Password (min 6 characters)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a secure password"
                className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[46px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm transition-colors disabled:opacity-60"
          >
            {loading ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <div className="flex items-center justify-between pt-2 text-xs text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="hover:text-indigo-600 dark:hover:text-indigo-400 min-h-[36px]"
          >
            Already have an account? Sign In
          </button>
          <button
            type="button"
            onClick={() => onNavigate('welcome')}
            className="hover:text-slate-900 dark:hover:text-slate-200 min-h-[36px]"
          >
            Back
          </button>
        </div>
      </div>
    </div>
  );
}
