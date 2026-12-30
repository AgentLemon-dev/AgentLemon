import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  Bytes,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore as ClientFirestore,
} from 'firebase/firestore'
import { Firestore } from 'firebase-admin/firestore'
import { seedRecord } from '../scripts/export-catalog'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { MEMBER_FEATURES, type MemberFeature } from '../src/lib/memberRules'
import { createAgentStore } from '../src/services/agentStore'
import { createCouncilStore } from '../src/services/councilStore'
import {
  listPublicItems,
  listRuleChanges,
  setMemberRule,
  takeDown,
  watchOwnLimits,
} from '../src/services/memberRules'
import { createProfileSavesStore } from '../src/services/profileSavesStore'
import { castVote } from '../src/services/ratings'
import { createSkillStore } from '../src/services/skillStore'
import { SKILL_MD, skill } from './skillFixture'

const projectId = 'demo-agentlemon'
const rulesPath = 'enterprise_orgs/acme.example/settings/member_rules'

async function setup() {
  const env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  const db = new Firestore({ projectId })
  const client = (uid: string, domain = 'acme.example') =>
    env
      .authenticatedContext(uid, {
        email: `${uid}@${domain}`,
        email_verified: true,
      })
      .firestore() as unknown as ClientFirestore
  const batch = db.batch()
  for (const uid of ['boss', 'mel', 'joiner', 'outsider'])
    batch.set(db.doc(`users/${uid}`), {
      handle: `${uid}-user`,
      display_name: uid,
      avatar_url: null,
      created_at: new Date(),
    })
  batch.set(db.doc('enterprise_orgs/acme.example'), { name: 'Acme' })
  for (const [uid, role] of [
    ['boss', 'admin'],
    ['mel', 'member'],
  ])
    batch.set(db.doc(`enterprise_orgs/acme.example/members/${uid}`), {
      role,
      active: true,
      email: `${uid}@acme.example`,
    })
  batch.set(db.doc('chat_rooms/general'), {
    name: 'General',
    description: 'Talk',
    kind: 'premade',
    visibility: 'public',
    archived: false,
    slow_mode_seconds: 0,
    created_at: new Date(),
    created_by: 'admin',
  })
  await batch.commit()
  const boss = client('boss')
  return {
    env,
    db,
    boss,
    client,
    mel: client('mel'),
    // Same company email, never asked to join the workspace.
    joiner: client('joiner'),
    outsider: client('outsider', 'other.example'),
    flip: (rule: MemberFeature, allowed: boolean, person?: string) =>
      setMemberRule(
        boss,
        'acme.example',
        { uid: 'boss', email: 'boss@acme.example' },
        rule,
        allowed,
        person,
      ),
    async done() {
      await env.cleanup()
      await db.terminate()
    },
  }
}

const agent = (id: string, visibility: 'public' | 'friends' | 'private') => ({
  ...SEED_AGENTS[0],
  id,
  visibility,
})
/** The largest skill the site accepts, which is what strains the rule limit. */
const bigSkill = (id: string, visibility: 'public' | 'private' = 'private') =>
  skill({
    id,
    name: id,
    visibility,
    files: [
      {
        path: 'SKILL.md',
        kind: 'instructions' as const,
        content: SKILL_MD.replace('pdf-forms', id),
      },
      ...Array.from({ length: 49 }, (_, n) => ({
        path: `references/file-${n}.md`,
        kind: 'reference' as const,
        content: '# File\n',
      })),
    ],
  })

function post(db: ClientFirestore, uid: string) {
  const message = doc(collection(db, 'chat_rooms/general/messages'))
  const batch = writeBatch(db)
  batch.set(message, {
    author_uid: uid,
    author_handle: `${uid}-user`,
    text: 'Hello',
    items: [],
    created_at: serverTimestamp(),
    deleted: false,
  })
  batch.set(doc(db, `chat_rooms/general/rate_limits/${uid}`), {
    last_message_id: message.id,
    last_post_at: serverTimestamp(),
  })
  return batch.commit()
}

