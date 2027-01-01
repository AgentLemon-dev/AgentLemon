/**
 * Save: your own private copy of a public item, and the three answers to "the
 * original changed" (README section 4, 2026-12-29).
 */
import { agentRepository } from '@/lib/agentRepository'
import {
  addCopies,
  copyKey,
  detachMembers,
  markSeenCopies,
  removeCopies,
  splitKey,
  type CopyKey,
  type CopyKind,
  type CopyUpdate,
  type SavedCopy,
} from '@/lib/savedCopies'
import { runReplaceCouncil } from '@/lib/replaceCouncil'
import { skillRepository } from '@/lib/skillRepository'
import type { AgentManifest } from '@/types/agent'
import type { CouncilRecord } from '@/types/council'
import type { ItemRef, SkillManifest } from '@/types/skill'

// Loaded on the first save: it brings the Firestore code, and this file is part
// of every agent, skill and council page, signed out included (README 7.2).
const savedCopiesStore = () =>
  import('./savedCopiesStore').then((module) => module.savedCopiesStore())

type Manifest = AgentManifest | SkillManifest
type ItemKind = 'agent' | 'skill'

export const copyId = (id: string) =>
  id.slice(0, 1400).replace(/-+$/, '') +
  '-copy-' +
  crypto.randomUUID().slice(0, 8)

/** The public manifest of an agent or skill, for places that only know its id. */
export async function loadPublicManifest(
  kind: ItemKind,
  id: string,
): Promise<Manifest> {
  if (kind === 'agent') {
    const agent = await agentRepository.getAgent(id)
    if (!agent) throw new Error('This agent is no longer public.')
    return agent
  }
  const { skills } = await skillRepository.listSkills()
  const entry = skills.find((skill) => skill.id === id)
  if (!entry) throw new Error('This skill is no longer public.')
  return skillRepository.getSkillVersion(id, entry.version)
}

export const displayName = (manifest: { name: string; title?: string }) =>
  manifest.title || manifest.name

async function unrecord(keys: CopyKey[]) {
  const store = await savedCopiesStore()
  await store
    .change((current) => removeCopies(current, keys, new Date()))
    .catch((error) => console.warn('Could not tidy saved copies.', error))
}

async function record(added: Partial<Record<CopyKey, SavedCopy>>) {
  const store = await savedCopiesStore()
  return store.change((current) => addCopies(current, added, new Date()))
}

function entry(
  kind: CopyKind,
  original: {
    id: string
    version: string
    name: string
    title?: string
    author: { handle: string }
  },
  extra: Partial<SavedCopy> = {},
): SavedCopy {
  return {
    source: copyKey(kind, original.id),
    version: original.version,
    name: displayName(original).slice(0, 200),
    author: original.author.handle.slice(0, 100),
    follow: true,
    saved_at: new Date().toISOString(),
    ...extra,
  }
}

async function createItem(kind: ItemKind, manifest: Manifest) {
  if (kind === 'agent') {
    const { createAgent } = await import('./agents')
    await createAgent(manifest as AgentManifest)
  } else {
    const { createSkill } = await import('./skills')
    await createSkill(manifest as SkillManifest)
  }
}

/** Copy one public agent or skill into the person's private items. */
export async function saveItem(
  kind: ItemKind,
  manifest: Manifest,
  rename?: string,
): Promise<string> {
  const id = copyId(manifest.id)
  const key = copyKey(kind, id)
  // Linked first: a copy with no record could never be locked.
  await record({ [key]: entry(kind, manifest) })
  try {
    await createItem(kind, {
      ...manifest,
      ...(rename
        ? kind === 'agent'
          ? { name: rename }
          : { title: rename }
        : {}),
      id,
      visibility: 'private',
    } as Manifest)
  } catch (error) {
    await unrecord([key])
    throw error
  }
  return id
}

