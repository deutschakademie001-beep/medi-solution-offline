import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const CHUNK_RELOAD_TS_KEY = 'medisol_chunk_reload_ts';
const CHUNK_RELOAD_COOLDOWN_MS = 20_000;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const msg =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : String(error);

  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk [\w-]+ failed/i.test(msg) ||
    /Loading CSS chunk [\w-]+ failed/i.test(msg) ||
    /ChunkLoadError/i.test(msg) ||
    /Unable to preload CSS/i.test(msg) ||
    /Strict MIME type checking is enforced for module scripts/i.test(msg)
  );
}

export async function clearAppCachesOnly(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    // Ignore SW cleanup errors
  }

  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {
    // Ignore CacheStorage cleanup errors
  }
}

export async function triggerAutoChunkRecoveryReload(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }

  try {
    const lastTs = Number(window.sessionStorage.getItem(CHUNK_RELOAD_TS_KEY) || '0');
    const now = Date.now();
    if (Number.isFinite(lastTs) && lastTs > 0 && now - lastTs < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_TS_KEY, String(now));
  } catch {
    // sessionStorage might be unavailable in restricted contexts; proceed cautiously once
  }

  await clearAppCachesOnly();
  window.location.reload();
  return true;
}

export async function forceClearCacheAndReload(): Promise<void> {
  try {
    window.sessionStorage.removeItem(CHUNK_RELOAD_TS_KEY);
  } catch {
    // Ignore
  }
  await clearAppCachesOnly();
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await importer();
    } catch (firstErr) {
      if (!isChunkLoadError(firstErr)) {
        throw firstErr;
      }

      // Brief retry in case of a transient network hiccup
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        return await importer();
      } catch (secondErr) {
        if (isChunkLoadError(secondErr)) {
          const reloading = await triggerAutoChunkRecoveryReload();
          if (reloading) {
            return await new Promise<{ default: T }>(() => {
              // Hold Suspense cleanly while the browser reloads the updated build
            });
          }
        }
        throw secondErr;
      }
    }
  });
}
