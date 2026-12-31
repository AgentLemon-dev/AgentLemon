import { displayAuthorHandle } from '@/lib/authorBranding'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PageHold, PageShell } from '@/components/PageShell'
import { primaryButton, textLink } from '@/components/studio/parts'
import {
  formatItemRef,
  itemRefSchema,
  skillManifestSchema,
} from '@/lib/skillSchema'
import { manifestSchema } from '@/lib/manifestSchema'
import { useMyCopy } from '@/components/detail/useMyCopy'
import { closeDetail, Link, useRoute } from '@/router/Router'
import type { CouncilItem } from '@/services/councilPublic'
import { currentCouncils } from '@/services/councilPublicFresh'

export default function CouncilMemberPage() {
  const { route, go } = useRoute()
  const { id, kind, version } = route.params
  const { user, openSignIn } = useAuth()
  const uid = user?.uid
  const [member, setMember] = useState<
    (CouncilItem & { public: boolean; accountUid?: string }) | null
  >(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const { copy, remember } = useMyCopy(
    member?.public ? member.kind : undefined,
    id,
  )
  useEffect(() => {
    let active = true
    async function load(): Promise<
      CouncilItem & { public: boolean; accountUid?: string }
    > {
      const ref = itemRefSchema.parse({ id, kind, version })
      try {
        return { ...(await currentCouncils.member(ref)), public: true }
      } catch (error) {
        if (!uid) throw error
      }
      if (kind === 'agent') {
        const { getAgentRecord } = await import('@/services/agents')
        const item = manifestSchema.strip().parse(await getAgentRecord(id))
        if (item.version === version)
          return { kind, item, public: false, accountUid: uid }
      } else {
        const { getSkillRecord } = await import('@/services/skills')
        const item = skillManifestSchema.strip().parse(await getSkillRecord(id))
        if (item.version === version)
          return { kind: 'skill', item, public: false, accountUid: uid }
      }
      throw new Error('Member version unavailable.')
    }
    load()
      .then((value) => {
        if (active) {
          setMember(value)
          setFailed(false)
        }
      })
      .catch(() => {
        if (active) {
          setMember(null)
          setFailed(true)
        }
      })
    return () => {
      active = false
    }
  }, [id, kind, version, uid])
  async function save() {
    if (!member?.public) return
    if (!uid) {
      openSignIn({ reason: 'Sign in to save this member to My items.' })
      return
    }
    setBusy(true)
    try {
      const { saveItem, saveOnce } = await import('@/services/saveCopy')
      const { kind, item } = member
      const saved = await saveOnce(kind, item.id, () => saveItem(kind, item))
      remember(saved.id)
      setMessage(
        saved.existed
          ? 'You saved this before, so no second copy was made. Yours is in My items.'
          : 'Saved. Your private copy is in My items. The bell tells you if the original changes.',
      )
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Could not save this member.',
      )
    } finally {
      setBusy(false)
    }
  }
  if (failed)
    return (
      <PageShell title="Member unavailable">
        <p>The pinned member version could not be loaded.</p>
        <Link className={textLink} to="/councils">
          All councils
        </Link>
      </PageShell>
    )
  if (!member || (!member.public && member.accountUid !== uid))
    return <PageHold />
  return (
    <PageShell
      title={member.item.name}
      onClose={() => closeDetail(go, '/councils')}
    >
      <div className="space-y-4">
        <p>{member.item.description}</p>
        <p className="break-all text-xs">
          <code>{formatItemRef({ id, kind: member.kind, version })}</code> · @
          {displayAuthorHandle(member.item.author.handle)}
        </p>
        {member.public && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={primaryButton}
              disabled={busy || !!copy}
              onClick={() => void save()}
            >
              {copy ? 'Saved' : busy ? 'Saving…' : 'Save'}
            </button>
            <Link
              className={textLink}
              to={member.kind === 'agent' ? '/agents/' + id : '/skills/' + id}
            >
              View current listing
            </Link>
          </div>
        )}
        {message && <p role="status">{message}</p>}
        {member.kind === 'agent' ? (
          <pre className="code-block whitespace-pre-wrap break-words p-5">
            {[
              member.item.prompt_blueprint.system_prompt,
              ...member.item.prompt_blueprint.instructions,
              ...member.item.prompt_blueprint.verification_rules,
            ].join('\n\n')}
          </pre>
        ) : (
          member.item.files
            .filter(({ kind }) => kind !== 'script')
            .map(({ path, content }) => (
              <details
                key={path}
                open={path === 'SKILL.md'}
                className="rounded-3xl bg-surface p-5"
              >
                <summary className="cursor-pointer font-medium">{path}</summary>
                <pre className="code-block mt-3 whitespace-pre-wrap break-words p-3">
                  {content}
                </pre>
              </details>
            ))
        )}
      </div>
    </PageShell>
  )
}
