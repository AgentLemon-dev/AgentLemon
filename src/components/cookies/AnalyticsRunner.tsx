import { useEffect } from 'react'
import {
  ANALYTICS_ID,
  pauseAnalytics,
  sendPage,
  stopAnalytics,
} from '@/lib/analytics'
import { analyticsPage, publicItemOf } from '@/lib/analyticsPage'
import { useCookieChoice } from '@/lib/cookieChoice'
import { isPublicItem } from '@/lib/publicItemIds'
import { useRoute } from '@/router/Router'

/** Shows nothing. Connects the page and the visitor's answer to Analytics. */
export function AnalyticsRunner() {
  const { route, location } = useRoute()
  const choice = useCookieChoice()
  const { search } = location

  useEffect(() => {
    const id = ANALYTICS_ID
    if (!id) return
    if (choice !== 'allow') {
      stopAnalytics(id)
      return
    }
    if (!analyticsPage(route, false)) {
      pauseAnalytics(id)
      return
    }
    // The public list can arrive after the visitor has moved on or said no.
    let current = true
    const item = publicItemOf(route, search)
    void (
      item ? isPublicItem(item.kind, item.id) : Promise.resolve(false)
    ).then((isPublic) => {
      const page = analyticsPage(route, isPublic)
      if (current && page) sendPage(id, page)
    })
    return () => {
      current = false
    }
  }, [route, search, choice])

  return null
}
