import { useCompanyLimits } from '@/lib/companyLimits'
import { useAccountPrivate } from '@/components/profile/useAccountPrivate'
import { choicesFor } from '@/lib/privateAccount'
import { useId, useState } from 'react'
import { PublishRightsNote } from '@/components/legal/LegalNotes'
import { primaryButton, secondaryButton } from '@/components/studio/parts'
import type { SkillRecord } from '@/types/skill'
import { ScriptNotice } from './ScriptNotice'
import { SKILL_VISIBILITY_CHOICES } from './parts'

/** Pick a new visibility for a skill, read what it does, then confirm. */
export function SkillVisibilityChanger({
  record,
  edit,
  scripts,
  blocked,
  initial,
  busy,
  onCancel,
  onConfirm,
}: {
  record: SkillRecord
  edit: SkillRecord | null
  scripts: number
  blocked: boolean
  initial: SkillRecord['visibility'] | null
  busy: boolean
  onCancel: () => void
  onConfirm: (visibility: SkillRecord['visibility']) => void
}) {
  const [choice, setChoice] = useState<SkillRecord['visibility'] | null>(
    initial,
  )
  const name = useId()
  const isPrivate = useAccountPrivate()
  const companyOff = useCompanyLimits()
  const options = choicesFor(
    SKILL_VISIBILITY_CHOICES,
    isPrivate,
    companyOff,
  ).filter((c) => c.value !== record.visibility)
  const liveApproved =
    record.visibility === 'public' && record.review_status === 'approved'
  const shareBlocked = blocked && choice !== null && choice !== 'private'

  const consequences: string[] = []
  if (choice) {
    if (liveApproved)
      consequences.push(
        'It leaves the public skills page on the next refresh, within about an hour.',
      )
    else if (record.visibility === 'public')
      consequences.push('It leaves the review queue.')
    if (choice === 'public')
      consequences.push(
        "It goes to the review queue. It can be public, marked Pending verification, before Agent Lemon's check finishes.",
      )
    if (choice === 'friends')
      consequences.push('Your accepted friends can see it right away.')
    if (choice === 'private') consequences.push('Only you can see it.')
    if (edit)
      consequences.push(
        `Your waiting edit to version ${edit.version} is withdrawn.`,
      )
  }

  return (
    <fieldset className="mt-3 space-y-3 rounded-3xl bg-surface p-5">
      <legend className="px-1 text-sm font-semibold text-fg">
        Change who can see {record.name}
      </legend>
      <div className="space-y-2">
        {options.map(({ value, label, line, disabled }) => (
          <label key={value} className="flex cursor-pointer gap-2 text-sm">
            <input
              type="radio"
              name={name}
              checked={choice === value && !disabled}
              disabled={disabled}
              onChange={() => setChoice(value)}
              className="mt-1 size-4 accent-[var(--lm-accent)]"
            />
            <span>
              <span className="font-semibold text-fg">{label}.</span> {line}
            </span>
          </label>
        ))}
      </div>
      {scripts > 0 && choice !== 'private' && <ScriptNotice compact />}
      {consequences.length > 0 && !shareBlocked && (
        <ul className="list-disc space-y-1 pl-5 text-sm" aria-live="polite">
          {consequences.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      {shareBlocked && (
        <p className="text-sm text-fg" aria-live="polite">
          This skill has a blocked finding from the safety linter. Fix it with
          Edit before sharing. Private is still allowed.
        </p>
      )}
      {choice === 'public' && <PublishRightsNote />}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryButton}
          disabled={
            !choice ||
            busy ||
            shareBlocked ||
            (isPrivate && choice === 'public')
          }
          onClick={() => choice && onConfirm(choice)}
        >
          {choice === 'private'
            ? 'Make it private'
            : choice === 'friends'
              ? 'Share with friends'
              : choice === 'public'
                ? 'Publish'
                : 'Confirm'}
        </button>
        <button type="button" className={secondaryButton} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </fieldset>
  )
}
