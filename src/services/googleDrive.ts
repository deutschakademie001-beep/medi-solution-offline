import type { BackupPayload } from '../types/pos';
import {
  buildDriveAutoBackupFilename,
  buildDriveBackupFilename,
  buildDriveBackupFolderName,
  buildDriveQueryAllJsonBackups,
  buildDriveQueryForBackups,
  buildDriveQueryForFolder,
  buildDriveQueryForNamedFile,
  buildMultipartDriveBody,
  GOOGLE_DRIVE_CONNECTED_ACCOUNT_KEY,
  isDriveSessionActive,
  parseDriveErrorMessage,
  resolveGoogleDriveClientId,
  sanitizeGoogleDriveAccountProfile,
  type DriveBackupFile,
  type PersistedGoogleDriveAccount,
} from '../utils/googleDriveHelpers';

// Least-privilege, non-sensitive scopes:
// - drive.file: creates, lists, reads, updates, and deletes only POS backup files created by this app
// - userinfo.email / userinfo.profile: shows the connected Google account label
export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
] as const;

const DEFAULT_GOOGLE_DRIVE_CLIENT_ID =
  '977569910298-5j2n3s7pido47ejulfrt8qfca6sdoau1.apps.googleusercontent.com';

const ENV_CLIENT_ID =
  typeof import.meta !== 'undefined'
    ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_GOOGLE_DRIVE_CLIENT_ID
    : undefined;

export const GOOGLE_DRIVE_CLIENT_ID = resolveGoogleDriveClientId(
  ENV_CLIENT_ID,
  DEFAULT_GOOGLE_DRIVE_CLIENT_ID
);

const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

interface GisErrorResponse {
  type?: string;
  message?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleIdentityGlobal {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        include_granted_scopes?: boolean;
        hint?: string;
        callback: (response: GisTokenResponse) => void;
        error_callback?: (error: GisErrorResponse) => void;
      }) => GisTokenClient;
      revoke?: (token: string, done?: () => void) => void;
    };
  };
}

function getGoogleGlobal(): GoogleIdentityGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { google?: GoogleIdentityGlobal }).google;
}

let gisLoadPromise: Promise<void> | null = null;

export function loadGoogleIdentityScript(): Promise<void> {
  if (getGoogleGlobal()?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    if (typeof document === 'undefined') {
      gisLoadPromise = null;
      reject(new Error('Google Sign-In is only available in a browser.'));
      return;
    }

    const timeout = window.setTimeout(() => {
      gisLoadPromise = null;
      reject(
        new Error(
          'Could not load Google Sign-In script. Check your internet connection or disable script blockers for accounts.google.com.'
        )
      );
    }, 12000);

    const finishOk = () => {
      window.clearTimeout(timeout);
      if (getGoogleGlobal()?.accounts?.oauth2?.initTokenClient) {
        resolve();
      } else {
        gisLoadPromise = null;
        reject(new Error('Google Identity Services loaded but OAuth2 client is unavailable.'));
      }
    };

    const finishErr = () => {
      window.clearTimeout(timeout);
      gisLoadPromise = null;
      reject(
        new Error(
          'Could not load Google Sign-In script (accounts.google.com). Please check your internet connection.'
        )
      );
    };

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_SRC}"]`
    );
    if (existing) {
      if (getGoogleGlobal()?.accounts?.oauth2?.initTokenClient) {
        finishOk();
        return;
      }
      existing.addEventListener('load', finishOk, { once: true });
      existing.addEventListener('error', finishErr, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = finishOk;
    script.onerror = finishErr;
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export function preloadGoogleIdentityScript(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  void loadGoogleIdentityScript().catch(() => {
    // Non-fatal preload; click handler will surface error if offline
  });
}

// Keep OAuth access token strictly in memory (never in localStorage/sessionStorage).
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;
let serverDriveConnected = false;
let serverDriveExpiresAt = 0;
let cachedAccount: GoogleDriveAccount | null = null;
let cachedFolderId: string | null = null;
let cachedFolderName: string | null = null;
let posSessionTokenForProxy: string | null = null;
let serverRestorePromise: Promise<{ account: GoogleDriveAccount; accessToken: string } | null> | null =
  null;
let serverRestoreCheckedThisLoad = false;

export type GoogleDriveAccount = PersistedGoogleDriveAccount;

type AuthListener = {
  onSuccess?: (account: GoogleDriveAccount, token: string) => void;
  onUnavailable?: () => void;
};

const authListeners = new Set<AuthListener>();

export function setDriveProxyPosToken(token: string | null): void {
  const next = token || null;
  if (next && next !== posSessionTokenForProxy) {
    serverRestoreCheckedThisLoad = false;
  }
  posSessionTokenForProxy = next;
}

function buildProxyHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(extra || {}),
  };
  if (posSessionTokenForProxy) {
    headers['X-Pos-Session-Token'] = posSessionTokenForProxy;
  }
  return headers;
}

