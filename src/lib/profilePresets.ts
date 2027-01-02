/**
 * Profile preset ids are permanent. Retired ids still resolve on reads, and
 * the editor saves a new id only when the person saves their profile.
 */

export interface BannerPreset {
  id: string
  label: string
  background: string
}

export const DEFAULT_BANNER = 'theme'
export const THEME_BANNER: BannerPreset = {
  id: DEFAULT_BANNER,
  label: 'Theme color',
  background: 'var(--lm-accent)',
}

export const BANNER_PRESETS: readonly BannerPreset[] = [
  {
    id: 'manhattan-at-dusk',
    label: 'Manhattan at dusk',
    background: '#57402d',
  },
  {
    id: 'chicago-blue-hour',
    label: 'Chicago blue hour',
    background: '#172d42',
  },
  { id: 'alpine-dawn', label: 'Alpine dawn', background: '#c49b56' },
  { id: 'midnight-ridge', label: 'Midnight ridge', background: '#363149' },
  { id: 'coastal-light', label: 'Coastal light', background: '#45382e' },
  { id: 'liquid-gold', label: 'Liquid gold', background: '#22201d' },
  { id: 'orchid-current', label: 'Orchid current', background: '#111024' },
  { id: 'lemon-signal', label: 'Lemon signal', background: '#1b1810' },
  { id: 'paper-dunes', label: 'Paper dunes', background: '#ead5a4' },
  { id: 'gold-eclipse', label: 'Gold eclipse', background: '#1a1814' },
  { id: 'sunday-grid', label: 'Sunday grid', background: '#f3e5c8' },
  { id: 'golden-atlas', label: 'Golden atlas', background: '#24221e' },
]

// 'theme' and its historic alias 'violet' are also used for accounts that
// never picked a banner. Both keep following the site's theme color.
const legacyBanners = new Map([
  ['violet', DEFAULT_BANNER],
  ['lemon', 'alpine-dawn'],
  ['dusk', 'midnight-ridge'],
  ['citrus', 'paper-dunes'],
  ['helix', 'orchid-current'],
  ['stripes', 'liquid-gold'],
  ['grid', 'sunday-grid'],
  ['ripple', 'lemon-signal'],
])

const banners = new Map(
  [THEME_BANNER, ...BANNER_PRESETS].map((preset) => [preset.id, preset]),
)

export function bannerPreset(id: string | null | undefined): BannerPreset {
  return banners.get(legacyBanners.get(id ?? '') ?? id ?? '') ?? THEME_BANNER
}

export function isBannerId(id: unknown): id is string {
  return typeof id === 'string' && (banners.has(id) || legacyBanners.has(id))
}

export interface AvatarPreset {
  id: string
  label: string
  background: string
  ink: string
  inkShadow?: string
}

/** The avatar choice that means "use my Google photo". */
export const GOOGLE_AVATAR = 'google'

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: 'lemon-arc',
    label: 'Lemon arc',
    background: '#efcd52',
    ink: '#332911',
  },
  {
    id: 'ink-orbit',
    label: 'Ink orbit',
    background: '#292822',
    ink: '#f8eac0',
  },
  {
    id: 'cream-cut',
    label: 'Cream cut',
    background: '#f4e7c7',
    ink: '#392d20',
  },
  { id: 'harbor', label: 'Harbor', background: '#173143', ink: '#f0eadb' },
  {
    id: 'golden-hour',
    label: 'Golden hour',
    background: '#ab612f',
    ink: '#fff3d5',
    inkShadow: '0 0 2px #472713',
  },
  {
    id: 'pinstripe',
    label: 'Pinstripe',
    background: '#20211f',
    ink: '#fff0b2',
  },
  {
    id: 'lemon-tile',
    label: 'Lemon tile',
    background: '#f9df8a',
    ink: '#2c271b',
  },
  {
    id: 'plum-dusk',
    label: 'Plum dusk',
    background: '#422c51',
    ink: '#fae9f4',
  },
  {
    id: 'brushed-cream',
    label: 'Brushed cream',
    background: '#f2e0b7',
    ink: '#302a22',
  },
  {
    id: 'amber-wave',
    label: 'Amber wave',
    background: '#613f22',
    ink: '#ffe4a3',
  },
  {
    id: 'blue-ripple',
    label: 'Blue ripple',
    background: '#243b6b',
    ink: '#e9efff',
  },
  {
    id: 'citrine-ring',
    label: 'Citrine ring',
    background: '#dcc14e',
    ink: '#2f2916',
  },
]

const legacyAvatars = new Map([
  ['lemon', 'lemon-arc'],
  ['bolt', 'citrine-ring'],
  ['leaf', 'harbor'],
  ['moon', 'ink-orbit'],
  ['star', 'plum-dusk'],
  ['wave', 'blue-ripple'],
  ['diamond', 'golden-hour'],
  ['spark', 'lemon-tile'],
])
const avatars = new Map(AVATAR_PRESETS.map((preset) => [preset.id, preset]))

export function avatarPreset(id: string | null | undefined) {
  return avatars.get(legacyAvatars.get(id ?? '') ?? id ?? '') ?? null
}

export function isAvatarChoice(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    (id === GOOGLE_AVATAR || avatarPreset(id) !== null)
  )
}

/** Use the first letter, including any marks attached to it, in any script. */
export function profileInitial(name: string): string {
  const letter = name.normalize('NFC').match(/\p{L}\p{M}*/u)?.[0]
  if (!letter) return '?'
  const upper = letter.toUpperCase()
  return /^\p{L}\p{M}*$/u.test(upper) ? upper : letter
}
