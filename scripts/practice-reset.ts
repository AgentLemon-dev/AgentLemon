import { createHash } from 'node:crypto'
import {
  applicationDefault,
  deleteApp,
  initializeApp,
} from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { LEGAL_VERSION } from '../src/lib/legalVersion'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { practicePeople } from '../src/practice/people'

const practiceProject = 'agentlemon-practice'
const emulatorProject = 'demo-agentlemon'
const maxDocuments = 350
const maxAccounts = 200

/** Check explicit project and both transports before initializing any SDK. */
export function resetTarget(project: string, env = process.env) {
  const firestore = env.FIRESTORE_EMULATOR_HOST
  const auth = env.FIREBASE_AUTH_EMULATOR_HOST
  if (
    project === emulatorProject &&
    firestore === '127.0.0.1:8080' &&
    auth === '127.0.0.1:9099'
  )
    return 'emulator'
  if (project === practiceProject && !firestore && !auth) return 'practice'
  throw new Error(
    'Reset requires agentlemon-practice or both local AgentLemon emulators.',
  )
}

function fixtures() {
  const now = new Date()
  const [one, two, admin, companyAdmin, companyMember, newPerson] =
    practicePeople
  const seed = new Map<string, FirebaseFirestore.DocumentData>()
  for (const person of practicePeople.slice(0, -1)) {
    seed.set(`users/${person.id}`, {
      display_name: person.name,
      avatar_url: null,
      handle: person.handle,
      created_at: now,
    })
    seed.set(`handles/${person.handle}`, { uid: person.id })
    seed.set(`users/${person.id}/private/terms_agreement`, {
      terms_schema_version: 1,
      version: LEGAL_VERSION,
      agreed_at: now,
    })
  }
  seed.set(`admins/${admin.id}`, {})
  seed.set(`test_accounts/${newPerson.email}`, {
    mode: 'always',
    updated_at: now,
  })

  for (const [id, name, owner, visibility] of [
    ['practice-private-notes', 'Practice private notes', one, 'private'],
    ['practice-shared-brief', 'Practice shared brief', one, 'friends'],
    ['practice-shared-checklist', 'Practice shared checklist', two, 'friends'],
    [
      'practice-awaiting-review',
      'Practice item awaiting review',
      two,
      'public',
    ],
  ] as const) {
    seed.set(`agents/${id}`, {
      ...SEED_AGENTS[0],
      id,
      name,
      description: 'Made-up content for practicing in AgentLemon.',
      visibility,
      review_status: visibility === 'public' ? 'pending' : 'approved',
      owner_uid: owner.id,
      shared_with: [],
      author: {
        uid: owner.id,
        handle: owner.handle,
        name: owner.name,
        verified: false,
      },
      stats: { stars: 0, views: 0, updated_at: now.toISOString() },
    })
  }
  for (const [from, to] of [
    [one, two],
    [two, one],
  ] as const) {
    const follow = {
      follower_uid: from.id,
      target_uid: to.id,
      status: 'active',
      created_at: now,
    }
    seed.set(`users/${to.id}/followers/${from.id}`, follow)
    seed.set(`users/${from.id}/following/${to.id}`, follow)
  }
  seed.set(`profile_stacks/${one.id}`, {
    stacks: [
      {
        id: 'work:cPractice',
        name: 'Practice reading stack',
        app: 'other',
        color: 'teal',
        items: ['agent:practice-shared-brief'],
      },
    ],
    updated_at: now,
  })
  seed.set('chat_rooms/practice-room', {
    name: 'Practice room',
    description: 'A made-up conversation.',
    kind: 'premade',
    visibility: 'public',
    owner_uid: null,
    slow_mode_seconds: 0,
    created_at: now,
    created_by: admin.id,
    archived: false,
  })
  for (const [index, person, text] of [
    [1, one, 'I added a draft to the reading stack.'],
    [2, two, 'Thanks. I will take a look!'],
  ] as const) {
    seed.set(`chat_rooms/practice-room/messages/message-${index}`, {
      author_uid: person.id,
      author_handle: person.handle,
      text,
      items: [],
      created_at: new Date(now.getTime() + index),
      deleted: false,
    })
  }
  seed.set('enterprise_orgs/example.com', {
    name: 'Example Company',
    created_at: now,
  })
  for (const [person, role] of [
    [companyAdmin, 'admin'],
    [companyMember, 'member'],
  ] as const) {
    seed.set(`enterprise_orgs/example.com/members/${person.id}`, {
      role,
      email: person.email,
      active: true,
      created_at: now,
    })
  }
  return seed
}

