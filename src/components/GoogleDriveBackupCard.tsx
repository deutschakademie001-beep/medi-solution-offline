import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  CloudUpload,
  Download,
  ExternalLink,
  FolderOpen,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BackupPayload, PosStateData } from '../types/pos';
import { buildBackupPayload } from '../utils/posLogic';
import {
  buildDriveAutoBackupFilename,
  buildDriveBackupFolderName,
  formatDriveAutoSaveStatusLabel,
  formatDriveFileSize,
  parseGoogleSignInError,
  resolveDriveAutoSaveState,
  resolveGoogleDriveConnectionUiState,
  type DriveBackupFile,
} from '../utils/googleDriveHelpers';
import { getBusinessProfile } from '../utils/businessProfiles';
import {
  deleteDriveBackupFile,
  downloadDriveBackupFile,
  DriveAuthExpiredError,
  DrivePermissionError,
  ensureGoogleDriveSessionFromUserGesture,
  getCurrentGoogleDriveAccount,
  getSavedOrCurrentGoogleDriveAccount,
  hasActiveGoogleDriveSession,
  initGoogleDriveAuth,
  listDriveBackupFiles,
  overwriteDriveBackupFile,
  refreshGoogleDriveSessionSilently,
  signInWithGoogleDrive,
  syncAutoBackupToGoogleDrive,
  uploadNewDriveBackup,
  type GoogleDriveAccount,
} from '../services/googleDrive';

