/**
 * Save: your own private copy of a public item, and the three answers to "the
 * original changed" (README section 4, 2026-12-29).
 */
import { agentRepository } from '@/lib/agentRepository'
import {
  addCopies,
  copyKey,
  markSeenCopies,
  splitKey,
  type CopyKey,
  type CopyKind,
  type CopyUpdate,
  type SavedCopiesDoc,
  type SavedCopy,
} from '@/lib/savedCopies'
import { skillRepository } from '@/lib/skillRepository'
import type { AgentManifest } from '@/types/agent'
import type { CouncilRecord } from '@/types/council'
import type { ItemRef, SkillManifest } from '@/types/skill'
import { savedCopiesStore } from './savedCopiesStore'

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
  // The copy exists now. If remembering its original fails, keep the copy and
  // say so in the console rather than reporting the whole save as failed.
  await record({ [copyKey(kind, id)]: entry(kind, manifest) }).catch((error) =>
    console.warn('Could not remember where this copy came from.', error),
  )
  return id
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
): Promise<string> {
  const { council, items } = await publicCouncil(sourceId)
  const councilCopy = copyId(council.id)
  const head = copyKey('council', councilCopy)
  const added: Partial<Record<CopyKey, SavedCopy>> = {
    [head]: entry('council', council),
  }
  const members: CouncilRecord['members'] = []
  try {
    for (const [index, { kind, item }] of items.entries()) {
      const id = copyId(item.id)
      await createItem(kind, { ...item, id, visibility: 'private' } as Manifest)
      const seen = await currentVersion(council.members[index].ref)
      added[copyKey(kind, id)] = entry(kind, item, {
        council: head,
        ...(seen === item.version ? {} : { seen }),
      })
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
    // Members already made are ordinary private items; keep track of them.
    delete added[head]
    for (const value of Object.values(added)) delete value!.council
    if (Object.keys(added).length) await record(added).catch(() => {})
    throw error
  }
  await record(added)
  return councilCopy
}

async function replaceItem(
  kind: ItemKind,
  copy: string,
  manifest: Manifest,
): Promise<string> {
  if (kind === 'agent') {
    const api = await import('./agents')
    const current = await api.getAgentRecord(copy)
    if (!current) throw new Error('Your copy no longer exists.')
    await api.updateAgent({
      ...(manifest as AgentManifest),
      id: copy,
      visibility: current.visibility,
    })
  } else {
    const api = await import('./skills')
    const current = await api.getSkillRecord(copy)
    if (!current) throw new Error('Your copy no longer exists.')
    await api.updateSkill({
      ...(manifest as SkillManifest),
      id: copy,
      visibility: current.visibility,
    })
  }
  return manifest.version
}

async function replaceCouncil(
  update: CopyUpdate,
  doc: SavedCopiesDoc,
): Promise<void> {
  const { council, items } = await publicCouncil(splitKey(update.source).id)
  const mine = new Map(
    Object.entries(doc.copies)
      .filter(([, value]) => value.council === update.key)
      .map(([key, value]) => [value.source, key as CopyKey]),
  )
  const members: CouncilRecord['members'] = []
  const added: Partial<Record<CopyKey, SavedCopy>> = {}
  for (const [index, { kind, item }] of items.entries()) {
    const ref = council.members[index].ref
    const newest = await loadPublicManifest(kind, ref.id).catch(() => item)
    const source = copyKey(kind, ref.id)
    const existing = mine.get(source)
    const id = existing ? splitKey(existing).id : copyId(ref.id)
    const version = existing
      ? await replaceItem(kind, id, newest)
      : (await createItem(kind, {
          ...newest,
          id,
          visibility: 'private',
        } as Manifest),
        newest.version)
    added[copyKey(kind, id)] = entry(kind, newest, { council: update.key })
    members.push({ ...council.members[index], ref: { kind, id, version } })
  }
  const { councilStore } = await import('./councilStore')
  const store = await councilStore()
  const id = splitKey(update.key).id
  const current = await store.get(id)
  if (!current) throw new Error('Your copy no longer exists.')
  await store.update({
    ...council,
    id,
    members,
    visibility: current.visibility,
  })
  added[update.key] = entry('council', council)
  await record(added)
}

/** "Replace mine": the copy becomes the new version. Edits to it are lost. */
export async function replaceMine(update: CopyUpdate): Promise<void> {
  const { kind, id } = splitKey(update.key)
  if (kind === 'council') {
    const store = await savedCopiesStore()
    await replaceCouncil(update, await store.load())
    return
  }
  const manifest = await loadPublicManifest(kind, splitKey(update.source).id)
  await replaceItem(kind, id, manifest)
  await record({ [update.key]: entry(kind, manifest) })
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