function comment(db: ClientFirestore, uid: string, id: string) {
  const batch = writeBatch(db)
  batch.set(doc(collection(db, `agents/${id}/comments`)), {
    author_uid: uid,
    author_handle: `${uid}-user`,
    body: 'Useful',
    created_at: serverTimestamp(),
    deleted: false,
  })
  batch.set(doc(db, `export_sources/comments/changes/agents_${id}`), {
    revision: crypto.randomUUID(),
  })
  return batch.commit()
}

const follow = (db: ClientFirestore, uid: string, target: string) =>
  setDoc(doc(db, `users/${target}/followers/${uid}`), {
    follower_uid: uid,
    target_uid: target,
    status: 'active',
    created_at: serverTimestamp(),
  })

const stacks = (db: ClientFirestore, uid: string) =>
  setDoc(doc(db, `users/${uid}/private/stacks`), {
    stacks_schema_version: 1,
    stacks: [],
    rules: [],
    placements: {},
    updated_at: new Date().toISOString(),
  })

const about = (db: ClientFirestore, uid: string) =>
  setDoc(doc(db, `profile_about/${uid}`), {
    bio: 'Hi',
    links: [],
    updated_at: serverTimestamp(),
  })

const library = 'enterprise_orgs/acme.example/'
const oneByte = { file: Bytes.fromUint8Array(new Uint8Array([1])) }
const upload = (db: ClientFirestore, uid: string, id: string) => {
  const batch = writeBatch(db)
  batch.set(doc(db, `${library}items/${id}`), {
    name: 'Helper',
    description: '',
    category: 'Finance',
    kind: 'skill',
    filename: 'helper.md',
    owner: uid,
    creator: `${uid}@acme.example`,
    createdAt: serverTimestamp(),
  })
  batch.set(doc(db, `${library}files/${id}`), oneByte)
  return batch.commit()
}
const removeItem = (db: ClientFirestore, id: string) => {
  const batch = writeBatch(db)
  batch.delete(doc(db, `${library}items/${id}`))
  batch.delete(doc(db, `${library}files/${id}`))
  return batch.commit()
}

test('each switch blocks members and everyone on the domain, never administrators or others', async () => {
  const t = await setup()
  try {
    // Two public items by an outsider to vote and comment on.
    for (const id of ['target-one', 'target-two'])
      await t.db.doc(`agents/${id}`).set({
        ...seedRecord({ ...SEED_AGENTS[0], id }),
        owner_uid: 'someone',
      })
    let n = 0
    const fresh = () => `item-${(n += 1)}`
    const actions: Partial<
      Record<
        MemberFeature,
        (db: ClientFirestore, uid: string) => Promise<unknown>
      >
    > = {
      save: (db, uid) =>
        createAgentStore(db, uid).createAgent(agent(fresh(), 'private')),
      public: (db, uid) =>
        createAgentStore(db, uid).createAgent(agent(fresh(), 'public')),
      friends: (db, uid) =>
        createAgentStore(db, uid).createAgent(agent(fresh(), 'friends')),
      comment: (db, uid) => comment(db, uid, 'target-one'),
      vote: (db, uid) => castVote(db, 'agent', 'target-one', uid, 'up'),
      follow: (db, uid) => follow(db, uid, 'outsider'),
      rooms: post,
      profile: about,
      stacks,
      connector: (db, uid) =>
        setDoc(doc(db, `connector_grants/${uid}`), { epoch: 0, grants: {} }),
    }
    for (const [rule, act] of Object.entries(actions) as [
      MemberFeature,
      NonNullable<(typeof actions)[MemberFeature]>,
    ][]) {
      await t.flip(rule, false)
      for (const [db, uid] of [
        [t.mel, 'mel'],
        [t.joiner, 'joiner'],
      ] as const)
        await assert.rejects(act(db, uid), `${rule} should be off for ${uid}`)
      await act(t.boss, 'boss')
      if (rule !== 'follow') await act(t.outsider, 'outsider')
      await t.flip(rule, true)
      await act(t.mel, 'mel')
    }

    // The library switch reaches members only: nobody else can upload at all.
    await t.flip('library_add', false)
    await assertFails(upload(t.mel, 'mel', 'one'))
    await assertSucceeds(upload(t.boss, 'boss', 'two'))
    await t.flip('library_add', true)
    await assertSucceeds(upload(t.mel, 'mel', 'one'))

    // An app that is already connected loses its account access.
    await assertSucceeds(getDoc(doc(t.mel, 'connector_grants/mel')))
    await t.flip('connector', false)
    await assertFails(getDoc(doc(t.mel, 'connector_grants/mel')))
  } finally {
    await t.done()
  }
})

