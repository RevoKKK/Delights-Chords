const CACHE_NAME = 'delights-chords-v1.0.2-r2';
const STATIC_CACHE_NAME = 'delights-chords-static-v1';
const ICON_CACHE_NAME = 'delights-chords-icons-v3';
const SDK_CACHE_NAME = 'delights-chords-sdk-11.0.2';

const CORE_ASSETS = [
  './',
  './index.html',
  './delights-theme.css',
  './styles.css',
  './parser.js',
  './chords.js',
  './tuner.js',
  './metronome.js',
  './practice.js',
  './audio-scroll.js',
  './state.js',
  './cloud.js',
  './editor.js',
  './song-view.js',
  './core.js',
  './manifest.json'
];

const STATIC_ASSETS = [
  './guitar.json'
];

const ICON_ASSETS = [
  './Assets/icon-192.png',
  './Assets/icon-512.png',
  './Assets/icon-maskable-512.png',
  './Assets/apple-touch-icon.png',
  './Assets/favicon-32.png'
];

const FIREBASE_SDK_PREFIX = '/firebasejs/11.0.2/';
const FIREBASE_SDK_ASSETS = [
  'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js',
  'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js'
];

let cachedPathMaps = null;

function getPathMaps() {
  if (cachedPathMaps) return cachedPathMaps;
  const base = self.registration?.scope || new URL('./', self.location.href).href;
  const toSet = list => new Set(list.map(asset => new URL(asset, base).pathname));
  cachedPathMaps = {
    swPath: new URL('./sw.js', base).pathname,
    iconPaths: toSet(ICON_ASSETS),
    staticPaths: toSet(STATIC_ASSETS),
    corePaths: toSet(CORE_ASSETS)
  };
  return cachedPathMaps;
}

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Always fetch fresh lightweight app shell code files on update
    await Promise.all(
      CORE_ASSETS.map(async asset => {
        const res = await fetch(new Request(asset, { cache: 'reload' }));
        if (!res.ok) throw new Error(`Failed to fetch ${asset}`);
        await cache.put(asset, res);
      })
    );

    // Reuse existing cached guitar.json for fast auto-updates; fetch only if missing
    const staticCache = await caches.open(STATIC_CACHE_NAME);
    await Promise.allSettled(
      STATIC_ASSETS.map(async asset => {
        const inStatic = await staticCache.match(asset);
        if (inStatic && inStatic.ok) return;

        const fromPriorCache = await caches.match(asset);
        if (fromPriorCache && fromPriorCache.ok) {
          await staticCache.put(asset, fromPriorCache.clone());
          return;
        }

        const res = await fetch(new Request(asset, { cache: 'reload' }));
        if (res.ok) await staticCache.put(asset, res);
      })
    );

    // Fetch fresh theme-matched icons whenever ICON_CACHE_NAME is bumped
    const iconCache = await caches.open(ICON_CACHE_NAME);
    await Promise.allSettled(
      ICON_ASSETS.map(async asset => {
        const existing = await iconCache.match(asset);
        if (existing && existing.ok) return;

        const res = await fetch(new Request(asset, { cache: 'reload' }));
        if (res.ok) await iconCache.put(asset, res);
      })
    );

    // Warm pinned Firebase SDK modules only if not already cached
    try {
      const sdkCache = await caches.open(SDK_CACHE_NAME);
      await Promise.allSettled(
        FIREBASE_SDK_ASSETS.map(async sdkUrl => {
          const existing = await sdkCache.match(sdkUrl);
          if (existing) return;
          const res = await fetch(sdkUrl, { mode: 'cors' });
          if (res.ok) await sdkCache.put(sdkUrl, res);
        })
      );
    } catch {}

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([CACHE_NAME, STATIC_CACHE_NAME, ICON_CACHE_NAME, SDK_CACHE_NAME]);
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k.startsWith('delights-chords-') && !keep.has(k))
        .map(k => caches.delete(k))
    );

    // Clean any legacy icon entries previously stored inside STATIC_CACHE_NAME
    try {
      const staticCache = await caches.open(STATIC_CACHE_NAME);
      await Promise.allSettled(ICON_ASSETS.map(asset => staticCache.delete(asset)));
    } catch {}

    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Cache-first for pinned Firebase v11.0.2 ES modules (including sub-imports)
  if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith(FIREBASE_SDK_PREFIX)) {
    event.respondWith((async () => {
      const sdkCache = await caches.open(SDK_CACHE_NAME);
      const cached = await sdkCache.match(req);
      if (cached) return cached;
      try {
        const fresh = await fetch(req);
        if (fresh.ok) await sdkCache.put(req, fresh.clone());
        return fresh;
      } catch {
        return Response.error();
      }
    })());
    return;
  }

  // Let Firestore API, Firebase Auth, and Google Identity requests bypass the SW
  if (url.origin !== self.location.origin) return;

  const { swPath, iconPaths, staticPaths, corePaths } = getPathMaps();

  // Always let the service worker script bypass cache for clean auto-update checks
  if (url.pathname === swPath) return;

  // Navigation requests (including ?lib=... and ?u=...&s=... share links):
  // Strict versioned Cache-First for instant offline boot
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match('./index.html');
      if (cached) return cached;
      try {
        const fresh = await fetch(new Request('./index.html', { cache: 'reload' }));
        if (fresh.ok) await cache.put('./index.html', fresh.clone());
        return fresh;
      } catch {
        return Response.error();
      }
    })());
    return;
  }

  const cleanUrl = `${url.origin}${url.pathname}`;

  // Versioned Cache-First for app icons
  if (iconPaths.has(url.pathname)) {
    event.respondWith((async () => {
      const iconCache = await caches.open(ICON_CACHE_NAME);
      const cached = await iconCache.match(cleanUrl);
      if (cached) return cached;
      try {
        const fresh = await fetch(cleanUrl);
        if (fresh.ok) await iconCache.put(cleanUrl, fresh.clone());
        return fresh;
      } catch {
        return Response.error();
      }
    })());
    return;
  }

  // Persistent Cache-First for static data assets (guitar.json)
  if (staticPaths.has(url.pathname)) {
    event.respondWith((async () => {
      const staticCache = await caches.open(STATIC_CACHE_NAME);
      const cached = await staticCache.match(cleanUrl);
      if (cached) return cached;
      try {
        const fresh = await fetch(cleanUrl);
        if (fresh.ok) await staticCache.put(cleanUrl, fresh.clone());
        return fresh;
      } catch {
        return Response.error();
      }
    })());
    return;
  }

  // Strict versioned Cache-First for core app shell files
  if (!corePaths.has(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(cleanUrl);
    if (cached) return cached;
    try {
      const fresh = await fetch(cleanUrl);
      if (fresh.ok) await cache.put(cleanUrl, fresh.clone());
      return fresh;
    } catch {
      return Response.error();
    }
  })());
});
