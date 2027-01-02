export const formats = {
  photo: [512, 512, 200000],
  banner: [1600, 500, 500000],
} as const
export type Kind = keyof typeof formats

export const PICTURE_UPLOAD_WAIT =
  'One picture can be checked at a time. Try again when this one finishes.'
/** Must match the count in firestore.rules. Days start at midnight UTC. */
export const PICTURES_A_DAY = 10
const DAY = 86_400_000
export const PICTURE_DAILY_LIMIT = 'picture-daily-limit'
/** Pictures already sent today, from the last ticket's count and time. */
export const sentToday = (count: number, at: number, now = Date.now()) =>
  Math.floor(at / DAY) === Math.floor(now / DAY) ? count : 0
export function dailyLimitMessage(now = Date.now()) {
  const again = new Date((Math.floor(now / DAY) + 1) * DAY)
  const time = again.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })
  return `You've reached today's limit of ${PICTURES_A_DAY} picture uploads. You can upload again after ${time}.`
}

export const PICTURE_PRIVATE_PREVIEW =
  'Only you can see the new picture while it waits.'

// Only baseline JPEG tables, frame, optional restart interval and scan.
// Browsers can add APP segments even when drawing onto a fresh canvas.
export function header(bytes: Uint8Array, kind: Kind, strip = false) {
  const [width, height] = formats[kind]
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const word = (i: number) => view.getUint16(i)
  if (word(0) !== 0xffd8) throw Error('JPEG')
  const parts = [bytes.slice(0, 2)]
  let frame = false
  for (let i = 2; i + 4 <= bytes.length;) {
    const marker = word(i),
      length = word(i + 2),
      end = i + 2 + length
    if (length < 2 || end > bytes.length) break
    if (marker === 0xffda && frame) {
      // The picture must stop at its own end marker. Appended bytes could
      // carry location details, so the server refuses them and the site cuts
      // them off.
      const stop = scanEnd(bytes, end)
      if (!stop || (!strip && stop !== bytes.length)) break
      return [...parts, bytes.slice(i, stop)]
    }
    if (marker === 0xffc0) {
      if (
        frame ||
        length < 8 ||
        word(i + 5) !== height ||
        word(i + 7) !== width
      )
        break
      frame = true
    }
    if ([0xffc0, 0xffdb, 0xffc4, 0xffdd].includes(marker))
      parts.push(bytes.slice(i, end))
    else if (
      !strip ||
      !((marker >= 0xffe0 && marker <= 0xffef) || marker === 0xfffe)
    )
      break
    i = end
  }
  throw Error('Header')
}

/** Just past the end marker, or 0 if the scan holds any other segment. */
function scanEnd(bytes: Uint8Array, from: number) {
  for (let i = from; i + 1 < bytes.length; i++) {
    if (bytes[i] !== 0xff) continue
    const next = bytes[i + 1]!
    if (next === 0xd9) return i + 2
    // A stuffed zero or a restart marker is still picture data.
    if (next !== 0 && (next < 0xd0 || next > 0xd7)) return 0
    i++
  }
  return 0
}