interface GoogleDriveBackupCardProps {
  data: PosStateData;
  accountCredentials?: BackupPayload['accountCredentials'];
  driveAutoBackup: boolean;
  driveAutoBackupLocked?: boolean;
  driveLastSyncAt?: string | null;
  driveSyncing?: boolean;
  drivePendingBackup?: boolean;
  driveNeedsReconnect?: boolean;
  driveSyncError?: string;
  onToggleDriveAutoBackup: (enabled: boolean) => void;
  onDriveSyncComplete?: (timestamp: string) => void;
  onDriveSessionReady?: () => void;
  onInspectDriveJson: (rawJson: string, sourceLabel: string) => void;
  onMarkBackedUp: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

type PendingDriveMutation =
  | { type: 'overwrite'; file: DriveBackupFile }
  | { type: 'delete'; file: DriveBackupFile };

export const GoogleDriveBackupCard: React.FC<GoogleDriveBackupCardProps> = ({
  data,
  accountCredentials,
  driveAutoBackup: _driveAutoBackup,
  driveAutoBackupLocked = true,
  driveLastSyncAt = null,
  driveSyncing = false,
  drivePendingBackup = false,
  driveNeedsReconnect = false,
  driveSyncError = '',
  onToggleDriveAutoBackup,
  onDriveSyncComplete,
  onDriveSessionReady,
  onInspectDriveJson,
  onMarkBackedUp,
  onNotify,
}) => {
  const [driveAccount, setDriveAccount] = useState<GoogleDriveAccount | null>(() =>
    getCurrentGoogleDriveAccount()
  );
  const [savedDriveAccount, setSavedDriveAccount] = useState<GoogleDriveAccount | null>(() =>
    getSavedOrCurrentGoogleDriveAccount()
  );
  const [hasLiveToken, setHasLiveToken] = useState<boolean>(() => hasActiveGoogleDriveSession());
  const [isRefreshingSession, setIsRefreshingSession] = useState<boolean>(false);
  const [needsReconsent, setNeedsReconsent] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [uploadingNew, setUploadingNew] = useState(false);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [files, setFiles] = useState<DriveBackupFile[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [driveError, setDriveError] = useState('');
  const [pendingMutation, setPendingMutation] = useState<PendingDriveMutation | null>(null);
  const [mutating, setMutating] = useState(false);

  const syncSavedAccountState = useCallback(() => {
    setSavedDriveAccount(getSavedOrCurrentGoogleDriveAccount());
    setHasLiveToken(hasActiveGoogleDriveSession());
  }, []);

  const businessProfile = getBusinessProfile(data.store);
  const storeDisplayName = data.store.name?.trim() || businessProfile.defaultStoreName;
  const businessFolderName = buildDriveBackupFolderName(storeDisplayName);
  const businessAutoBackupFilename = buildDriveAutoBackupFilename(
    storeDisplayName,
    businessProfile.id
  );

  const loadFiles = useCallback(async (query?: string, fromUserClick = false) => {
    setLoadingFiles(true);
    setDriveError('');
    setNeedsReconsent(false);
    try {
      if (!hasActiveGoogleDriveSession() && fromUserClick) {
        const ensured = await ensureGoogleDriveSessionFromUserGesture(
          getSavedOrCurrentGoogleDriveAccount()?.email
        );
        setDriveAccount(ensured.account);
        setSavedDriveAccount(ensured.account);
        setHasLiveToken(true);
      }
      const result = await listDriveBackupFiles(query, storeDisplayName);
      setFiles(result.files);
      setHasLiveToken(hasActiveGoogleDriveSession());
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveAccount(null);
        syncSavedAccountState();
        setFiles([]);
      } else if (err instanceof DrivePermissionError) {
        setNeedsReconsent(true);
      }
      setDriveError(err instanceof Error ? err.message : 'Could not load Google Drive backups.');
    } finally {
      setLoadingFiles(false);
    }
  }, [syncSavedAccountState, storeDisplayName]);

  useEffect(() => {
    let active = true;
    const unsubscribe = initGoogleDriveAuth(
      (account) => {
        if (!active) return;
        setDriveAccount(account);
        setSavedDriveAccount(account);
        setHasLiveToken(true);
        void loadFiles();
      },
      () => {
        if (!active) return;
        setDriveAccount(null);
        setSavedDriveAccount(getSavedOrCurrentGoogleDriveAccount());
        setHasLiveToken(false);
        setFiles([]);
      }
    );

    const saved = getSavedOrCurrentGoogleDriveAccount();
    if (saved && !hasActiveGoogleDriveSession() && (typeof navigator === 'undefined' || navigator.onLine)) {
      setIsRefreshingSession(true);
      void refreshGoogleDriveSessionSilently({ emailHint: saved.email })
        .then((res) => {
          if (!active) return;
          if (res) {
            setDriveAccount(res.account);
            setSavedDriveAccount(res.account);
            setHasLiveToken(true);
          } else {
            syncSavedAccountState();
          }
        })
        .finally(() => {
          if (active) setIsRefreshingSession(false);
        });
    }

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadFiles, syncSavedAccountState]);

  const handleGoogleSignIn = async (forceConsent = false, emailHint?: string) => {
    setIsLoggingIn(true);
    setDriveError('');
    setNeedsReconsent(false);
    try {
      const { account } = await signInWithGoogleDrive(
        forceConsent,
        emailHint || savedDriveAccount?.email
      );
      setDriveAccount(account);
      setSavedDriveAccount(account);
      setHasLiveToken(true);
      onToggleDriveAutoBackup(true);
      onDriveSessionReady?.();
      // Immediately flush an up-to-date snapshot so Google Drive stays in sync right after connecting
      try {
        const payload = buildBackupPayload(data, accountCredentials);
        const synced = await syncAutoBackupToGoogleDrive(payload);
        const ts = synced?.modifiedTime || new Date().toISOString();
        onMarkBackedUp();
        onDriveSyncComplete?.(ts);
      } catch {
        // Auto-retry queue in App.tsx handles transient failures cleanly
      }
      onNotify(`Connected Google Drive (${account.email || account.displayName}) — Auto-Save Locked ON`, 'success');
      await loadFiles();
    } catch (err: unknown) {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      setDriveError(parseGoogleSignInError(err, host));
    } finally {
      setIsLoggingIn(false);
    }
  };

  const ensureDriveSessionForAction = async (): Promise<boolean> => {
    if (hasActiveGoogleDriveSession()) return true;
    try {
      const ensured = await ensureGoogleDriveSessionFromUserGesture(savedDriveAccount?.email);
      setDriveAccount(ensured.account);
      setSavedDriveAccount(ensured.account);
      setHasLiveToken(true);
      return true;
    } catch (err) {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      setDriveError(parseGoogleSignInError(err, host));
      return false;
    }
  };

  const handleUploadNewSnapshot = async () => {
    setUploadingNew(true);
    setDriveError('');
    try {
      if (!(await ensureDriveSessionForAction())) {
        return;
      }
      const payload = buildBackupPayload(data, accountCredentials);
      const created = await uploadNewDriveBackup(
        payload,
        storeDisplayName,
        undefined,
        businessProfile.id
      );
      const nowIso = new Date().toISOString();
      onMarkBackedUp();
      onDriveSyncComplete?.(nowIso);
      onNotify(`Saved "${created.name}" to Google Drive!`, 'success');
      await loadFiles(searchQuery);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveAccount(null);
        syncSavedAccountState();
      } else if (err instanceof DrivePermissionError) {
        setNeedsReconsent(true);
      }
      const msg = err instanceof Error ? err.message : 'Could not upload backup to Google Drive.';
      setDriveError(msg);
      onNotify(msg, 'error');
    } finally {
      setUploadingNew(false);
    }
  };