/**
 * The Save button: at most one copy of each original. The record is read fresh,
 * so a save made on another device or before a reload is found. "Save both"
 * does not come through here: it makes a second copy on purpose.
 */
export async function saveOnce(
  kind: CopyKind,
  source: string,
  make: () => Promise<string>,
): Promise<{ id: string; existed: boolean }> {
  const store = await savedCopiesStore()
  const { ownedCopy } = await import('./copyLocks')
  const mine = await ownedCopy((await store.load()).copies, kind, source)
  if (mine) return { id: mine, existed: true }
  return { id: await make(), existed: false }
}

async function publicCouncil(id: string) {
  const { publicCouncils } = await import('./councilPublic')
  return publicCouncils.get(id)
}

async function currentVersion(ref: ItemRef): Promise<string> {
  return loadPublicManifest(ref.kind, ref.id).then(
    (manifest) => manifest.version,
    () => ref.version,
  )
}

/** Copy a council and every member, so nothing in it depends on the author. */
export async function saveCouncil(
  sourceId: string,
  rename?: string,
  resolved?: Awaited<ReturnType<typeof publicCouncil>>,
): Promise<string> {
  const { council, items } = resolved ?? (await publicCouncil(sourceId))
  const councilCopy = copyId(council.id)
  const head = copyKey('council', councilCopy)
  const added: Partial<Record<CopyKey, SavedCopy>> = {
    [head]: entry('council', council),
  }
  const planned = await Promise.all(
    items.map(async ({ kind, item }, index) => {
      const id = copyId(item.id)
      const seen = await currentVersion(council.members[index].ref)
      added[copyKey(kind, id)] = entry(kind, item, {
        council: head,
        ...(seen === item.version ? {} : { seen }),
      })
      return { kind, item, id }
    }),
  )
  // Every link is written first, so a full record makes nothing at all.
  await record(added)
  const made: CopyKey[] = []
  try {
    const members: CouncilRecord['members'] = []
    for (const [index, { kind, item, id }] of planned.entries()) {
      await createItem(kind, { ...item, id, visibility: 'private' } as Manifest)
      made.push(copyKey(kind, id))
      members.push({
        ...council.members[index],
        ref: { kind, id, version: item.version },
      })
    }
    const { councilStore } = await import('./councilStore')
    await (
      await councilStore()
    ).create({
      ...council,
      ...(rename ? { name: rename } : {}),
      id: councilCopy,
      members,
      visibility: 'private',
    })
  } catch (error) {
    // Members already made are ordinary private items and stay linked.
    await unrecord(
      (Object.keys(added) as CopyKey[]).filter((key) => !made.includes(key)),
    )
    throw error
  }
  return councilCopy
}

/** `staged` means a public copy, so the change waits for review. */
async function replaceItem(
  kind: ItemKind,
  copy: string,
  manifest: Manifest,
): Promise<{ version: string; staged: boolean }> {
  if (kind === 'agent') {
    const api = await import('./agents')
    const current = await api.getAgentRecord(copy)
    if (!current) throw new Error('Your copy no longer exists.')
    const { staged } = await api.updateAgent({
      ...(manifest as AgentManifest),
      id: copy,
      visibility: current.visibility,
    })
    return { version: staged ? current.version : manifest.version, staged }
  }
  const api = await import('./skills')
  const current = await api.getSkillRecord(copy)
  if (!current) throw new Error('Your copy no longer exists.')
  const { staged } = await api.updateSkill({
    ...(manifest as SkillManifest),
    id: copy,
    visibility: current.visibility,
  })
  return { version: staged ? current.version : manifest.version, staged }
}

async function copyVersion(kind: ItemKind, id: string): Promise<string | null> {
  const record =
    kind === 'agent'
      ? await (await import('./agents')).getAgentRecord(id)
      : await (await import('./skills')).getSkillRecord(id)
  return record?.version ?? null
}