export function readRememberedGoogleDriveAccount(): GoogleDriveAccount | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(GOOGLE_DRIVE_CONNECTED_ACCOUNT_KEY);
    if (!raw) return null;
    return sanitizeGoogleDriveAccountProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveRememberedGoogleDriveAccount(account: GoogleDriveAccount): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const sanitized = sanitizeGoogleDriveAccountProfile({
      ...account,
      connectedAt: account.connectedAt || new Date().toISOString(),
    });
    if (!sanitized) return;
    localStorage.setItem(GOOGLE_DRIVE_CONNECTED_ACCOUNT_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage errors
  }
}

export function clearRememberedGoogleDriveAccount(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(GOOGLE_DRIVE_CONNECTED_ACCOUNT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSavedOrCurrentGoogleDriveAccount(): GoogleDriveAccount | null {
  return cachedAccount || readRememberedGoogleDriveAccount();
}

function clearMemorySession(notify = true): void {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  serverDriveConnected = false;
  serverDriveExpiresAt = 0;
  cachedAccount = null;
  cachedFolderId = null;
  cachedFolderName = null;
  if (notify) {
    authListeners.forEach((l) => l.onUnavailable?.());
  }
}

export function getGoogleDriveAccessToken(): string | null {
  if (!cachedAccessToken) return null;
  if (cachedTokenExpiresAt > 0 && !isDriveSessionActive(cachedTokenExpiresAt)) {
    cachedAccessToken = null;
    cachedTokenExpiresAt = 0;
    if (!isServerDriveSessionActive()) {
      clearMemorySession(true);
    }
    return null;
  }
  return cachedAccessToken;
}

export function isServerDriveSessionActive(): boolean {
  if (!serverDriveConnected) return false;
  if (!isDriveSessionActive(serverDriveExpiresAt)) {
    serverDriveConnected = false;
    serverDriveExpiresAt = 0;
    if (!cachedAccessToken) {
      clearMemorySession(true);
    }
    return false;
  }
  return true;
}

export function hasActiveGoogleDriveSession(): boolean {
  return Boolean(getGoogleDriveAccessToken()) || isServerDriveSessionActive();
}

export function getCurrentGoogleDriveAccount(): GoogleDriveAccount | null {
  return hasActiveGoogleDriveSession() ? cachedAccount : null;
}

export function markServerDriveSessionActive(
  account: GoogleDriveAccount,
  expiresAt: number
): void {
  if (!isDriveSessionActive(expiresAt)) return;
  const sanitized = sanitizeGoogleDriveAccountProfile(account);
  if (!sanitized) return;
  serverDriveConnected = true;
  serverDriveExpiresAt = expiresAt;
  cachedAccount = sanitized;
  saveRememberedGoogleDriveAccount(sanitized);
  serverRestoreCheckedThisLoad = true;
  authListeners.forEach((l) => l.onSuccess?.(sanitized, cachedAccessToken || 'server-session'));
}

export function initGoogleDriveAuth(
  onAuthSuccess?: (account: GoogleDriveAccount, token: string) => void,
  onAuthUnavailable?: () => void
): () => void {
  preloadGoogleIdentityScript();
  const listener: AuthListener = { onSuccess: onAuthSuccess, onUnavailable: onAuthUnavailable };
  authListeners.add(listener);

  const token = getGoogleDriveAccessToken();
  if (token && cachedAccount) {
    onAuthSuccess?.(cachedAccount, token);
  } else if (isServerDriveSessionActive() && cachedAccount) {
    onAuthSuccess?.(cachedAccount, 'server-session');
  } else {
    onAuthUnavailable?.();
  }

  return () => {
    authListeners.delete(listener);
  };
}

async function fetchGoogleUserProfile(
  accessToken: string,
  fallbackAccount?: GoogleDriveAccount | null
): Promise<GoogleDriveAccount> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      const info = (await res.json()) as {
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
      };
      return {
        uid: info.sub || info.email || fallbackAccount?.uid || 'google_drive_user',
        email: info.email || fallbackAccount?.email || '',
        displayName: info.name || info.email || fallbackAccount?.displayName || 'Google Drive Account',
        photoURL: info.picture || fallbackAccount?.photoURL || '',
      };
    }
  } catch {
    // Non-fatal: Drive operations still work even if profile lookup is skipped
  }
  if (fallbackAccount) {
    return fallbackAccount;
  }
  return {
    uid: 'google_drive_user',
    email: '',
    displayName: 'Google Drive Account',
    photoURL: '',
  };
}

