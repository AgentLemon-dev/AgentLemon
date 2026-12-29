import { Loader2, Search } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PersonRow, type PersonInfo } from '@/components/friends/PersonRow'
import RequireAccount from '@/components/RequireAccount'
import { PageShell } from '@/components/PageShell'
import {
  inputClass,
  primaryButton,
  smallButton,
} from '@/components/studio/parts'
import { cn } from '@/components/ui'
import { describeServiceError } from '@/lib/studioErrors'
import { Link } from '@/router/Router'
import { useBlockedUsers } from '@/lib/blockedUsers'
import { searchProfiles } from '@/services/profiles'

export default function FindPeoplePage() {
  return (
    <RequireAccount
      title="Find people"
      purpose="Sign in to find people by username."
      reason="Sign in to find people."
    >
      <PageShell title="Find people">
        <FindPeople />
      </PageShell>
    </RequireAccount>
  )
}

function FindPeople() {
  const { user } = useAuth()
  const me = user?.uid ?? ''
  const [text, setText] = useState('')
  const [results, setResults] = useState<PersonInfo[] | null>(null)
  const blockedUsers = useBlockedUsers()
  const shownResults = (results ?? []).filter(
    (person) => !blockedUsers.uids.has(person.uid),
  )
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputId = useId()
  const hintId = useId()

  async function onSearch(event: FormEvent) {
    event.preventDefault()
    const prefix = text.trim().replace(/^@/, '').toLowerCase()
    if (!/^[a-z0-9-]{1,30}$/.test(prefix)) {
      setError('Type the start of a username: letters, digits, or hyphens.')
      return
    }
    setSearching(true)
    setError(null)
    try {
      const page = await searchProfiles(prefix, 10)
      setResults(
        page.items.map((p) => ({
          uid: p.uid,
          handle: p.handle,
          display_name: p.display_name,
        })),
      )
    } catch (err) {
      setError(describeServiceError(err, 'list'))
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="mt-6 space-y-3 text-sm">
      <p>
        Follow someone from their profile. When you follow each other, you are
        friends and see each other&apos;s friends-only items.
      </p>
      <form onSubmit={onSearch} role="search" className="flex gap-2">
        <label htmlFor={inputId} className="sr-only">
          Username
        </label>
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-muted"
            aria-hidden="true"
          />
          <input
            id={inputId}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Username, or its first letters"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={error ? hintId : undefined}
            className={cn(inputClass(Boolean(error)), 'h-10 pl-9')}
          />
        </div>
        <button
          type="submit"
          className={primaryButton}
          aria-disabled={searching || undefined}
        >
          {searching && (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          )}
          Search
        </button>
      </form>
      {error && (
        <p id={hintId} role="alert" className="text-danger-text">
          {error}
        </p>
      )}
      {results && (
        <div aria-live="polite">
          {shownResults.length === 0 ? (
            <p>No one has a username starting with that.</p>
          ) : (
            <ul aria-label="Search results" className="divide-y divide-line">
              {shownResults.map((person) => (
                <PersonRow key={person.uid} person={person}>
                  {person.uid === me ? (
                    <span className="text-xs text-fg-muted">This is you</span>
                  ) : (
                    <Link
                      to={`/u/${person.handle ?? ''}`}
                      className={smallButton}
                    >
                      View profile
                    </Link>
                  )}
                </PersonRow>
              ))}
            </ul>
          )}
        </div>
      )}
      <p>
        <Link
          to="/connections"
          className="font-semibold underline underline-offset-2"
        >
          See your followers and who you follow
        </Link>
      </p>
    </div>
  )
}
