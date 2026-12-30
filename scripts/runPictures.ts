import { initializeApp, applicationDefault } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { runQueue, vision } from './pictureReview'

async function main() {
  const credential = applicationDefault()
  const projectId = process.env.GOOGLE_CLOUD_PROJECT
  if (!projectId) throw Error()
  const app = initializeApp({ projectId, credential })
  const db = getFirestore(app)
  if (!(await db.doc('config/pictures').get()).exists) return
  const bucket = getStorage(app).bucket(projectId + '.firebasestorage.app')
  await runQueue(db, bucket, async (uri) =>
    vision(uri, (await credential.getAccessToken()).access_token),
  )
}
main().catch(() => {
  console.error('picture_review_failed')
  process.exitCode = 1
})
