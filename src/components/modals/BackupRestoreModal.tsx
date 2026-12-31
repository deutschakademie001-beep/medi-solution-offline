import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Lock,
  LogOut,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BackupPayload, PosStateData } from '../../types/pos';
import { buildBackupPayload, getGroupedKhataAccounts, validateBackupJson } from '../../utils/posLogic';
import { getBusinessProfile } from '../../utils/businessProfiles';
import { buildDriveBackupFilename } from '../../utils/googleDriveHelpers';
import {
  getSavedBackupFolder,
  pickBackupFolder,
  saveBackupToSelectedFolder,
  supportsFolderPicker,
  type BackupFolderSelection,
} from '../../utils/backupFolder';

interface BackupRestoreModalProps {
  open: boolean;
  data: PosStateData;
  accountCredentials?: BackupPayload['accountCredentials'];
  accountLabel?: string | null;
  lastBackupAt: string | null;
  autoSync: boolean;
  syncStatus: 'synced' | 'syncing' | 'pending' | 'offline';
  pendingChangesCount?: number;
  realtimeConnected?: boolean;
  driveLastSyncAt?: string | null;
  driveSyncing?: boolean;
  drivePendingBackup?: boolean;
  driveNeedsReconnect?: boolean;
  driveSyncError?: string;
  onDriveSyncComplete?: (timestamp: string) => void;
  onDriveSessionReady?: () => void;
  onBackupNow?: () => Promise<void>;
  onSignOutAccount?: () => Promise<void>;
  onRefreshAppCode?: () => Promise<void>;
  onClose: () => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onApplyRestore: (payload: BackupPayload) => Promise<void> | void;
  onClearAllData?: () => Promise<boolean | void>;
  onMarkBackedUp: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  open,
  data,
  accountCredentials,
  accountLabel = null,
  lastBackupAt,
  autoSync: _autoSync,
  syncStatus,
  pendingChangesCount: _pendingChangesCount = 0,
  realtimeConnected = false,
  driveLastSyncAt = null,
  driveSyncing = false,
  drivePendingBackup = false,
  driveNeedsReconnect = false,
  driveSyncError = '',
  onDriveSyncComplete,
  onDriveSessionReady,
  onBackupNow,
  onSignOutAccount,
  onRefreshAppCode,
  onClose,
  onToggleAutoSync: _onToggleAutoSync,
  onApplyRestore,
  onClearAllData,
  onMarkBackedUp,
  onNotify,
}) => {
  const [pasteText, setPasteText] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [previewPayload, setPreviewPayload] = useState<BackupPayload | null>(null);
  const [previewSourceLabel, setPreviewSourceLabel] = useState<string>('');
  const [parseError, setParseError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [savedFolder, setSavedFolder] = useState<BackupFolderSelection | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    void getSavedBackupFolder().then(setSavedFolder);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const profile = getBusinessProfile(data.store);
  const formattedLastBackup = (() => {
    if (!lastBackupAt) return null;
    const d = new Date(lastBackupAt);
    return Number.isNaN(d.getTime()) ? null : d.toLocaleString();
  })();

  const khataAccountsCount = getGroupedKhataAccounts(
    data.sales,
    data.khataPayments,
    undefined,
    data.khataParties || [],
    data.khataEntries || []
  ).length;

  const handleDownloadBackup = () => {
    const payload = buildBackupPayload(data, accountCredentials);
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const now = new Date();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildDriveBackupFilename(
      data.store.name || profile.defaultStoreName,
      now,
      profile.id
    );
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onMarkBackedUp();
    onNotify(`Downloaded ${a.download}!`, 'success');
  };

  const handleCopyJson = () => {
    const jsonStr = JSON.stringify(buildBackupPayload(data, accountCredentials));
    navigator.clipboard
      ?.writeText(jsonStr)
      .then(() => {
        onMarkBackedUp();
        onNotify('Backup JSON copied to clipboard!', 'success');
      })
      .catch(() => onNotify('Could not copy automatically. Use Download .json.', 'error'));
  };

  const inspectRawJson = (raw: string | Record<string, unknown>, source = 'Local JSON file') => {
    setParseError('');
    setPreviewPayload(null);
    setPreviewSourceLabel('');
    try {
      const validated = validateBackupJson(raw);
      setPreviewPayload(validated);
      setPreviewSourceLabel(source);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Invalid backup JSON.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => inspectRawJson(String(ev.target?.result || ''), file.name);
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => inspectRawJson(String(ev.target?.result || ''), file.name);
    reader.readAsText(file);
  };

  const statusBadgeText =
    syncStatus === 'offline' ? 'OFFLINE · QUEUED' : 'LOCKED ON';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-modal-title"
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2
              id="backup-modal-title"
              className="text-base font-extrabold text-slate-900 dark:text-slate-100"
            >
              Data Backup &amp; Restore
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formattedLastBackup
                ? `Last Backup: ${formattedLastBackup}`
                : 'Your store data stays private on your device and local server'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backup modal"
            className="w-9 h-9 rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Current Store Stats */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
            {[
              [profile.labels.itemPlural, data.medicines.length],
              ['Invoices', data.sales.length],
              ['Khata', khataAccountsCount],
              ['Pays', data.khataPayments.length],
              ['Shifts', data.shiftHistory.length + 1],
              ['Held', data.heldBills.length],
            ].map(([label, val]) => (
              <div
                key={String(label)}
                className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
              >
                <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">{label}</div>
                <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                  {val}
                </div>
              </div>
            ))}
          </div>

          {/* Automatic Sync & Account Controls */}
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/80 p-4 space-y-3 bg-emerald-50/50 dark:bg-emerald-950/35">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex-1 min-w-0">
                  <div className="font-extrabold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5">
                    <HardDrive className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span>Automatic Local &amp; Server Backup ({statusBadgeText})</span>
                  </div>
                  <p className="text-[11px] text-emerald-900/85 dark:text-emerald-300 mt-0.5">
                    {accountLabel
                      ? `Signed in as ${accountLabel}. Every sale, stock edit, and Khata entry saves immediately on this device and syncs automatically to your server.`
                      : 'Every sale, stock edit, and Khata entry saves immediately on this device and syncs automatically to your server.'}
                  </p>
                </div>
                {onSignOutAccount && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onSignOutAccount();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-700 dark:hover:text-rose-300 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Sign Out</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-emerald-900/85 dark:text-emerald-300 font-medium">
                  Automatically saves &amp; syncs changes to your server whenever online (cannot be accidentally disabled)
                </span>
                <span
                  data-testid="server-auto-save-locked-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white/90 dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 text-[10px] font-extrabold shrink-0 whitespace-nowrap"
                >
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Locked ON</span>
                </span>
              </div>

              {onBackupNow && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onBackupNow();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {busy
                      ? 'Syncing Now...'
                      : realtimeConnected
                      ? 'Sync & Pull Latest Now (Live Connected)'
                      : 'Sync & Backup Snapshot Now'}
                  </span>
                </button>
              )}

              <p className="text-[11px] text-emerald-900/80 dark:text-emerald-300/85">
                Every sale, stock update, invoice, and Khata entry automatically syncs across your mobile and PC devices.
              </p>
            </div>

          {/* Save Backup to Selected Folder */}
          {supportsFolderPicker() && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FolderOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                      Backup Folder on Device
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {savedFolder ? `Selected: ${savedFolder.name}` : 'No folder selected yet'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={folderBusy}
                  onClick={async () => {
                    setFolderBusy(true);
                    try {
                      const picked = await pickBackupFolder();
                      if (picked) {
                        setSavedFolder(picked);
                        onNotify(`Backup folder set to "${picked.name}"`, 'success');
                      }
                    } catch (err) {
                      onNotify(
                        err instanceof Error ? err.message : 'Could not select folder.',
                        'error'
                      );
                    } finally {
                      setFolderBusy(false);
                    }
                  }}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {savedFolder ? 'Change Folder' : 'Select Folder'}
                </button>
              </div>
              <button
                type="button"
                disabled={folderBusy}
                onClick={async () => {
                  setFolderBusy(true);
                  try {
                    const payload = buildBackupPayload(data, accountCredentials);
                    const jsonStr = JSON.stringify(payload, null, 2);
                    const filename = buildDriveBackupFilename(
                      data.store.name || profile.defaultStoreName,
                      new Date(),
                      profile.id
                    );
                    const res = await saveBackupToSelectedFolder(filename, jsonStr);
                    if (res.cancelled) return;
                    if (res.saved) {
                      const refreshed = await getSavedBackupFolder();
                      if (refreshed) setSavedFolder(refreshed);
                      onMarkBackedUp();
                      onNotify(
                        `Saved ${filename} to "${res.folderName || savedFolder?.name || 'Folder'}"!`,
                        'success'
                      );
                    } else {
                      handleDownloadBackup();
                    }
                  } catch (err) {
                    onNotify(
                      err instanceof Error ? err.message : 'Could not save to selected folder.',
                      'error'
                    );
                  } finally {
                    setFolderBusy(false);
                  }
                }}
                className="w-full min-h-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-4 h-4 shrink-0" />
                <span>
                  {folderBusy
                    ? 'Saving Backup...'
                    : savedFolder
                    ? `Save Backup to "${savedFolder.name}"`
                    : 'Select Folder & Save Backup'}
                </span>
              </button>
            </div>
          )}

          {/* Export JSON & Refresh App Code */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="min-h-[42px] px-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 border border-transparent dark:border-slate-700 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Download .json</span>
            </button>
            <button
              type="button"
              onClick={handleCopyJson}
              className="min-h-[42px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Copy className="w-4 h-4 shrink-0" />
              <span>Copy JSON</span>
            </button>
            {onRefreshAppCode && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await onRefreshAppCode();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="col-span-2 sm:col-span-1 min-h-[42px] px-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-900 dark:text-indigo-200 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>Refresh App Code</span>
              </button>
            )}
          </div>

          {/* Restore Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30 p-4 text-center space-y-2.5"
          >
            <Upload className="w-6 h-6 text-slate-400 dark:text-slate-500 mx-auto" />
            <div className="font-bold text-slate-700 dark:text-slate-200">
              Restore from POS .json backup file
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <label className="min-h-[38px] px-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-800 dark:text-indigo-300 font-bold inline-flex items-center cursor-pointer">
                <span>Browse .json File</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowPaste((prev) => !prev)}
                className="min-h-[38px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold cursor-pointer"
              >
                {showPaste ? 'Hide Paste Box' : 'Paste JSON Text'}
              </button>
            </div>

            {showPaste && (
              <div className="space-y-2 text-left pt-2">
                <textarea
                  rows={4}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder="Paste Medi Solution POS JSON backup here..."
                  className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => inspectRawJson(pasteText, 'Pasted JSON')}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-800 text-white font-bold cursor-pointer"
                >
                  Validate JSON
                </button>
              </div>
            )}
          </div>

          {parseError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-3 py-2 text-rose-700 dark:text-rose-300 font-semibold">
              {parseError}
            </div>
          )}

          {previewPayload && (
            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-3.5 space-y-2.5">
              <div className="font-extrabold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Backup Validated &amp; Ready to Restore</span>
              </div>
              {previewSourceLabel && (
                <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                  Source: {previewSourceLabel}
                </div>
              )}
              <div className="grid grid-cols-2 gap-1.5 text-emerald-900 dark:text-emerald-200 font-mono text-[11px]">
                <div className="col-span-2 font-bold">
                  Store: {previewPayload.data.store.name}
                  {previewPayload.data.store.phone ? ` (${previewPayload.data.store.phone})` : ''}
                </div>
                {previewPayload.data.store.address && (
                  <div className="col-span-2 truncate">
                    Address: {previewPayload.data.store.address}
                  </div>
                )}
                <div>{getBusinessProfile(previewPayload.data.store).labels.itemPlural}: {previewPayload.data.medicines.length}</div>
                <div>Invoices: {previewPayload.data.sales.length}</div>
                <div>Khata Pays: {previewPayload.data.khataPayments.length}</div>
                <div>Closed Shifts: {previewPayload.data.shiftHistory.length}</div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPreviewPayload(null);
                    setPreviewSourceLabel('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onApplyRestore(previewPayload);
                      setPreviewPayload(null);
                      setPreviewSourceLabel('');
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-extrabold cursor-pointer"
                >
                  {busy ? 'Restoring...' : 'Confirm & Restore Data'}
                </button>
              </div>
            </div>
          )}

          {onClearAllData && (
            <div className="rounded-2xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/60 dark:bg-rose-950/35 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-extrabold text-rose-950 dark:text-rose-200 flex items-center gap-1.5">
                    <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>Reset Local Store Data</span>
                  </div>
                  <p className="text-[11px] text-rose-800/90 dark:text-rose-300 mt-0.5">
                    Clears {profile.labels.itemPlural.toLowerCase()}, invoices, Khata records, held bills &amp; shift history for this account. Download a .json backup first if you want to keep a copy.
                  </p>
                </div>
              </div>

              {!confirmWipe ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmWipe(true)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Remove All Local Data (Reset Store)</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmWipe(false)}
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const ok = await onClearAllData();
                        if (ok !== false) {
                          setConfirmWipe(false);
                          setPreviewPayload(null);
                        }
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white font-extrabold cursor-pointer"
                  >
                    {busy ? 'Clearing...' : 'Confirm Wipe Local Data'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Small unobtrusive footer note */}
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              Your store data stays private and automatically synced — you can download or restore .json backups anytime.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
