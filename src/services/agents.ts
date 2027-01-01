import type { AgentManifest, AgentRecord } from '../types/agent'
import { wakeExport, wakeReview } from './wakeJobs'

export type ReviewStatus = AgentRecord['review_status']

async function store(expectedUid?: string) {
  const [{ getFirebaseServices }, { createAgentStore }] = await Promise.all([
    import('../lib/firebase'),
    import('./agentStore'),
  ])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to use your agents')
  if (expectedUid && auth.currentUser.uid !== expectedUid)
    throw new Error('The signed-in account changed')
  return createAgentStore(db, auth.currentUser.uid)
}
export async function createAgent(manifest: AgentManifest) {
  await (await store()).createAgent(manifest)
  wakeReview('agent', manifest.id, manifest.visibility)
}
export async function updateAgent(manifest: AgentManifest) {
  await (await import('./copyLocks')).assertUnlocked('agent', manifest.id)
  const items = await store()
  // The rules take a visibility change and an edit of a live public item only
  // one at a time, and a private account's form cannot keep it Public.
  if (manifest.visibility !== 'public') {
    const live = await items.getAgentRecord(manifest.id)
    if (live?.visibility === 'public') {
      const { isAccountPrivate } = await import('./follows')
      if (await isAccountPrivate(live.owner_uid))
        await items.setAgentVisibility(manifest.id, manifest.visibility)
    }
  }
  const saved = await items.updateAgent(manifest)
  wakeReview('agent', manifest.id, manifest.visibility)
  return saved
}
export async function setAgentVisibility(
  agentId: string,
  visibility: AgentManifest['visibility'],
  reviewed?: AgentRecord,
) {
  const items = await store()
  const locks = await import('./copyLocks')
  if (await locks.isLocked('agent', agentId)) {
    const live = await items.getAgentRecord(agentId)
    const { opensWider, LOCKED_TEXT } = await import('../lib/pulled')
    if (!live || opensWider(live.visibility, visibility))
      throw new Error(LOCKED_TEXT)
  }
  await items.setAgentVisibility(agentId, visibility, reviewed)
  wakeReview('agent', agentId, visibility)
}
export async function deleteAgent(agentId: string) {
  await (await store()).deleteAgent(agentId)
  await (await import('./copyLocks')).forgetCopy('agent', agentId)
}
export async function getAgentRecord(agentId: string) {
  return (await store()).getAgentRecord(agentId)
}
export async function listMyAgents(pageSize = 20, afterId?: string) {
  return (await store()).listMyAgents(pageSize, afterId)
}
/** Page accepted friends first with listRelationships('accepted'), then query one owner at a time. */
export async function listSharedAgents(
  ownerUid: string,
  pageSize = 20,
  afterId?: string,
) {
  return (await store()).listSharedAgents(ownerUid, pageSize, afterId)
}
export async function isCurrentUserAdmin() {
  return (await store()).isCurrentUserAdmin()
}

// Initial navigation checks share one request per account in this document.
// Admin pages and the bell's later refreshes can still check the server again.
const adminByUid = new Map<string, Promise<boolean>>()
export function checkSessionAdmin(uid: string): Promise<boolean> {
  let pending = adminByUid.get(uid)
  if (!pending) {
    pending = store(uid)
      .then((items) => items.isCurrentUserAdmin())
      .catch((error) => {
        adminByUid.delete(uid)
        throw error
      })
    adminByUid.set(uid, pending)
  }
  return pending
}
export async function listReviewQueue(
  status: ReviewStatus = 'pending',
  pageSize = 20,
  afterId?: string,
) {
  return (await store()).listReviewQueue(status, pageSize, afterId)
}
export async function reviewAgent(agentId: string, status: ReviewStatus) {
  await (await store()).reviewAgent(agentId, status)
  wakeExport()
}
export async function setAuthorVerified(agentId: string, verified: boolean) {
  return (await store()).setAuthorVerified(agentId, verified)
}

export async function getPendingEdit(id: string) {
  return (await store()).getPendingEdit(id)
}
export async function withdrawPendingEdit(id: string) {
  return (await store()).withdrawPendingEdit(id)
}
export async function listMyPendingEdits(pageSize = 20, afterId?: string) {
  return (await store()).listMyPendingEdits(pageSize, afterId)
}
export async function listEditQueue(
  status: 'pending' | 'rejected' = 'pending',
  pageSize = 20,
  afterId?: string,
) {
  return (await store()).listEditQueue(status, pageSize, afterId)
}
export async function reviewEdit(id: string, status: 'approved' | 'rejected') {
  await (await store()).reviewEdit(id, status)
  wakeExport()
}