async function syncDriveTokenToServerSession(
  accessToken: string,
  expiresInSeconds: number
): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    const controller = new AbortController();
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 6000)
        : null;
    try {
      const res = await fetch('/api/drive/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildProxyHeaders({
          'Content-Type': 'application/json',
          'X-Google-Access-Token': accessToken,
        }),
        body: JSON.stringify({ accessToken, expiresIn: expiresInSeconds }),
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          connected?: boolean;
          expiresAt?: number;
        };
        if (json.ok && json.connected && typeof json.expiresAt === 'number') {
          serverDriveConnected = true;
          serverDriveExpiresAt = json.expiresAt;
        }
      }
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
  } catch {
    // Non-fatal: in-memory browser token still works immediately
  }
}

async function requestGoogleTokenViaGis(options: {
  prompt: string;
  hint?: string;
  timeoutMs?: number;
}): Promise<GisTokenResponse> {
  if (!GOOGLE_DRIVE_CLIENT_ID) {
    throw new Error('Google Drive Client ID is not configured.');
  }

  if (!getGoogleGlobal()?.accounts?.oauth2?.initTokenClient) {
    await loadGoogleIdentityScript();
  }

  const oauth2 = getGoogleGlobal()?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('Google Sign-In is unavailable in this browser.');
  }

  const cleanHint = (options.hint || '').trim();

  return await new Promise<GisTokenResponse>((resolve, reject) => {
    let settled = false;
    let timer: number | null = null;
    if (options.timeoutMs && options.timeoutMs > 0 && typeof window !== 'undefined') {
      timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        const err = new Error('Google sign-in timed out.') as Error & { code?: string };
        err.code = 'timeout';
        reject(err);
      }, options.timeoutMs);
    }

    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
      fn();
    };

    const tokenClient = oauth2.initTokenClient({
      client_id: GOOGLE_DRIVE_CLIENT_ID,
      scope: SCOPES.join(' '),
      include_granted_scopes: true,
      ...(cleanHint ? { hint: cleanHint } : {}),
      callback: (resp: GisTokenResponse) => {
        done(() => {
          if (resp.error) {
            const err = new Error(resp.error_description || resp.error) as Error & { code?: string };
            err.code = resp.error;
            reject(err);
            return;
          }
          if (!resp.access_token) {
            reject(new Error('Google did not return an access token. Please try again.'));
            return;
          }
          resolve(resp);
        });
      },
      error_callback: (errResp: GisErrorResponse) => {
        done(() => {
          const err = new Error(
            errResp.message || errResp.type || 'Google Sign-In popup could not be completed.'
          ) as Error & { code?: string };
          err.code = errResp.type || 'gis_error';
          reject(err);
        });
      },
    });

    tokenClient.requestAccessToken({
      prompt: options.prompt,
      ...(cleanHint ? { hint: cleanHint } : {}),
    });
  });
}

