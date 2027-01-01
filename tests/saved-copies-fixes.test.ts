// The problems the PR 249 safety review found, one block each.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { lockedCopies, opensWider } from '../src/lib/pulled'
import { runReplaceCouncil, type NewMember } from '../src/lib/replaceCouncil'
import { releasePull } from '../src/services/pulledItems'
import { createAtAddress } from '../src/lib/newAddress'
import {
  addCopies,
  detachMembers,
  emptyCopies,
  findCopyUpdates,
  linkMovedCopy,
  MAX_SAVED_COPIES,
  removeCopies,
  linkNewAddress,
  restoreEntry,
  type CopyKey,
  type CopyUpdate,
  type SavedCopiesDoc,
  type SavedCopy,
} from '../src/lib/savedCopies'
import type { ItemRef } from '../src/types/skill'

const now = new Date('2026-12-29T12:00:00Z')
const copy = (source: CopyKey, extra: Partial<SavedCopy> = {}): SavedCopy => ({
  source,
  version: '1.0.0',
  name: 'Original',
  author: 'sam',
  follow: true,
  saved_at: now.toISOString(),
  ...extra,
})
const council = addCopies(
  emptyCopies(now),
  {
    'council:c-copy': copy('council:c'),
    'skill:one-copy': copy('skill:one', { council: 'council:c-copy' }),
    'skill:two-copy': copy('skill:two', { council: 'council:c-copy' }),
  },
  now,
)
const source = (path: string) => readFileSync(path, 'utf8')

test('1. a copy keeps its lock at a new web address', () => {
  const moved = linkMovedCopy(council, 'skill:one-copy', 'skill:mine', now)
  const locked = lockedCopies(moved, new Set(['skill:one']))
  assert.ok(locked.has('skill:mine'))
  assert.ok(locked.has('council:c-copy'))
  const renamed = linkMovedCopy(council, 'council:c-copy', 'council:new', now)
  assert.equal(renamed.copies['skill:one-copy'].council, 'council:new')
  assert.ok(lockedCopies(renamed, new Set(['council:c'])).has('council:new'))
  // The move links the record before it deletes anything.
  const move = source('src/services/moveSkillAddress.ts')
  assert.ok(
    move.indexOf('moveCopyRecord(') < move.indexOf('await remove(from)'),
  )
})

test('2. a locked copy is refused by every edit and share path', () => {
  assert.equal(opensWider('private', 'friends'), true)
  assert.equal(opensWider('friends', 'public'), true)
  assert.equal(opensWider('public', 'private'), false)
  for (const [path, guard] of [
    ['src/services/skills.ts', "assertUnlocked('skill'"],
    ['src/services/agents.ts', "assertUnlocked('agent'"],
    ['src/services/councilStore.ts', "assertUnlocked('council'"],
    ['src/components/skills/SkillUpload.tsx', 'savedCopy.locked'],
    ['src/components/studio/Studio.tsx', 'savedCopy.locked'],
    ['src/pages/CouncilPage.tsx', '!savedCopy.locked'],
  ])
    assert.ok(source(path).includes(guard), path)
})

type Fail = { overwrite?: string }
function world(copies: SavedCopiesDoc, deleted: string[], fail: Fail = {}) {
  const log: string[] = []
  let dropped: ReadonlyMap<CopyKey, string | undefined> = new Map()
  let refs: ItemRef[] = []
  const ops = {
    versionOf: async (_: string, id: string) =>
      deleted.includes(id) ? null : '1.0.0',
    newId: (id: string) => `${id}-again`,
    remember: async (key: CopyKey) => void log.push(`remember ${key}`),
    forget: async (key: CopyKey) => void log.push(`forget ${key}`),
    create: async (_: string, id: string) => {
      log.push(`create ${id}`)
      return '1.1.0'
    },
    overwrite: async (_: string, id: string) => {
      if (fail.overwrite === id) throw new Error('offline')
      log.push(`overwrite ${id}`)
      return { version: '1.1.0', staged: false }
    },
    updateCouncil: async (members: ItemRef[]) => {
      refs = members
      return { staged: false }
    },
    repairCouncil: async () => void log.push('repair'),
    finish: async (
      _: unknown,
      gone: ReadonlyMap<CopyKey, string | undefined>,
    ) => {
      dropped = gone
    },
  }
  return { ops, log, dropped: () => dropped, refs: () => refs, copies }
}
const update: CopyUpdate = {
  key: 'council:c-copy',
  name: 'C',
  author: 'sam',
  source: 'council:c',
  from: '1.0.0',
  to: '1.1.0',
  updated: '',
  parts: [
    { key: 'skill:two-copy', source: 'skill:two', from: '1.0.0', to: '1.1.0' },
  ],
}
const member = (id: string): NewMember<null> => ({
  kind: 'skill',
  id,
  manifest: null,
})

