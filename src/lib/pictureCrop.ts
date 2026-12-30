import { formats, header, type Kind } from './pictureFormat'

export async function openPhoto(file: File) {
  if (file.size > 20000000) throw Error()
  const bytes = new Uint8Array(await file.arrayBuffer())
  const data = new DataView(bytes.buffer)
  const tag = (i: number, n = 4) =>
    String.fromCharCode(...bytes.subarray(i, i + n))
  if (file.type === 'image/png' && tag(0, 8) === '\x89PNG\r\n\x1a\n') {
    for (let i = 8; i < bytes.length; i += 8 + data.getUint32(i)) {
      if (tag(i + 4) === 'acTL') throw Error()
    }
  } else if (
    file.type === 'image/webp' &&
    tag(0) === 'RIFF' &&
    tag(8) === 'WEBP'
  ) {
    for (let i = 12; i < bytes.length;) {
      if (
        ['ANIM', 'ANMF'].includes(tag(i)) ||
        (tag(i) === 'VP8X' && bytes[i + 8] & 2)
      )
        throw Error()
      const n = data.getUint32(i + 4, true)
      i += 8 + n + (n % 2)
    }
  } else if (file.type !== 'image/jpeg' || data.getUint16(0) !== 0xffd8)
    throw Error()
  const image = await createImageBitmap(file)
  if (image.width * image.height > 40000000) {
    image.close()
    throw Error()
  }
  return image
}

export function draw(
  canvas: HTMLCanvasElement,
  image: ImageBitmap,
  kind: Kind,
  x: number,
  y: number,
  zoom: number,
) {
  const [w, h] = formats[kind]
  canvas.width = w
  canvas.height = h
  const scale = Math.max(w / image.width, h / image.height) * zoom
  const cw = w / scale,
    ch = h / scale
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(
    image,
    ((image.width - cw) * x) / 100,
    ((image.height - ch) * y) / 100,
    cw,
    ch,
    0,
    0,
    w,
    h,
  )
  return [(image.width * scale) / w - 1, (image.height * scale) / h - 1]
}

export async function exportPicture(canvas: HTMLCanvasElement, kind: Kind) {
  for (const quality of [0.92, 0.85, 0.75, 0.65, 0.5, 0.35, 0.2]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    )
    if (blob && blob.size <= formats[kind][2]) {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      return new Blob(header(bytes, kind, true), { type: 'image/jpeg' })
    }
  }
  throw Error()
}
