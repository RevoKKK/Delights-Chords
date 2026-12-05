const CACHE_NAME = 'delights-chords-v0.0.2';
const SDK_CACHE_NAME = 'delights-chords-sdk-11.0.2';

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './parser.js',
  './chords.js',
  './tuner.js',
  './metronome.js',
  './audio-scroll.js',
  './core.js',
  './manifest.json'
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

function getScopeBase() {
  return self.registration?.scope || new URL('./', self.location.href).href;
}

function getCacheablePathSet() {
  const base = getScopeBase();
  return new Set(
    [...CORE_ASSETS, ...ICON_ASSETS, './guitar.json'].map(
      asset => new URL(asset, base).pathname
    )
  );
}

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Bypass browser HTTP cache so stale app shell files are never re-cached on update
    await Promise.all(
      CORE_ASSETS.map(async asset => {
        const res = await fetch(new Request(asset, { cache: 'reload' }));
        if (!res.ok) throw new Error(`Failed to fetch ${asset}`);
        await cache.put(asset, res);
      })
    );

    // Fetch updated guitar.json on install; fall back to prior cache only if offline
    try {
      const res = await fetch(new Request('./guitar.json', { cache: 'reload' }));
      if (res.ok) {
        await cache.put('./guitar.json', res);
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch {
      const existingGuitar = await caches.match('./guitar.json');
      if (existingGuitar) {
        await cache.put('./guitar.json', existingGuitar.clone());
      }
    }

    // Cache PNG app icons without blocking install if any icon isn't uploaded yet
    await Promise.allSettled(
      ICON_ASSETS.map(async icon => {
        const res = await fetch(new Request(icon, { cache: 'reload' }));
        if (res.ok) await cache.put(icon, res);
      })
    );

    // Warm pinned Firebase SDK modules for reliable offline startup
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
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k.startsWith('delights-chords-') && k !== CACHE_NAME && k !== SDK_CACHE_NAME)
        .map(k => caches.delete(k))
    );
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

  const base = getScopeBase();
  const swPath = new URL('./sw.js', base).pathname;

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

  // Strict versioned Cache-First for known app shell assets, icons, and guitar.json
  const cacheablePaths = getCacheablePathSet();
  if (!cacheablePaths.has(url.pathname)) return;

  const cleanUrl = `${url.origin}${url.pathname}`;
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