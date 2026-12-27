import { Eye, EyeOff, Loader2, MailCheck, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { useAuth, type SignInMode } from '@/auth/AuthProvider'
import { lockBodyScroll } from '@/lib/scrollLock'
import { describeAuthError, type AuthAction } from '@/auth/authErrors'
import { AuthDeadlineError, withAuthDeadline } from '@/auth/authDeadline'
import {
  GOOGLE_POPUP_WAIT_MS,
  inAppBrowser,
  readBrowserTraits,
} from '@/auth/googleSignIn'
import type { GoogleSignInOptions } from '@/lib/auth'
import {
  AGREEMENT_TEXT_BEFORE,
  AGREEMENT_TEXT_MIDDLE,
  rememberTick,
} from '@/lib/legal'
import { cn, primaryButtonClass, secondaryButtonClass } from '../ui'

type View = SignInMode | 'verify-sent' | 'reset-sent'

const TITLES: Record<View, string> = {
  'sign-in': 'Sign in to AgentLemon',
  'sign-up': 'Create your account',
  reset: 'Reset your password',
  'verify-sent': 'Check your email',
  'reset-sent': 'Check your email',
}

const MIN_PASSWORD = 6

type FieldErrors = Partial<
  Record<'name' | 'email' | 'password' | 'terms', string>
>

const TERMS_ERROR =
  'Tick the box to continue: you must be 13 or older and agree to the Terms and Privacy Policy.'

/** Sign-in, sign-up, and password reset. Mounted by AuthProvider only while open. */
export default function SignInDialog({
  isolated,
}: {
  isolated?: {
    prepare: () => Promise<void>
    signInWithEmail: (
      email: string,
      password: string,
    ) => Promise<{ email: string | null }>
    signInWithGoogle: (
      options?: GoogleSignInOptions,
    ) => Promise<{ email: string | null }>
    onSignedIn: (user: { email: string | null }) => void
    onTimeout: () => void
    dismiss: () => void
  }
} = {}) {
  const siteAuth = useAuth()
  const auth = { ...siteAuth, ...isolated }
  const { closeSignIn, prepare } = auth
  const dismiss = isolated?.dismiss ?? closeSignIn
  const [view, setView] = useState<View>(
    isolated ? 'sign-in' : (auth.dialog?.mode ?? 'sign-in'),
  )
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState<AuthAction | null>(null)
  const [serviceState, setServiceState] = useState<
    'loading' | 'ready' | 'failed'
  >('loading')
  // The Google window is still open after GOOGLE_POPUP_WAIT_MS: stop spinning
  // and offer the redirect, but let a late success still sign in.
  const [googleSlow, setGoogleSlow] = useState(false)
  const googleAttempt = useRef(0)
  const inApp = useMemo(() => inAppBrowser(readBrowserTraits()), [])
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descId = useId()
  const ids = {
    name: useId(),
    email: useId(),
    password: useId(),
    terms: useId(),
  }

  // Lock page scroll, move focus in, and restore both on close.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    const unlock = lockBodyScroll()
    dialogRef.current?.focus()
    return () => {
      unlock()
      previouslyFocused?.focus()
    }
  }, [])

  // Load the service as soon as the dialog opens, so the Google button can open
  // its window straight from the click.
  useEffect(() => {
    let cancelled = false
    withAuthDeadline<unknown>(prepare)
      .then(() => !cancelled && setServiceState('ready'))
      .catch(() => {
        if (cancelled) return
        setServiceState('failed')
      })
    return () => {
      cancelled = true
    }
  }, [prepare])

  // Back from Google's page into a page restored from the back-forward cache:
  // the redirect never finished, so the spinner must not stay on.
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return
      googleAttempt.current++
      setBusy(null)
      setGoogleSlow(false)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  function go(next: View) {
    setView(next)
    setFieldErrors({})
    setFormError(null)
    setShowPassword(false)
    // The control that triggered the switch unmounts; keep focus in the dialog.
    requestAnimationFrame(() => dialogRef.current?.focus())
  }

  function onDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      dismiss()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select, [tabindex]:not([tabindex="-1"])',
    )
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function validate(): FieldErrors {
    const errors: FieldErrors = {}
    if (needsAgreement && !agreed) errors.terms = TERMS_ERROR
    if (view === 'sign-up' && !name.trim())
      errors.name = 'Enter the name to show on your profile.'
    if (!email.trim()) errors.email = 'Enter your email address.'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      errors.email = 'Enter a valid email address.'
    if (view !== 'reset') {
      if (!password) errors.password = 'Enter your password.'
      else if (view === 'sign-up' && password.length < MIN_PASSWORD)
        errors.password = `Use at least ${MIN_PASSWORD} characters.`
    }
    return errors
  }

  async function run<T>(
    action: AuthAction,
    task: () => Promise<T>,
    onSuccess: (result: T) => void,
  ) {
    setBusy(action)
    setFormError(null)
    try {
      const result = await withAuthDeadline(task)
      if (dialogRef.current) onSuccess(result)
    } catch (error) {
      if (!dialogRef.current) return
      if (error instanceof AuthDeadlineError) isolated?.onTimeout()
      setFormError(describeAuthError(error, action))
    } finally {
      if (dialogRef.current) setBusy(null)
    }
  }

  const signedIn = isolated?.onSignedIn ?? closeSignIn

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const errors = validate()
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      const firstInvalid = (
        ['name', 'email', 'password', 'terms'] as const
      ).find((key) => errors[key])
      if (firstInvalid) document.getElementById(ids[firstInvalid])?.focus()
      return
    }
    const address = email.trim()
    if (needsAgreement && !isolated) rememberTick(window.sessionStorage)
    if (view === 'sign-in') {
      await run(
        'sign-in',
        () => auth.signInWithEmail(address, password),
        signedIn,
      )
    } else if (view === 'sign-up') {
      await run(
        'sign-up',
        () => auth.signUpWithEmail(address, password, name.trim()),
        () => go('verify-sent'),
      )
    } else if (view === 'reset') {
      await run(
        'reset',
        () => auth.sendPasswordReset(address),
        () => go('reset-sent'),
      )
    }
  }

  // Not bounded by withAuthDeadline: choosing an account and passing two-step
  // verification in the Google window can take longer than any fixed limit.
  function onGoogle(options?: GoogleSignInOptions) {
    if (busy) return
    if (!agreed) {
      setFieldErrors((current) => ({ ...current, terms: TERMS_ERROR }))
      document.getElementById(ids.terms)?.focus()
      return
    }
    if (!isolated) rememberTick(window.sessionStorage)
    const attempt = ++googleAttempt.current
    const current = () => googleAttempt.current === attempt && dialogRef.current
    setBusy('google')
    setFormError(null)
    setGoogleSlow(false)
    const timer = window.setTimeout(() => {
      if (!current()) return
      setBusy(null)
      setGoogleSlow(true)
    }, GOOGLE_POPUP_WAIT_MS)
    auth.signInWithGoogle(options).then(
      (user) => {
        window.clearTimeout(timer)
        if (!current()) return
        setBusy(null)
        setGoogleSlow(false)
        signedIn(user)
      },
      (error: unknown) => {
        window.clearTimeout(timer)
        if (!current()) return
        setBusy(null)
        setGoogleSlow(false)
        setFormError(describeAuthError(error, 'google'))
      },
    )
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setFormError(null)
    } catch {
      setFormError(`Copy this address: ${window.location.href}`)
    }
  }

  // Busy controls stay focusable (aria-disabled, readOnly) so keyboard focus and
  // Escape keep working while a request is in flight.
  const isBusy = busy !== null
  const isForm = view === 'sign-in' || view === 'sign-up' || view === 'reset'
  const needsAgreement = view === 'sign-in' || view === 'sign-up'
  const loadMessage =
    serviceState === 'failed' ? describeAuthError(null, 'load') : null
  const shownError = formError ?? loadMessage

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="absolute inset-0 bg-scrim/60"
        onClick={dismiss}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
        className="glass-strong relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-y-auto rounded-t-3xl px-5 pb-6 pt-5 focus:outline-none sm:rounded-3xl sm:px-7 sm:pb-7 sm:pt-7"
      >
        <div className="flex items-start justify-between gap-4">
          <h2
            id={titleId}
            className="text-lg text-lg font-semibold tracking-normal"
          >
            {TITLES[view]}
          </h2>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Close"
            className="-mr-2 -mt-1 grid size-10 shrink-0 place-items-center rounded-xl text-fg-muted transition hover:bg-surface-2"
          >
            <X className="size-5" />
          </button>
        </div>

        <div id={descId} className="mt-1.5 text-sm text-fg-muted">
          {view === 'verify-sent' ? (
            <VerifySent email={email.trim()} />
          ) : view === 'reset-sent' ? (
            <p>
              If an account exists for{' '}
              <strong className="font-medium text-fg">{email.trim()}</strong>, a
              link to reset the password is on its way. Check your spam folder
              if it does not arrive in a few minutes.
            </p>
          ) : view === 'reset' ? (
            <p>
              Enter the email you signed up with and we will send you a reset
              link.
            </p>
          ) : (
            <p>
              {isolated ? (
                'Sign in to approve this connection.'
              ) : (
                <>
                  {auth.dialog?.reason ? `${auth.dialog.reason} ` : ''}
                  You do not need an account to browse or install agents.
                </>
              )}
            </p>
          )}
        </div>

        {shownError && isForm && (
          <p
            role="alert"
            className="mt-5 rounded-xl border border-line bg-surface-2 p-3 text-sm text-danger-text"
          >
            {shownError}
          </p>
        )}

        {isForm && view !== 'reset' && (
          <>
            {inApp && (
              <div
                role="note"
                className="mt-5 rounded-xl border border-line bg-surface-2 p-3 text-sm text-fg"
              >
                <p>
                  Google does not allow sign-in inside{' '}
                  {inApp === 'this app' ? "this app's" : `${inApp}'s`} browser.
                  Open this page in Safari or Chrome to sign in with Google, or
                  use your email below.
                </p>
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="mt-2 font-medium text-fg underline underline-offset-2"
                >
                  Copy link
                </button>
              </div>
            )}
            <TermsCheckbox
              id={ids.terms}
              checked={agreed}
              error={fieldErrors.terms}
              onChange={(next) => {
                setAgreed(next)
                if (next) setFieldErrors((c) => ({ ...c, terms: undefined }))
              }}
            />
            <button
              type="button"
              onClick={() => onGoogle()}
              disabled={serviceState !== 'ready'}
              aria-disabled={isBusy || undefined}
              className={cn(
                secondaryButtonClass,
                'mt-6 w-full aria-disabled:cursor-wait aria-disabled:opacity-70',
              )}
            >
              {busy === 'google' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <GoogleMark />
              )}
              Continue with Google
            </button>
            {googleSlow && (
              <p
                role="status"
                className="mt-3 rounded-xl border border-line bg-surface-2 p-3 text-sm text-fg"
              >
                Still waiting for Google. Finish in the Google window, or{' '}
                <button
                  type="button"
                  onClick={() => onGoogle({ redirect: true })}
                  className="font-medium underline underline-offset-2"
                >
                  continue in this tab
                </button>
                .
              </p>
            )}

            <div
              className="my-5 flex items-center gap-3 text-xs text-fg-muted"
              aria-hidden="true"
            >
              <span className="h-px flex-1 bg-line" />
              or
              <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}

        {isForm && (
          <form
            noValidate
            onSubmit={onSubmit}
            className={cn('space-y-4', view === 'reset' && 'mt-6')}
          >
            {view === 'sign-up' && (
              <Field id={ids.name} label="Name" error={fieldErrors.name}>
                <input
                  id={ids.name}
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  readOnly={isBusy}
                  aria-invalid={fieldErrors.name ? true : undefined}
                  aria-describedby={
                    fieldErrors.name ? `${ids.name}-error` : undefined
                  }
                  className={inputClass(fieldErrors.name)}
                />
              </Field>
            )}

            <Field id={ids.email} label="Email" error={fieldErrors.email}>
              <input
                id={ids.email}
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                readOnly={isBusy}
                aria-invalid={fieldErrors.email ? true : undefined}
                aria-describedby={
                  fieldErrors.email ? `${ids.email}-error` : undefined
                }
                className={inputClass(fieldErrors.email)}
              />
            </Field>

            {view !== 'reset' && (
              <Field
                id={ids.password}
                label="Password"
                error={fieldErrors.password}
                hint={
                  view === 'sign-up'
                    ? `At least ${MIN_PASSWORD} characters.`
                    : undefined
                }
                action={
                  view === 'sign-in' && !isolated ? (
                    <button
                      type="button"
                      onClick={() => go('reset')}
                      className="text-xs font-medium text-accent-fg hover:underline"
                    >
                      Forgot password?
                    </button>
                  ) : undefined
                }
              >
                <div className="relative">
                  <input
                    id={ids.password}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={
                      view === 'sign-up' ? 'new-password' : 'current-password'
                    }
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    readOnly={isBusy}
                    aria-invalid={fieldErrors.password ? true : undefined}
                    aria-describedby={
                      [
                        fieldErrors.password && `${ids.password}-error`,
                        view === 'sign-up' && `${ids.password}-hint`,
                      ]
                        .filter(Boolean)
                        .join(' ') || undefined
                    }
                    className={cn(inputClass(fieldErrors.password), 'pr-11')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((shown) => !shown)}
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-fg-muted transition hover:bg-surface-2"
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
              </Field>
            )}

            <button
              type="submit"
              aria-disabled={isBusy || undefined}
              className={cn(
                primaryButtonClass,
                'w-full aria-disabled:cursor-wait aria-disabled:opacity-70',
              )}
            >
              {busy && busy !== 'google' && (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              )}
              {view === 'sign-in'
                ? busy === 'sign-in'
                  ? 'Signing in'
                  : 'Sign in'
                : view === 'sign-up'
                  ? busy === 'sign-up'
                    ? 'Creating account'
                    : 'Create account'
                  : busy === 'reset'
                    ? 'Sending link'
                    : 'Send reset link'}
            </button>
          </form>
        )}

        {!isolated && (
          <div className="mt-5 text-center text-sm text-fg-muted">
            {view === 'sign-in' && (
              <p>
                New to AgentLemon?{' '}
                <TextButton onClick={() => go('sign-up')}>
                  Create an account
                </TextButton>
              </p>
            )}
            {view === 'sign-up' && (
              <p>
                Already have an account?{' '}
                <TextButton onClick={() => go('sign-in')}>Sign in</TextButton>
              </p>
            )}
            {(view === 'reset' || view === 'reset-sent') && (
              <p>
                <TextButton onClick={() => go('sign-in')}>
                  Back to sign in
                </TextButton>
              </p>
            )}
            {view === 'verify-sent' && (
              <button
                type="button"
                onClick={closeSignIn}
                className={cn(primaryButtonClass, 'w-full')}
              >
                Done
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** The agreement tick box. Required before any sign-in or sign-up, Google included. */
function TermsCheckbox({
  id,
  checked,
  error,
  onChange,
}: {
  id: string
  checked: boolean
  error?: string
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="mt-6">
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-5 shrink-0 accent-[var(--color-accent-fg,currentColor)]"
        />
        <label htmlFor={id} className="text-sm text-fg">
          {AGREEMENT_TEXT_BEFORE}
          <a
            href="/terms"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent-fg underline underline-offset-2"
          >
            Terms of Service
          </a>
          {AGREEMENT_TEXT_MIDDLE}
          <a
            href="/privacy"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent-fg underline underline-offset-2"
          >
            Privacy Policy
          </a>
          .
        </label>
      </div>
      {error && (
        <p
          id={`${id}-error`}
          role="alert"
          className="mt-1.5 text-xs text-danger-text"
        >
          {error}
        </p>
      )}
    </div>
  )
}

function VerifySent({ email }: { email: string }) {
  return (
    <div className="mt-3 flex gap-3 rounded-xl border border-line p-3">
      <MailCheck
        className="mt-0.5 size-5 shrink-0 text-accent-fg"
        aria-hidden="true"
      />
      <div className="space-y-2">
        <p>
          We sent a verification link to{' '}
          <strong className="font-medium text-fg">{email}</strong>. Open it to
          confirm your address.
        </p>
        <p>
          You are signed in and can keep browsing. Publishing and friend
          requests unlock once your email is verified.
        </p>
      </div>
    </div>
  )
}

function inputClass(error: string | undefined) {
  return cn(
    'h-11 w-full rounded-xl border bg-surface-2 px-3 text-sm text-fg placeholder:text-fg-muted focus:border-accent-fg focus:outline-none disabled:opacity-60',
    error ? 'border-danger-text' : 'border-line',
  )
}

function Field({
  id,
  label,
  error,
  hint,
  action,
  children,
}: {
  id: string
  label: string
  error?: string
  hint?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-fg">
          {label}
        </label>
        {action}
      </div>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-fg-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-danger-text">
          {error}
        </p>
      )}
    </div>
  )
}

function TextButton({
  onClick,
  children,
}: {
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="font-medium text-accent-fg hover:underline"
    >
      {children}
    </button>
  )
}

/** Google's "G" mark, inlined in its brand colors. */
// Google sign-in uses the official multicolor Google logo.
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  )
}