  const handleRestoreFromDrive = async (file: DriveBackupFile) => {
    setActiveFileId(file.id);
    setDriveError('');
    try {
      if (!(await ensureDriveSessionForAction())) {
        return;
      }
      const rawJson = await downloadDriveBackupFile(file.id);
      onInspectDriveJson(rawJson, `Google Drive: ${file.name}`);
      onNotify(`Loaded "${file.name}" for restore preview below.`, 'info');
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveAccount(null);
        syncSavedAccountState();
      } else if (err instanceof DrivePermissionError) {
        setNeedsReconsent(true);
      }
      const msg = err instanceof Error ? err.message : 'Could not download backup from Google Drive.';
      setDriveError(msg);
      onNotify(msg, 'error');
    } finally {
      setActiveFileId(null);
    }
  };

  const handleConfirmMutation = async () => {
    if (!pendingMutation) return;
    setMutating(true);
    setDriveError('');
    try {
      if (!(await ensureDriveSessionForAction())) {
        return;
      }
      if (pendingMutation.type === 'overwrite') {
        const payload = buildBackupPayload(data, accountCredentials);
        const updated = await overwriteDriveBackupFile(
          pendingMutation.file.id,
          pendingMutation.file.name,
          payload
        );
        const nowIso = new Date().toISOString();
        onMarkBackedUp();
        onDriveSyncComplete?.(nowIso);
        onNotify(`Updated "${updated.name}" in Google Drive!`, 'success');
      } else {
        await deleteDriveBackupFile(pendingMutation.file.id);
        onNotify(`Deleted "${pendingMutation.file.name}" from Google Drive.`, 'info');
      }
      setPendingMutation(null);
      await loadFiles(searchQuery);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveAccount(null);
        syncSavedAccountState();
      } else if (err instanceof DrivePermissionError) {
        setNeedsReconsent(true);
      }
      const msg =
        err instanceof Error ? err.message : 'Google Drive operation could not be completed.';
      setDriveError(msg);
      onNotify(msg, 'error');
    } finally {
      setMutating(false);
    }
  };

  const activeAccount = driveAccount || savedDriveAccount;
  const connectionState = resolveGoogleDriveConnectionUiState({
    liveAccount: driveAccount,
    rememberedAccount: savedDriveAccount,
    hasLiveToken,
    isRefreshing: isRefreshingSession,
  });
  const isConnected = connectionState === 'connected';
  const hasSavedAccount = connectionState !== 'disconnected' && Boolean(activeAccount);
  const autoSaveState = resolveDriveAutoSaveState({
    hasDriveLinked: hasSavedAccount,
    hasLiveSession: isConnected,
    isOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
    isSyncing: driveSyncing || uploadingNew || mutating,
    hasPendingBackup: drivePendingBackup,
    needsReconnect: driveNeedsReconnect || (!isConnected && !isRefreshingSession),
  });
  const autoSaveStatusLabel = formatDriveAutoSaveStatusLabel(autoSaveState);
  const effectiveError = driveError || driveSyncError;

  return (
    <div className="rounded-2xl border border-blue-200 dark:border-blue-800/80 p-4 space-y-3 bg-blue-50/45 dark:bg-blue-950/30">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="font-extrabold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
            <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Google Drive Cloud Backup</span>
            {isConnected ? (
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-[10px] font-extrabold">
                CONNECTED
              </span>
            ) : connectionState === 'refreshing' ? (
              <span className="px-1.5 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 text-[10px] font-extrabold">
                RESTORING...
              </span>
            ) : connectionState === 'session_saved' ? (
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-[10px] font-extrabold">
                LINKED
              </span>
            ) : null}
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
            {hasSavedAccount && activeAccount
              ? `Connected as ${activeAccount.displayName}${activeAccount.email && activeAccount.email !== activeAccount.displayName ? ` (${activeAccount.email})` : ''} · Folder: ${businessFolderName}${driveLastSyncAt ? ` · Last Drive sync: ${new Date(driveLastSyncAt).toLocaleTimeString()}` : ''}`
              : 'Sign in with your own Google account to back up, browse, and restore POS data directly in your personal Google Drive.'}
          </p>
        </div>

        {hasSavedAccount && (
          <div
            className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
            title="This Google account stays permanently linked for automatic backups"
          >
            <Lock className="w-3 h-3 shrink-0" />
            <span>Always Linked</span>
          </div>
        )}
      </div>

      {effectiveError && (
        <div
          role="alert"
          className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300 font-semibold space-y-2"
        >
          <div>{effectiveError}</div>
          {needsReconsent && (
            <button
              type="button"
              disabled={isLoggingIn}
              onClick={() => void handleGoogleSignIn(true, activeAccount?.email)}
              className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold text-[11px] cursor-pointer"
            >
              {isLoggingIn ? 'Reconnecting...' : 'Reconnect Google Drive with Permissions'}
            </button>
          )}
        </div>
      )}

      {!hasSavedAccount ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-0.5">
          {/* Official Google Material Sign-In Button Styling */}
          <button
            type="button"
            disabled={isLoggingIn}
            onClick={() => void handleGoogleSignIn(false)}
            aria-label="Sign in with Google"
            className="gsi-material-button inline-flex items-center justify-center gap-2.5 min-h-[42px] px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-600 shadow-xs text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
          >
            <span className="w-[18px] h-[18px] shrink-0 block" aria-hidden="true">
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-full h-full block"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
                <path fill="none" d="M0 0h48v48H0z" />
              </svg>
            </span>
            <span className="gsi-material-button-contents">
              {isLoggingIn ? 'Signing in with Google...' : 'Sign in with Google'}
            </span>
          </button>

          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            App-only file access (<span className="font-bold text-slate-700 dark:text-slate-200">{businessFolderName}</span>)
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          {!isConnected && !isRefreshingSession && activeAccount && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-blue-100/70 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-3 py-2.5">
              <div className="text-[11px] text-blue-950 dark:text-blue-200 font-medium">
                Your temporary Google access token expired. Sign in once to resume automatic Drive syncing.
              </div>
              <button
                type="button"
                disabled={isLoggingIn}
                onClick={() => void handleGoogleSignIn(false, activeAccount.email)}
                className="min-h-[34px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-[11px] font-bold shrink-0 cursor-pointer"
              >
                {isLoggingIn ? 'Connecting...' : 'Reconnect Google Drive'}
              </button>
            </div>
          )}

          {/* Permanently Locked Auto-Backup to Google Drive Setting */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-white/85 dark:bg-slate-900/80 border border-blue-200/90 dark:border-blue-800/80 px-3 py-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Auto-Backup to Google Drive</span>
              </div>
              <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                Permanently locked ON · Updates <span className="font-mono font-semibold">{businessAutoBackupFilename}</span> automatically on every sale, stock edit &amp; login
                {driveSyncing ? '' : drivePendingBackup ? ' · Retry queued' : ''}
              </div>
            </div>
            <div
              data-testid="drive-auto-save-locked-badge"
              title="Auto-save to Google Drive is permanently locked ON to protect store records"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-extrabold shrink-0 whitespace-nowrap ${
                autoSaveState === 'reconnect_needed' || autoSaveState === 'offline'
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200'
                  : autoSaveState === 'syncing'
                  ? 'border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200'
                  : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
              }`}
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span>{driveAutoBackupLocked ? autoSaveStatusLabel : 'Locked ON'}</span>
            </div>
          </div>

          {/* Primary Action + Search */}
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={uploadingNew || mutating}
              onClick={handleUploadNewSnapshot}
              className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CloudUpload className="w-4 h-4 shrink-0" />
              <span>{uploadingNew ? 'Uploading to Drive...' : 'Save New Backup to Google Drive'}</span>
            </button>
            <button
              type="button"
              disabled={loadingFiles}
              onClick={() => void loadFiles(searchQuery, true)}
              aria-label="Refresh Google Drive backups"
              className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-blue-800 dark:text-blue-200 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {/* Search Drive Backups */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadFiles(searchQuery, true);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search backup files in Google Drive..."
                aria-label="Search backup files in Google Drive"
                className="w-full min-h-[36px] pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <button
              type="submit"
              disabled={loadingFiles}
              className="min-h-[36px] px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-[11px] cursor-pointer"
            >
              Search
            </button>
          </form>

          {/* Explicit Confirmation Dialog for Overwrite / Delete / Enable Auto-Backup in Google Drive */}
          {pendingMutation && (
            <div
              role="alertdialog"
              aria-modal="false"
              aria-labelledby="drive-confirm-title"
              className={`rounded-xl border p-3 space-y-2.5 ${
                pendingMutation.type === 'delete'
                  ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700'
                  : 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700'
              }`}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    pendingMutation.type === 'delete'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div
                    id="drive-confirm-title"
                    className="font-extrabold text-slate-900 dark:text-slate-100 text-xs"
                  >
                    {pendingMutation.type === 'delete'
                      ? `Delete "${pendingMutation.file.name}" from Google Drive?`
                      : `Overwrite "${pendingMutation.file.name}" in Google Drive?`}
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-0.5">
                    {pendingMutation.type === 'delete'
                      ? 'This will permanently remove this backup file from your Google Drive. This action cannot be undone.'
                      : 'This will replace the saved contents of this Google Drive file with your current POS data.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => setPendingMutation(null)}
                  className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[11px] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={mutating}
                  onClick={handleConfirmMutation}
                  className={`min-h-[34px] px-3.5 rounded-lg text-white font-extrabold text-[11px] disabled:opacity-60 cursor-pointer ${
                    pendingMutation.type === 'delete'
                      ? 'bg-rose-700 hover:bg-rose-800'
                      : 'bg-amber-700 hover:bg-amber-800'
                  }`}
                >
                  {mutating
                    ? pendingMutation.type === 'delete'
                      ? 'Deleting...'
                      : 'Saving...'
                    : pendingMutation.type === 'delete'
                    ? 'Confirm Delete'
                    : 'Confirm Overwrite'}
                </button>
              </div>
            </div>
          )}

          {/* Drive Backup File List */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Saved Backups in Google Drive ({files.length})</span>
              </span>
              {loadingFiles && <span className="text-blue-600 dark:text-blue-400">Loading...</span>}
            </div>

            {files.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                {loadingFiles || isRefreshingSession
                  ? 'Checking your Google Drive backups...'
                  : !isConnected
                  ? 'Google Drive account linked. Reconnect Google Drive above or click Refresh to view your Drive backups.'
                  : `No POS backup files found yet. Auto-backup will create ${businessAutoBackupFilename} on your next save.`}
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto">
                {files.map((file) => {
                  const isBusyRow = activeFileId === file.id;
                  return (
                    <li
                      key={file.id}
                      className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate text-xs flex items-center gap-1.5">
                          <span className="truncate">{file.name}</span>
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="View in Google Drive"
                              aria-label={`Open ${file.name} in Google Drive`}
                              className="text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                          {file.modifiedTime ? new Date(file.modifiedTime).toLocaleString() : 'Unknown date'} ·{' '}
                          {formatDriveFileSize(file.size)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={isBusyRow || mutating}
                          onClick={() => void handleRestoreFromDrive(file)}
                          aria-label={`Restore ${file.name} from Google Drive`}
                          className="min-h-[30px] px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>{isBusyRow ? 'Loading...' : 'Restore'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusyRow || mutating}
                          onClick={() => setPendingMutation({ type: 'overwrite', file })}
                          aria-label={`Overwrite ${file.name} in Google Drive`}
                          className="min-h-[30px] px-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 text-amber-800 dark:text-amber-200 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Update</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusyRow || mutating}
                          onClick={() => setPendingMutation({ type: 'delete', file })}
                          aria-label={`Delete ${file.name} from Google Drive`}
                          className="min-h-[30px] px-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 font-bold text-[11px] inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
