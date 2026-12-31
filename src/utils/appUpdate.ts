export const CURRENT_APP_VERSION = '1.0.11';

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

export async function checkForMandatoryUpdate(): Promise<RequiredUpdateInfo | null> {
  const persisted = readPersistedRequiredUpdate();
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return persisted;
  }

  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(GITHUB_RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!res.ok) {
      return persisted;
    }

    const data = (await res.json().catch(() => null)) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    } | null;

    if (!data || !data.tag_name) {
      return persisted;
    }

    const remoteVersion = normalizeVersionString(data.tag_name);
    if (!remoteVersion) {
      return persisted;
    }

    if (compareSemver(remoteVersion, CURRENT_APP_VERSION) > 0) {
      const apkAsset = data.assets?.find(
        (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk')
      );
      const info: RequiredUpdateInfo = {
        version: remoteVersion,
        downloadUrl: apkAsset?.browser_download_url || data.html_url || GITHUB_RELEASES_PAGE,
        releaseNotes: String(data.body || '').trim(),
        checkedAt: new Date().toISOString(),
      };
      savePersistedRequiredUpdate(info);
      return info;
    }

    savePersistedRequiredUpdate(null);
    return null;
  } catch {
    return persisted;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}
