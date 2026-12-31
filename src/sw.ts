interface ManifestEntry {
  url: string;
  revision: string | null;
}

declare global {
  interface Window {
    __WB_MANIFEST?: Array<ManifestEntry | string>;
  }
}

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwFetchEvent extends SwExtendableEvent {
  request: Request;
  respondWith(response: Response | Promise<Response>): void;
}

interface SwGlobalScope {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: {
    claim(): Promise<void>;
  };
  addEventListener(type: 'install' | 'activate', listener: (event: SwExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
}

const sw = globalThis as unknown as SwGlobalScope;
const injectedManifest = self.__WB_MANIFEST;

const rawManifest: Array<ManifestEntry | string> = Array.isArray(injectedManifest)
  ? injectedManifest
  : [];

const MANIFEST_VERSION = rawManifest
  .map((entry) => (typeof entry === 'string' ? entry : `${entry.url}:${entry.revision || ''}`))
  .join('|')
  .slice(0, 120);

const PRECACHE_NAME = `medisolution-precache-${MANIFEST_VERSION ? hashSimple(MANIFEST_VERSION) : 'dev'}`;
const RUNTIME_NAME = 'medisolution-runtime-v6';
const FONT_CACHE_NAME = 'medisolution-fonts-v2';

function hashSimple(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function normalizePrecacheUrls(): string[] {
  const urls = new Set<string>();
  urls.add('/');
  urls.add('/index.html');
  urls.add('/manifest.webmanifest');
  urls.add('/icon.svg');
  urls.add('/pwa-192x192.png');
  urls.add('/pwa-512x512.png');
  urls.add('/pwa-maskable-512x512.png');
  urls.add('/apple-touch-icon.png');

  for (const entry of rawManifest) {
    const rawUrl = typeof entry === 'string' ? entry : entry?.url;
    if (!rawUrl) continue;
    const normalized = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
    urls.add(normalized);
  }
  return Array.from(urls);
}

async function cacheAppShell(): Promise<void> {
  const cache = await caches.open(PRECACHE_NAME);
  const urls = normalizePrecacheUrls();

  await Promise.all(
    urls.map(async (url) => {
      try {
        const req = new Request(url, { cache: 'reload' });
        const res = await fetch(req);
        if (res.ok) {
          await cache.put(url, res.clone());
          if (url === '/index.html') {
            await cache.put('/', res.clone());
          }
        }
      } catch {
        // Never fail the entire SW install if one optional icon or dev file is unreachable
      }
    })
  );
}

async function matchAppShellHtml(): Promise<Response | null> {
  const precache = await caches.open(PRECACHE_NAME);
  const exactIndex =
    (await precache.match('/index.html')) ||
    (await precache.match('/')) ||
    (await precache.match('/index.html', { ignoreSearch: true }));
  if (exactIndex) return exactIndex;

  const runtime = await caches.open(RUNTIME_NAME);
  return (
    (await runtime.match('/index.html')) ||
    (await runtime.match('/')) ||
    (await caches.match('/index.html')) ||
    (await caches.match('/')) ||
    null
  );
}

async function handleNavigationRequest(request: Request): Promise<Response> {
  const cached = await matchAppShellHtml();

  const networkPromise = fetch(request, { credentials: 'same-origin', cache: 'no-store' })
    .then(async (networkRes) => {
      if (networkRes && networkRes.ok) {
        const contentType = (networkRes.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html')) {
          const runtime = await caches.open(RUNTIME_NAME);
          void runtime.put('/index.html', networkRes.clone());
          void runtime.put('/', networkRes.clone());
        }
        return networkRes;
      }
      return null;
    })
    .catch(() => null);

  if (typeof navigator !== 'undefined' && navigator.onLine === false && cached) {
    return cached;
  }

  const netRes = await Promise.race([
    networkPromise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
  ]);
  if (netRes) return netRes;
  if (cached) return cached;

  const lateNetRes = await networkPromise;
  if (lateNetRes) return lateNetRes;

  return new Response('<!doctype html><html><body><h1>Medi Solution POS Offline</h1></body></html>', {
    status: 503,
    headers: { 'Content-Type': 'text/html' },
  });
}

async function handleSameOriginAsset(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const precache = await caches.open(PRECACHE_NAME);
  const precached = (await precache.match(request)) || (await precache.match(url.pathname));
  if (precached) {
    return precached;
  }

  const runtime = await caches.open(RUNTIME_NAME);
  const cachedRuntime = await runtime.match(request);

  if (typeof navigator !== 'undefined' && navigator.onLine === false && cachedRuntime) {
    return cachedRuntime;
  }

  if (cachedRuntime) {
    // Stale-while-revalidate for unhashed runtime/dev files
    void fetch(request)
      .then((res) => {
        if (res && res.ok) {
          void runtime.put(request, res.clone());
        }
      })
      .catch(() => {});
    return cachedRuntime;
  }

  try {
    const networkRes = await fetch(request);
    const ct = (networkRes.headers.get('content-type') || '').toLowerCase();
    const expectsAsset =
      url.pathname.startsWith('/assets/') ||
      /\.(?:js|mjs|css|map|wasm|png|svg|ico|webp|jpg|jpeg|woff2?)$/i.test(url.pathname);

    if (networkRes && networkRes.ok && !(expectsAsset && ct.includes('text/html'))) {
      void runtime.put(request, networkRes.clone());
    } else if (networkRes && (networkRes.status === 404 || (expectsAsset && ct.includes('text/html')))) {
      // Stale cached index.html referenced a removed chunk hash — drop cached HTML shell so reload gets latest
      void runtime.delete('/index.html');
      void runtime.delete('/');
      void precache.delete('/index.html');
      void precache.delete('/');
      if (expectsAsset && ct.includes('text/html')) {
        return new Response('Chunk outdated', { status: 404, statusText: 'Chunk Outdated' });
      }
    }
    return networkRes;
  } catch {
    if (cachedRuntime) return cachedRuntime;
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function handleFontRequest(request: Request): Promise<Response> {
  const cache = await caches.open(FONT_CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const networkRes = await fetch(request);
    if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
      void cache.put(request, networkRes.clone());
    }
    return networkRes;
  } catch {
    if (request.destination === 'style') {
      return new Response('', { status: 200, headers: { 'Content-Type': 'text/css' } });
    }
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

sw.addEventListener('install', (event) => {
  event.waitUntil(
    cacheAppShell().then(() => {
      return sw.skipWaiting();
    })
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key !== PRECACHE_NAME && key !== RUNTIME_NAME && key !== FONT_CACHE_NAME) {
            return caches.delete(key);
          }
          return Promise.resolve(false);
        })
      );
      await sw.clients.claim();
    })()
  );
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept backend API requests, Vite dev paths, or the service worker script itself
  if (
    url.origin === sw.location.origin &&
    (url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/@') ||
      url.pathname === '/sw.js' ||
      url.pathname === '/dev-sw.js' ||
      url.pathname === '/registerSW.js')
  ) {
    return;
  }

  // Handle Google Fonts gracefully so offline launch never blocks
  if (
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com'
  ) {
    event.respondWith(handleFontRequest(request));
    return;
  }

  if (url.origin !== sw.location.origin) {
    return;
  }

  // Navigation & document requests (including start_url '/' when opening installed PWA offline)
  if (
    request.mode === 'navigate' ||
    request.destination === 'document' ||
    (url.pathname === '/' && (request.headers.get('accept') || '').includes('text/html'))
  ) {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  // All same-origin JS, CSS, TSX (dev), icons, manifest, etc.
  event.respondWith(handleSameOriginAsset(request));
});
