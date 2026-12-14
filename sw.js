/* وِرد — Service Worker: يعمل التطبيق دون إنترنت (الواجهة + البيانات المخزنة) */
const VERSION = 'wird-v2.0.0';
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const SHELL_FILES = [
  './', './index.html', './manifest.webmanifest',
  './icon-192.png', './icon-512.png',
  './maskable-192.png', './maskable-512.png',
  './apple-touch-icon.png', './logo-white.png',
  './favicon-32.png', './favicon-16.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => !k.startsWith(VERSION)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms));

async function networkFirst(req, cacheName, ms = 5000) {
  const cache = await caches.open(cacheName);
  try {
    const res = await Promise.race([fetch(req), timeout(ms)]);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: false });
    if (hit) return hit;
    throw err;
  }
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const fetching = fetch(req).then(res => {
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  return hit || (await fetching) || Response.error();
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // الصوتيات: لا نخزّنها هنا (التحميل دون إنترنت يتم داخل التطبيق)
  if (req.headers.has('range') || req.destination === 'audio' || req.destination === 'video' || /\.(mp3|m4a|ogg|wav)$/i.test(url.pathname)) return;

  // التنقل: الشبكة أولاً ثم النسخة المخزنة
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await Promise.race([fetch(req), timeout(4000)]);
        const cache = await caches.open(SHELL);
        cache.put('./index.html', res.clone());
        return res;
      } catch (err) {
        return (await caches.match('./index.html')) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }

  // بيانات القراء والسور
  if (/mp3quran\.net|alquran\.cloud|api\.quran\.com/.test(url.hostname)) {
    e.respondWith(networkFirst(req, RUNTIME, 6000));
    return;
  }
  // الخطوط وصور ويكيبيديا
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com|wikimedia\.org|wikipedia\.org/.test(url.hostname)) {
    e.respondWith(staleWhileRevalidate(req, RUNTIME));
    return;
  }
  // ملفات التطبيق
  if (url.origin === location.origin) {
    e.respondWith(staleWhileRevalidate(req, SHELL));
  }
});
