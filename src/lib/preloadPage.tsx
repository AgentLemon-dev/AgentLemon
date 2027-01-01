import { lazy, useState, type ComponentType } from 'react'

type PageModule = { default: ComponentType }

export type PreloadablePage = ComponentType & {
  /** Downloads the page file. Never rejects: the click tries again. */
  preload: () => Promise<void>
}

/**
 * `lazy()` for a routed page whose file can also be downloaded before the
 * click. A page that is already here renders at once. `lazy()` alone would
 * still show the loading state first, and React keeps it up for about 300 ms.
 */
export function preloadablePage(
  load: () => Promise<PageModule>,
): PreloadablePage {
  let loaded: ComponentType | undefined
  const get = () =>
    load().then((module) => {
      loaded = module.default
      return module
    })
  const Lazy = lazy(get)
  function Page() {
    // Chosen once per visit. Switching from Lazy to the loaded page while it is
    // open would mount it again and lose whatever the person had typed.
    const [Chosen] = useState<ComponentType>(() => loaded ?? Lazy)
    return <Chosen />
  }
  return Object.assign(Page, {
    preload: () =>
      loaded
        ? Promise.resolve()
        : get().then(
            () => {},
            () => {},
          ),
  })
}

/**
 * Runs once the page has loaded and the browser has nothing better to do, so
 * the downloads never compete with what is on screen. Skipped for people who
 * asked their browser to save data. Returns a cancel function.
 */
export function whenIdle(run: () => void): () => void {
  const { connection } = navigator as { connection?: { saveData?: boolean } }
  if (connection?.saveData) return () => {}
  let idle: number | undefined
  let timer: number | undefined
  const start = () => {
    // Safari has no requestIdleCallback.
    if (typeof window.requestIdleCallback === 'function')
      idle = window.requestIdleCallback(run, { timeout: 4000 })
    else timer = window.setTimeout(run, 1000)
  }
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
  return () => {
    window.removeEventListener('load', start)
    if (idle !== undefined) window.cancelIdleCallback(idle)
    window.clearTimeout(timer)
  }
}
