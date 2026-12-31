export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

export const DRIVE_BACKUP_FOLDER_NAME = 'Medi Solution Backups';
export const DRIVE_AUTO_BACKUP_FILENAME = 'MediSolution_AutoBackup.json';

export function isValidGoogleOAuthClientId(value: string | undefined | null): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.startsWith('GOCSPX-')) return false;
  return /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(trimmed);
}

export function resolveGoogleDriveClientId(
  envValue: string | undefined | null,
  fallbackClientId: string
): string {
  const candidate = String(envValue || '').trim();
  if (isValidGoogleOAuthClientId(candidate)) {
    return candidate;
  }
  return String(fallbackClientId || '').trim();
}

export function sanitizeDriveFilenamePart(input: string): string {
  const cleaned = (input || 'Store')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || 'Store';
}

export function sanitizeDriveFolderLabel(input?: string | null): string {
  const cleaned = String(input || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 48)
    .trim();
  return cleaned || 'Store';
}

/**
 * Folder name in Google Drive uses the user's own business/store name so every
 * business stores its backups under its own folder rather than "Medi Solution".
 */
export function buildDriveBackupFolderName(storeName?: string | null): string {
  const label = sanitizeDriveFolderLabel(storeName);
  return `${label} Backups`;
}

/**
 * Auto-backup filename uses the user's own business/store name (and optional
 * business type suffix) so each business maintains its own clearly named file.
 */
export function buildDriveAutoBackupFilename(
  storeName?: string | null,
  businessType?: string | null
): string {
  const safeStore = sanitizeDriveFilenamePart(storeName || 'Store');
  const safeBiz = businessType ? sanitizeDriveFilenamePart(businessType) : '';
  return safeBiz
    ? `${safeStore}_${safeBiz}_AutoBackup.json`
    : `${safeStore}_AutoBackup.json`;
}

/**
 * Manual timestamped backup filename named after the user's own business.
 */
export function buildDriveBackupFilename(
  storeName: string,
  now: Date = new Date(),
  businessType?: string | null
): string {
  const safeStore = sanitizeDriveFilenamePart(storeName);
  const safeBiz = businessType ? `_${sanitizeDriveFilenamePart(businessType)}` : '';
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${safeStore}${safeBiz}_${yyyy}-${mm}-${dd}_${hh}${min}.json`;
}

export function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function buildDriveQueryForFolder(folderName: string = DRIVE_BACKUP_FOLDER_NAME): string {
  const escaped = escapeDriveQueryValue(folderName);
  return `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
}

export function buildDriveQueryForBackups(folderId: string, searchTerm?: string): string {
  const escapedFolder = escapeDriveQueryValue(folderId);
  const base = `'${escapedFolder}' in parents and trashed = false and (mimeType = 'application/json' or name contains '.json')`;
  const trimmed = (searchTerm || '').trim();
  if (!trimmed) return base;
  const escapedSearch = escapeDriveQueryValue(trimmed);
  return `${base} and name contains '${escapedSearch}'`;
}

export function buildDriveQueryForNamedFile(folderId: string, fileName: string): string {
  const escapedFolder = escapeDriveQueryValue(folderId);
  const escapedName = escapeDriveQueryValue(fileName);
  return `'${escapedFolder}' in parents and name = '${escapedName}' and trashed = false`;
}

export function buildDriveQueryAllJsonBackups(searchTerm?: string, storeName?: string | null): string {
  const safeStore = storeName ? sanitizeDriveFilenamePart(storeName) : '';
  const nameFilter = safeStore
    ? `(name contains '${escapeDriveQueryValue(safeStore)}' or name contains 'MediSolution')`
    : `name contains 'MediSolution'`;
  const base = `trashed = false and (mimeType = 'application/json' or name contains '.json') and ${nameFilter}`;
  const trimmed = (searchTerm || '').trim();
  if (!trimmed) return base;
  const escapedSearch = escapeDriveQueryValue(trimmed);
  return `${base} and name contains '${escapedSearch}'`;
}

export function buildMultipartDriveBody(
  metadata: Record<string, unknown>,
  jsonContent: string,
  boundary = 'medi_solution_drive_boundary_v1'
): { contentType: string; body: string } {
  const delimiter = `--${boundary}`;
  const closeDelimiter = `--${boundary}--`;
  const body = [
    delimiter,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    delimiter,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonContent,
    closeDelimiter,
  ].join('\r\n');

  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body,
  };
}

