import { Pencil } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { AgentGrid } from '@/components/AgentGrid'
import { AgentDetailModal } from '@/components/detail/AgentDetailModal'
import { BlockPersonButton } from '@/components/blocks/BlockPersonButton'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'
import { useVisibleLiked } from '@/components/profile/likedRows'
import type { SavedKey } from '@/lib/profileSaves'
import { FollowButton } from '@/components/profile/FollowButton'
import { ReportLink } from '@/components/legal/ReportLink'
import { authorProfile } from '@/components/profile/authorProfile'
import {
  FriendAgents,
  FriendCouncilsSection,
  FriendSkillsSection,
  useFriendCounts,
} from '@/components/profile/friendItems'
import { ProfileHero, type HeroCount } from '@/components/profile/ProfileHero'
import { PictureTakedowns } from '@/components/profile/PictureModeration'
import {
  useOwnerPictures,
  usePictures,
  type ProfilePictures,
} from '@/components/profile/usePictures'
import {
  PublicCouncils,
  PublicSkills,
  usePublicLists,
} from '@/components/profile/PublicItems'
import { readProfileMemory } from '@/components/profile/profileMemory'
import { isCategoryShare } from '@/lib/profileStacks'
import { PublicStacks } from '@/components/profile/PublicStacks'
import type { PublicStack } from '@/lib/profileStacks'
import { SavedItems } from '@/components/profile/SavedItems'
import { ProfileTabs, type ProfileTab } from '@/components/profile/ProfileTabs'
import { secondaryButton } from '@/components/studio/parts'
import { displayAuthorHandle } from '@/lib/authorBranding'
import { agentRepository } from '@/lib/agentRepository'
import { CONTENT_REPORT_QUERY } from '@/lib/contentReportTarget'
import { isReportNumber } from '@/lib/legal'
import { useLiveDelta } from '@/lib/liveCatalog'
import { mergeLive } from '@/lib/liveMerge'
import { useWithoutPulled } from '@/lib/pulledList'
import type { ProfileDetails } from '@/lib/profileDetails'
import { avatarPreset } from '@/lib/profilePresets'
import type { ProfileSaves } from '@/lib/profileSaves'
import { Link, useRoute } from '@/router/Router'
import type { AgentManifest } from '@/types/agent'

type Extras = {
  viewer: string
  uid: string | null
  googleUrl: string | null
  displayName: string | null
  details: ProfileDetails | null
  isPrivate: boolean
  friend: boolean
  /** Null when the owner hides the Saved tab from this visitor. */
  saves: ProfileSaves | null
  stacks: PublicStack[]
  /** A private account that has not approved this visitor. */
  hidden: boolean
}

/**
 * Anyone's profile. Public items come from the static catalog files, so a
 * signed-out visitor still sees name, handle and public items for zero
 * Firestore reads. Bio, photo, banner and friends-only items need a sign-in.
 */
const NOTHING: readonly SavedKey[] = []