async function applyGrantedToken(
  tokenResponse: GisTokenResponse,
  fallbackAccount?: GoogleDriveAccount | null,
  syncToServer = true
): Promise<{ account: GoogleDriveAccount; accessToken: string; expiresIn: number }> {
  const accessToken = tokenResponse.access_token!;
  const expiresSec = Number(tokenResponse.expires_in) || 3500;
  cachedAccessToken = accessToken;
  cachedTokenExpiresAt = Date.now() + expiresSec * 1000;
  cachedFolderId = null;
  cachedFolderName = null;

  const account = await fetchGoogleUserProfile(accessToken, fallbackAccount);
  cachedAccount = account;
  saveRememberedGoogleDriveAccount(account);
  serverRestoreCheckedThisLoad = true;
  if (syncToServer) {
    // Wait briefly for the server-side encrypted session to persist so refreshes
    // immediately resume Google Drive auto-backup without needing a re-prompt.
    await syncDriveTokenToServerSession(accessToken, expiresSec);
  }
  authListeners.forEach((l) => l.onSuccess?.(account, accessToken));

  return { account, accessToken, expiresIn: expiresSec };
}

export async function signInWithGoogleDrive(
  forceConsent = false,
  emailHint?: string,
  options?: { syncToServer?: boolean }
): Promise<{
  account: GoogleDriveAccount;
  accessToken: string;
  expiresIn: number;
}> {
  const remembered = readRememberedGoogleDriveAccount();
  const hint = emailHint || remembered?.email || '';
  const tokenResponse = await requestGoogleTokenViaGis({
    prompt: forceConsent ? 'consent select_account' : hint && !forceConsent ? '' : 'select_account',
    hint,
  }).catch(async (err) => {
    const code = String((err as { code?: string })?.code || '');
    // If silent hint failed for an unconsented/unselected account, fall back to select_account in the same user click
    if (!forceConsent && hint && code !== 'popup_closed' && code !== 'popup_failed_to_open') {
      return await requestGoogleTokenViaGis({
        prompt: 'select_account',
        hint,
      });
    }
    throw err;
  });

  return applyGrantedToken(tokenResponse, remembered, options?.syncToServer ?? true);
}

/**
 * Restores an active Google Drive session across page reloads via the authenticated
 * HttpOnly server session (/api/drive/status). Completely silent with zero popups
 * and zero OAuth tokens in localStorage/sessionStorage.
 */
export async function refreshGoogleDriveSessionSilently(options?: {
  force?: boolean;
  timeoutMs?: number;
  emailHint?: string;
}): Promise<{ account: GoogleDriveAccount; accessToken: string } | null> {
  const existingToken = getGoogleDriveAccessToken();
  if (existingToken && cachedAccount && !options?.force) {
    return { account: cachedAccount, accessToken: existingToken };
  }
  if (isServerDriveSessionActive() && cachedAccount && !options?.force) {
    return { account: cachedAccount, accessToken: 'server-session' };
  }
  if (serverRestorePromise) {
    return serverRestorePromise;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  if (!posSessionTokenForProxy) {
    return null;
  }
  if (serverRestoreCheckedThisLoad && !options?.force) {
    return null;
  }

  serverRestorePromise = (async () => {
    try {
      const controller = new AbortController();
      const timer =
        typeof window !== 'undefined'
          ? window.setTimeout(() => controller.abort(), options?.timeoutMs ?? 5000)
          : null;
      try {
        const res = await fetch('/api/drive/status', {
          method: 'GET',
          credentials: 'same-origin',
          headers: buildProxyHeaders(),
          signal: controller.signal,
        });
        if (!res.ok) {
          // Transient server failure — allow future retry
          serverRestoreCheckedThisLoad = false;
          return null;
        }
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          connected?: boolean;
          account?: GoogleDriveAccount | null;
          expiresAt?: number | null;
        };
        serverRestoreCheckedThisLoad = true;
        if (json.ok && json.account && json.account.email) {
          saveRememberedGoogleDriveAccount(json.account);
        }
        if (
          json.ok &&
          json.connected &&
          json.account &&
          typeof json.expiresAt === 'number' &&
          isDriveSessionActive(json.expiresAt)
        ) {
          markServerDriveSessionActive(json.account, json.expiresAt);
          return {
            account: cachedAccount || json.account,
            accessToken: cachedAccessToken || 'server-session',
          };
        }
        return null;
      } finally {
        if (timer !== null && typeof window !== 'undefined') {
          window.clearTimeout(timer);
        }
      }
    } catch {
      // Network/timeout error — allow future retry when connection stabilizes
      serverRestoreCheckedThisLoad = false;
      return null;
    } finally {
      serverRestorePromise = null;
    }
  })();

  return serverRestorePromise;
}

/**
 * Ensures an active Google Drive session inside a user-click handler.
 * Reuses active in-memory or server-held session first; otherwise triggers GIS sign-in.
 */