test('3. Replace mine remakes a deleted member and repairs after a failure', async () => {
  const gone = world(council, ['two-copy'])
  await runReplaceCouncil(
    update,
    council,
    [member('one'), member('two')],
    gone.ops,
  )
  assert.deepEqual(gone.log, [
    'overwrite one-copy',
    'remember skill:two-again',
    'create two-again',
  ])
  assert.deepEqual(
    gone.refs().map((ref) => ref.id),
    ['one-copy', 'two-again'],
  )

  const broken = world(council, [], { overwrite: 'two-copy' })
  await assert.rejects(
    runReplaceCouncil(
      update,
      council,
      [member('one'), member('two')],
      broken.ops,
    ),
    /offline/,
  )
  assert.deepEqual(broken.log, ['overwrite one-copy', 'repair'])
})

test('4. approving an item again unlocks its copies, and a failed lock retries', () => {
  for (const path of [
    'src/components/review/ReviewQueue.tsx',
    'src/components/skills/SkillReviewQueue.tsx',
    'src/components/councils/CouncilReviewQueue.tsx',
  ])
    assert.ok(source(path).includes('await releasePull('), path)
  assert.ok(source('src/services/pulledItems.ts').includes('tries again'))
})

test('5. no copy without a record, and deleted copies free their place', () => {
  const full = addCopies(
    emptyCopies(now),
    Object.fromEntries(
      Array.from({ length: MAX_SAVED_COPIES }, (_, i) => [
        `skill:s${i}`,
        copy('skill:a'),
      ]),
    ),
    now,
  )
  const one = { 'skill:new': copy('skill:a') }
  assert.throws(() => addCopies(full, one, now), /at most 600/)
  addCopies(removeCopies(full, ['skill:s0'], now), one, now)
  const alone = removeCopies(council, ['council:c-copy'], now)
  assert.equal(alone.copies['skill:one-copy'].council, undefined)
  const save = source('src/services/saveCopy.ts')
  const item = save.slice(save.indexOf('export async function saveItem'))
  assert.ok(item.indexOf('await record(') < item.indexOf('await createItem('))
})

test('6. a member the author dropped stops bringing the notice back', async () => {
  const w = world(council, [])
  await runReplaceCouncil(update, council, [member('one')], w.ops)
  assert.deepEqual([...w.dropped()], [['skill:two-copy', '1.1.0']])
  const after = detachMembers(council, w.dropped(), now)
  assert.deepEqual(
    findCopyUpdates(after, new Map([['skill:two', { version: '1.1.0' }]])),
    [],
  )
})

test('7. approving a corrected item keeps old copies locked unless the admin says so', async () => {
  const removed: string[] = []
  const run = (answer: string | null, listed = true) =>
    releasePull('skill', 'bad', {
      listed: async () => listed,
      ask: (question) => {
        assert.match(question, /new saves of it are locked too/)
        return answer
      },
      remove: async (_, id) => void removed.push(id),
      warn: assert.fail,
    })
  // Enter on the empty box, or Cancel.
  await run('')
  await run(null)
  assert.deepEqual(removed, [])
  await run(' unlock ')
  assert.deepEqual(removed, ['bad'])
  await run('UNLOCK', false)
  assert.equal(removed.length, 1)
  // Restore in Reports asks the same question.
  const reports = source('src/components/ratings/AdminReportsView.tsx')
  const review = source('src/services/itemReportReview.ts')
  assert.ok(
    reports.includes('await reviewReportedItem(item.kind, item.id, status)'),
  )
  assert.ok(review.includes('else await releasePull(kind, id)'))
  assert.ok(!reports.includes('setPulled'))
  assert.ok(!review.includes('setPulled'))
})

function address(owned: boolean) {
  let doc: SavedCopiesDoc = council
  const state = { exists: owned }
  const key: CopyKey = 'skill:new-address'
  return {
    state,
    doc: () => doc,
    ops: {
      taken: 'Skill id is taken',
      mine: async () => state.exists,
      link: async () => {
        const previous = doc.copies[key]
        doc = linkNewAddress(doc, 'skill:one-copy', key, now)
        return previous
      },
      restore: async (previous: SavedCopy | undefined) => {
        doc = restoreEntry(doc, key, previous, now)
      },
    },
  }
}

test('8. a failed share leaves the record unchanged', async () => {
  const w = address(false)
  await assert.rejects(
    createAtAddress(w.ops, async () => {
      assert.ok(w.doc().copies['skill:new-address'], 'linked before making')
      throw new Error('Skill id is taken')
    }),
    /taken/,
  )
  assert.deepEqual(w.doc().copies, council.copies)
  // The write landed but still reported an error: the link stays.
  await assert.rejects(
    createAtAddress(w.ops, async () => {
      w.state.exists = true
      throw new Error('offline')
    }),
  )
  assert.ok(w.doc().copies['skill:new-address'])
})

test('9. an item I already own is never linked', async () => {
  const w = address(true)
  await assert.rejects(
    createAtAddress(w.ops, async () => assert.fail('must not create')),
    /taken/,
  )
  assert.deepEqual(w.doc().copies, council.copies)
  for (const path of [
    'src/components/skills/SkillUpload.tsx',
    'src/components/studio/Studio.tsx',
    'src/pages/CouncilPage.tsx',
  ])
    assert.ok(source(path).includes('createCopyAtAddress('), path)
})
