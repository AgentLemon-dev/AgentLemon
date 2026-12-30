import { AGREEMENT_TEXT_BEFORE, AGREEMENT_TEXT_MIDDLE } from '@/lib/legal'

/**
 * The agreement tick box: required before any sign-in or sign-up, Google
 * included, and again when either document changes (TermsGate).
 */
export function TermsCheckbox({
  id,
  checked,
  error,
  onChange,
  className,
}: {
  id: string
  checked: boolean
  error?: string
  onChange: (checked: boolean) => void
  className?: string
}) {
  return (
    <div className={className}>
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
