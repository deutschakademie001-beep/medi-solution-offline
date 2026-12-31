import React, { useEffect, useState } from 'react';
import { WifiOff, X } from 'lucide-react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

interface OfflineIndicatorProps {
  isOnline?: boolean;
  syncStatus?: 'synced' | 'syncing' | 'pending' | 'offline';
  pendingChangesCount?: number;
  onSyncNow?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  isOnline: isOnlineProp,
}) => {
  const browserOnline = useOnlineStatus();
  const isOnline = typeof isOnlineProp === 'boolean' ? isOnlineProp : browserOnline;
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isOnline) {
      setDismissed(false);
    }
  }, [isOnline]);

  if (!isOnline) {
    if (dismissed) return null;
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="offline-indicator"
        className="w-full bg-amber-50/90 dark:bg-amber-950/75 border-b border-amber-200/70 dark:border-amber-800/70 text-amber-800 dark:text-amber-200 print:hidden"
      >
        <div className="w-full max-w-[2400px] mx-auto px-2.5 sm:px-4 lg:px-5 2xl:px-8 py-1 flex items-center justify-between gap-2 text-[11px] font-semibold">
          <div className="flex items-center gap-1.5 min-w-0">
            <WifiOff className="w-3 h-3 shrink-0 text-amber-600 dark:text-amber-400" />
            <span className="truncate">Offline · Changes saved safely on device</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Hide offline notice"
            className="p-0.5 rounded-md text-amber-600 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-100 hover:bg-amber-100/80 dark:hover:bg-amber-900/60 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return null;
};
