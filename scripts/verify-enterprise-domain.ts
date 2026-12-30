import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { dnsLookup, verifyRegistration } from './enterpriseRegistrations'

// Checks one registration by hand; the scheduled job normally does this.
// Run only from an authorized operator environment with application default credentials.
const [projectId, uid] = process.argv.slice(2)
if (!projectId || !uid || uid.includes('/'))
  throw new Error(
    'Usage: tsx scripts/verify-enterprise-domain.ts PROJECT_ID REGISTRATION_UID',
  )
const app = initializeApp({ credential: applicationDefault(), projectId })
const outcome = await verifyRegistration(
  getFirestore(app),
  getAuth(app),
  uid,
  dnsLookup(),
)
console.log('Result: ' + outcome)
if (outcome !== 'opened' && outcome !== 'joined') process.exitCode = 1