export function formatDriveFileSize(bytes?: string | number): string {
  const num = typeof bytes === 'string' ? Number(bytes) : bytes;
  if (!Number.isFinite(num) || !num || num < 0) return '—';
  if (num < 1024) return `${Math.round(num)} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseDriveErrorMessage(status: number, rawBody: string): string {
  if (status === 401) {
    return 'Google Drive session expired. Click "Sign in with Google" to reconnect.';
  }
  if (status === 403) {
    try {
      const parsed = JSON.parse(rawBody);
      const reason = parsed?.error?.errors?.[0]?.reason || '';
      const msg = parsed?.error?.message || '';
      if (reason === 'insufficientPermissions' || /insufficient/i.test(msg)) {
        return 'Google Drive file permission was not granted. Click "Reconnect Google Drive" and allow Google Drive access.';
      }
      if (reason === 'accessNotConfigured' || /has not been used in project|is disabled/i.test(msg)) {
        return 'Google Drive API is not enabled on the linked Google Cloud project yet. Enable Google Drive API in Google Cloud Console or use Download .json backup.';
      }
    } catch {
      // fall through
    }
    return 'Google Drive access was denied or missing file permission. Click "Sign in with Google" and grant Drive access.';
  }
  if (status === 404) {
    return 'That backup file could not be found in Google Drive (it may have been deleted or moved).';
  }
  try {
    const parsed = JSON.parse(rawBody);
    const msg = parsed?.error?.message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim();
    }
  } catch {
    // ignore JSON parse errors
  }
  return `Google Drive request failed (HTTP ${status}).`;
}

export function parseGoogleSignInError(err: unknown, currentHost = ''): string {
  const code = String((err as { code?: string })?.code || '').trim();
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  if (
    code === 'popup_closed' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return 'Google sign-in popup was closed before finishing. Please try again and complete the sign-in window.';
  }
  if (code === 'popup_failed_to_open' || code === 'auth/popup-blocked') {
    return 'Browser blocked the Google sign-in popup. Allow popups for this site and click "Sign in with Google" again.';
  }
  if (code === 'origin_mismatch' || code === 'auth/unauthorized-domain' || /origin_mismatch/i.test(rawMessage)) {
    const hostPart = currentHost ? ` (https://${currentHost})` : '';
    return `This app origin${hostPart} must be listed under Authorized JavaScript origins in your Google Cloud OAuth Web Client ID settings.`;
  }
  if (code === 'access_denied' || /access_denied|403|verification/i.test(rawMessage)) {
    return 'Google sign-in access was denied. Make sure your Google email is added under OAuth consent screen Test Users (or publish the app) in Google Cloud Console.';
  }
  if (code === 'auth/network-request-failed' || /accounts\.google\.com/i.test(rawMessage)) {
    return 'Network error while contacting Google Sign-In. Check your internet connection or disable script/popup blockers for accounts.google.com.';
  }
  return rawMessage || 'Could not sign in with Google. Please try again.';
}

export interface PersistedGoogleDriveAccount {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  connectedAt?: string;
}

export const GOOGLE_DRIVE_CONNECTED_ACCOUNT_KEY = 'medi_solution_gdrive_account_v1';

export function sanitizeGoogleDriveAccountProfile(
  raw: unknown
): PersistedGoogleDriveAccount | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const uid = typeof obj.uid === 'string' ? obj.uid.trim() : '';
  const email = typeof obj.email === 'string' ? obj.email.trim() : '';
  const displayName = typeof obj.displayName === 'string' ? obj.displayName.trim() : '';
  const photoURL = typeof obj.photoURL === 'string' ? obj.photoURL.trim() : '';
  const connectedAt = typeof obj.connectedAt === 'string' ? obj.connectedAt.trim() : undefined;

  if (!uid && !email && !displayName) return null;

  return {
    uid: uid || email || 'google_drive_user',
    email,
    displayName: displayName || email || 'Google Drive Account',
    photoURL,
    ...(connectedAt ? { connectedAt } : {}),
  };
}

export function resolveGoogleDrivePosUid(account: {
  uid?: string | null;
  email?: string | null;
}): string {
  const safeSub = (account.uid || account.email || 'user')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  return `gdrive_${safeSub}`;
}

export type GoogleDriveConnectionUiState =
  | 'connected'
  | 'refreshing'
  | 'session_saved'
  | 'disconnected';

export function resolveGoogleDriveConnectionUiState(params: {
  liveAccount: PersistedGoogleDriveAccount | null;
  rememberedAccount: PersistedGoogleDriveAccount | null;
  hasLiveToken: boolean;
  isRefreshing?: boolean;
}): GoogleDriveConnectionUiState {
  if (params.hasLiveToken && (params.liveAccount || params.rememberedAccount)) {
    return 'connected';
  }
  if (params.rememberedAccount) {
    return params.isRefreshing ? 'refreshing' : 'session_saved';
  }
  return 'disconnected';
}

export function isDriveSessionActive(
  expiresAtMs: number | null | undefined,
  nowMs: number = Date.now(),
  safetyBufferMs = 15000
): boolean {
  if (typeof expiresAtMs !== 'number' || !Number.isFinite(expiresAtMs) || expiresAtMs <= 0) {
    return false;
  }
  return nowMs < expiresAtMs - safetyBufferMs;
}