test('members edit and delete only library items they uploaded', async () => {
  const t = await setup()
  const item = 'enterprise_orgs/acme.example/items/'
  try {
    await upload(t.boss, 'boss', 'from-boss')
    await upload(t.mel, 'mel', 'from-mel')
    await assertFails(updateDoc(doc(t.mel, item + 'from-boss'), { name: 'X' }))
    await assertFails(removeItem(t.mel, 'from-boss'))
    await assertFails(setDoc(doc(t.mel, library + 'files/from-boss'), oneByte))
    // An item and its file go together.
    await assertFails(deleteDoc(doc(t.mel, item + 'from-mel')))
    await assertFails(deleteDoc(doc(t.mel, library + 'files/from-mel')))
    await assertSucceeds(
      setDoc(doc(t.mel, library + 'files/from-mel'), oneByte),
    )
    await assertSucceeds(
      updateDoc(doc(t.mel, item + 'from-mel'), { name: 'X' }),
    )
    // Nobody can hand an item over to get around it.
    await assertFails(
      updateDoc(doc(t.mel, item + 'from-mel'), { owner: 'boss' }),
    )
    await assertSucceeds(
      updateDoc(doc(t.boss, item + 'from-mel'), { name: 'Y' }),
    )
    await assertSucceeds(removeItem(t.mel, 'from-mel'))
  } finally {
    await t.done()
  }
})

test('what a member can always do while everything is off', async () => {
  const t = await setup()
  try {
    const agents = createAgentStore(t.mel, 'mel')
    await agents.createAgent(agent('mine-public', 'public'))
    await agents.createAgent(agent('mine-friends', 'friends'))
    await agents.createAgent(agent('mine-private', 'private'))
    await t.db.doc('agents/target').set({
      ...seedRecord({ ...SEED_AGENTS[0], id: 'target' }),
      owner_uid: 'someone',
    })
    await castVote(t.mel, 'agent', 'target', 'mel', 'up')
    const liked = createProfileSavesStore(t.mel, 'mel')
    await liked.set('agent:target', true)
    for (const { id } of MEMBER_FEATURES) await t.flip(id, false)

    // Editing private items counts as creating; making things private does not.
    await assert.rejects(
      agents.updateAgent({ ...agent('mine-private', 'private'), name: 'New' }),
    )
    await assert.rejects(agents.setAgentVisibility('mine-private', 'public'))
    await assert.rejects(agents.setAgentVisibility('mine-private', 'friends'))
    await agents.setAgentVisibility('mine-public', 'private')
    await agents.setAgentVisibility('mine-friends', 'private')
    await agents.deleteAgent('mine-private')
    // Taking a vote back, and off the Liked list.
    await castVote(t.mel, 'agent', 'target', 'mel', 'up')
    await liked.set('agent:target', false)
    await assert.rejects(liked.set('agent:target', true))
    // Asking for the account to be erased.
    await assertSucceeds(
      setDoc(
        doc(
          t.env
            .authenticatedContext('mel', {
              email: 'mel@acme.example',
              email_verified: true,
              auth_time: Math.floor(Date.now() / 1000),
            })
            .firestore(),
          'account_deletions/mel',
        ),
        { requested_at: serverTimestamp() },
      ),
    )
  } finally {
    await t.done()
  }
})

