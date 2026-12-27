const linkClass = 'underline underline-offset-2 hover:text-fg'

/** Shown wherever someone is about to make an item public. */
export function PublishRightsNote({ className }: { className?: string }) {
  return (
    <p className={className ?? 'text-xs text-fg-muted'}>
      You confirm you have the right to share this. See the{' '}
      <a href="/terms" target="_blank" rel="noreferrer" className={linkClass}>
        Terms
      </a>
      .
    </p>
  )
}

/** One line above a button that sends personal details through a form. */
export function PrivacyNote({ className }: { className?: string }) {
  return (
    <p className={className ?? 'text-xs text-fg-muted'}>
      See our{' '}
      <a href="/privacy" target="_blank" rel="noreferrer" className={linkClass}>
        Privacy Policy
      </a>
      .
    </p>
  )
}

/** The Connect page line above Allow. */
export function ConnectTermsNote({ className }: { className?: string }) {
  return (
    <p className={className ?? 'text-xs text-fg-muted'}>
      By connecting, you agree to the{' '}
      <a href="/terms" target="_blank" rel="noreferrer" className={linkClass}>
        Terms
      </a>{' '}
      and{' '}
      <a href="/privacy" target="_blank" rel="noreferrer" className={linkClass}>
        Privacy Policy
      </a>
      .
    </p>
  )
}
