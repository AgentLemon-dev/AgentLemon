import { useCompanyLimits } from '@/lib/companyLimits'
import { PublishRightsNote } from '@/components/legal/LegalNotes'
import { useSavedCopy } from '@/components/me/SavedOrigin'
import { useAccountPrivate } from '@/components/profile/useAccountPrivate'
import { ItemSaveActions } from '@/components/detail/ItemSaveActions'
import { ReportDialog } from '@/components/ratings/ReportDialog'
import { ReportLink } from '@/components/legal/ReportLink'
import { BlockedItemNotice } from '@/components/blocks/BlockedItemNotice'
import { BlockPersonButton } from '@/components/blocks/BlockPersonButton'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'
import { usePulled } from '@/lib/pulledList'
import { displayAuthorHandle } from '@/lib/authorBranding'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { InstallDialog } from '@/components/detail/InstallDialog'
import { councilInstallText } from '@/lib/installText'
import { useAuth } from '@/auth/AuthProvider'
import { applyItemSeo } from '@/lib/seoTags'
import { useOfficialUid } from '@/lib/useOfficialUid'
import {
  ItemNeeds,
  usePublishingReview,
} from '@/components/me/PublishingReview'
import {
  CouncilRoster,
  type MemberStatus,
} from '@/components/councils/CouncilRoster'
import { PageHold, PageShell } from '@/components/PageShell'
import {
  primaryButton,
  secondaryButton,
  smallButton,
  textLink,
  VisibilityLabel,
} from '@/components/studio/parts'
import { formatCouncilRef } from '@/lib/councilSchema'
import { publicOriginLabel } from '@/lib/portability'
import { VerificationBadge } from '@/components/verification/VerificationBadge'
import { closeDetail, Link, useRoute } from '@/router/Router'
import { CouncilNotPublic, publicCouncils } from '@/services/councilPublic'
import { currentCouncils } from '@/services/councilPublicFresh'
import type { CouncilManifest, CouncilRecord } from '@/types/council'
import { AddressPicker } from '@/components/AddressPicker'
import {
  addressInUse,
  addressStatus,
  freeItemId,
  isReservedFor,
} from '@/lib/reservedIds'
import { suggestCouncilId } from '@/lib/councilBuilder'
import { useCheckAddress, useWithUsed } from '@/lib/useUsedAddresses'
import { moveItemAddress } from '@/services/moveSkillAddress'

// Only an owner opens the editor, and it brings the Firestore code with it.
const CouncilEditor = lazy(() =>
  import('@/components/councils/CouncilEditor').then((module) => ({
    default: module.CouncilEditor,
  })),
)

type View = {
  council: CouncilManifest
  details: (MemberStatus | null)[]
  accountUid?: string
  owned?: CouncilRecord
  edit?: CouncilRecord | null
  public: boolean
  directText: string | null
}
/** `details` of an account copy carry the member's sharing state. */
function isPublicMember(detail: MemberStatus | null) {
  const member = detail as {
    visibility?: string
    reviewStatus?: string
  } | null
  return member?.visibility === 'public' && member.reviewStatus === 'approved'
}
const store = () =>
  import('@/services/councilStore').then(({ councilStore }) => councilStore())

/** Looks up whether the share box's address is used, while it is open. */
function CheckedAddress({
  id,
  children,
}: {
  id: string | null
  children: (checking: boolean) => ReactNode
}) {
  return <>{children(useCheckAddress('council', id))}</>
}

