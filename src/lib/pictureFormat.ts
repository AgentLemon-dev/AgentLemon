export const formats = {
  photo: [512, 512, 200000],
  banner: [1600, 500, 500000],
} as const
export type Kind = keyof typeof formats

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
    if (marker === 0xffda && frame) return [...parts, bytes.slice(i)]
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
