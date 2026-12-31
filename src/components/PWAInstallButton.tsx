import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'mobileMenu' | 'login';
  onAfterClick?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  onAfterClick,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
      onAfterClick?.();
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (!isInstallable && !isIOS) {
    return null;
  }

  const buttonNode =
    variant === 'login' ? (
      <button
        type="button"
        onClick={handleInstallClick}
        className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span>{isIOS ? 'Install POS App on iPhone / iPad' : 'Install POS as Chrome App'}</span>
      </button>
    ) : variant === 'mobileMenu' ? (
      <button
        type="button"
        onClick={handleInstallClick}
        className="col-span-2 min-h-[44px] px-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-xs font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center justify-center gap-2 cursor-pointer"
      >
        <Download className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
        <span>{isIOS ? 'Install on iPhone / iPad' : 'Install App'}</span>
      </button>
    ) : (
      <button
        type="button"
        onClick={handleInstallClick}
        title="Install Medi Solution POS App"
        aria-label="Install App"
        className="h-9 px-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold whitespace-nowrap flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span className="hidden 2xl:inline">Install App</span>
      </button>
    );

  return (
    <>
      {buttonNode}

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 dark:bg-slate-950/75 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 id="ios-install-title" className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Install Medi Solution POS App
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close install guide"
                className="w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <p className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-extrabold flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Tap the <strong className="inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 inline" /> Share</strong> button in Safari&apos;s toolbar.
                </span>
              </p>
              <p className="flex items-start gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-extrabold flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>, then confirm <strong>Add</strong>.
                </span>
              </p>
            </div>
            <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => {
                  setShowIOSGuide(false);
                  onAfterClick?.();
                }}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
