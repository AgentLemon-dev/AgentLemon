import {
  currentFeaturedWeek,
  formatFeaturedWeek,
  type loadFeatured,
} from '@/lib/featured'
import { useWithoutBlocked } from '@/lib/blockedUsers'
import { homeItemLink } from '@/lib/homeFeed'
import { HomeCard } from './HomeCard'
import { HomeSection, homeGrid } from './HomeSection'

/** The admins' weekly picks from featured.json. Nothing to show, no section. */
export function FeaturedSection({
  featured,
}: {
  featured: Awaited<ReturnType<typeof loadFeatured>>
}) {
  const withoutBlocked = useWithoutBlocked()
  const items = featured
    ? withoutBlocked(featured.items, (item) => ({
        handle: item.author_handle,
      }))
    : []
  if (!featured || items.length === 0) return null
  return (
    <HomeSection
      id="home-featured"
      eyebrow={
        featured.week_of === currentFeaturedWeek()
          ? 'This week'
          : 'Recent picks'
      }
      title="Weekly picks"
      aside={
        <p className="py-3 text-xs font-medium text-fg-muted">
          Week of{' '}
          <time dateTime={featured.week_of}>
            {formatFeaturedWeek(featured.week_of)}
          </time>
        </p>
      }
    >
      <ul className={homeGrid}>
        {items.map(({ kind, id, name, description, author_handle, note }) => (
          <li key={`${kind}:${id}`}>
            <HomeCard
              item={{
                kind,
                name,
                description,
                authorHandle: author_handle,
                to: homeItemLink(kind, id),
              }}
              note={note}
            />
          </li>
        ))}
      </ul>
    </HomeSection>
  )
}
