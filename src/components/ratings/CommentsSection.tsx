import { UnlessCompanyOff } from '@/components/company/CompanyOff'
import { primaryButtonClass } from '@/components/ui'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { formatRelativeTime } from '@/lib/format'
import { hasBlockedWord } from '@/lib/blockedWords'
import { forgetComment } from '@/lib/liveRatings'
import { MemberAvatar } from '@/components/profile/MemberAvatar'
import { ProfileAvatar } from '@/components/profile/ProfileVisuals'
import {
  readProfileMemory,
  rememberProfile,
} from '@/components/profile/profileMemory'
import {
  deleteComment,
  postComment,
  type ItemKind,
  type RatingComment,
} from '@/services/ratings'
import { BlockPersonButton } from '@/components/blocks/BlockPersonButton'
import {
  commentAuthorUid,
  useWithoutBlockedComments,
} from '@/components/blocks/useWithoutBlockedComments'
import { ConfirmEmailPrompt } from '@/components/auth/ConfirmEmailPrompt'
import { ReportDialog } from './ReportDialog'
import { ReportLink } from '@/components/legal/ReportLink'
import { UsernamePrompt } from '@/components/skills/UsernamePrompt'

interface CommentsSectionProps {
  kind: ItemKind
  itemId: string
  initialComments: RatingComment[]
  authorUid?: string
}

