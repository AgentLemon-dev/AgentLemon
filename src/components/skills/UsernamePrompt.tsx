import { Loader2 } from 'lucide-react'
import { useId, useMemo, useState, type FormEvent } from 'react'
import { inputClass, Notice, primaryButton } from '@/components/studio/parts'
import { cn } from '@/components/ui'
import {
  describeProfileError,
  handleFormatProblem,
} from '@/components/profile/handleRules'
import { rememberProfile } from '@/components/profile/profileMemory'
import { suggestHandle } from '@/lib/autoHandle'
import {
  createProfile,
  getProfile,
  type UserProfile,
} from '@/services/profiles'

const COPY = {
  publish: {
    title: 'Pick a username before you publish',
    lead: 'What you publish appears under your username.',
  },
  comment: {
    title: 'Pick a username before you comment',
    lead: 'Comments appear under your username.',
  },
  post: {
    title: 'Pick a username before you post',
    lead: 'Messages appear under your username.',
  },
} as const

/**
 * Asks for a username at the top of the upload form, prefilled with a made-up
 * one, so nobody fills the whole form and only then learns they need one
 * (README section 4, 2026-12-16).
 */
export function UsernamePrompt({
  email,
  displayName,
  avatarUrl,
  loadError,
  action = 'publish',
  onDone,
}: {
  email: string | null
  displayName: string | null
  avatarUrl: string | null
  loadError: string
  /** What the person is about to do, for the heading and the lead line. */
  action?: 'publish' | 'comment' | 'post'
  onDone: (profile: UserProfile) => void
}) {
  const suggested = useMemo(() => suggestHandle(email), [email])
  const [handle, setHandle] = useState(suggested)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const id = useId()
  const problem = handleFormatProblem(handle)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (problem || busy) return
    setBusy(true)
    setError('')
    try {
      await createProfile({
        handle,
        display_name:
          displayName?.trim().slice(0, 100) ||
          email?.split('@')[0].slice(0, 100) ||
          'AgentLemon user',
        avatar_url:
          avatarUrl && /^https:\/\//.test(avatarUrl) && avatarUrl.length <= 2048
            ? avatarUrl
            : null,
      })
    } catch (caught) {
      if (!(
        caught instanceof Error && caught.message === 'Profile already exists'
      )) {
        setError(describeProfileError(caught))
        setBusy(false)
        return
      }
    }
    try {
      const { getFirebaseServices } = await import('@/lib/firebase')
      const uid = getFirebaseServices().auth.currentUser?.uid
      const profile = uid ? await getProfile(uid) : null
      if (!profile)
        throw new Error('Could not load your new username. Reload the page.')
      rememberProfile(profile.uid, profile.handle)
      onDone(profile)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      setBusy(false)
    }
  }

  return (
    <Notice tone="warn" title={COPY[action].title}>
      <p>
        {loadError ||
          `${COPY[action].lead} Keep the one we made for you or type your own. You can change it later in Settings.`}
      </p>
      <form onSubmit={submit} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label htmlFor={id} className="sr-only">
          Username
        </label>
        <div className="relative flex-1">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-muted"
          >
            @
          </span>
          <input
            id={id}
            value={handle}
            onChange={(e) => setHandle(e.target.value.trim().toLowerCase())}
            autoComplete="username"
            spellCheck={false}
            aria-invalid={problem ? true : undefined}
            className={cn(inputClass(), 'h-11 pl-7 text-fg')}
          />
        </div>
        <button
          type="submit"
          className={cn(primaryButton, 'h-11')}
          disabled={busy || problem !== null}
        >
          {busy && (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          )}
          Use this username
        </button>
      </form>
      {(problem || error) && (
        <p role="alert" className="mt-2 text-xs text-danger-text">
          {problem ?? error}
        </p>
      )}
    </Notice>
  )
}
