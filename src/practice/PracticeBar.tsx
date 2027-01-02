import { Link } from '@/router/Router'

export default function PracticeBar() {
  const release = window.practiceRelease
  return (
    <aside
      aria-label="Practice version"
      className="bg-accent px-3 py-1 text-center text-xs leading-5 text-accent-ink"
    >
      <Link to="/practice" className="font-semibold underline">
        Practice site
      </Link>
      {release && (
        <>
          {' · PR #'}
          {release.pull}
          {' · '}
          <time dateTime={release.deployedAt}>
            {new Date(release.deployedAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
          </time>
        </>
      )}
    </aside>
  )
}