test('the largest items still save while rules exist, for members and administrators', async () => {
  const t = await setup()
  try {
    await t.flip('comment', false)
    const skills = createSkillStore(t.mel, 'mel')
    await skills.createSkill(bigSkill('big-one'))
    await skills.updateSkill({ ...bigSkill('big-one'), tags: ['new'] })
    await skills.setSkillVisibility('big-one', 'public')
    // An edit of a live item takes the longest path of all.
    await t.db.doc('skills/big-one').update({ review_status: 'approved' })
    await skills.updateSkill({
      ...bigSkill('big-one', 'public'),
      version: '1.1.0',
    })
    assert.equal(
      (await t.db.doc('skill_edits/big-one').get()).get('version'),
      '1.1.0',
    )

    // The same saves through exceptions, which take the most steps to check.
    for (const rule of ['save', 'public', 'friends'] as const) {
      await t.flip(rule, false)
      await t.flip(rule, true, 'mel')
    }
    await skills.createSkill(bigSkill('big-three'))
    await skills.updateSkill({ ...bigSkill('big-three'), tags: ['new'] })
    await skills.setSkillVisibility('big-three', 'public')
    await t.db.doc('skills/big-three').update({ review_status: 'approved' })
    await skills.updateSkill({
      ...bigSkill('big-three', 'public'),
      version: '1.1.0',
    })
    for (const rule of ['save', 'public', 'friends'] as const) {
      await t.flip(rule, false, 'mel')
      await t.flip(rule, true)
    }

    // An administrator is looked up once more, only when the switch is off.
    for (const rule of ['save', 'public', 'friends'] as const)
      await t.flip(rule, false)
    const own = createSkillStore(t.boss, 'boss')
    await own.createSkill(bigSkill('big-two'))
    await own.updateSkill({ ...bigSkill('big-two'), tags: ['new'] })
    await own.setSkillVisibility('big-two', 'public')
    await t.db.doc('skills/big-two').update({ review_status: 'approved' })
    await own.updateSkill({
      ...bigSkill('big-two', 'public'),
      version: '1.1.0',
    })

    const batch = t.db.batch()
    const members = Array.from({ length: 20 }, (_, n) => {
      const id = `part-${n}`
      const record = seedRecord({ ...SEED_AGENTS[0], id, version: '1.0.0' })
      batch.set(t.db.doc(`agents/${id}`), record)
      batch.set(t.db.doc(`agent_versions/${id}@1.0.0`), record)
      return {
        ref: { kind: 'agent' as const, id, version: '1.0.0' },
        role: 'Check one part',
        order: 1,
      }
    })
    await batch.commit()
    const councils = createCouncilStore(t.boss, 'boss')
    const council = {
      council_schema_version: 1 as const,
      id: 'big-council',
      version: '1.0.0',
      visibility: 'public' as const,
      name: 'Big council',
      description: 'Every part.',
      tags: ['writing'],
      instructions: 'Check every part.',
      members,
    }
    await councils.create(council)
    await councils.setVisibility('big-council', 'public')
    await t.db.doc('councils/big-council').update({ review_status: 'approved' })
    await councils.update({ ...council, version: '1.1.0' })
    await assert.rejects(
      createCouncilStore(t.mel, 'mel').create({ ...council, id: 'other' }),
      { code: 'permission-denied' },
    )
    // And as a member with exceptions.
    for (const rule of ['save', 'public', 'friends'] as const)
      await t.flip(rule, true, 'mel')
    const theirs = createCouncilStore(t.mel, 'mel')
    const other = { ...council, id: 'other-council' }
    await theirs.create(other)
    await theirs.setVisibility('other-council', 'public')
    await t.db
      .doc('councils/other-council')
      .update({ review_status: 'approved' })
    await theirs.update({ ...other, version: '1.1.0' })
  } finally {
    await t.done()
  }
})

