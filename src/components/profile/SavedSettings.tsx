import { useAccountPrivate } from './useAccountPrivate'
import { PUBLIC_OFF } from '@/lib/privateAccount'
import { useId } from 'react'
import { VISIBILITY_LABELS, type SavedVisibility } from '@/lib/profileSaves'

const hints: Record<SavedVisibility, string> = {
  public: 'Anyone signed in can see your Bookmarks tab.',
  friends: 'Only your accepted friends can see it.',
  private: 'Only you can see it.',
}

/** Who can see the Saved tab on your profile. */
export function SavedSettings({
  value,
  busy,
  onChange,
}: {
  value: SavedVisibility
  busy: boolean
  onChange: (value: SavedVisibility) => void
}) {
  const name = useId()
  const isPrivate = useAccountPrivate()
  // An older Public choice on a private account already reaches friends only.
  const shown = isPrivate && value === 'public' ? 'friends' : value
  return (
    <div className="rounded-3xl bg-surface p-5">
      <p id={`${name}-label`} className="font-semibold text-fg">
        Who can see your Bookmarks tab
      </p>
      <div
        role="radiogroup"
        aria-labelledby={`${name}-label`}
        className="mt-2 flex flex-wrap gap-x-6 gap-y-1"
      >
        {(Object.keys(VISIBILITY_LABELS) as SavedVisibility[]).map((option) => (
          <label
            key={option}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm"
          >
            <input
              type="radio"
              name={name}
              value={option}
              checked={shown === option}
              disabled={busy || (isPrivate && option === 'public')}
              onChange={() => onChange(option)}
              // A radio already ticked fires no change. This stores Friends
              // over an older Public choice.
              onClick={() => {
                if (option === shown && value !== shown) onChange(option)
              }}
              className="size-4 accent-[var(--lm-accent-text)]"
            />
            {VISIBILITY_LABELS[option]}
          </label>
        ))}
      </div>
      <p className="text-xs text-fg-muted">
        {hints[shown]}
        {isPrivate && ` Public is ${PUBLIC_OFF.toLowerCase()}`}
      </p>
    </div>
  )
}
