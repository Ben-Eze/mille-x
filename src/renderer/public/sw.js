// mille-X companion service worker (DS.1): keeps the app shell and opened PDFs available offline.
// Only active over HTTPS (the Tailscale secure address) or localhost, as browsers require.
const SHELL = 'millex-shell-v1'
const PDFS = 'millex-pdfs-v1'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['companion.html', 'manifest.webmanifest', 'icon.svg'])).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  // PDFs: cache-first, so papers you've opened stay readable offline.
  if (url.pathname.startsWith('/api/pdf/')) {
    e.respondWith(caches.open(PDFS).then(async (c) => (await c.match(url.pathname)) ?? fetch(e.request).then((r) => { if (r.ok) c.put(url.pathname, r.clone()); return r })))
    return
  }
  if (url.pathname.startsWith('/api/')) return // live data: the app queues changes itself when offline
  // App shell and assets: network first, fall back to cache.
  e.respondWith(
    fetch(e.request)
      .then((r) => { if (r.ok) caches.open(SHELL).then((c) => c.put(e.request, r.clone())); return r })
      .catch(async () => (await caches.match(e.request, { ignoreSearch: true })) ?? caches.match('companion.html', { ignoreSearch: true }))
  )
})
