import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  CURRENT_APP_VERSION,
  getNativeAppUpdater,
  type AppUpdateProgressEvent,
  type RequiredUpdateInfo,
} from '../../utils/appUpdate';

interface ForceUpdateOverlayProps {
  updateInfo: RequiredUpdateInfo | null;
  onRecheck: () => Promise<void>;
}

export const ForceUpdateOverlay: React.FC<ForceUpdateOverlayProps> = ({
  updateInfo,
  onRecheck,
}) => {
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusNote, setStatusNote] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    const updater = getNativeAppUpdater();
    if (!updater || typeof updater.addListener !== 'function') return;
    let handle: { remove?: () => Promise<void> | void } | null = null;
    try {
      const maybePromise = updater.addListener('downloadProgress', (ev: AppUpdateProgressEvent) => {
        if (typeof ev.progress === 'number' && ev.progress >= 0) {
          setProgress(ev.progress);
        }
      });
      void Promise.resolve(maybePromise).then((h) => {
        handle = h || null;
      });
    } catch {}
    return () => {
      try {
        void handle?.remove?.();
      } catch {}
    };
  }, []);

  if (!updateInfo) return null;

  const handleDownload = async () => {
    setErrorMsg('');
    setStatusNote('');
    const updater = getNativeAppUpdater();
    if (updater) {
      setDownloading(true);
      setProgress(0);
      try {
        const res = await updater.downloadAndInstall({ url: updateInfo.downloadUrl });
        if (res?.needsInstallPermission) {
          setStatusNote(
            'Please enable "Allow from this source" in Android Settings, then tap Download & Update Now again.'
          );
        } else if (res?.startedInstall) {
          setProgress(100);
          setStatusNote('Update downloaded! Tap Install on the Android prompt.');
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not download update inside app. Please try again.'
        );
      } finally {
        setDownloading(false);
      }
      return;
    }

    // Web/desktop fallback
    const url = updateInfo.downloadUrl;
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (!opened) {
      window.location.href = url;
    }
  };

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await onRecheck();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="force-update-title"
      className="fixed inset-0 z-[9999] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 select-none"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="bg-emerald-700 px-5 py-4 text-white flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-100">
              Drop Business Solution
            </div>
            <h2 id="force-update-title" className="text-lg font-extrabold leading-tight">
              Update Required to Continue
            </h2>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            A new version of <strong>Drop Business Solution</strong> is available. Please install the latest update to continue using the app.
          </p>

          <div className="grid grid-cols-2 gap-2.5 text-center">
            <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-2.5 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Installed
              </div>
              <div className="text-sm font-extrabold text-slate-800 dark:text-slate-200 mt-0.5">
                v{CURRENT_APP_VERSION}
              </div>
            </div>
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 p-2.5 border border-emerald-200 dark:border-emerald-800">
              <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                New Version
              </div>
              <div className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300 mt-0.5">
                v{updateInfo.version}
              </div>
            </div>
          </div>

          {updateInfo.releaseNotes && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 max-h-32 overflow-y-auto">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                What&apos;s New
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                {updateInfo.releaseNotes}
              </p>
            </div>
          )}

          {downloading && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-400">
                <span>Downloading update inside app...</span>
                <span>{progress}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-150"
                  style={{ width: `${Math.max(4, progress)}%` }}
                />
              </div>
            </div>
          )}

          {statusNote && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              {statusNote}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="w-full h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
            >
              <ArrowDownToLine className="w-4 h-4 shrink-0" />
              <span>
                {downloading
                  ? `Downloading v${updateInfo.version} (${progress}%)...`
                  : `Download & Update Now (v${updateInfo.version})`}
              </span>
            </button>

            <button
              type="button"
              disabled={checking || downloading}
              onClick={() => void handleRecheck()}
              className="w-full h-10 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Checking...' : 'Check Again'}</span>
            </button>
          </div>

          <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
            Your offline store data, inventory, and Khata records remain 100% safe on this device.
          </p>
        </div>
      </div>
    </div>
  );
};
