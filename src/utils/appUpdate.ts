export const CURRENT_APP_VERSION = '1.0.17';

export const VERSION_MANIFEST_URL =
  'https://raw.githubusercontent.com/deutschakademie001-beep/medi-solution-offline/main/version.json';
export const GITHUB_RELEASES_API =
  'https://api.github.com/repos/deutschakademie001-beep/medi-solution-offline/releases/latest';
export const GITHUB_RELEASES_PAGE =
  'https://github.com/deutschakademie001-beep/medi-solution-offline/releases/latest';

export interface AppUpdateProgressEvent {
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
}

interface NativeAppUpdaterPlugin {
  downloadAndInstall(params: { url: string }): Promise<{
    needsInstallPermission?: boolean;
    startedInstall?: boolean;
  }>;
  addListener(
    eventName: 'downloadProgress',
    listener: (ev: AppUpdateProgressEvent) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export function getNativeAppUpdater(): NativeAppUpdaterPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (
    window as unknown as {
      Capacitor?: { Plugins?: { AppUpdater?: NativeAppUpdaterPlugin } };
    }
  ).Capacitor;
  return cap?.Plugins?.AppUpdater || null;
}

const REQUIRED_UPDATE_STORAGE_KEY = 'drop_required_update_v1';

export interface RequiredUpdateInfo {
  version: string;
  downloadUrl: string;
  releaseNotes: string;
  checkedAt: string;
}

export interface UpdateCheckResult {
  update: RequiredUpdateInfo | null;
  latestVersion?: string;
  error?: string;
}

export function normalizeVersionString(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .trim();
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const partsA = normalizeVersionString(a)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const partsB = normalizeVersionString(b)
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length, 3);
  for (let i = 0; i < len; i += 1) {
    const numA = partsA[i] ?? 0;
    const numB = partsB[i] ?? 0;
    if (numA > numB) return 1;
    if (numA < numB) return -1;
  }
  return 0;
}

export function readPersistedRequiredUpdate(): RequiredUpdateInfo | null {
  try {
    const raw = localStorage.getItem(REQUIRED_UPDATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RequiredUpdateInfo>;
    if (!parsed || typeof parsed.version !== 'string') return null;
    if (compareSemver(parsed.version, CURRENT_APP_VERSION) > 0) {
      return {
        version: normalizeVersionString(parsed.version),
        downloadUrl: parsed.downloadUrl || GITHUB_RELEASES_PAGE,
        releaseNotes: parsed.releaseNotes || '',
        checkedAt: parsed.checkedAt || new Date().toISOString(),
      };
    }
    localStorage.removeItem(REQUIRED_UPDATE_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

export function savePersistedRequiredUpdate(info: RequiredUpdateInfo | null): void {
  try {
    if (!info) {
      localStorage.removeItem(REQUIRED_UPDATE_STORAGE_KEY);
    } else {
      localStorage.setItem(REQUIRED_UPDATE_STORAGE_KEY, JSON.stringify(info));
    }
  } catch {}
}

async function fetchFromVersionManifest(signal: AbortSignal): Promise<{
  version: string;
  downloadUrl: string;
  releaseNotes: string;
} | null> {
  const res = await fetch(`${VERSION_MANIFEST_URL}?t=${Date.now()}`, {
    cache: 'no-store',
    signal,
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    version?: string;
    downloadUrl?: string;
    releaseNotes?: string;
  } | null;
  if (!data || !data.version) return null;
  const cleanVer = normalizeVersionString(data.version);
  if (!cleanVer) return null;
  return {
    version: cleanVer,
    downloadUrl:
      data.downloadUrl ||
      `https://github.com/deutschakademie001-beep/medi-solution-offline/releases/download/v${cleanVer}/app-release.apk`,
    releaseNotes: String(data.releaseNotes || '').trim(),
  };
}

async function fetchFromGitHubReleasesApi(signal: AbortSignal): Promise<{
  version: string;
  downloadUrl: string;
  releaseNotes: string;
} | null> {
  const res = await fetch(GITHUB_RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
    signal,
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    tag_name?: string;
    body?: string;
    html_url?: string;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  } | null;
  if (!data || !data.tag_name) return null;
  const cleanVer = normalizeVersionString(data.tag_name);
  if (!cleanVer) return null;
  const apkAsset = data.assets?.find(
    (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk')
  );
  return {
    version: cleanVer,
    downloadUrl: apkAsset?.browser_download_url || data.html_url || GITHUB_RELEASES_PAGE,
    releaseNotes: String(data.body || '').trim(),
  };
}

export async function checkUpdateDetailed(): Promise<UpdateCheckResult> {
  const persisted = readPersistedRequiredUpdate();
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      update: persisted,
      error: 'Device is offline.',
    };
  }

  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 7000);

  try {
    let remote = await fetchFromVersionManifest(controller.signal).catch(() => null);
    if (!remote) {
      remote = await fetchFromGitHubReleasesApi(controller.signal).catch(() => null);
    }

    if (!remote) {
      return {
        update: persisted,
        error: 'Could not reach update server. Please try again.',
      };
    }

    if (compareSemver(remote.version, CURRENT_APP_VERSION) > 0) {
      const info: RequiredUpdateInfo = {
        version: remote.version,
        downloadUrl: remote.downloadUrl,
        releaseNotes: remote.releaseNotes,
        checkedAt: new Date().toISOString(),
      };
      savePersistedRequiredUpdate(info);
      return { update: info, latestVersion: remote.version };
    }

    savePersistedRequiredUpdate(null);
    return { update: null, latestVersion: remote.version };
  } catch (err) {
    return {
      update: persisted,
      error: err instanceof Error ? err.message : 'Update check failed.',
    };
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

export async function checkForMandatoryUpdate(): Promise<RequiredUpdateInfo | null> {
  const res = await checkUpdateDetailed();
  return res.update;
}