export default function CouncilPage() {
  const { reviewBeforeSharing, publishingReview } =
    usePublishingReview<CouncilRecord>()
  const { route, location, go } = useRoute()
  const params = new URLSearchParams(location.search)
  const id = route.params.id
  const version = params.get('version')
  const account = params.has('mine') || params.has('shared')
  const { user, status, openSignIn } = useAuth()
  const isPrivate = useAccountPrivate()
  const companyOff = useCompanyLimits()
  const uid = user?.uid
  const officialUid = useOfficialUid(!!user)
  const blockedUsers = useBlockedUsers()
  const pulled = usePulled()
  const [view, setView] = useState<View | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [showReport, setShowReport] = useState(false)
  const [error, setError] = useState('')
  // A locked copy shows no edit or sharing controls.
  const savedCopy = useSavedCopy('council', id)
  const [editing, setEditing] = useState(false)
  const [revision, setRevision] = useState(0)
  /** Sharing a private council first claims its public web address. */
  const [share, setShare] = useState<{
    visibility: CouncilRecord['visibility']
    typed: string | null
  } | null>(null)
  const [catalogIds, setPublicIds] = useState<Set<string> | null>(null)
  const publicIds = useWithUsed('council', catalogIds)
  useEffect(() => {
    if (!share || catalogIds) return
    publicCouncils
      .list()
      .then((list) => setPublicIds(new Set(list.map((c) => c.id))))
      .catch(() => setPublicIds(new Set()))
  }, [share, catalogIds])
  useEffect(() => {
    let active = true
    async function loadPublic(): Promise<View> {
      if (version && !/^[0-9A-Za-z.+-]+$/.test(version))
        throw new Error('Invalid version.')
      const { council, items } = await currentCouncils.get(
        id,
        version ?? undefined,
      )
      return {
        council,
        public: true,
        directText: councilInstallText(council, items),
        details: items.map(({ item }) => ({
          name: item.name,
          handle: displayAuthorHandle(item.author.handle),
        })),
      }
    }
    async function loadAccount(): Promise<View> {
      if (!uid) throw new Error('Sign in to view this council.')
      const accountStore = await store()
      const council = await accountStore.get(id)
      if (!council) throw new Error('Council unavailable.')
      const owned = council.owner_uid === uid ? council : undefined
      const [details, edit] = await Promise.all([
        Promise.all(
          council.members.map(({ ref }) => accountStore.memberStatus(ref)),
        ),
        owned ? accountStore.getEdit(id) : null,
      ])
      const directText = await Promise.all(
        council.members.map(({ ref }) => accountStore.installMember(ref)),
      )
        .then((items) => councilInstallText(council, items))
        .catch(() => null)
      return {
        council,
        details,
        owned,
        edit,
        public: false,
        accountUid: uid,
        directText,
      }
    }
    // The plain address is the public page. For a council that is not public,
    // someone signed in gets their account's copy if the rules let them read
    // it. Everyone else sees the same page as for a council that never existed.
    async function load(): Promise<View> {
      if (account) return loadAccount()
      try {
        return await loadPublic()
      } catch (error) {
        if (!uid || version || !(error instanceof CouncilNotPublic)) throw error
        return loadAccount()
      }
    }
    if (account && status === 'restoring') return
    load()
      .then((next) => {
        if (active) {
          setView(next)
          setFailed(false)
        }
      })
      .catch(() => {
        // A sign-in still being restored runs this again when it lands.
        if (active && status !== 'restoring') setFailed(true)
      })
    return () => {
      active = false
    }
  }, [id, version, account, uid, status, revision])

  // The public page keeps the council's name as its title once the app loads.
  const publicName =
    view?.public && view.council.id === id ? view.council.name : ''
  useEffect(
    () => (publicName ? applyItemSeo('council', id, publicName) : undefined),
    [id, publicName],
  )

  async function act(action: () => Promise<string>, refresh = false) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setNotice(await action())
      if (refresh) setRevision((current) => current + 1)
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not update the council.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (account && status === 'restoring') return <PageHold />
  if (account && !uid)
    return (
      <PageShell title="Council">
        <button
          className={primaryButton}
          onClick={() =>
            openSignIn({ reason: 'Sign in to view this council.' })
          }
        >
          Sign in
        </button>
      </PageShell>
    )
  if (failed)
    return (
      <PageShell title="Council unavailable">
        <p>The council or a required version could not be loaded.</p>
        <Link className={textLink} to="/councils">
          All councils
        </Link>
      </PageShell>
    )
  if (
    !view ||
    view.council.id !== id ||
    (account && view.public) ||
    (version && view.public && view.council.version !== version) ||
    (!view.public && view.accountUid !== uid) ||
    (!view.public && officialUid === undefined)
  )
    return <PageHold />
  const { council, owned, edit, details } = view
  function changeVisibility(
    record: CouncilRecord,
    visibility: CouncilRecord['visibility'],
  ) {
    const candidate = { ...record, visibility }
    reviewBeforeSharing(
      candidate,
      (shared) =>
        void act(async () => {
          await (
            await store()
          ).setVisibility(
            id,
            visibility,
            shared === candidate ? undefined : shared,
          )
          return visibility === 'public'
            ? 'Published. It shows as Pending verification until it is reviewed.'
            : 'Visibility updated.'
        }, true),
    )
  }
  /** A private council (or one on a sample's id) picks its address first. */
  function needsAddress(record: CouncilRecord) {
    return (
      record.visibility === 'private' ||
      isReservedFor('council', record.id, record.owner_uid, officialUid)
    )
  }
  function moveAndShare(
    record: CouncilRecord,
    visibility: CouncilRecord['visibility'],
    address: string,
  ) {
    const candidate = { ...record, id: address, visibility }
    reviewBeforeSharing(
      candidate,
      (shared) =>
        void act(async () => {
          const s = await store()
          const created = await (
            await import('@/services/copyLocks')
          ).createCopyAtAddress('council', record.id, address, () =>
            s.create({ ...record, id: address, visibility: 'private' }),
          )
          await s.setVisibility(
            created,
            visibility,
            shared === candidate ? undefined : shared,
          )
          const moved = await moveItemAddress(
            'council',
            record.id,
            created,
            record.version,
          )
          setShare(null)
          go('/councils/' + created + '?mine=1', { replace: true })
          return moved.deleted
            ? `Shared at its new web address, ${created}. Its stack and AI coverage moved with it.`
            : `Shared at ${created}. ${moved.note ?? ''}`
        }),
    )
  }
  const ref = formatCouncilRef(council.id, council.version)
  const isRemoved = (member: { kind: string; id: string }) =>
    pulled.has(`${member.kind}:${member.id}`)
  const removedMember =
    view.public && council.members.some((member) => isRemoved(member.ref))
  // The public page leaves a council out while a member is not public. Its
  // owner is told which, since only they land on this account copy.
  const hidden =
    owned?.visibility === 'public' && owned.review_status === 'approved'
      ? council.members.filter(
          (member, i) =>
            isRemoved(member.ref) || !isPublicMember(details[i] ?? null),
        )
      : []
  const origin = publicOriginLabel(council.origin_app)
  const prompt = view.public
    ? 'Load ' +
      ref +
      ' with AgentLemon get_council. Use its pinned members and coordination instructions for my task.'
    : 'On the AgentLemon account connector, call get_item with kind council, id ' +
      council.id +
      ' and version ' +
      council.version +
      '. Load each exact member pin and use the coordination instructions for my task.'

  if (view.public && pulled.has(`council:${council.id}`))
    return (
      <PageShell
        title="Council removed"
        onClose={() => closeDetail(go, account ? '/me' : '/councils')}
      >
        <p>This was removed as harmful.</p>
      </PageShell>
    )

  if (
    view.public &&
    uid !== council.author.uid &&
    isBlockedUser(blockedUsers, council.author)
  )
    return (
      <PageShell
        title="Council hidden"
        onClose={() => closeDetail(go, account ? '/me' : '/councils')}
      >
        <BlockedItemNotice author={council.author} noun="council" />
      </PageShell>
    )
  return (
    <PageShell
      title={council.name}
      onClose={() => closeDetail(go, account ? '/me' : '/councils')}
    >
      <div className="space-y-5">
        {publishingReview}
        {showReport && (
          <ReportDialog
            kind="council"
            itemId={council.id}
            onClose={() => setShowReport(false)}
          />
        )}
        {owned &&
          owned.review_status === 'pending' &&
          pulled.has(`council:${council.id}`) && (
            <p role="status">
              This was removed as harmful. A reviewer has to approve it before
              it shows again.
            </p>
          )}
        {hidden.length > 0 && (
          <p role="status">
            Hidden from the Councils page:{' '}
            {hidden.map((m) => m.ref.id).join(', ')}{' '}
            {hidden.length === 1 ? 'is' : 'are'} not public right now (private,
            under review or removed). The council comes back once every member
            is public.
          </p>
        )}
        <p>{council.description}</p>
        <ItemNeeds
          item={council}
          privateOwner={!!owned && council.visibility === 'private'}
        />
        <p className="break-all text-xs">
          @{displayAuthorHandle(council.author.handle)} · <code>{ref}</code>
          {origin && ' · ' + origin}
        </p>
        {view.public && <VerificationBadge kind="council" id={council.id} />}
        {(view.public || uid) && (
          <div className="flex flex-wrap gap-2">
            <InstallDialog
              key={ref}
              kind="Council"
              copy={{ kind: 'council', id: council.id }}
              name={council.name}
              directText={removedMember ? null : view.directText}
              connectedText={prompt}
              account={!view.public}
              restricted={!view.public}
              limitation="Includes council members and instructions for working together. AI apps without separate agents may simulate their roles; external tools require integrations."
            />
            {view.public && (
              <ItemSaveActions
                key={council.id}
                kind="council"
                id={council.id}
                members={council.members.map(({ ref }, index) => ({
                  kind: ref.kind,
                  name: view.details[index]?.name ?? ref.id,
                }))}
              />
            )}
            {view.public && !uid && (
              <ReportLink
                path={`/councils/${council.id}`}
                className={secondaryButton}
              />
            )}
            {view.public && uid && uid !== council.author.uid && (
              <button
                type="button"
                className={secondaryButton}
                onClick={() => setShowReport(true)}
              >
                Report
              </button>
            )}
            {view.public && uid !== council.author.uid && (
              <BlockPersonButton
                uid={council.author.uid}
                handle={council.author.handle}
                className={secondaryButton}
              />
            )}
          </div>
        )}
        {owned && !savedCopy.locked && (
          <div className="space-y-3 rounded-3xl bg-surface p-5">
            <div className="flex flex-wrap items-center gap-3">
              <VisibilityLabel visibility={owned.visibility} />
              {owned.visibility === 'public' && (
                <span>{owned.review_status}</span>
              )}
              <label className="flex items-center gap-2">
                Change visibility
                <select
                  className={smallButton}
                  value={owned.visibility}
                  disabled={busy}
                  onChange={(event) => {
                    const visibility = event.target
                      .value as CouncilRecord['visibility']
                    if (visibility !== 'private' && needsAddress(owned))
                      setShare({ visibility, typed: null })
                    else changeVisibility(owned, visibility)
                  }}
                >
                  <option value="private">Private</option>
                  <option
                    value="friends"
                    disabled={companyOff.includes('friends')}
                  >
                    {companyOff.includes('friends')
                      ? 'Friends (your company has this turned off)'
                      : 'Friends'}
                  </option>
                  <option
                    value="public"
                    disabled={isPrivate || companyOff.includes('public')}
                  >
                    {companyOff.includes('public')
                      ? 'Public (your company has this turned off)'
                      : isPrivate
                        ? 'Public (off, private account)'
                        : 'Public'}
                  </option>
                </select>
              </label>
              {owned.visibility === 'public' &&
                owned.review_status === 'rejected' && (
                  <button
                    className={smallButton}
                    type="button"
                    disabled={busy || isPrivate}
                    onClick={() =>
                      isReservedFor(
                        'council',
                        owned.id,
                        owned.owner_uid,
                        officialUid,
                      )
                        ? setShare({ visibility: 'public', typed: null })
                        : changeVisibility(owned, 'public')
                    }
                  >
                    Resubmit
                  </button>
                )}
              <button
                className={smallButton}
                type="button"
                onClick={() => setEditing((current) => !current)}
              >
                {editing ? 'Close editor' : 'Edit council'}
              </button>
            </div>
            {!isPrivate && !companyOff.includes('public') && (
              <PublishRightsNote />
            )}
            {share &&
              (() => {
                const avoid = {
                  taken: publicIds,
                  handle: owned.author?.handle,
                }
                const base = suggestCouncilId(owned.name)
                const address = (
                  share.typed ?? freeItemId('council', base, avoid)
                ).trim()
                const status = addressStatus(
                  'council',
                  base,
                  share.typed,
                  avoid,
                )
                const blocked =
                  !address ||
                  catalogIds === null ||
                  (address !== owned.id &&
                    addressInUse('council', address, publicIds)) ||
                  isReservedFor('council', address, uid, officialUid) ||
                  !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(address)
                return (
                  <CheckedAddress id={address === owned.id ? null : address}>
                    {(checking) => (
                      <div className="space-y-3 border-t border-line pt-3">
                        <AddressPicker
                          inputId="council-address"
                          noun="council"
                          prefix="/councils/"
                          mode="pick"
                          value={address}
                          status={status}
                          checking={checking}
                          problems={
                            address &&
                            !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(address)
                              ? [
                                  'Use lowercase letters, digits and single hyphens.',
                                ]
                              : []
                          }
                          onChange={(typed) => setShare({ ...share, typed })}
                          moving={address !== owned.id ? owned.id : null}
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={smallButton}
                            disabled={busy || blocked || checking}
                            onClick={() =>
                              address === owned.id
                                ? (setShare(null),
                                  changeVisibility(owned, share.visibility))
                                : moveAndShare(owned, share.visibility, address)
                            }
                          >
                            {share.visibility === 'public'
                              ? 'Publish'
                              : 'Share with friends'}
                          </button>
                          <button
                            type="button"
                            className={smallButton}
                            onClick={() => setShare(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </CheckedAddress>
                )
              })()}
            {edit && (
              <p>
                Proposed version {edit.version} · {edit.review_status}{' '}
                <button
                  className={smallButton}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      await (await store()).withdraw(id)
                      setEditing(false)
                      return 'Proposal withdrawn.'
                    }, true)
                  }
                >
                  Withdraw
                </button>
              </p>
            )}
            {editing && (
              <Suspense fallback={<p role="status">Loading the editor…</p>}>
                <CouncilEditor
                  key={(edit ?? owned).stats.updated_at}
                  record={edit ?? owned}
                  done={(message) => {
                    setEditing(false)
                    setNotice(message)
                    setRevision((current) => current + 1)
                  }}
                />
              </Suspense>
            )}
          </div>
        )}
        {notice && (
          <p role="status">
            {notice}{' '}
            {notice.includes('My items') && (
              <Link className={textLink} to="/me">
                Open My items
              </Link>
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-danger-text">
            {error}
          </p>
        )}
        <section className="space-y-3" aria-label="Council Members">
          <h2 className="text-lg text-2xl font-semibold">Council Members</h2>
          <CouncilRoster
            members={council.members}
            details={
              removedMember
                ? council.members.map(({ ref }, index) =>
                    isRemoved(ref)
                      ? {
                          name: details[index]?.name ?? ref.id,
                          state: 'Removed as harmful',
                        }
                      : (details[index] ?? null),
                  )
                : details
            }
          />
        </section>
        <section className="space-y-3" aria-label="How the Council Works">
          <h2 className="text-lg text-2xl font-semibold">
            How the Council Works
          </h2>
          <pre className="code-block whitespace-pre-wrap break-words p-5">
            {council.instructions}
          </pre>
        </section>
        <Link className={textLink} to="/councils">
          All councils
        </Link>
      </div>
    </PageShell>
  )
}
