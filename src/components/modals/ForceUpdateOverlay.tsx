import React, { useState } from 'react';
import { ArrowDownToLine, RefreshCw, ShieldAlert } from 'lucide-react';
import { CURRENT_APP_VERSION, type RequiredUpdateInfo } from '../../utils/appUpdate';

interface ForceUpdateOverlayProps {
  updateInfo: RequiredUpdateInfo | null;
  onRecheck: () => Promise<void>;
}

export const ForceUpdateOverlay: React.FC<ForceUpdateOverlayProps> = ({
  updateInfo,
  onRecheck,
}) => {
  const [checking, setChecking] = useState(false);

  if (!updateInfo) return null;

  const handleDownload = () => {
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

          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={handleDownload}
              className="w-full h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm cursor-pointer transition-colors"
            >
              <ArrowDownToLine className="w-4 h-4 shrink-0" />
              <span>Download &amp; Update Now (v{updateInfo.version})</span>
            </button>

            <button
              type="button"
              disabled={checking}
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