async function replaceCouncil(
  update: CopyUpdate,
): Promise<{ staged: boolean }> {
  const { council, items } = await publicCouncil(splitKey(update.source).id)
  const members = await Promise.all(
    items.map(async ({ kind, item }, index) => {
      const { id } = council.members[index].ref
      const manifest = await loadPublicManifest(kind, id).catch(() => item)
      return { kind, id, manifest }
    }),
  )
  const { councilStore } = await import('./councilStore')
  const councils = await councilStore()
  const mineId = splitKey(update.key).id
  const current = await councils.get(mineId)
  if (!current) throw new Error('Your copy no longer exists.')
  const store = await savedCopiesStore()
  const link = (member: (typeof members)[number]) =>
    entry(member.kind, member.manifest, { council: update.key })

  return runReplaceCouncil(update, await store.load(), members, {
    versionOf: copyVersion,
    newId: copyId,
    remember: async (key, member) => {
      await record({ [key]: link(member) })
    },
    forget: (key) => unrecord([key]),
    create: async (kind, id, manifest) => {
      await createItem(kind, {
        ...manifest,
        id,
        visibility: 'private',
      } as Manifest)
      return manifest.version
    },
    overwrite: replaceItem,
    updateCouncil: (refs) =>
      councils.update({
        ...council,
        id: mineId,
        members: refs.map((ref, index) => ({ ...council.members[index], ref })),
        visibility: current.visibility,
      }),
    repairCouncil: async () => {
      const members = await Promise.all(
        current.members.map(async (member) => {
          const { kind, id, version } = member.ref
          const now = (await copyVersion(kind, id)) ?? version
          return { ...member, ref: { kind, id, version: now } }
        }),
      )
      await councils.update({ ...current, members })
    },
    finish: async (kept, dropped) => {
      const now = new Date()
      await store.change((doc) =>
        detachMembers(
          addCopies(
            doc,
            {
              ...Object.fromEntries(
                kept.map(({ key, member }) => [key, link(member)]),
              ),
              [update.key]: entry('council', council),
            },
            now,
          ),
          dropped,
          now,
        ),
      )
    },
  })
}

/** "Replace mine": the copy becomes the new version. Edits to it are lost. */
export async function replaceMine(
  update: CopyUpdate,
): Promise<{ staged: boolean }> {
  const { kind, id } = splitKey(update.key)
  if (kind === 'council') return replaceCouncil(update)
  const manifest = await loadPublicManifest(kind, splitKey(update.source).id)
  const { staged } = await replaceItem(kind, id, manifest)
  await record({ [update.key]: entry(kind, manifest) })
  return { staged }
}

const versions = (update: CopyUpdate) =>
  new Map(update.parts.map((part) => [part.key, part.to]))

/** "Keep mine": quiet until the original changes again. */
export async function keepMine(update: CopyUpdate): Promise<void> {
  const store = await savedCopiesStore()
  await store.change((doc) => markSeenCopies(doc, versions(update), new Date()))
}

/** "Save both": a new copy gets later notices; the old one is left alone. */
export async function saveBoth(
  update: CopyUpdate,
): Promise<{ key: CopyKey; name: string }> {
  const { kind } = splitKey(update.key)
  const source = splitKey(update.source).id
  const label = (name: string, version: string, max: number) => {
    const suffix = ` (v${version})`
    return name.slice(0, max - suffix.length) + suffix
  }
  let id: string
  let name: string
  if (kind === 'council') {
    const { council } = await publicCouncil(source)
    name = label(council.name, council.version, 64)
    id = await saveCouncil(source, name)
  } else {
    const manifest = await loadPublicManifest(kind, source)
    name = label(displayName(manifest), manifest.version, 100)
    id = await saveItem(kind, manifest, name)
  }
  const store = await savedCopiesStore()
  await store.change((doc) =>
    markSeenCopies(doc, versions(update), new Date(), false),
  )
  return { key: copyKey(kind, id), name }
}