export function CommentsSection({
  kind,
  itemId,
  initialComments,
  authorUid,
}: CommentsSectionProps) {
  const { status, user, openSignIn, emailConfirmed } = useAuth()
  const uid = status === 'signed-in' && user ? user.uid : null

  const [allComments, setComments] = useState<RatingComment[]>(initialComments)
  // Comments by people you blocked stay out of the list and the count.
  const comments = useWithoutBlockedComments(
    kind,
    itemId,
    allComments,
    uid !== null,
  )
  const [body, setBody] = useState('')
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [askConfirm, setAskConfirm] = useState(false)
  const [postError, setPostError] = useState<string | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  // 'loading' until the user's profile is known. Comments are posted under the
  // profile's username only (rules check it), so no username means no form.
  const [handle, setHandle] = useState<string | null | 'loading'>('loading')
  const [reportingCommentId, setReportingCommentId] = useState<string | null>(
    null,
  )

  useEffect(() => {
    setComments(initialComments)
  }, [initialComments])

  useEffect(() => {
    if (!uid) {
      setIsAdmin(false)
      return
    }
    let active = true
    import('@/services/agents')
      .then(({ isCurrentUserAdmin }) => isCurrentUserAdmin())
      .then((admin) => {
        if (active) setIsAdmin(admin)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [uid])

  useEffect(() => {
    if (!uid) {
      setHandle('loading')
      return
    }
    const remembered = readProfileMemory(uid)?.handle
    if (remembered) {
      setHandle(remembered)
      return
    }
    let active = true
    Promise.all([import('@/lib/firebase'), import('firebase/firestore')])
      .then(async ([{ getFirebaseServices }, { getDoc, doc }]) => {
        const snapshot = await getDoc(
          doc(getFirebaseServices().db, 'users', uid),
        )
        const found = snapshot.exists()
          ? (snapshot.get('handle') as string)
          : null
        if (found) rememberProfile(uid, found)
        if (active) setHandle(found)
      })
      .catch(() => {
        if (active) setHandle(null)
      })
    return () => {
      active = false
    }
  }, [uid])

  const isAuthor = Boolean(authorUid && uid && authorUid === uid)

  function handleBodyChange(text: string) {
    setBody(text)
    setPostError(null)
    if (hasBlockedWord(text)) {
      setBlockedNotice(
        'Your comment contains a word that is not allowed. Please edit it before posting.',
      )
    } else {
      setBlockedNotice(null)
    }
  }

  async function handlePost(e: React.FormEvent) {
    e.preventDefault()
    if (!uid) {
      openSignIn({ reason: 'Sign in to leave a comment.' })
      return
    }

    const trimmed = body.trim()
    if (!trimmed) return

    if (hasBlockedWord(trimmed)) {
      setBlockedNotice(
        'Your comment contains a word that is not allowed. Please edit it before posting.',
      )
      return
    }

    setSubmitting(true)
    setPostError(null)

    try {
      const confirmed = await emailConfirmed()
      setAskConfirm(!confirmed)
      if (!confirmed) return

      const [{ getFirebaseServices }, { getDoc, doc }] = await Promise.all([
        import('@/lib/firebase'),
        import('firebase/firestore'),
      ])
      const { db } = getFirebaseServices()
      const userDoc = await getDoc(doc(db, 'users', uid))
      if (!userDoc.exists()) {
        setHandle(null)
        return
      }
      const ownHandle = userDoc.get('handle') as string

      const newComment = await postComment(db, kind, itemId, trimmed, {
        uid,
        handle: ownHandle,
      })
      // The live list may already hold it: the write shows up there at once.
      setComments((prev) =>
        prev.some((c) => c.id === newComment.id) ? prev : [...prev, newComment],
      )
      setBody('')
      setBlockedNotice(null)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not post comment.'
      setPostError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(commentId: string) {
    if (!window.confirm('Delete this comment? This cannot be undone.')) return

    try {
      const { getFirebaseServices } = await import('@/lib/firebase')
      const { db } = getFirebaseServices()
      await deleteComment(db, kind, itemId, commentId)
      // Keep it out of the static list for the rest of this tab's life.
      forgetComment(commentId)
      setComments((prev) => prev.filter((c) => c.id !== commentId))
    } catch {
      alert('Could not delete comment. Try again.')
    }
  }

  return (
    <section className="space-y-4 border-t border-line pt-4">
      <h3 className="text-base font-semibold text-fg">
        Comments ({comments.length})
      </h3>

      {comments.length === 0 ? (
        <p className="text-sm text-fg-muted">No comments yet.</p>
      ) : (
        <ul className="space-y-3" aria-label="Comments">
          {comments.map((comment) => {
            const isOwn = Boolean(handle) && comment.author_handle === handle
            const canDelete = uid && (isOwn || isAdmin)
            const canReport = uid && !isOwn

            return (
              <li
                key={comment.id}
                className="rounded-3xl bg-surface p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {uid && comment.author_uid ? (
                      <MemberAvatar
                        uid={comment.author_uid}
                        name={comment.author_handle}
                        size={32}
                      />
                    ) : (
                      <ProfileAvatar
                        name={comment.author_handle}
                        googleUrl={null}
                        choice={null}
                        size={32}
                      />
                    )}
                    <span className="break-all font-medium text-fg">
                      @{comment.author_handle}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-fg-muted">
                    <time dateTime={comment.created_at}>
                      {formatRelativeTime(comment.created_at)}
                    </time>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDelete(comment.id)}
                        className="text-fg-muted underline-offset-2 hover:underline"
                      >
                        Delete
                      </button>
                    )}
                    {!uid && (
                      <ReportLink
                        path={`/${kind}s/${itemId}`}
                        about={`comment by @${comment.author_handle}`}
                        className="hover:underline"
                      />
                    )}
                    {canReport && (
                      <button
                        type="button"
                        onClick={() => setReportingCommentId(comment.id)}
                        className="hover:underline"
                      >
                        Report
                      </button>
                    )}
                    {canReport && (
                      <BlockPersonButton
                        handle={comment.author_handle}
                        resolveUid={() =>
                          commentAuthorUid(kind, itemId, comment.id)
                        }
                        className="hover:underline"
                      />
                    )}
                  </div>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-fg">
                  {comment.body}
                </p>
              </li>
            )
          })}
        </ul>
      )}

      {!uid ? (
        <p className="pt-2 text-sm text-fg-muted">
          <button
            type="button"
            onClick={() =>
              openSignIn({ reason: 'Sign in to leave a comment.' })
            }
            className="font-medium text-accent-fg hover:underline"
          >
            Sign in
          </button>{' '}
          to leave a comment.
        </p>
      ) : isAuthor ? (
        <p className="pt-2 text-xs text-fg-muted">
          Authors cannot comment on their own items.
        </p>
      ) : handle === null && user ? (
        <div className="pt-2">
          <UsernamePrompt
            action="comment"
            email={user.email}
            displayName={user.displayName}
            avatarUrl={user.avatarUrl}
            loadError=""
            onDone={(profile) => setHandle(profile.handle)}
          />
        </div>
      ) : (
        <UnlessCompanyOff feature="comment">
          <form onSubmit={handlePost} className="space-y-2 pt-2">
            <label
              htmlFor="comment-textarea"
              className="block text-xs font-semibold uppercase tracking-wider text-fg-muted"
            >
              Add a comment
            </label>
            <textarea
              id="comment-textarea"
              value={body}
              onChange={(e) => handleBodyChange(e.target.value.slice(0, 1000))}
              maxLength={1000}
              rows={3}
              placeholder="Share feedback or use cases (max 1,000 characters)…"
              disabled={submitting}
              className="w-full rounded-2xl border border-line bg-surface-2 p-4 text-sm text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent-fg"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-fg-muted">
                {body.length} / 1,000
              </span>
              <button
                type="submit"
                disabled={submitting || !body.trim() || Boolean(blockedNotice)}
                className={primaryButtonClass}
              >
                {submitting ? 'Posting…' : 'Post comment'}
              </button>
            </div>
            {blockedNotice && (
              <p className="text-xs text-fg-muted" role="alert">
                {blockedNotice}
              </p>
            )}
            {askConfirm && <ConfirmEmailPrompt action="comment" />}
            {postError && (
              <p className="text-xs text-fg" role="alert">
                {postError}
              </p>
            )}
          </form>
        </UnlessCompanyOff>
      )}

      {reportingCommentId && uid && (
        <ReportDialog
          kind={kind}
          itemId={itemId}
          userId={uid}
          isOpen={true}
          onClose={() => setReportingCommentId(null)}
          onSuccess={() => {
            alert('Report submitted. Thank you.')
          }}
        />
      )}
    </section>
  )
}