export default function ProfilePage() {
  const { route, location } = useRoute()
  const { status, user } = useAuth()
  const me = status === 'signed-in' ? (user?.uid ?? null) : null
  const own = useOwnerPictures()
  const handle = route.params.handle
  const [catalog, setCatalog] = useState<AgentManifest[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [tab, setTab] = useState<
    'agents' | 'skills' | 'councils' | 'stacks' | 'saved'
  >('agents')
  const [followers, setFollowers] = useState<number | null>(null)
  const [loadedExtras, setExtras] = useState<Extras | null>(null)
  const extras = loadedExtras?.viewer === me ? loadedExtras : null
  const lists = usePublicLists(handle)
  const blockedUsers = useBlockedUsers()

  useEffect(() => {
    let active = true
    agentRepository
      .listAgents()
      .then((list) => active && setCatalog(list))
      .catch(() => active && setFailed(true))
    return () => {
      active = false
    }
  }, [])

  // Any navigation, including an author link inside the open detail view,
  // closes it, and a new profile starts on the first tab.
  useEffect(() => {
    setOpenId(null)
    setTab('agents')
  }, [location.key])

  const live = useLiveDelta(catalog !== null)
  const withoutPulled = useWithoutPulled()
  const profile = useMemo(
    () =>
      catalog
        ? authorProfile(
            withoutPulled('agent', mergeLive(catalog, live?.agents)),
            handle,
          )
        : null,
    [catalog, handle, live, withoutPulled],
  )
  const reportNumber = new URLSearchParams(location.search).get(
    CONTENT_REPORT_QUERY,
  )
  const reportId =
    reportNumber && isReportNumber(reportNumber) ? reportNumber : null
  const pictures = usePictures(
    extras?.uid ?? undefined,
    me ?? undefined,
    reportId ? location.key : undefined,
  )
  const knownUid = profile?.uid ?? null
  const mine =
    !!user &&
    (knownUid === user.uid || readProfileMemory(user.uid)?.handle === handle)

  // Signed-in visitors also read the account's own record, its details and the
  // friendship. Signed-out visitors read nothing from Firestore.
  useEffect(() => {
    if (!me || !catalog) return
    let live = true
    ;(async () => {
      const [profiles, detailsApi, follows] = await Promise.all([
        import('@/services/profiles'),
        import('@/services/profileDetails'),
        import('@/services/follows'),
      ])
      const account = await profiles.getProfileByHandle(handle)
      const uid = account?.uid ?? knownUid
      if (!uid) {
        if (live)
          setExtras({
            viewer: me,
            uid: null,
            googleUrl: null,
            displayName: null,
            details: null,
            isPrivate: false,
            friend: false,
            saves: null,
            stacks: [],
            hidden: false,
          })
        return
      }
      const savesApi = await import('@/services/profileSaves')
      const other = uid !== me
      // Friends are two active follows, or an old accepted friend record.
      const [details, isPrivate, relationship, mine, theirs, saves, stacks] =
        await Promise.all([
          detailsApi.getProfileDetails(uid).catch(() => null),
          follows.isAccountPrivate(uid).catch(() => false),
          other
            ? profiles.getRelationship(uid).catch(() => null)
            : Promise.resolve(null),
          other ? follows.getFollow(me, uid).catch(() => null) : null,
          other ? follows.getFollow(uid, me).catch(() => null) : null,
          savesApi.getProfileSaves(uid).catch(() => null),
          import('@/services/profileStacks').then((api) =>
            api.getProfileStacks(uid),
          ),
        ])
      if (live)
        setExtras({
          viewer: me,
          uid,
          googleUrl: account?.avatar_url ?? null,
          displayName: account?.display_name ?? null,
          details,
          isPrivate,
          friend:
            relationship?.status === 'accepted' ||
            (mine?.status === 'active' && theirs?.status === 'active'),
          saves,
          stacks,
          hidden: isPrivate && other && mine?.status !== 'active',
        })
    })().catch(() => live && setExtras(null))
    return () => {
      live = false
    }
  }, [me, catalog, handle, knownUid])

  const friendUid = extras?.friend ? extras.uid : null
  const friendCounts = useFriendCounts(friendUid, Boolean(friendUid))
  const onFollowers = useCallback(
    (value: number | null) => setFollowers(value),
    [],
  )

  const liked = useVisibleLiked(extras?.saves?.items ?? NOTHING)
  const opened = profile?.agents.find((agent) => agent.id === openId) ?? null
  const status2 = failed ? 'error' : profile ? 'ready' : 'loading'
  const displayName =
    (me && extras?.uid === me && own?.displayName) ||
    extras?.displayName ||
    profile?.displayName ||
    ''
  const name = displayName || `@${displayAuthorHandle(handle)}`
  const details =
    extras?.uid === me
      ? (own?.details ?? extras?.details ?? null)
      : (extras?.details ?? null)

  function total(
    kind: 'agents' | 'skills' | 'councils',
    publicCount: number | null,
  ): HeroCount {
    const friends = friendCounts?.[kind]
    return {
      label: kind,
      value: publicCount === null ? null : publicCount + (friends?.count ?? 0),
      more: friends?.more,
    }
  }
  const itemCounts = [
    total('agents', profile ? profile.agents.length : null),
    total('skills', lists.skills ? lists.skills.length : null),
    total('councils', lists.councils ? lists.councils.length : null),
  ]
  const tabs: ProfileTab<
    'agents' | 'skills' | 'councils' | 'stacks' | 'saved'
  >[] = [
    { id: 'agents', label: 'Agents', count: itemCounts[0] },
    { id: 'skills', label: 'Skills', count: itemCounts[1] },
    { id: 'councils', label: 'Councils', count: itemCounts[2] },
    ...(extras?.stacks.some(({ id }) => isCategoryShare(id))
      ? [
          {
            id: 'stacks' as const,
            label: 'Stacks',
            count: {
              label: 'stacks',
              value: extras.stacks.filter(({ id }) => isCategoryShare(id))
                .length,
            },
          },
        ]
      : []),
    ...(extras?.saves
      ? [
          {
            id: 'saved' as const,
            label: 'Liked',
            count: { label: 'liked', value: liked.rows?.length ?? null },
          },
        ]
      : []),
  ]
  const cleanHandle = displayAuthorHandle(handle)
  const empty = (kind: string) => (
    <p className="rounded-3xl bg-surface p-10 text-center wrap-anywhere text-fg-muted">
      No public {kind} from @{cleanHandle} yet.
    </p>
  )

  if (
    !mine &&
    isBlockedUser(blockedUsers, { uid: extras?.uid ?? knownUid, handle })
  )
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-24 pt-10 sm:px-6 sm:pt-14">
        <h1 className="mb-4 text-3xl font-semibold tracking-[-0.02em]">
          @{cleanHandle}
        </h1>
        <div
          role="status"
          className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-sm"
        >
          <p className="font-medium text-fg">You blocked @{cleanHandle}.</p>
          <p className="text-fg-muted">
            Their items, comments and messages are hidden from you, and they
            cannot follow you. Unblock them to see their profile again. You can
            also manage blocks in Settings under Blocked people.
          </p>
          <BlockPersonButton
            uid={extras?.uid ?? knownUid}
            handle={handle}
            className={secondaryButton}
          />
        </div>
      </main>
    )

  return (
    <>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-6 sm:px-6 sm:pt-10">
        <ProfileHero
          pictures={pictures}
          loadingDetails={
            status === 'restoring' ||
            Boolean(
              me &&
              (!extras ||
                (extras.uid &&
                  !extras.details &&
                  !(extras.uid === me && own?.details))),
            )
          }
          name={name}
          avatarName={avatarPreset(details?.avatar) ? displayName : name}
          handle={cleanHandle}
          isPrivate={extras?.isPrivate}
          // A hidden choice of picture must not be replaced by the sign-in photo.
          googleUrl={
            extras?.details?.photoHidden ? null : (extras?.googleUrl ?? null)
          }
          details={details}
          itemCounts={itemCounts}
          followCounts={
            followers === null
              ? []
              : [
                  {
                    label: followers === 1 ? 'follower' : 'followers',
                    value: followers,
                  },
                ]
          }
          actions={
            mine ? (
              <Link to="/me" className={secondaryButton}>
                <Pencil className="size-4" aria-hidden="true" />
                Edit your profile
              </Link>
            ) : (
              <>
                {profile && (
                  <FollowButton
                    handle={handle}
                    authorUid={profile.uid}
                    showCount={false}
                    onFollowers={onFollowers}
                  />
                )}
                <BlockPersonButton
                  uid={extras?.uid ?? knownUid}
                  handle={handle}
                  className={secondaryButton}
                />
                <ReportLink
                  path={window.location.pathname}
                  about="profile"
                  className={secondaryButton}
                />
                {extras?.uid && extras.uid !== me && pictures.admin && (
                  <ProfileAdminActions
                    key={location.key}
                    owner={extras.uid}
                    pictures={pictures}
                    reportId={reportId}
                    handle={handle}
                  />
                )}
              </>
            )
          }
          note={
            extras?.hidden
              ? 'Bio, links and stacks are shown only to approved followers.'
              : status === 'signed-in'
                ? friendUid
                  ? 'Counts include items shared with friends. You are friends, so you can open them.'
                  : 'Counts show what you can open: public items, and friends-only items if you are friends.'
                : 'Counts show public items. Sign in to follow, add friends, and see bios and photos.'
          }
        />

        <div className="mt-8">
          <ProfileTabs
            label="Items by this person"
            tabs={tabs}
            value={tab}
            onChange={setTab}
          />
          <div
            id="profile-panel"
            role="tabpanel"
            aria-labelledby={`profile-tab-${tab}`}
            className="pf-cards mt-6"
          >
            {tab === 'agents' && (
              <>
                {status2 === 'ready' && profile?.agents.length === 0 ? (
                  empty('agents')
                ) : (
                  <AgentGrid
                    agents={profile?.agents ?? []}
                    status={status2}
                    onOpen={(agent) => setOpenId(agent.id)}
                    onReset={() => {}}
                  />
                )}
                {friendUid && <FriendAgents uid={friendUid} />}
              </>
            )}
            {tab === 'skills' && (
              <>
                {lists.skills?.length === 0 ? (
                  empty('skills')
                ) : (
                  <PublicSkills skills={lists.skills} />
                )}
                {friendUid && (
                  <FriendSkillsSection
                    uid={friendUid}
                    name={`@${cleanHandle}`}
                  />
                )}
              </>
            )}
            {tab === 'stacks' &&
            extras?.stacks.some(({ id }) => isCategoryShare(id)) ? (
              <PublicStacks
                stacks={extras.stacks}
                owner={`@${cleanHandle}`}
                ownerUid={extras.uid ?? undefined}
                canCopy={extras.uid !== me}
                friendUid={friendUid}
              />
            ) : null}
            {tab === 'saved' && extras?.saves && (
              <SavedItems
                keys={extras.saves.items}
                emptyText={`@${cleanHandle} has not liked anything yet.`}
              />
            )}
            {tab === 'councils' && (
              <>
                {lists.councils?.length === 0 ? (
                  empty('councils')
                ) : (
                  <PublicCouncils councils={lists.councils} />
                )}
                {friendUid && <FriendCouncilsSection uid={friendUid} />}
              </>
            )}
          </div>
        </div>
      </main>

      {opened && (
        <AgentDetailModal
          key={opened.id}
          agent={opened}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  )
}

function ProfileAdminActions({
  owner,
  pictures,
  reportId,
  handle,
}: {
  owner: string
  pictures: ProfilePictures
  reportId: string | null
  handle: string
}) {
  const [state, setState] = useState<
    'idle' | 'offer' | 'saving' | 'saved' | 'error'
  >('idle')

  async function mark() {
    if (!reportId || state === 'saving') return
    setState('saving')
    try {
      const { markProfileReportActedOn } =
        await import('@/services/contentReports')
      await markProfileReportActedOn(reportId, handle)
      setState('saved')
    } catch {
      setState('error')
    }
  }

  return (
    <>
      <PictureTakedowns
        owner={owner}
        pictures={pictures}
        menu
        onAction={reportId ? () => setState('offer') : undefined}
      />
      {state !== 'idle' && (
        <div className="basis-full text-sm">
          {state === 'saved' ? (
            <p role="status">Report marked Acted on.</p>
          ) : (
            <>
              {state === 'error' ? (
                <p role="alert">Could not mark the report. Try again.</p>
              ) : (
                <p role="status">Picture taken down.</p>
              )}
              <button
                type="button"
                className={secondaryButton}
                disabled={state === 'saving'}
                onClick={() => void mark()}
              >
                Mark report Acted on
              </button>
            </>
          )}
        </div>
      )}
    </>
  )
}
