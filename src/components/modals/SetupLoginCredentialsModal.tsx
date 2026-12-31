import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, UserCheck, X } from 'lucide-react';

interface SetupLoginCredentialsModalProps {
  open: boolean;
  defaultUsername: string;
  linkedEmail?: string;
  onSave: (params: { username: string; password: string; email?: string }) => Promise<void>;
  onClose: () => void;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,32}$/;

export const SetupLoginCredentialsModal: React.FC<SetupLoginCredentialsModalProps> = ({
  open,
  defaultUsername,
  linkedEmail,
  onSave,
  onClose,
}) => {
  const [username, setUsername] = useState(defaultUsername);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setUsername(defaultUsername);
      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setError('');
    }
  }, [open, defaultUsername]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUsername = username.trim().replace(/^@+/, '');
    if (!USERNAME_PATTERN.test(cleanUsername)) {
      setError('Username must be 3–32 characters (letters, numbers, _, ., or - only).');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await onSave({
        username: cleanUsername,
        password,
        email: linkedEmail?.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your login details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-login-credentials-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60">
          <div className="min-w-0">
            <h2
              id="setup-login-credentials-title"
              className="text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2"
            >
              <UserCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Set Your Username &amp; Password</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Set a local username and password for offline access on this device.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close login setup modal"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {linkedEmail && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/40 px-3.5 py-2.5 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0 text-[11px] text-slate-700 dark:text-slate-200">
                <div className="font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-1">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Recovery Email Linked</span>
                </div>
                <p className="mt-0.5 truncate">
                  Password recovery is linked to <strong>{linkedEmail}</strong>.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label
                htmlFor="setup-cred-username"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Username *
              </label>
              <input
                id="setup-cred-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={submitting}
                placeholder="e.g. al_noor_store"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="setup-cred-password"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Password * (min 6 characters)
              </label>
              <div className="relative">
                <input
                  id="setup-cred-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  placeholder="Create a password"
                  className="w-full min-h-[42px] pl-3 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="setup-cred-confirm"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Confirm Password *
              </label>
              <input
                id="setup-cred-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={submitting}
                placeholder="Re-enter password"
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Later
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{submitting ? 'Saving...' : 'Save Login Details'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
