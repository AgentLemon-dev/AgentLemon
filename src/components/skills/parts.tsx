import {
  FileCode2,
  FileText as FileTextIcon,
  Globe,
  Lock,
  ScrollText,
  Users,
} from 'lucide-react'
import { cn } from '@/components/ui'
import { StatusText } from '@/components/studio/parts'
import { formatBytes } from '@/lib/skillRepository'
import { SKILL_MAX_FILES, SKILL_MAX_TOTAL_BYTES } from '@/lib/skillSchema'
import type { SkillFileKind, SkillRecord, SkillVisibility } from '@/types/skill'

/* Shared pieces for the skill upload, My items, detail, and review screens. */

/**
 * The scripts notice, in the owner's words (decision of 2026-12-12): calm,
 * and honest that screening does not make a script safe to run.
 */
export const SCRIPT_NOTICE =
  "This skill includes scripts. We screen for malicious code, but scripts run on your device and can still cause harm. Review them before running. AgentLemon isn't responsible for what scripts do."
/** One sentence for the author, replacing the old "remove scripts to share" rule. */
export const SCRIPT_RULE =
  'Scripts are allowed in shared and public skills. They go through the same automatic review, and people who use the skill see a notice that scripts run on their own device.'

export const SKILL_VISIBILITY_CHOICES: {
  value: SkillVisibility
  label: string
  line: string
  icon: typeof Lock
}[] = [
  {
    value: 'private',
    label: 'Private',
    line: 'Only you can see it. Saved right away. Scripts are allowed.',
    icon: Lock,
  },
  {
    value: 'friends',
    label: 'Friends',
    line: 'You and your accepted friends can see it, right away.',
    icon: Users,
  },
  {
    value: 'public',
    label: 'Public',
    line: 'Everyone can find it and load it from an AI app. It goes public soon after you publish, marked Pending verification until AgentLemon finishes its review, usually within about an hour.',
    icon: Globe,
  },
]

/** Review status only means something for public skills. */
export function SkillReviewLabel({
  record,
}: {
  record: Pick<SkillRecord, 'visibility' | 'review_status'>
}) {
  if (record.visibility !== 'public')
    return <StatusText>No review needed</StatusText>
  if (record.review_status === 'approved')
    return <StatusText tone="teal">Published</StatusText>
  if (record.review_status === 'rejected')
    return <StatusText tone="rose">Not approved</StatusText>
  return <StatusText tone="amber">Under review</StatusText>
}

const KIND_TEXT: Record<SkillFileKind, string> = {
  instructions: 'Instructions',
  reference: 'Reference',
  script: 'Script',
}

export function KindLabel({ kind }: { kind: SkillFileKind }) {
  const Icon =
    kind === 'instructions'
      ? ScrollText
      : kind === 'script'
        ? FileCode2
        : FileTextIcon
  return (
    <StatusText
      tone={
        kind === 'script' ? 'rose' : kind === 'instructions' ? 'teal' : 'slate'
      }
      icon={<Icon className="size-3" aria-hidden="true" />}
    >
      {KIND_TEXT[kind]}
    </StatusText>
  )
}

/** Plain typographic label for the item kind, like FrameworkBadge. */
export function SkillBadge() {
  return <span className="eyebrow text-accent-fg">Skill</span>
}

function Bar({
  id,
  label,
  value,
  max,
  text,
}: {
  id: string
  label: string
  value: number
  max: number
  text: string
}) {
  const ratio = Math.min(1, value / max)
  const over = value > max
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span id={id} className="font-medium text-fg">
          {label}
        </span>
        <span
          className={cn(
            'tabular-nums',
            over ? 'font-semibold text-fg' : 'text-fg-muted',
          )}
        >
          {text}
        </span>
      </div>
      <div
        role="meter"
        aria-labelledby={id}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
        aria-valuetext={text}
        className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div
          className={cn('h-full rounded-full transition-[width]', 'bg-accent')}
          style={{ width: `${Math.max(ratio * 100, value > 0 ? 2 : 0)}%` }}
        />
      </div>
    </div>
  )
}

/** Size and file count against the 200 KB and 50-file limits. */
export function SizeMeter({
  bytes,
  files,
  idBase,
}: {
  bytes: number
  files: number
  idBase: string
}) {
  return (
    <div className="space-y-3">
      <Bar
        id={`${idBase}-size`}
        label="Size"
        value={bytes}
        max={SKILL_MAX_TOTAL_BYTES}
        text={`${formatBytes(bytes)} of 200 KB`}
      />
      <Bar
        id={`${idBase}-count`}
        label="Files"
        value={files}
        max={SKILL_MAX_FILES}
        text={`${files} of ${SKILL_MAX_FILES}`}
      />
    </div>
  )
}

/** A file's text, shown as text and never as markup. */
export function FileText({ text, label }: { text: string; label: string }) {
  return (
    <pre
      aria-label={label}
      tabIndex={0}
      className="code-block max-h-[28rem] overflow-auto whitespace-pre-wrap break-words p-4 focus-visible:outline-2 focus-visible:outline-accent-fg"
    >
      {text}
    </pre>
  )
}