test('administrators take members’ public items down, and nothing else', async () => {
  const t = await setup()
  try {
    const approve = (path: string) =>
      t.db.doc(path).update({ review_status: 'approved' })
    for (const [db, uid] of [
      [t.mel, 'mel'],
      [t.outsider, 'outsider'],
    ] as const) {
      await createAgentStore(db, uid).createAgent(
        agent(`${uid}-agent`, 'public'),
      )
      await approve(`agents/${uid}-agent`)
    }
    const skills = createSkillStore(t.mel, 'mel')
    await skills.createSkill(bigSkill('mel-skill', 'public'))
    await approve('skills/mel-skill')
    await skills.updateSkill({
      ...bigSkill('mel-skill', 'public'),
      version: '1.1.0',
    })
    const councils = createCouncilStore(t.mel, 'mel')
    const seeded = SEED_AGENTS.slice(0, 2).map((seed) => seedRecord(seed))
    for (const seed of seeded) {
      await t.db.doc(`agents/${seed.id}`).set(seed)
      await t.db.doc(`agent_versions/${seed.id}@${seed.version}`).set(seed)
    }
    await councils.create({
      council_schema_version: 1,
      id: 'mel-council',
      version: '1.0.0',
      visibility: 'public',
      name: 'Pair council',
      description: 'Two checks.',
      tags: ['writing'],
      instructions: 'Check.',
      members: seeded.map(({ id, version }) => ({
        ref: { kind: 'agent' as const, id, version },
        role: 'Check',
        order: 1,
      })),
    })
    await councils.setVisibility('mel-council', 'public')
    await approve('councils/mel-council')

    const items = await listPublicItems(t.boss, 'mel')
    assert.deepEqual(items.map(({ id }) => id).sort(), [
      'mel-agent',
      'mel-council',
      'mel-skill',
    ])
    // A member has no such power, and an administrator's stops at the company.
    await assert.rejects(takeDown(t.joiner, items[0]))
    await assert.rejects(
      takeDown(t.boss, { source: 'agents', id: 'outsider-agent', name: '' }),
    )
    // Only the switch to private, not other changes.
    await assertFails(
      updateDoc(doc(t.boss, 'agents/mel-agent'), {
        visibility: 'private',
        review_status: 'pending',
        name: 'Changed',
      }),
    )
    for (const item of items) await takeDown(t.boss, item)
    assert.deepEqual(await listPublicItems(t.boss, 'mel'), [])
    for (const { source, id } of items) {
      const stored = await t.db.doc(`${source}/${id}`).get()
      assert.equal(stored.get('visibility'), 'private')
      assert.ok(
        (await t.db.doc(`export_sources/${source}/changes/${id}`).get()).exists,
      )
    }
    assert.equal((await t.db.doc('skill_edits/mel-skill').get()).exists, false)

    // Another administrator's items, and the official account's, stay.
    await t.db.doc('agents/mel-agent').update({
      visibility: 'public',
      review_status: 'approved',
    })
    const target = { source: 'agents' as const, id: 'mel-agent', name: '' }
    const mel = t.db.doc('enterprise_orgs/acme.example/members/mel')
    await mel.update({ role: 'admin' })
    await assert.rejects(takeDown(t.boss, target))
    await mel.update({ role: 'member' })
    await t.db.doc('official_account/current').set({ uid: 'mel' })
    await assert.rejects(takeDown(t.boss, target))
  } finally {
    await t.done()
  }
})

