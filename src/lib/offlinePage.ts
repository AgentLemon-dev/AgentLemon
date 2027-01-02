/**
 * Registers the service worker in public/sw.js, which shows /offline.html when
 * a page visit fails for lack of a connection. It never serves the site from a
 * cache (see the header of public/sw.js).
 */
export function registerOfflinePage(): void {
  if (!import.meta.env.PROD || import.meta.env?.VITE_PRACTICE === '1') return
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator))
    return
  const start = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // No worker only means the browser's own offline error. Nothing to show.
    })
  }
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}