export async function ensureGoogleDriveSessionFromUserGesture(
  emailHint?: string
): Promise<{ account: GoogleDriveAccount; accessToken: string }> {
  const existingToken = getGoogleDriveAccessToken();
  if (existingToken && cachedAccount) {
    return { account: cachedAccount, accessToken: existingToken };
  }
  if (isServerDriveSessionActive() && cachedAccount) {
    return { account: cachedAccount, accessToken: 'server-session' };
  }
  return signInWithGoogleDrive(false, emailHint);
}

export function lockGoogleDriveClientMemorySession(): void {
  serverRestoreCheckedThisLoad = false;
  clearMemorySession(true);
}

export async function signOutGoogleDrive(): Promise<void> {
  const tokenToRevoke = cachedAccessToken;
  serverRestoreCheckedThisLoad = false;
  clearRememberedGoogleDriveAccount();
  clearMemorySession(true);

  if (posSessionTokenForProxy && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    await fetch('/api/drive/disconnect', {
      method: 'POST',
      credentials: 'same-origin',
      headers: buildProxyHeaders(),
    }).catch(() => {});
  }

  const revoke = getGoogleGlobal()?.accounts?.oauth2?.revoke;
  if (tokenToRevoke && typeof revoke === 'function') {
    await new Promise<void>((resolve) => {
      try {
        revoke(tokenToRevoke, () => resolve());
      } catch {
        resolve();
      }
    });
  }
}

export class DriveAuthExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export class DrivePermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DrivePermissionError';
  }
}

async function driveProxyFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = buildProxyHeaders(
    init.body ? { 'Content-Type': 'application/json' } : undefined
  );
  const res = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...headers,
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    code?: string;
    error?: string;
  } & T;

  if (res.status === 401 || json.code === 'drive_auth_expired') {
    serverDriveConnected = false;
    serverDriveExpiresAt = 0;
    if (!cachedAccessToken) {
      clearMemorySession(true);
    }
    throw new DriveAuthExpiredError(
      json.error || parseDriveErrorMessage(401, '')
    );
  }
  if (res.status === 403 || json.code === 'drive_permission_denied') {
    throw new DrivePermissionError(
      json.error || parseDriveErrorMessage(403, '')
    );
  }
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Google Drive request failed (HTTP ${res.status}).`);
  }
  return json;
}

async function shouldUseServerProxy(): Promise<boolean> {
  if (getGoogleDriveAccessToken()) return false;
  if (isServerDriveSessionActive()) return true;
  const restored = await refreshGoogleDriveSessionSilently({ force: true });
  return Boolean(restored && isServerDriveSessionActive() && !getGoogleDriveAccessToken());
}

async function driveFetch(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const token = getGoogleDriveAccessToken();
  if (!token) {
    throw new DriveAuthExpiredError('Please sign in with Google to access Google Drive.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    clearMemorySession(true);
    throw new DriveAuthExpiredError(parseDriveErrorMessage(401, ''));
  }
  if (response.status === 403) {
    const raw = await response.text().catch(() => '');
    throw new DrivePermissionError(parseDriveErrorMessage(403, raw));
  }
  if (!response.ok) {
    const raw = await response.text().catch(() => '');
    throw new Error(parseDriveErrorMessage(response.status, raw));
  }
  return response;
}

export async function findOrCreateBackupFolder(storeName?: string | null): Promise<string> {
  const folderName = buildDriveBackupFolderName(storeName);
  if (cachedFolderId && cachedFolderName === folderName) {
    return cachedFolderId;
  }
  const q = encodeURIComponent(buildDriveQueryForFolder(folderName));
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5&spaces=drive`
  );
  const listData = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (listData.files && listData.files.length > 0) {
    cachedFolderId = listData.files[0].id;
    cachedFolderName = folderName;
    return cachedFolderId;
  }

  const createRes = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = (await createRes.json()) as { id: string };
  cachedFolderId = created.id;
  cachedFolderName = folderName;
  return created.id;
}

