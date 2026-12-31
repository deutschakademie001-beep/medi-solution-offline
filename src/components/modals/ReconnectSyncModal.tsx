import React, { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';

interface ReconnectSyncModalProps {
  isOpen: boolean;
  defaultIdentifier: string;
  pendingChangesCount: number;
  isGoogleAccount?: boolean;
  hasPasswordCredentials?: boolean;
  onReconnectWithPassword: (identifier: string, password: string) => Promise<void>;
  onReconnectWithGoogle?: () => Promise<void>;
  onOpenBackupModal: () => void;
  onClose: () => void;
}

export const ReconnectSyncModal: React.FC<ReconnectSyncModalProps> = ({
  isOpen,
  defaultIdentifier,
  pendingChangesCount,
  isGoogleAccount = false,
  hasPasswordCredentials = true,
  onReconnectWithPassword,
  onReconnectWithGoogle,
  onOpenBackupModal,
  onClose,
}) => {
  const [identifier, setIdentifier] = useState(defaultIdentifier);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setIdentifier(defaultIdentifier);
      setPassword('');
      setError('');
      setShowPassword(false);
    }
  }, [isOpen, defaultIdentifier]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = identifier.trim();
    if (!cleanId || !password) {
      setError('Please enter your username, email, or phone and password.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onReconnectWithPassword(cleanId, password);
      setPassword('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not verify your password. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleReconnect = async () => {
    if (!onReconnectWithGoogle) return;
    setGoogleLoading(true);
    setError('');
    try {
      await onReconnectWithGoogle();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not reconnect Google sign-in. Please try again.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reconnect-sync-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && !googleLoading) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-amber-50/70 dark:bg-amber-950/30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="reconnect-sync-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100 truncate"
              >
                Reconnect Live Sync
              </h2>
              <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {pendingChangesCount > 0
                  ? `${pendingChangesCount} local change${pendingChangesCount === 1 ? '' : 's'} ready to sync`
                  : 'Verify sign-in to resume cross-device sync'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting || googleLoading}
            aria-label="Close reconnect sync dialog"
            className="w-8 h-8 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-white/80 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 px-3.5 py-2.5 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-xs text-emerald-900 dark:text-emerald-200 leading-relaxed">
              Your bills, stock, and khata entries are safely saved on this device. Sign in again to refresh your server sync session after an app update or restart — nothing will be lost.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          {isGoogleAccount && onReconnectWithGoogle && (
            <button
              type="button"
              onClick={handleGoogleReconnect}
              disabled={googleLoading || submitting}
              className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${googleLoading ? 'animate-spin' : ''}`} />
              <span>{googleLoading ? 'Reconnecting Google...' : 'Reconnect with Google & Sync'}</span>
            </button>
          )}

          {(hasPasswordCredentials || !isGoogleAccount) && (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="reconnect-sync-identifier"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Username, Email or Phone
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reconnect-sync-identifier"
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    autoComplete="username"
                    placeholder="Enter your username, email or phone"
                    className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reconnect-sync-password"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reconnect-sync-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    autoFocus
                    placeholder="Enter your password"
                    className="w-full min-h-[40px] pl-9 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || googleLoading}
                className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${submitting ? 'animate-spin' : ''}`} />
                <span>{submitting ? 'Reconnecting & Syncing...' : 'Reconnect & Sync Now'}</span>
              </button>
            </form>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBackupModal();
              }}
              className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Open Backup &amp; Download .json</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting || googleLoading}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              Later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
