import { Check, Loader2, Plus, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import {
  Notice,
  inputClass,
  primaryButton,
  secondaryButton,
  textLink,
} from '@/components/studio/parts'
import { cn } from '@/components/ui'
import {
  BIO_MAX,
  checkDetails,
  LINKS_MAX,
  type ProfileDetails,
} from '@/lib/profileDetails'
import {
  AVATAR_PRESETS,
  BANNER_PRESETS,
  GOOGLE_AVATAR,
  THEME_BANNER,
  avatarPreset,
  bannerPreset,
} from '@/lib/profilePresets'
import { Link } from '@/router/Router'
import { PICTURE_PRIVATE_PREVIEW, type Kind } from '@/lib/pictureFormat'
import { PictureEditor } from './PictureControls'
import { PresetAvatar, ProfileAvatar, ProfileBanner } from './ProfileVisuals'
import { useOwnerPictures, type ProfilePictures } from './usePictures'

/**
 * Edit bio, links, banner and photo. Name, username and privacy stay in
 * Settings. Uploaded pictures have their own moderation queue.
 */
export function EditProfileDialog({
  pictures,
  initial,
  name,
  googleUrl,
  onClose,
  onSaved,
}: {
  pictures: ProfilePictures
  initial: ProfileDetails
  name: string
  googleUrl: string | null
  onClose: () => void
  onSaved: (details: ProfileDetails) => void
}) {
  const owner = useOwnerPictures()
  const dialog = useRef<HTMLDivElement>(null)
  const ids = { bio: useId(), links: useId() }
  const [bio, setBio] = useState(initial.bio)
  const [links, setLinks] = useState<string[]>(
    initial.links.length ? initial.links : [''],
  )
  const [banner, setBanner] = useState(bannerPreset(initial.banner).id)
  const [avatar, setAvatar] = useState(
    avatarPreset(initial.avatar)?.id ?? GOOGLE_AVATAR,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    dialog.current?.focus()
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !busy) {
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const controls = dialog.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href]',
    )
    if (!controls?.length) return
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  async function save() {
    setBusy(true)
    setError('')
    try {
      const next = checkDetails({ bio, links, banner, avatar })
      const { saveProfileDetails } = await import('@/services/profileDetails')
      onSaved(await saveProfileDetails(next))
    } catch (reason) {
      setError(
        reason instanceof Error && !/permission/i.test(reason.message)
          ? reason.message
          : 'Could not save. Check your connection and try again.',
      )
      setBusy(false)
    }
  }

  const bannerUsesPreset = !pictures.banner.uploaded && !pictures.banner.loading
  const photoUsesPreset = !pictures.photo.uploaded && !pictures.photo.loading

  async function choosePreset(kind: Kind, select: () => void) {
    if (pictures[kind].uploaded) {
      if (
        !window.confirm(`Remove your uploaded ${kind} and choose this picture?`)
      )
        return
      setBusy(true)
      setError('')
      try {
        if (!owner) throw Error()
        await owner.remove(kind)
      } catch {
        setError(`Could not remove this ${kind}. Try again.`)
        return
      } finally {
        setBusy(false)
      }
    }
    select()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-page/80 p-0 sm:items-center sm:p-6">
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-profile-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-lift focus:outline-none sm:rounded-3xl sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="edit-profile-title" className="text-lg font-semibold text-fg">
            Edit profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="grid size-11 place-items-center rounded-full text-fg-muted hover:bg-surface-2"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl">
          <ProfileBanner
            uploaded={pictures.banner.url}
            loading={pictures.banner.loading}
            id={banner}
            className="h-28"
          />
        </div>

        <fieldset className="mt-5">
          <legend className="font-medium text-fg">Banner</legend>
          <PictureEditor kind="banner" pictures={pictures} />
          <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-7">
            {pictures.banner.uploaded && (
              <button
                type="button"
                aria-pressed="true"
                aria-label="Uploaded banner"
                className={choiceClass(true, 'h-11 overflow-hidden')}
              >
                <ProfileBanner
                  id={banner}
                  uploaded={pictures.banner.url}
                  loading={pictures.banner.loading}
                  className="h-full"
                />
                <Selected />
              </button>
            )}
            {[THEME_BANNER, ...BANNER_PRESETS].map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={bannerUsesPreset && banner === preset.id}
                aria-label={preset.label}
                title={preset.label}
                disabled={
                  busy || (pictures.banner.loading && !pictures.banner.uploaded)
                }
                onClick={() =>
                  void choosePreset('banner', () => setBanner(preset.id))
                }
                className={choiceClass(
                  bannerUsesPreset && banner === preset.id,
                  'h-11',
                )}
              >
                <span className="absolute inset-0 overflow-hidden">
                  <ProfileBanner id={preset.id} className="h-full" />
                </span>
                {bannerUsesPreset && banner === preset.id && <Selected />}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="mt-5">
          <legend className="font-medium text-fg">Photo</legend>
          <PictureEditor kind="photo" pictures={pictures} />
          <div className="mt-2 flex flex-wrap gap-2">
            {pictures.photo.uploaded && (
              <button
                type="button"
                aria-pressed="true"
                aria-label="Uploaded photo"
                data-avatar
                className={choiceClass(
                  true,
                  'grid size-12 place-items-center rounded-full',
                )}
              >
                <ProfileAvatar
                  uploaded={pictures.photo.url}
                  loading={pictures.photo.loading}
                  name={name}
                  googleUrl={googleUrl}
                  choice={avatar}
                  size={48}
                />
                <Selected />
              </button>
            )}
            {googleUrl && (
              <button
                type="button"
                aria-pressed={photoUsesPreset && avatar === GOOGLE_AVATAR}
                aria-label="Your Google photo"
                title="Your Google photo"
                data-avatar
                disabled={
                  busy || (pictures.photo.loading && !pictures.photo.uploaded)
                }
                onClick={() =>
                  void choosePreset('photo', () => setAvatar(GOOGLE_AVATAR))
                }
                className={choiceClass(
                  photoUsesPreset && avatar === GOOGLE_AVATAR,
                  'grid size-12 place-items-center rounded-full',
                )}
              >
                <ProfileAvatar
                  name={name}
                  googleUrl={googleUrl}
                  choice={GOOGLE_AVATAR}
                  size={48}
                />
                {photoUsesPreset && avatar === GOOGLE_AVATAR && <Selected />}
              </button>
            )}
            {AVATAR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={photoUsesPreset && avatar === preset.id}
                aria-label={preset.label}
                title={preset.label}
                data-avatar
                disabled={
                  busy || (pictures.photo.loading && !pictures.photo.uploaded)
                }
                onClick={() =>
                  void choosePreset('photo', () => setAvatar(preset.id))
                }
                className={choiceClass(
                  photoUsesPreset && avatar === preset.id,
                  'grid size-12 place-items-center rounded-full',
                )}
              >
                <PresetAvatar preset={preset} name={name} size={48} />
                {photoUsesPreset && avatar === preset.id && <Selected />}
              </button>
            ))}
          </div>
          {!googleUrl && (
            <p className="mt-2 text-xs text-fg-muted">
              Sign in with Google to use your Google photo.
            </p>
          )}
        </fieldset>

        {(pictures.photo.private || pictures.banner.private) && (
          <p role="status" className="mt-3 text-sm">
            {PICTURE_PRIVATE_PREVIEW}
          </p>
        )}
        {(pictures.problems?.photo || pictures.problems?.banner) && (
          <div role="status" className="mt-3 text-sm text-danger-text">
            {pictures.problems.photo && <p>{pictures.problems.photo}</p>}
            {pictures.problems.banner && <p>{pictures.problems.banner}</p>}
          </div>
        )}
        <div className="mt-5">
          <label htmlFor={ids.bio} className="block font-medium text-fg">
            Bio
          </label>
          <textarea
            id={ids.bio}
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            maxLength={BIO_MAX}
            rows={3}
            placeholder="What you build and what you want feedback on."
            className={cn(inputClass(), 'mt-1.5 py-3')}
          />
          <p className="mt-1 text-right text-xs text-fg-muted">
            {bio.length} of {BIO_MAX}
          </p>
        </div>

        <fieldset className="mt-3">
          <legend className="font-medium text-fg">Links</legend>
          <p className="mt-1 text-xs text-fg-muted">
            Your site or other social accounts. Links open in a new tab and must
            start with https.
          </p>
          <ul className="mt-2 space-y-2">
            {links.map((link, index) => (
              <li key={index} className="flex items-center gap-2">
                <input
                  value={link}
                  onChange={(event) =>
                    setLinks((current) =>
                      current.map((item, i) =>
                        i === index ? event.target.value : item,
                      ),
                    )
                  }
                  aria-label={`Link ${index + 1}`}
                  inputMode="url"
                  autoComplete="url"
                  placeholder="https://example.com/you"
                  className={cn(inputClass(), 'h-11')}
                />
                <button
                  type="button"
                  aria-label={`Remove link ${index + 1}`}
                  onClick={() =>
                    setLinks((current) =>
                      current.length === 1
                        ? ['']
                        : current.filter((_, i) => i !== index),
                    )
                  }
                  className="grid size-11 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-surface-2"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {links.length < LINKS_MAX && (
            <button
              type="button"
              onClick={() => setLinks((current) => [...current, ''])}
              className="mt-2 inline-flex h-11 items-center gap-1.5 text-sm font-medium text-accent-fg"
            >
              <Plus className="size-4" aria-hidden="true" />
              Add a link
            </button>
          )}
        </fieldset>

        <p className="mt-3 text-sm text-fg-muted">
          To change your name, username or privacy, open{' '}
          <Link to="/settings" className={textLink}>
            Settings
          </Link>
          .
        </p>

        {error && (
          <div className="mt-4">
            <Notice tone="error" role="alert">
              {error}
            </Notice>
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className={secondaryButton}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className={primaryButton}
          >
            {busy && (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            )}
            Save profile
          </button>
        </div>
      </div>
    </div>
  )
}

function choiceClass(selected: boolean, size: string) {
  return cn(
    'relative rounded-xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent-fg',
    size,
    selected && 'ring-2 ring-accent-fg ring-offset-2 ring-offset-surface',
  )
}

function Selected() {
  return (
    <Check
      className="absolute right-1 top-1 size-4 rounded-full bg-page p-0.5 text-fg"
      aria-hidden="true"
    />
  )
}
