/**
 * Whether a picture may be stored and shown: a WebP, JPEG or PNG that says how large it is, no
 * larger than MAX_IMAGE_SIDE, and only one picture.
 *
 * Only headers are read, no pixels. What cannot be read is refused: the app itself sends plain WebP or
 * JPEG of at most 960 px (src/images.ts). Own code instead of a library, because a library reads many
 * more formats, tells only the size, and would be one more dependency that reads files from outside.
 */
export const MAX_IMAGE_SIDE = 2048

type Size = [width: number, height: number]

const READERS: Record<string, (b: Buffer) => Size | null> = {
  'image/webp': webpSize,
  'image/jpeg': jpegSize,
  'image/png': pngSize,
}

export function pictureFits(type: string, bytes: Buffer): boolean {
  const size = Object.hasOwn(READERS, type) ? READERS[type](bytes) : null
  return !!size && size.every((side) => side >= 1 && side <= MAX_IMAGE_SIDE)
}

/** The first chunk, IHDR. No second one, as in a picture inside the picture, and no animation (acTL). */
function pngSize(b: Buffer): Size | null {
  if (b.length < 33 || b.readUInt32BE(8) !== 13 || b.toString('latin1', 12, 16) !== 'IHDR') return null
  if (b.includes('IHDR', 16, 'latin1') || b.includes('acTL', 16, 'latin1')) return null
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

const JPEG_START = Buffer.from([0xff, 0xd8, 0xff])

/** The frame header (SOF0–2), after any other segments. No second picture, such as a preview or a gain map. */
function jpegSize(b: Buffer): Size | null {
  if (b.includes(JPEG_START, 2)) return null
  let at = 2
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null
    const marker = b[at + 1]
    if (marker === 0xff) {
      at++ // a fill byte
      continue
    }
    const length = b.readUInt16BE(at + 2)
    if (marker >= 0xc0 && marker <= 0xc2) return length >= 8 && at + 9 <= b.length ? [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)] : null
    // Before the frame only tables (DHT, DQT, DRI), APP0–15 and a comment; each has a length.
    const known = marker === 0xc4 || marker === 0xdb || marker === 0xdd || (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe
    if (!known || length < 2) return null
    at += 2 + length
  }
  return null
}

/** The picture itself (VP8 or VP8L); with a VP8X header before it, both must say the same size. */
function webpSize(b: Buffer): Size | null {
  let canvas: Size | null = null
  let at = 12
  while (at + 8 <= b.length) {
    const kind = b.toString('latin1', at, at + 4)
    const length = b.readUInt32LE(at + 4)
    const data = b.subarray(at + 8, at + 8 + length)
    if (data.length < length) return null
    if (kind === 'VP8 ' || kind === 'VP8L') {
      const size = kind === 'VP8 ' ? vp8Size(data) : vp8lSize(data)
      return size && (!canvas || (canvas[0] === size[0] && canvas[1] === size[1])) ? size : null
    }
    if (kind === 'VP8X' && at === 12 && length === 10 && !(data[0] & 0x02)) canvas = [data.readUIntLE(4, 3) + 1, data.readUIntLE(7, 3) + 1]
    // Before the picture only its colours and its transparency: no animation (ANIM, ANMF).
    else if (!canvas || (kind !== 'ICCP' && kind !== 'ALPH')) return null
    at += 8 + length + (length % 2)
  }
  return null
}

function vp8Size(d: Buffer): Size | null {
  const key = d.length >= 10 && !(d[0] & 1) && d[3] === 0x9d && d[4] === 0x01 && d[5] === 0x2a
  return key ? [d.readUInt16LE(6) & 0x3fff, d.readUInt16LE(8) & 0x3fff] : null
}

function vp8lSize(d: Buffer): Size | null {
  if (d.length < 5 || d[0] !== 0x2f) return null
  const bits = d.readUInt32LE(1)
  return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]
}
