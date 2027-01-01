import { Component, type ErrorInfo, type ReactNode } from 'react'
import {
  isChunkLoadError,
  reloadForNewVersionIfReachable,
} from '@/lib/chunkReload'
import { cn, primaryButtonClass } from './ui'

interface State {
  failed: boolean
}

/**
 * Catches a page that fails to load or render, so the app shows a way out
 * instead of a blank screen. While the card is visible, a page file that is
 * gone after a deploy can still trigger a single reload for the new version.
 * Key it by route so the next navigation starts clean.
 */
export class PageErrorBoundary extends Component<
  { children: ReactNode },
  State
> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack)
    if (isChunkLoadError(error))
      void reloadForNewVersionIfReachable().catch(() => {
        // The card already offers a manual reload.
      })
  }

  render() {
    return this.state.failed ? <PageLoadFailed /> : this.props.children
  }
}

export function PageLoadFailed() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <div role="alert" className="glass rounded-2xl p-6 sm:p-8">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">
          This page did not load
        </h1>
        <p className="mt-3 text-sm text-fg-muted">
          AgentLemon may have just been updated, or the connection dropped.
          Reloading usually fixes it.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className={cn(primaryButtonClass, 'mt-6')}
        >
          Reload
        </button>
      </div>
    </main>
  )
}