test('only administrators change the rules, and every change is recorded', async () => {
  const t = await setup()
  try {
    await t.flip('vote', false)
    await t.flip('public', false)
    await t.flip('vote', true)
    assert.deepEqual((await t.db.doc(rulesPath).get()).get('off'), ['public'])
    assert.deepEqual(
      (await listRuleChanges(t.boss, 'acme.example')).map(
        ({ rule, allowed, email }) => [rule, allowed, email],
      ),
      [
        ['vote', true, 'boss@acme.example'],
        ['public', false, 'boss@acme.example'],
        ['vote', false, 'boss@acme.example'],
      ],
    )
    for (const [db, uid] of [
      [t.mel, 'mel'],
      [t.joiner, 'joiner'],
      [t.outsider, 'outsider'],
    ] as const) {
      await assert.rejects(
        setMemberRule(
          db,
          'acme.example',
          { uid, email: `${uid}@acme.example` },
          'public',
          true,
        ),
      )
      await assert.rejects(listRuleChanges(db, 'acme.example'))
    }
    // People on the domain may see what is off; other companies may not.
    await assertSucceeds(getDoc(doc(t.joiner, rulesPath)))
    await assertFails(getDoc(doc(t.outsider, rulesPath)))
    // No change without its record, and the record cannot say something else.
    await assertFails(
      setDoc(doc(t.boss, rulesPath), {
        off: [],
        change: 'none',
        updated_at: serverTimestamp(),
      }),
    )
    const lie = (off: string[], rule: string) => {
      const batch = writeBatch(t.boss)
      const change = doc(
        collection(t.boss, 'enterprise_orgs/acme.example/rule_changes'),
      )
      batch.set(change, {
        rule,
        allowed: false,
        by: 'boss',
        email: 'boss@acme.example',
        at: serverTimestamp(),
      })
      batch.set(doc(t.boss, rulesPath), {
        off,
        change: change.id,
        updated_at: serverTimestamp(),
      })
      return batch.commit()
    }
    await assertFails(lie(['public', 'vote'], 'comment'))
    await assertFails(lie(['public', 'vote', 'comment'], 'comment'))
    await assertFails(lie(['public', 'made_up'], 'made_up'))
    await assertSucceeds(lie(['public', 'comment'], 'comment'))
    const [entry] = await listRuleChanges(t.boss, 'acme.example')
    const line = doc(
      t.boss,
      `enterprise_orgs/acme.example/rule_changes/${entry.id}`,
    )
    await assertFails(updateDoc(line, { at: Timestamp.now() }))
    await assertFails(deleteDoc(line))
    // An administrator whose access is off is an ordinary employee again.
    await t.db
      .doc('enterprise_orgs/acme.example/members/boss')
      .update({ active: false })
    await assert.rejects(t.flip('public', true))
    await assert.rejects(
      createAgentStore(t.boss, 'boss').createAgent(agent('late', 'public')),
    )
  } finally {
    await t.done()
  }
})

test('blocking rooms stops members reading and posting', async () => {
  const t = await setup()
  try {
    await post(t.outsider, 'outsider')
    const list = (db: ClientFirestore) =>
      getDocs(
        query(
          collection(db, 'chat_rooms'),
          where('kind', '==', 'premade'),
          where('visibility', '==', 'public'),
          limit(50),
        ),
      )
    const messages = (db: ClientFirestore) =>
      getDocs(query(collection(db, 'chat_rooms/general/messages'), limit(50)))
    const room = (db: ClientFirestore) => getDoc(doc(db, 'chat_rooms/general'))
    const reads = [list, messages, room]
    for (const read of reads) await assertSucceeds(read(t.mel))
    await t.flip('rooms_open', false)
    for (const read of reads) {
      await assertFails(read(t.mel))
      await assertFails(read(t.joiner))
      await assertSucceeds(read(t.boss))
      await assertSucceeds(read(t.outsider))
    }
    await assert.rejects(post(t.mel, 'mel'))
    await t.flip('rooms_open', true)
    // Posting can be off on its own.
    await t.flip('rooms', false)
    for (const read of reads) await assertSucceeds(read(t.mel))
    await assert.rejects(post(t.mel, 'mel'))
  } finally {
    await t.done()
  }
})

