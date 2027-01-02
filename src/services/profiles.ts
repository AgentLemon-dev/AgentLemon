import type { Firestore, Timestamp } from 'firebase/firestore'
import type { HumanProof } from './humanCheck'
import {
  readProfileMemory,
  rememberProfile,
} from '../components/profile/profileMemory'
import { CONSENT_ORIGINS } from './connectorConfig'

export interface UserProfile {
  uid: string
  handle: string
  display_name: string
  avatar_url: string | null
  created_at: Timestamp
}
export interface ProfileInput {
  handle: string
  display_name: string
  avatar_url: string | null
}
export interface Relationship {
  uid: string
  sender_uid: string
  status: 'pending' | 'accepted'
  created_at: Timestamp
}
export interface Page<T> {
  items: T[]
  cursor: string | null
}
export const RESERVED_HANDLES = [
  'agentforge',
  'agentlemon',
  'admin',
  'support',
] as const
export function validHandle(handle: string): boolean {
  return (
    /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(handle) &&
    !RESERVED_HANDLES.some((reserved) => reserved === handle)
  )
}
async function store() {
  const [{ getFirebaseServices }, { createProfileStore }] = await Promise.all([
    import('../lib/firebase'),
    import('./profileStore'),
  ])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to use profiles and friends')
  const uid = auth.currentUser.uid
  return { profiles: createProfileStore(db, uid), db, uid }
}
type ProfileStore = Awaited<ReturnType<typeof store>>
type ProfileCheck = { mode?: 'on' | 'watch'; proof?: HumanProof }
interface ProfileDetails {
  email: string | null
  displayName: string | null
  avatarUrl: string | null
  preferred?: string
}

function siteKey() {
  if (
    typeof window === 'undefined' ||
    /^\/connect\/?$/.test(window.location.pathname)
  )
    return undefined
  if (import.meta.env.MODE === 'emulator')
    return (
      window.sessionStorage.getItem('agentlemon-test-turnstile') || undefined
    )
  if (!CONSENT_ORIGINS.includes(window.location.origin)) return undefined
  return (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim()
}

/**
 * The switch the owner set. A failed read counts as off here, so it never stops
 * anyone: while the check is on, the database rules still ask for the proof.
 */
async function botCheckMode(db: Firestore) {
  try {
    const { doc, getDocFromServer } = await import('firebase/firestore')
    const status = await getDocFromServer(doc(db, 'config', 'bot_check_status'))
    const mode: unknown = status.get('mode')
    return mode === 'on' || mode === 'watch' ? mode : undefined
  } catch {
    return undefined
  }
}

async function profileProof(
  db: Firestore,
  uid: string,
  key: string,
): Promise<ProfileCheck> {
  const mode = await botCheckMode(db)
  if (!mode) return {}
  try {
    const { getHumanProof } = await import('./humanCheck')
    return { mode, proof: await getHumanProof(uid, key, mode === 'watch') }
  } catch (error) {
    // Watch never stops anyone, whatever goes wrong.
    if (mode === 'watch') return { mode }
    throw error
  }
}

async function createWithProof(
  profiles: ProfileStore['profiles'],
  input: ProfileInput,
  check: ProfileCheck,
) {
  try {
    await profiles.createProfile(input, check.proof)
  } catch (error) {
    if ((error as { code?: string }).code !== 'permission-denied') throw error
    if (check.mode === 'watch' && check.proof) {
      // Watch counts successful writes, even if the check is switched off
      // between getting a proof and saving the username.
      await profiles.createProfile(input)
      return
    }
    if (check.mode === 'on') {
      const { HumanCheckCancelled } = await import('./humanCheck')
      throw new HumanCheckCancelled()
    }
    throw error
  }
}

export async function createProfile(input: ProfileInput) {
  const { profiles, db, uid } = await store()
  const key = siteKey()
  if (!key) return profiles.createProfile(input)
  if (await profiles.getProfile(uid)) throw new Error('Profile already exists')
  return createWithProof(profiles, input, await profileProof(db, uid, key))
}

/**
 * While the check is on, a new like or item report needs a username. Off and
 * watch leave likes and reports exactly as they are.
 */
export async function ensureProfileForInteraction(details: ProfileDetails) {
  const key = siteKey()
  if (!key) return
  const context = await store()
  if (readProfileMemory(context.uid)?.handle) return
  if ((await botCheckMode(context.db)) !== 'on') return
  const handle = await ensureProfile(details)
  rememberProfile(context.uid, handle)
}
export async function updateProfile(input: Partial<ProfileInput>) {
  return (await store()).profiles.updateProfile(input)
}
export async function getProfile(uid: string) {
  return (await store()).profiles.getProfile(uid)
}
export async function getProfileByHandle(handle: string) {
  return (await store()).profiles.getProfileByHandle(handle)
}
export async function searchProfiles(
  prefix: string,
  pageSize = 20,
  afterHandle?: string,
) {
  return (await store()).profiles.searchProfiles(prefix, pageSize, afterHandle)
}
export async function sendFriendRequest(uid: string) {
  return (await store()).profiles.sendFriendRequest(uid)
}
export async function acceptFriendRequest(uid: string) {
  return (await store()).profiles.acceptFriendRequest(uid)
}
/** Also cancels an outgoing request or declines an incoming request. */
export async function removeFriendship(uid: string) {
  return (await store()).profiles.removeFriendship(uid)
}
export async function getRelationship(uid: string) {
  return (await store()).profiles.getRelationship(uid)
}
export async function listRelationships(
  status?: Relationship['status'],
  pageSize = 50,
  afterUid?: string,
) {
  return (await store()).profiles.listRelationships(status, pageSize, afterUid)
}

/**
 * Gives a signed-in person a username without asking: used when they skip
 * the welcome step or save before choosing one (README section 4,
 * 2026-12-16). Tries a few made-up names until one is free. Resolves to the
 * profile's handle, existing or new.
 */
export async function ensureProfile(details: ProfileDetails): Promise<string> {
  const context = await store()
  const existing = await context.profiles.getProfile(context.uid)
  if (existing) return existing.handle
  const key = siteKey()
  const check = key ? await profileProof(context.db, context.uid, key) : {}
  return createAutomaticProfile(context, details, check)
}

async function createAutomaticProfile(
  { profiles, uid }: ProfileStore,
  details: ProfileDetails,
  check: ProfileCheck,
): Promise<string> {
  const { suggestHandle } = await import('../lib/autoHandle')
  const name =
    details.displayName?.trim().slice(0, 100) ||
    details.email?.split('@')[0].slice(0, 100) ||
    'AgentLemon user'
  const avatar =
    details.avatarUrl &&
    /^https:\/\//.test(details.avatarUrl) &&
    details.avatarUrl.length <= 2048
      ? details.avatarUrl
      : null
  for (let attempt = 0; attempt < 6; attempt++) {
    const handle =
      attempt === 0 && details.preferred && validHandle(details.preferred)
        ? details.preferred
        : suggestHandle(details.email)
    try {
      await createWithProof(
        profiles,
        {
          handle,
          display_name: name,
          avatar_url: avatar,
        },
        check,
      )
      return handle
    } catch (caught) {
      if (
        caught instanceof Error &&
        caught.message === 'Profile already exists'
      )
        return (await profiles.getProfile(uid))!.handle
      if (!(caught instanceof Error && caught.message === 'Handle is taken'))
        throw caught
    }
  }
  throw new Error('Could not pick a username. Choose one in Settings.')
}
