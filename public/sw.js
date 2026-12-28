/*
 * AgentLemon's offline page. This service worker does ONE thing: when a page
 * visit fails because there is no connection, it shows /offline.html instead
 * of the browser's error.
 *
 * Rules (README section 4, 2026-12-28), do not break them:
 * - It never serves the site from a cache. A page visit always goes to the
 *   network first, so a new version of the site shows up right after a deploy.
 * - The only thing it stores is /offline.html, a fixed page with no account or
 *   private data. Pages, scripts, data and sign-in are never stored.
 * - To remove it for everyone, deploy a sw.js that calls
 *   self.registration.unregister() on activate. Do not delete the file: the
 *   site rewrites unknown addresses to index.html, so a missing sw.js would
 *   leave the old worker running.
 */
const CACHE = 'agentlemon-offline-v1'
const OFFLINE_URL = '/offline.html'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.mode !== 'navigate') return
  const url = new URL(request.url)
  // Sign-in handlers and other Firebase paths are left alone.
  if (url.origin !== self.location.origin || url.pathname.startsWith('/__/'))
    return
  event.respondWith(
    fetch(request).catch(() =>
      caches
        .open(CACHE)
        .then((cache) => cache.match(OFFLINE_URL))
        .then((page) => page || Response.error()),
    ),
  )
})