async function listDocumentPaths(
  project: string,
  emulator: boolean,
  token: string,
) {
  const base = `projects/${project}/databases/(default)/documents`
  const origin = emulator
    ? 'http://127.0.0.1:8080'
    : 'https://firestore.googleapis.com'
  const paths: string[] = []
  let collections = 0
  async function request(path: string, body?: object) {
    const response = await fetch(`${origin}/v1/${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok)
      throw new Error(
        `Could not inventory practice Firestore (HTTP ${response.status}).`,
      )
    return response.json()
  }
  const encode = (path: string) =>
    path.split('/').map(encodeURIComponent).join('/')
  async function visit(parent: string) {
    let collectionPage = ''
    do {
      const groupPage = await request(
        `${parent && '/' + encode(parent)}:listCollectionIds`,
        {
          pageSize: 50,
          pageToken: collectionPage,
        },
      )
      for (const group of (groupPage.collectionIds ?? []) as string[]) {
        if (++collections > maxDocuments)
          throw new Error('Practice reset exceeded its collection limit.')
        let page = ''
        do {
          const query = new URLSearchParams({
            pageSize: '50',
            pageToken: page,
            showMissing: 'true',
          })
          query.set('mask.fieldPaths', '_practice_inventory_only')
          const collection = parent ? `${parent}/${group}` : group
          const result = await request(`/${encode(collection)}?${query}`)
          for (const { name } of (result.documents ?? []) as {
            name: string
          }[]) {
            const path = name.slice(base.length + 1)
            paths.push(path)
            if (paths.length > maxDocuments)
              throw new Error('Practice reset exceeded its document limit.')
            await visit(path)
          }
          page = result.nextPageToken ?? ''
        } while (page)
      }
      collectionPage = groupPage.nextPageToken ?? ''
    } while (collectionPage)
  }
  await visit('')
  return paths
}

export async function resetPractice(project: string, emulatorKey?: string) {
  const emulator = resetTarget(project) === 'emulator'
  const credential = emulator ? undefined : applicationDefault()
  const app = initializeApp(
    credential ? { projectId: project, credential } : { projectId: project },
    'practice-reset',
  )
  try {
    const auth = getAuth(app)
    const db = getFirestore(app)
    const ids = new Set<string>(practicePeople.map(({ id }) => id))
    const accounts = await auth.listUsers(maxAccounts + 1)
    if (accounts.pageToken || accounts.users.length > maxAccounts)
      throw new Error('Practice reset exceeded its account limit.')
    const existing = new Map(accounts.users.map((user) => [user.uid, user]))
    for (const { id, name, email } of practicePeople) {
      if (emulator && emulatorKey && !existing.has(id)) {
        await auth.createUser({
          uid: id,
          displayName: name,
          email,
          emailVerified: true,
          password: createHash('sha256').update(emulatorKey).digest('hex'),
        })
      } else {
        const user = existing.get(id)
        if (
          !user ||
          user.email !== email ||
          !user.emailVerified ||
          user.disabled
        )
          throw new Error(
            'A practice person is missing or misconfigured. Run practice setup.',
          )
      }
    }

    const token = credential
      ? (await credential.getAccessToken()).access_token
      : 'owner'
    const paths = await listDocumentPaths(project, emulator, token)
    const seed = fixtures()
    const batch = db.batch()
    for (const path of paths) {
      if (!seed.has(path)) batch.delete(db.doc(path))
    }
    for (const [path, data] of seed) batch.set(db.doc(path), data)
    await batch.commit()

    const extras = accounts.users.filter(({ uid }) => !ids.has(uid))
    if (extras.length) {
      const removed = await auth.deleteUsers(extras.map(({ uid }) => uid))
      if (removed.failureCount)
        throw new Error('Could not remove every extra practice account.')
    }
    console.log('Practice fixtures restored and extra accounts removed.')
  } finally {
    await deleteApp(app)
  }
}

if (import.meta.main) {
  try {
    await resetPractice(
      process.argv[2] ?? '',
      process.env.PRACTICE_EMULATOR_KEY,
    )
  } catch (error) {
    // SDK errors can include document paths or account details. Keep output public-safe.
    console.error(
      error instanceof Error &&
        /^(Reset requires|Practice reset|A practice person|Could not (inventory|remove))/.test(
          error.message,
        )
        ? error.message
        : 'Practice reset failed. Check practice project permissions and emulator readiness.',
    )
    process.exitCode = 1
  }
}