export async function listDriveBackupFiles(
  searchTerm?: string,
  storeName?: string | null
): Promise<{
  folderId: string;
  files: DriveBackupFile[];
}> {
  if (await shouldUseServerProxy()) {
    const params = new URLSearchParams();
    if (searchTerm?.trim()) params.set('q', searchTerm.trim());
    if (storeName?.trim()) params.set('storeName', storeName.trim());
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await driveProxyFetch<{ folderId: string; files: DriveBackupFile[] }>(
      `/api/drive/files${qs}`,
      { method: 'GET' }
    );
    return { folderId: res.folderId || '', files: res.files || [] };
  }

  const folderId = await findOrCreateBackupFolder(storeName);
  const folderQuery = encodeURIComponent(buildDriveQueryForBackups(folderId, searchTerm));
  const folderRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&orderBy=modifiedTime desc&pageSize=30&fields=files(id,name,modifiedTime,size,webViewLink)`
  );
  const folderJson = (await folderRes.json()) as { files?: DriveBackupFile[] };
  const folderFiles = folderJson.files || [];

  // Also locate app-created JSON backups for this business (or legacy backups) stored outside the folder
  const allQuery = encodeURIComponent(buildDriveQueryAllJsonBackups(searchTerm, storeName));
  const allRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${allQuery}&orderBy=modifiedTime desc&pageSize=15&fields=files(id,name,modifiedTime,size,webViewLink)`
  );
  const allJson = (await allRes.json()) as { files?: DriveBackupFile[] };
  const seen = new Set(folderFiles.map((f) => f.id));
  const merged = [...folderFiles];
  for (const file of allJson.files || []) {
    if (!seen.has(file.id)) {
      seen.add(file.id);
      merged.push(file);
    }
  }
  merged.sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));

  return { folderId, files: merged };
}

export async function uploadNewDriveBackup(
  payload: BackupPayload,
  storeName: string,
  customFilename?: string,
  businessType?: string | null
): Promise<DriveBackupFile> {
  const effectiveBizType = businessType ?? payload.data.store.businessType ?? null;
  if (await shouldUseServerProxy()) {
    const res = await driveProxyFetch<{ file: DriveBackupFile }>('/api/drive/upload', {
      method: 'POST',
      body: JSON.stringify({ payload, storeName, customFilename, businessType: effectiveBizType }),
    });
    return res.file;
  }

  const folderId = await findOrCreateBackupFolder(storeName);
  const filename = customFilename || buildDriveBackupFilename(storeName, new Date(), effectiveBizType);
  const { contentType, body } = buildMultipartDriveBody(
    {
      name: filename,
      mimeType: 'application/json',
      parents: [folderId],
    },
    JSON.stringify(payload, null, 2)
  );

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink',
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  return (await res.json()) as DriveBackupFile;
}

/**
 * Overwrites an existing backup file in Google Drive.
 * Callers MUST present an explicit user confirmation dialog before invoking this function.
 */