export function isValidDriveFileId(fileId: string | null | undefined): boolean {
  const clean = String(fileId || '').trim();
  return /^[a-zA-Z0-9_-]{4,200}$/.test(clean);
}

export function shouldAutoRefreshDriveOnBoot(params: {
  isAuthenticated: boolean;
  activeUid: string | null;
  rememberedDriveAccount: PersistedGoogleDriveAccount | null;
  hasLiveToken: boolean;
  isOnline: boolean;
}): boolean {
  if (!params.isAuthenticated || !params.isOnline || params.hasLiveToken) {
    return false;
  }
  if (params.rememberedDriveAccount) {
    return true;
  }
  return Boolean(params.activeUid && params.activeUid.startsWith('gdrive_'));
}

export const DRIVE_AUTO_BACKUP_LOCKED_KEY = 'medi_solution_drive_auto_backup_v1';
export const DRIVE_LAST_SYNC_KEY_PREFIX = 'medi_solution_drive_last_sync_';
export const DRIVE_PENDING_BACKUP_KEY_PREFIX = 'medi_solution_drive_pending_';

export type DriveAutoSaveState =
  | 'saved'
  | 'syncing'
  | 'queued'
  | 'reconnect_needed'
  | 'offline'
  | 'not_connected';

/**
 * Auto-save to server & linked Google Drive is permanently locked ON so store
 * records can never silently stop backing up from an accidental toggle.
 */
export function isAutoSavePermanentlyLocked(): true {
  return true;
}

export function getDriveLastSyncStorageKey(uid: string | null | undefined): string {
  const clean = String(uid || 'default').trim().slice(0, 120) || 'default';
  return `${DRIVE_LAST_SYNC_KEY_PREFIX}${clean}`;
}

export function getDrivePendingBackupStorageKey(uid: string | null | undefined): string {
  const clean = String(uid || 'default').trim().slice(0, 120) || 'default';
  return `${DRIVE_PENDING_BACKUP_KEY_PREFIX}${clean}`;
}

/**
 * Bounded exponential backoff for transient Google Drive auto-save retries:
 * attempt 0 -> 3s, 1 -> 6s, 2 -> 12s, 3 -> 24s, 4 -> 48s, >=5 -> 60s.
 */
export function resolveDriveAutoBackupRetryDelayMs(attempt: number): number {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(60_000, 3_000 * Math.pow(2, safeAttempt));
}

export function isTransientDriveError(statusOrErr: number | string | unknown): boolean {
  if (typeof statusOrErr === 'number') {
    return statusOrErr === 0 || statusOrErr === 408 || statusOrErr === 429 || statusOrErr >= 500;
  }
  const msg =
    statusOrErr instanceof Error
      ? `${statusOrErr.name} ${statusOrErr.message}`
      : String(statusOrErr || '');
  if (/DriveAuthExpiredError|DrivePermissionError|session expired|permission was not granted|insufficient/i.test(msg)) {
    return false;
  }
  return /network|failed to fetch|timeout|timed out|abort|rate limit|rate exceeded|too many requests|quota|429|500|502|503|504|temporarily|could not sync|could not reach/i.test(
    msg
  );
}

export function shouldFlushDriveOnReconnect(params: {
  isOnline: boolean;
  isAuthenticated: boolean;
  hasDriveLinked: boolean;
  hasPendingLocalChanges: boolean;
  hasPendingDriveBackup: boolean;
}): boolean {
  if (!params.isOnline || !params.isAuthenticated || !params.hasDriveLinked) {
    return false;
  }
  return Boolean(params.hasPendingLocalChanges || params.hasPendingDriveBackup);
}

export function resolveDriveAutoSaveState(params: {
  hasDriveLinked: boolean;
  hasLiveSession: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  hasPendingBackup: boolean;
  needsReconnect: boolean;
}): DriveAutoSaveState {
  if (!params.hasDriveLinked) return 'not_connected';
  if (params.isSyncing) return 'syncing';
  if (!params.isOnline) return 'offline';
  if (params.needsReconnect && !params.hasLiveSession) return 'reconnect_needed';
  if (params.hasPendingBackup) return 'queued';
  if (!params.hasLiveSession) return 'reconnect_needed';
  return 'saved';
}

export function formatDriveAutoSaveStatusLabel(state: DriveAutoSaveState): string {
  switch (state) {
    case 'saved':
      return 'Auto-Save Locked ON · Synced';
    case 'syncing':
      return 'Syncing to Google Drive...';
    case 'queued':
      return 'Queued for Auto-Retry';
    case 'reconnect_needed':
      return 'Reconnect to Resume Auto-Save';
    case 'offline':
      return 'Offline · Saved Locally & Queued';
    case 'not_connected':
    default:
      return 'Locked ON · Sign in to Activate';
  }
}
