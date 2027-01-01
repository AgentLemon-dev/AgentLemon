import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing'
import {
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  serverTimestamp,
} from 'firebase/firestore'
import { getBytes, uploadBytes, deleteObject } from 'firebase/storage'

test('picture ticket, storage boundary, publication and hash ban', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
    storage: { rules: await readFile('storage.rules', 'utf8') },
  })
  const owner = env.authenticatedContext('sample', {
    email_verified: true,
    email: 'sample@example.invalid',
  })
  const other = env.authenticatedContext('viewer')
  const admin = env.authenticatedContext('moderator')
  const guest = env.unauthenticatedContext()
  const ownerDb = owner.firestore()
  const id = 'a'.repeat(32)
  const waiting = 'waiting/sample/' + id,
    approved = 'approved/sample/photo/current'
  const file = (ctx: typeof owner, path = waiting) =>
    ctx.storage('gs://demo-agentlemon.firebasestorage.app').ref(path)
  const job = 'picture_jobs/sample'
  const issue = (count = 1) =>
    setDoc(doc(ownerDb, job), {
      at: serverTimestamp(),
      id,
      kind: 'photo',
      count,
      state: 'pending',
    })
  const send = (
    ctx: typeof owner,
    size = 1,
    type = 'image/jpeg',
    encoding?: string,
  ) =>
    uploadBytes(file(ctx), new Uint8Array(size), {
      contentType: type,
      ...(encoding && { contentEncoding: encoding }),
    })
  const seed = (key: string, data: object | null) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      const ref = doc(ctx.firestore(), key)
      if (data === null) await deleteDoc(ref)
      else await setDoc(ref, data)
    })
  try {
    await env.clearFirestore()
    await env.clearStorage()
    await seed('users/sample', { handle: 'sample' })
    await seed('admins/moderator', {})
    await assertFails(issue())
    await seed('config/pictures', { enabled: true })
    await seed('frozen_accounts/sample', {})
    await assertFails(issue())
    await seed('frozen_accounts/sample', null)
    await seed('config/spending', { paused: true })
    await assertFails(issue())
    await seed('config/spending', { paused: false })
    await seed(job, { state: 'approved', count: 10, at: serverTimestamp() })
    await assertFails(issue(11))
    await assertFails(issue())
    await seed(job, null)
    await assertFails(send(owner))
    await assertSucceeds(issue())
    await assertFails(getDoc(doc(other.firestore(), job)))
    await assertFails(getDoc(doc(admin.firestore(), job)))
    await assertFails(issue(2))
    await assertFails(send(owner, 1, 'image/png'))
    await assertFails(send(owner, 200001))
    await assertFails(send(other))
    // The live service shows an unset encoding to rules as 'identity', while
    // the emulator shows null. Both must pass, and a real encoding must not.
    await assertFails(send(owner, 1, 'image/jpeg', 'gzip'))
    await assertFails(send(owner, 1, 'image/jpeg', 'br'))
    await assertSucceeds(send(owner, 1, 'image/jpeg', 'identity'))
    // A ticket allows one object at its path, so remove it before the next
    // upload. clearStorage only empties the default bucket, not this one.
    await env.withSecurityRulesDisabled(async (ctx) => {
      await deleteObject(file(ctx))
    })
    await assertSucceeds(send(owner))
    await assertSucceeds(getBytes(file(owner)))
    await assertFails(send(owner))
    await assertFails(deleteObject(file(other)))
    await assertFails(getBytes(file(other)))
    await assertFails(getBytes(file(admin)))
    await assertFails(getBytes(file(guest)))
    const key = 'picture_images/sample_photo'
    const published = {
      uid: 'sample',
      kind: 'photo',
      id: 'current',
      removed: false,
      hash: 'b'.repeat(32),
    }
    await assertFails(setDoc(doc(ownerDb, key), published))
    await env.withSecurityRulesDisabled(async (ctx) => {
      await uploadBytes(file(ctx, approved), new Uint8Array(1))
    })
    await assertFails(getBytes(file(owner, approved)))
    await seed(key, published)
    await assertFails(getBytes(file(guest, approved)))
    await assertSucceeds(getBytes(file(other, approved)))
    await assertFails(uploadBytes(file(other, approved), new Uint8Array(1)))
    await assertFails(deleteObject(file(other, approved)))
    await assertFails(deleteObject(file(owner, approved)))
    await seed('picture_bans/' + published.hash, { locked: true })
    await assertFails(getBytes(file(other, approved)))
    await assertFails(getBytes(file(owner, 'locked/' + published.hash)))
  } finally {
    await env.clearFirestore()
    await env.cleanup()
  }
})