export async function overwriteDriveBackupFile(
  fileId: string,
  filename: string,
  payload: BackupPayload
): Promise<DriveBackupFile> {
  if (await shouldUseServerProxy()) {
    const res = await driveProxyFetch<{ file: DriveBackupFile }>(
      `/api/drive/files/${encodeURIComponent(fileId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ filename, payload }),
      }
    );
    return res.file;
  }

  const { contentType, body } = buildMultipartDriveBody(
    {
      name: filename,
      mimeType: 'application/json',
    },
    JSON.stringify(payload, null, 2)
  );

  const res = await driveFetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  return (await res.json()) as DriveBackupFile;
}

/**
 * Updates (or creates) the dedicated automatic backup file named after the user's
 * own business and business type inside `<StoreName> Backups`.
 */
export async function syncAutoBackupToGoogleDrive(
  payload: BackupPayload
): Promise<DriveBackupFile> {
  const storeName = payload.data.store.name || 'Store';
  const businessType = payload.data.store.businessType || null;
  const autoFilename = buildDriveAutoBackupFilename(storeName, businessType);

  if (await shouldUseServerProxy()) {
    const res = await driveProxyFetch<{ file: DriveBackupFile }>('/api/drive/auto-backup', {
      method: 'POST',
      body: JSON.stringify({ payload, storeName, businessType }),
    });
    return res.file;
  }

  const folderId = await findOrCreateBackupFolder(storeName);
  const q = encodeURIComponent(buildDriveQueryForNamedFile(folderId, autoFilename));
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name)&pageSize=5&spaces=drive`
  );
  const listData = (await listRes.json()) as { files?: Array<{ id: string; name: string }> };
  const existing = listData.files?.[0];

  if (existing) {
    try {
      return await overwriteDriveBackupFile(existing.id, autoFilename, payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/could not be found|404/i.test(msg)) {
        throw err;
      }
      // Existing file was removed in Drive — recreate cleanly below
    }
  }
  return uploadNewDriveBackup(payload, storeName, autoFilename, businessType);
}

export async function downloadDriveBackupFile(fileId: string): Promise<string> {
  if (await shouldUseServerProxy()) {
    const res = await driveProxyFetch<{ rawJson: string }>(
      `/api/drive/files/${encodeURIComponent(fileId)}`,
      { method: 'GET' }
    );
    return res.rawJson;
  }

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  return await res.text();
}

export async function loadLatestDriveBackup(storeName?: string | null): Promise<{
  file: DriveBackupFile;
  rawJson: string;
} | null> {
  const { files } = await listDriveBackupFiles(undefined, storeName);
  if (!files.length) return null;
  // Files are already sorted newest-first
  const target = files[0];
  const rawJson = await downloadDriveBackupFile(target.id);
  return { file: target, rawJson };
}

/**
 * Checks whether Google Drive has a newer business-named auto-backup file (or newest
 * backup file) than `sinceModifiedTime`.
 */
export async function pullNewerDriveAutoBackup(
  sinceModifiedTime?: string | null,
  storeName?: string | null,
  businessType?: string | null
): Promise<{
  exists: boolean;
  changed: boolean;
  file: DriveBackupFile | null;
  rawJson?: string;
}> {
  if (await shouldUseServerProxy()) {
    const params = new URLSearchParams();
    if (sinceModifiedTime) params.set('since', sinceModifiedTime);
    if (storeName?.trim()) params.set('storeName', storeName.trim());
    if (businessType?.trim()) params.set('businessType', businessType.trim());
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await driveProxyFetch<{
      exists: boolean;
      changed: boolean;
      file: DriveBackupFile | null;
      rawJson?: string;
    }>(`/api/drive/auto-backup/latest${qs}`, { method: 'GET' });
    return {
      exists: Boolean(res.exists),
      changed: Boolean(res.changed),
      file: res.file || null,
      rawJson: res.rawJson,
    };
  }

  const folderId = await findOrCreateBackupFolder(storeName);
  const autoFilename = buildDriveAutoBackupFilename(storeName, businessType);
  const namedQuery = encodeURIComponent(
    buildDriveQueryForNamedFile(folderId, autoFilename)
  );
  const namedRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${namedQuery}&orderBy=modifiedTime desc&pageSize=3&spaces=drive&fields=files(id,name,modifiedTime,size,webViewLink)`
  );
  const namedJson = (await namedRes.json()) as { files?: DriveBackupFile[] };
  let targetFile: DriveBackupFile | undefined = namedJson.files?.[0];

  if (!targetFile) {
    const folderQuery = encodeURIComponent(buildDriveQueryForBackups(folderId));
    const listRes = await driveFetch(
      `https://www.googleapis.com/drive/v3/files?q=${folderQuery}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name,modifiedTime,size,webViewLink)`
    );
    const listJson = (await listRes.json()) as { files?: DriveBackupFile[] };
    targetFile = listJson.files?.[0];
  }

  if (!targetFile) {
    return { exists: false, changed: false, file: null };
  }

  const sinceMs = sinceModifiedTime ? Date.parse(sinceModifiedTime) : NaN;
  const remoteMs = targetFile.modifiedTime ? Date.parse(targetFile.modifiedTime) : NaN;
  if (Number.isFinite(sinceMs) && Number.isFinite(remoteMs) && remoteMs <= sinceMs + 200) {
    return { exists: true, changed: false, file: targetFile };
  }

  const rawJson = await downloadDriveBackupFile(targetFile.id);
  return { exists: true, changed: true, file: targetFile, rawJson };
}

/**
 * Permanently deletes a backup file from Google Drive.
 * Callers MUST present an explicit user confirmation dialog before invoking this function.
 */
export async function deleteDriveBackupFile(fileId: string): Promise<void> {
  if (await shouldUseServerProxy()) {
    await driveProxyFetch<{ ok: true }>(`/api/drive/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
    return;
  }

  await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
}