test('turning library downloads off covers older items too', async () => {
  const t = await setup()
  try {
    // From before files had their own document.
    await t.db.doc(library + 'items/older').set({
      name: 'Older',
      description: '',
      category: '',
      kind: 'agent',
      filename: 'older.md',
      owner: 'mel',
      creator: 'mel@acme.example',
      createdAt: new Date(),
      file: Buffer.from('older file'),
    })
    await upload(t.boss, 'boss', 'newer')
    const file = (db: ClientFirestore, id: string) =>
      getDoc(doc(db, library + 'files/' + id))
    await assertSucceeds(file(t.mel, 'newer'))
    await assertFails(file(t.joiner, 'newer'))
    // An older item can still be renamed, but no item can take a file in again.
    await assertSucceeds(
      updateDoc(doc(t.mel, library + 'items/older'), { name: 'Old' }),
    )
    await assertFails(updateDoc(doc(t.mel, library + 'items/older'), oneByte))
    await assertFails(updateDoc(doc(t.boss, library + 'items/newer'), oneByte))

    await t.flip('library_download', false)
    const older = await getDoc(doc(t.mel, library + 'items/older'))
    assert.equal(older.get('name'), 'Old')
    assert.equal(older.get('file'), undefined)
    for (const id of ['older', 'newer']) await assertFails(file(t.mel, id))
    const kept = await file(t.boss, 'older')
    assert.equal(
      Buffer.from(kept.get('file').toUint8Array()).toString(),
      'older file',
    )
    await t.flip('library_download', true)
    await assertSucceeds(file(t.mel, 'older'))
  } finally {
    await t.done()
  }
})

test('one member can have different rules from everyone else', async () => {
  const t = await setup()
  const members = library + 'members/'
  try {
    await t.db
      .doc(members + 'pat')
      .set({ role: 'member', active: true, email: 'pat@acme.example' })
    const pat = t.client('pat')
    await t.db.doc('users/pat').set({
      handle: 'pat-user',
      display_name: 'pat',
      avatar_url: null,
      created_at: new Date(),
    })
    let limits: MemberFeature[] | undefined
    const stop = watchOwnLimits(
      t.mel,
      { uid: 'mel', domain: 'acme.example' },
      (off) => (limits = off),
    )
    const seen = async (off: MemberFeature[]) => {
      for (let i = 0; i < 50 && String(limits) !== String(off); i += 1)
        await new Promise((done) => setTimeout(done, 100))
      assert.deepEqual(limits, off)
    }

    // Off for one person, before the company has any rule.
    await t.flip('stacks', false, 'mel')
    await seen(['stacks'])
    await assert.rejects(stacks(t.mel, 'mel'))
    await stacks(pat, 'pat')
    // On for one person while it is off for everyone.
    await t.flip('profile', false)
    await assert.rejects(about(t.mel, 'mel'))
    await t.flip('profile', true, 'mel')
    await seen(['stacks'])
    await about(t.mel, 'mel')
    await assert.rejects(about(pat, 'pat'))
    await assert.rejects(about(t.joiner, 'joiner'))
    // Back to the same as everyone leaves nothing behind.
    await t.flip('profile', false, 'mel')
    await t.flip('stacks', true, 'mel')
    const member = (await t.db.doc(members + 'mel').get()).data()!
    assert.deepEqual([member.on, member.off], [[], []])
    await assert.rejects(about(t.mel, 'mel'))
    await stacks(t.mel, 'mel')
    const [latest] = await listRuleChanges(t.boss, 'acme.example')
    assert.deepEqual(
      [latest.rule, latest.allowed, latest.person, latest.email],
      ['stacks', true, 'mel', 'boss@acme.example'],
    )

    // An exception that allows something ends when access is turned off.
    await t.flip('profile', true, 'mel')
    await updateDoc(doc(t.boss, members + 'mel'), { active: false })
    await assert.rejects(about(t.mel, 'mel'))
    await updateDoc(doc(t.boss, members + 'mel'), { active: true })
    await about(t.mel, 'mel')

    // Nobody changes their own rules, and nothing changes without its record.
    await assertFails(updateDoc(doc(t.mel, members + 'mel'), { off: [] }))
    await assertFails(
      updateDoc(doc(t.boss, members + 'mel'), { off: ['vote'] }),
    )
    await assert.rejects(
      setMemberRule(
        t.mel,
        'acme.example',
        { uid: 'mel', email: 'mel@acme.example' },
        'profile',
        false,
        'pat',
      ),
    )
    await assert.rejects(t.flip('vote', false, 'boss'))
    // Members cannot see each other's rules.
    await assertFails(getDoc(doc(pat, members + 'mel')))
    stop()
  } finally {
    await t.done()
  }
})
