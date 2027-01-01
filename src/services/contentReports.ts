import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'
import { contentReportTarget } from '@/lib/contentReportTarget'
import {
  isReportNumber,
  newReportNumber,
  reportRateKey,
  reportRateLimit,
  type ContentReportStatus,
  type ReportReason,
} from '@/lib/legal'
import { wakeRemovalRequest } from './wakeJobs'

export interface ContentReportInput {
  reason: ReportReason
  /** Where the content is: an address on the site, or words that point to it. */
  location: string
  details: string
  contactEmail: string
  pagePath: string
  uid?: string
  /** Intimate image reports only: the sender's typed name. */
  signature?: string
  /** Intimate image reports only: the good faith statement was ticked. */
  goodFaith?: true
}

export interface ContentReport extends ContentReportInput {
  /** The report number, without the R- in front. */
  id: string
  path: string
  status: ContentReportStatus
  createdAt: string
  updatedAt?: string
}

const RATE_WINDOW_MS = 60 * 60 * 1000

export class ContentReportRateLimitError extends Error {
  constructor(signedIn: boolean) {
    super(
      signedIn
        ? 'You have sent a lot of reports in the last hour. Please try again later.'
        : 'Many reports came in from signed-out visitors in the last hour. Sign in to send yours now, or try again later.',
    )
  }
}

/** Saves the report and returns its number (without the R- in front). */
export async function submitContentReport(
  input: ContentReportInput,
): Promise<string> {
  const { db } = getFirebaseServices()
  const userKey = reportRateKey(input.uid, input.reason)
  const rateRef = doc(db, 'content_report_rate_limits', userKey)
  // The number is the document id. About 6.5 x 10^11 values, so a repeat is
  // not expected; if one happens the database refuses the write and the
  // sender sees the usual "could not send" message and tries again.
  const id = newReportNumber((n) => crypto.getRandomValues(new Uint8Array(n)))
  const ref = doc(db, 'content_reports', id)
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(rateRef)
    const previous = snapshot.data()
    const windowStartedAt = previous?.windowStartedAt
    const expired =
      typeof windowStartedAt?.toMillis === 'function' &&
      windowStartedAt.toMillis() <= Date.now() - RATE_WINDOW_MS
    const count = !previous || expired ? 1 : Number(previous.count) + 1
    if (count > reportRateLimit(input.reason))
      throw new ContentReportRateLimitError(!!input.uid)
    transaction.set(ref, {
      ...input,
      createdAt: serverTimestamp(),
      status: 'new',
    })
    transaction.set(rateRef, {
      userKey,
      windowStartedAt:
        !previous || expired ? serverTimestamp() : windowStartedAt,
      count,
      lastReportId: id,
    })
  })
  // Emails the owners now; never awaited, and the timer covers a failure.
  if (input.reason === 'intimate-image') wakeRemovalRequest()
  return id
}

export function watchContentReports(
  receive: (reports: ContentReport[]) => void,
  fail: () => void,
) {
  const { db } = getFirebaseServices()
  return onSnapshot(
    query(collection(db, 'content_reports'), orderBy('createdAt', 'desc')),
    (snapshot) =>
      receive(
        snapshot.docs.map((entry) => {
          const data = entry.data()
          return {
            id: entry.id,
            path: entry.ref.path,
            reason: data.reason,
            location: data.location,
            details: data.details,
            contactEmail: data.contactEmail,
            pagePath: data.pagePath,
            ...(typeof data.uid === 'string' ? { uid: data.uid } : {}),
            ...(typeof data.signature === 'string'
              ? { signature: data.signature }
              : {}),
            ...(data.goodFaith === true ? { goodFaith: true as const } : {}),
            status: data.status,
            createdAt: dateString(data.createdAt),
            ...(data.updatedAt
              ? { updatedAt: dateString(data.updatedAt) }
              : {}),
          }
        }),
      ),
    fail,
  )
}

/** Intimate image reports nobody has closed yet, oldest first. Admins only. */
export async function listOpenRemovalRequests() {
  const { db } = getFirebaseServices()
  const snapshot = await getDocs(
    query(
      collection(db, 'content_reports'),
      where('reason', '==', 'intimate-image'),
    ),
  )
  return snapshot.docs
    .filter((entry) => ['new', 'reviewing'].includes(entry.data().status))
    .map((entry) => ({
      id: entry.id,
      createdAt: dateString(entry.data().createdAt),
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function watchNewContentReportCount(
  receive: (count: number) => void,
  fail: () => void,
) {
  const { db } = getFirebaseServices()
  return onSnapshot(
    query(collection(db, 'content_reports'), where('status', '==', 'new')),
    (snapshot) => receive(snapshot.size),
    fail,
  )
}

export async function updateContentReportStatus(
  path: string,
  status: ContentReportStatus,
) {
  await updateDoc(doc(getFirebaseServices().db, path), {
    status,
    updatedAt: serverTimestamp(),
  })
}

/** A profile opened from the inbox may only mark a report about that profile. */
export async function markProfileReportActedOn(id: string, handle: string) {
  if (!isReportNumber(id)) throw Error()
  const { db } = getFirebaseServices()
  const ref = doc(db, 'content_reports', id)
  const report = (await getDocFromServer(ref)).data()
  const target =
    typeof report?.location === 'string'
      ? contentReportTarget(report.location)
      : null
  if (target?.kind !== 'profile' || target.id !== handle) throw Error()
  if (report?.status !== 'actioned')
    await updateContentReportStatus(ref.path, 'actioned')
}

function dateString(value: unknown): string {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof value.toDate === 'function'
  )
    return value.toDate().toISOString()
  return typeof value === 'string' ? value : ''
}
