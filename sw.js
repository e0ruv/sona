/* SONA service worker
   · 앱 셸(html/css/js/폰트/아이콘)만 캐시한다.
   · /data/(곡 목록·음원)와 GitHub API(api.github.com, raw.githubusercontent.com)는
     항상 네트워크로만 간다 — 오래된 목록이나 잘린 음원이 캐시에 남지 않도록.
   · 문서는 network-first: 새로 배포한 화면이 바로 보이고, 오프라인일 때만 캐시가 답한다. */

const CACHE = 'sona-shell-v3';
const CORE = [
  './',
  './index.html',
  './css/app.css',
  './js/util.js',
  './js/lrc.js',
  './js/db.js',
  './js/cloud.js',
  './js/offline.js',
  './js/art.js',
  './js/player.js',
  './js/app.js',
  './js/admin.js',
  './manifest.webmanifest',
  './fonts/PretendardVariable.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/logo.png',
  './icons/splash.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(CORE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // 외부(깃허브 API·raw·CDN)는 손대지 않는다
  if (url.origin !== self.location.origin) return;
  // 곡/영상 데이터는 네트워크 전용
  if (url.pathname.indexOf('/data/') >= 0) return;
  if (url.pathname.endsWith('/sw.js')) return;
  // 오디오·영상 스트리밍은 캐시하지 않는다 (용량·Range 문제)
  const dest = req.destination || '';
  if (dest === 'audio' || dest === 'video') return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, true));
    return;
  }
  // JS/CSS 는 네트워크 우선 — 새로 배포한 화면과 코드가 항상 짝을 이룬다 (오프라인일 때만 캐시)
  const isCode = dest === 'script' || dest === 'style'
    || url.pathname.endsWith('.js') || url.pathname.endsWith('.css');
  if (isCode) {
    event.respondWith(networkFirst(req, false));
    return;
  }
  event.respondWith(staleWhileRevalidate(req));
});

async function networkFirst(req, isDocument) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req, { cache: 'no-store' });
    if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (isDocument) {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    return new Response('오프라인 상태예요. 네트워크를 확인해 주세요.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  const fetching = fetch(req)
    .then((res) => {
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })
    .catch(() => null);
  if (hit) return hit;
  const res = await fetching;
  if (res) return res;
  return new Response('', { status: 504 });
}
