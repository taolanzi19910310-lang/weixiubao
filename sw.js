/* Service Worker：让 APP 可安装、可离线使用
 * 策略：
 *  - 安装时把所有程序文件缓存起来（App Shell）
 *  - 之后优先从缓存读取（秒开、没网也能用）；同时后台悄悄更新缓存
 *  - 工单、客户数据在 localStorage 里，与这里完全无关，更新程序不会丢数据
 *
 * 发布新版本时：改一下下面的 VERSION（比如 v1 → v2），手机下次打开就会拿到新文件。
 */
const VERSION = 'v2';
const CACHE = 'repair-app-' + VERSION;

const FILES = [
  './',
  './index.html',
  './style.css',
  './data.js',
  './order-edit.js',
  './order-detail.js',
  './order-complete.js',
  './order-quote.js',
  './customers.js',
  './unpaid.js',
  './settings.js',
  './router.js',
  './app.js',
  './pwa.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('repair-app-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 只管自己站点的文件

  // stale-while-revalidate：先给缓存，后台更新
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) return cached;
      const res = await network;
      if (res) return res;
      // 离线且没缓存：页面请求退回首页
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    })
  );
});
