import React, { useState } from 'react';
import { KeyRound, ShieldCheck, Copy, Check, AlertTriangle, Loader2, Lock, X } from 'lucide-react';
import { activateLicenseKey, type LicenseStatus } from '../../utils/licenseManager';

interface LicenseActivationOverlayProps {
  licenseStatus: LicenseStatus;
  forceLock: boolean;
  onActivated: (nextStatus: LicenseStatus) => void;
  onClose?: () => void;
  businessName?: string;
}

export function LicenseActivationOverlay({
  licenseStatus,
  forceLock,
  onActivated,
  onClose,
  businessName,
}: LicenseActivationOverlayProps) {
  const [licenseKey, setLicenseKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCopyDeviceId = async () => {
    try {
      await navigator.clipboard.writeText(licenseStatus.deviceId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard failures
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await activateLicenseKey(licenseKey, businessName);
      if (result.ok) {
        onActivated(result.status);
      } else {
        setError(result.error);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4 overflow-y-auto">
      <div className="relative w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-6 text-slate-900 dark:text-slate-100">
        {!forceLock && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close activation dialog"
            className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <div className="flex flex-col items-center text-center mb-5">
          <div className={`h-14 w-14 rounded-2xl flex items-center justify-center mb-3 ${
            forceLock
              ? 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400'
              : 'bg-sky-100 text-sky-600 dark:bg-sky-900/40 dark:text-sky-400'
          }`}>
            {forceLock ? <Lock className="h-7 w-7" /> : <KeyRound className="h-7 w-7" />}
          </div>

          <h2 className="text-xl font-bold tracking-tight">
            {forceLock ? '15-Day Free Trial Ended' : 'Activate Drop Business Solution'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            {forceLock
              ? 'Enter your unique activation key to unlock the app. Your existing POS data is safe and will remain offline on this device.'
              : `You have ${licenseStatus.daysRemaining} day${licenseStatus.daysRemaining === 1 ? '' : 's'} remaining in your free trial.`}
          </p>
        </div>

        <div className="rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-3.5 mb-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Your Device ID
              </div>
              <div className="font-mono text-sm font-bold text-slate-900 dark:text-white mt-0.5 select-all">
                {licenseStatus.deviceId}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyDeviceId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 active:scale-95 transition"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
            Send this Device ID to your provider to receive a unique activation key for this device.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Activation Key
            </label>
            <input
              type="text"
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
              placeholder="DROP-XXXX-XXXX-XXXX"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              required
              className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-2.5 font-mono text-sm font-semibold tracking-wider text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 p-3 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !licenseKey.trim()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold py-2.5 px-4 text-sm transition"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying Key...
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4" />
                Activate License
              </>
            )}
          </button>

          {!forceLock && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 py-2 px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              Continue Free Trial ({licenseStatus.daysRemaining} days left)
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
