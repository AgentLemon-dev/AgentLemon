/**
 * Banner and avatar presets for profiles. Nothing is uploaded: a profile
 * stores only a preset id, and the look comes from this file. Ids are
 * permanent. Add new presets, never rename or reuse an id.
 */

import type { BannerArtId } from './bannerArt'

export interface BannerPreset {
  id: string
  label: string
  /** A CSS `background` value. */
  background: string
  /** Hand-drawn art that takes its colors from the theme (see bannerArt.tsx). */
  art?: BannerArtId
}

export const DEFAULT_BANNER = 'sk-hills'

export const BANNER_PRESETS: readonly BannerPreset[] = [
  {
    id: 'sk-hills',
    label: 'Hills',
    background: 'var(--lm-surface-2)',
    art: 'hills',
  },
  {
    id: 'sk-helix',
    label: 'Helix',
    background: 'var(--lm-surface-2)',
    art: 'helix',
  },
  {
    id: 'sk-contour',
    label: 'Contours',
    background: 'var(--lm-surface-2)',
    art: 'contour',
  },
  {
    id: 'sk-paper',
    label: 'Paper cut',
    background: 'var(--lm-surface-2)',
    art: 'paper',
  },
  {
    id: 'sk-scribble',
    label: 'Scribble',
    background: 'var(--lm-surface-2)',
    art: 'scribble',
  },
  {
    id: 'sk-graph',
    label: 'Graph paper',
    background: 'var(--lm-surface-2)',
    art: 'graph',
  },
  { id: 'violet', label: 'Violet', background: '#573be6' },
  { id: 'lemon', label: 'Lemon', background: '#fad628' },
  {
    id: 'dusk',
    label: 'Dusk',
    background:
      'linear-gradient(115deg, #2b1f6b 0%, #573be6 45%, #f08a5d 100%)',
  },
  {
    id: 'citrus',
    label: 'Citrus',
    background:
      'radial-gradient(circle at 18% 120%, #f08a5d 0 28%, transparent 29%), radial-gradient(circle at 85% -20%, #fff3a8 0 30%, transparent 31%), #fad628',
  },
  {
    id: 'helix',
    label: 'Helix dots',
    background:
      'radial-gradient(circle, #fad628 0 2.5px, transparent 3px) 0 0 / 28px 28px, radial-gradient(circle, #8f7cf2 0 2.5px, transparent 3px) 14px 14px / 28px 28px, #3b2aa8',
  },
  {
    id: 'stripes',
    label: 'Stripes',
    background:
      'repeating-linear-gradient(135deg, #fad628 0 22px, #f6f1e7 22px 44px)',
  },
  {
    id: 'grid',
    label: 'Blueprint',
    background:
      'linear-gradient(#ffffff22 1px, transparent 1px) 0 0 / 32px 32px, linear-gradient(90deg, #ffffff22 1px, transparent 1px) 0 0 / 32px 32px, #1c1814',
  },
  {
    id: 'ripple',
    label: 'Ripples',
    background:
      'repeating-radial-gradient(circle at 80% 130%, #573be6 0 18px, #6a50f0 18px 36px)',
  },
] as const

const bannerIds = new Set(BANNER_PRESETS.map((banner) => banner.id))

/** Unknown or missing ids fall back to the default, so old data never breaks. */
export function bannerPreset(id: string | null | undefined): BannerPreset {
  return (
    BANNER_PRESETS.find((banner) => banner.id === id) ??
    BANNER_PRESETS.find((banner) => banner.id === DEFAULT_BANNER)!
  )
}

export function isBannerId(id: unknown): id is string {
  return typeof id === 'string' && bannerIds.has(id)
}

export interface AvatarPreset {
  id: string
  label: string
  background: string
  /** Stroke and fill color of the glyph. */
  ink: string
  /** SVG path data on a 24 by 24 box. */
  path: string
}

/** The avatar choice that means "use my Google photo". */
export const GOOGLE_AVATAR = 'google'

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: 'lemon',
    label: 'Lemon',
    background: '#fad628',
    ink: '#1c1814',
    path: 'M12 4c4 0 8 3 8 8s-4 8-8 8-8-3-8-8 4-8 8-8Zm0 3v10M7.5 9.5l9 5M16.5 9.5l-9 5',
  },
  {
    id: 'bolt',
    label: 'Bolt',
    background: '#573be6',
    ink: '#fad628',
    path: 'M13 3 5 13h6l-1 8 8-10h-6l1-8Z',
  },
  {
    id: 'leaf',
    label: 'Leaf',
    background: '#046e50',
    ink: '#f6f1e7',
    path: 'M5 19c0-9 5-14 14-14 0 9-5 14-14 14Zm0 0 8-8',
  },
  {
    id: 'moon',
    label: 'Moon',
    background: '#1c1814',
    ink: '#fad628',
    path: 'M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z',
  },
  {
    id: 'star',
    label: 'Star',
    background: '#be123c',
    ink: '#f6f1e7',
    path: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z',
  },
  {
    id: 'wave',
    label: 'Wave',
    background: '#0e7490',
    ink: '#f6f1e7',
    path: 'M3 9c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0',
  },
  {
    id: 'diamond',
    label: 'Diamond',
    background: '#f08a5d',
    ink: '#1c1814',
    path: 'm12 3 8 9-8 9-8-9 8-9Z',
  },
  {
    id: 'spark',
    label: 'Spark',
    background: '#fff3a8',
    ink: '#573be6',
    path: 'M12 3v6M12 15v6M3 12h6M15 12h6M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
  },
] as const

export function avatarPreset(id: string | null | undefined) {
  return AVATAR_PRESETS.find((avatar) => avatar.id === id) ?? null
}

export function isAvatarChoice(id: unknown): id is string {
  return id === GOOGLE_AVATAR || avatarPreset(id as string) !== null
}
