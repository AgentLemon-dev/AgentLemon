import { useId, useState, type FormEvent } from 'react'
import {
  inputClass,
  primaryButton,
  secondaryButton,
} from '@/components/studio/parts'
import { CHAT_REPORT_REASONS, type ChatReportReason } from '@/lib/chat'
import {
  deleteChatMessage,
  liftChatRestriction,
  reportChatMessage,
  setChatBlock,
  setChatRestriction,
  type ChatMessage,
} from '@/services/chat'
import { ChatDialog } from './ChatDialog'

export type MessageAction = 'report' | 'block' | 'delete' | 'mute' | 'ban'
const TITLES = {
  report: 'Report message',
  block: 'Block user',
  delete: 'Delete message',
  mute: 'Mute in this room',
  ban: 'Ban from chat',
}
export const MESSAGE_ACTION_LABELS = TITLES

export function MessageActionDialog({
  action,
  roomId,
  message,
  uid,
  close,
  done,
}: {
  action: MessageAction
  roomId: string
  message: ChatMessage
  uid: string
  close: () => void
  done: (message: string) => void
}) {
  const id = useId()
  const [reason, setReason] = useState<ChatReportReason>('spam')
  const [note, setNote] = useState('')
  const [end, setEnd] = useState('')
  // A mute defaults to this room, a ban to every room. The choice only picks
  // which existing record is written: a room mute or the chat-wide ban.
  const [everywhere, setEverywhere] = useState(action === 'ban')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const restriction = action === 'mute' || action === 'ban'
  const scope = restriction && !everywhere ? roomId : undefined
  const handle = `@${message.author_handle}`
  const title = restriction
    ? everywhere
      ? 'Ban from all rooms'
      : 'Mute in this room'
    : TITLES[action]

  async function apply(lift = false) {
    setError('')
    const endsAt = end ? new Date(end) : null
    if (restriction && !lift && endsAt && !(endsAt.getTime() > Date.now())) {
      setError('Choose an end time in the future.')
      return
    }
    setBusy(true)
    try {
      switch (action) {
        case 'report': {
          const submitted = await reportChatMessage(
            roomId,
            message.id,
            uid,
            reason,
            note,
          )
          done(
            submitted
              ? 'Message reported.'
              : 'You already reported this message.',
          )
          break
        }
        case 'block':
          await setChatBlock(uid, message.author_uid, true)
          done(`${handle} is blocked.`)
          break
        case 'delete':
          await deleteChatMessage(roomId, message.id)
          done('Message deleted.')
          break
        case 'mute':
        case 'ban':
          if (lift) await liftChatRestriction(message.author_uid, scope)
          else await setChatRestriction(uid, message.author_uid, endsAt, scope)
          done(
            lift
              ? `${everywhere ? 'Ban' : 'Mute'} lifted for ${handle}.`
              : `${handle} was ${everywhere ? 'banned from every room' : 'muted in this room'}.`,
          )
          break
      }
    } catch {
      setError('Could not complete this action. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!busy) void apply()
  }

  return (
    <ChatDialog title={title} close={close} busy={busy}>
      <form className="space-y-4" onSubmit={submit}>
        {action === 'report' && (
          <>
            <label htmlFor={`${id}-reason`} className="block font-medium">
              Reason
            </label>
            <select
              className={`${inputClass()} h-10`}
              id={`${id}-reason`}
              value={reason}
              onChange={(event) =>
                setReason(event.target.value as ChatReportReason)
              }
            >
              {Object.entries(CHAT_REPORT_REASONS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <label htmlFor={`${id}-note`} className="block font-medium">
              Optional note
            </label>
            <textarea
              className={`${inputClass()} py-2`}
              id={`${id}-note`}
              rows={3}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </>
        )}
        {action === 'block' && (
          <p>
            Hide {handle}’s messages, items and comments everywhere on
            AgentLemon. You stop following each other. You can unblock them from
            the room header or in Settings under Blocked people.
          </p>
        )}
        {action === 'delete' && (
          <p>Remove the text and item cards from this message for everyone?</p>
        )}
        {restriction && (
          <>
            <fieldset className="space-y-2">
              <legend className="font-medium">Where {handle} can't post</legend>
              {(
                [
                  [false, 'This room'],
                  [true, 'All rooms'],
                ] as const
              ).map(([value, label]) => (
                <label key={label} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={`${id}-scope`}
                    checked={everywhere === value}
                    onChange={() => setEverywhere(value)}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
            <label htmlFor={`${id}-end`} className="block font-medium">
              End time (optional, local time)
            </label>
            <input
              className={`${inputClass()} h-10`}
              id={`${id}-end`}
              type="datetime-local"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
            />
            <p className="text-fg-muted">
              Leave blank to keep the restriction in place until it is lifted.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="text-danger-text">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className={secondaryButton}
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          {restriction && (
            <button
              type="button"
              className={secondaryButton}
              disabled={busy}
              onClick={() => void apply(true)}
            >
              Lift {everywhere ? 'ban' : 'mute'}
            </button>
          )}
          <button type="submit" className={primaryButton} disabled={busy}>
            {busy ? 'Working…' : action === 'report' ? 'Submit report' : title}
          </button>
        </div>
      </form>
    </ChatDialog>
  )
}
