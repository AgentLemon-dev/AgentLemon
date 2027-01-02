import { CONNECTOR_ORIGIN } from './connectorConfig'

export interface HumanProof {
  pass: string
  expires: number
}

interface Widget {
  render(el: HTMLElement, options: Record<string, unknown>): string
  remove(id: string): void
}

const SCRIPT =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
/** Watch gives up after this long. On shows the window and keeps waiting. */
const QUICK = 8000
/** How long a slow phone or connection gets before On says it failed. */
const SLOW = 30_000

export class HumanCheckCancelled extends Error {
  // Callers match the name, so they need not load this file to handle an error.
  override name = 'HumanCheckCancelled'
  constructor() {
    super(
      'We couldn’t finish the person check. Try again or email support@agentlemon.dev.',
    )
  }
}

function widget() {
  return (window as Window & { turnstile?: Widget }).turnstile
}

let scriptLoad: Promise<Widget> | undefined
function loadWidget() {
  const loaded = widget()
  if (loaded) return Promise.resolve(loaded)
  scriptLoad ??= new Promise<Widget>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    const failure = () => {
      window.clearTimeout(timer)
      script.remove()
      scriptLoad = undefined
      reject(new Error('Person check script unavailable'))
    }
    const timer = window.setTimeout(failure, SLOW)
    script.onerror = failure
    script.onload = () => {
      const ready = widget()
      if (!ready) return failure()
      window.clearTimeout(timer)
      resolve(ready)
    }
    document.head.append(script)
  })
  return scriptLoad
}

export function getHumanProof(uid: string, sitekey: string, watch: boolean) {
  const dialog = document.createElement('dialog')
  dialog.setAttribute('aria-labelledby', 'human-check-title')
  dialog.className =
    'fixed m-auto max-h-[90vh] w-[min(22rem,calc(100%-1.5rem))] rounded-xl border border-line bg-surface p-4 text-fg shadow-xl backdrop:bg-black/60'
  const title = document.createElement('h2')
  title.id = 'human-check-title'
  title.className = 'mb-3 text-lg font-semibold'
  title.textContent = 'Quick check that you’re a person'
  const challenge = document.createElement('div')
  const status = document.createElement('p')
  status.setAttribute('role', 'status')
  status.className = 'text-sm'
  const actions = document.createElement('div')
  actions.className = 'mt-3 flex flex-wrap gap-3'
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = 'Try again'
  retry.className =
    'rounded-md border border-line px-3 py-2 focus-visible:outline-2'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.textContent = watch ? 'Skip' : 'Cancel'
  cancel.className = retry.className
  actions.append(retry, cancel)
  dialog.append(title, challenge, status, actions)
  document.body.append(dialog)

  return new Promise<HumanProof | undefined>((resolve, reject) => {
    let active: AbortController | undefined
    let removeWidget: (() => void) | undefined
    let timer: number | undefined
    const focus = document.activeElement

    function cleanAttempt() {
      active?.abort()
      active = undefined
      window.clearTimeout(timer)
      removeWidget?.()
      removeWidget = undefined
      challenge.replaceChildren()
    }

    function finish(proof?: HumanProof) {
      cleanAttempt()
      const restoreFocus = dialog.open
      dialog.remove()
      if (restoreFocus && focus instanceof HTMLElement) focus.focus()
      if (proof || watch) resolve(proof)
      else reject(new HumanCheckCancelled())
    }

    function fail() {
      cleanAttempt()
      if (watch) return finish()
      if (!dialog.open) dialog.showModal()
      const support = document.createElement('a')
      support.href = 'mailto:support@agentlemon.dev'
      support.textContent = 'support@agentlemon.dev'
      support.className = 'underline'
      status.replaceChildren(
        'We couldn’t finish the person check. Try again or email ',
        support,
        '.',
      )
      retry.hidden = false
      retry.focus()
    }

    /** Limits the current wait. A box the person is reading has no limit. */
    function wait() {
      window.clearTimeout(timer)
      if (watch || dialog.open) {
        timer = window.setTimeout(fail, watch ? QUICK : SLOW)
        return
      }
      timer = window.setTimeout(() => {
        dialog.showModal()
        status.textContent = 'Checking that you’re a person…'
        wait()
      }, QUICK)
    }

    function attempt() {
      cleanAttempt()
      const controller = new AbortController()
      active = controller
      const current = () => active === controller
      retry.hidden = true
      status.textContent = dialog.open ? 'Starting the person check…' : ''
      wait()
      void loadWidget()
        .then((api) => {
          if (!current()) return
          const id = api.render(challenge, {
            sitekey,
            action: 'new-member',
            appearance: 'interaction-only',
            size: 'flexible',
            theme: document.documentElement.classList.contains('dark')
              ? 'dark'
              : 'light',
            retry: 'never',
            'response-field': false,
            'before-interactive-callback': () => {
              if (!current()) return
              window.clearTimeout(timer)
              if (!dialog.open) dialog.showModal()
              status.textContent = ''
            },
            'error-callback': () => {
              if (current()) fail()
            },
            'expired-callback': () => {
              if (current()) fail()
            },
            'timeout-callback': () => {
              if (current()) fail()
            },
            'unsupported-callback': () => {
              if (current()) fail()
            },
            callback: async (token: string) => {
              if (!current()) return
              // A person can take their time while the box is visible.
              if (dialog.open) {
                wait()
                status.textContent = 'Finishing the person check…'
              }
              try {
                const response = await fetch(
                  `${CONNECTOR_ORIGIN}/human-check`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ uid, token }),
                    signal: controller.signal,
                  },
                )
                if (!response.ok) throw new Error('Person check failed')
                const proof = (await response.json()) as HumanProof
                if (
                  !/^[A-F0-9]{64}$/.test(proof.pass) ||
                  !Number.isSafeInteger(proof.expires)
                )
                  throw new Error('Invalid person check response')
                if (current()) finish(proof)
              } catch {
                if (current()) fail()
              }
            },
          })
          if (current()) removeWidget = () => api.remove(id)
          else api.remove(id)
        })
        .catch(() => {
          if (current()) fail()
        })
    }

    dialog.addEventListener('cancel', (event) => {
      event.preventDefault()
      finish()
    })
    retry.onclick = attempt
    cancel.onclick = () => finish()
    attempt()
  })
}
