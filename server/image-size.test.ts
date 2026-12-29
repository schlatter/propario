// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { MAX_IMAGE_SIDE, pictureFits } from './image-size.ts'

/** 5 × 3 px, made by a browser's canvas as the app does it (src/images.ts). */
const MADE = {
  lossy: [
    'image/webp',
    'UklGRjoCAABXRUJQVlA4WAoAAAAwAAAABAAAAgAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZBTFBIDAAAAAEPMP8REWI+IvofA1ZQOCA4AAAAMAIAnQEqBQADAAEAHiWQAnRrgMEA9f8FPAAA/vAb1a770PrLT9dvJPKvf6G/6xWwuVe/0AAAAAA=',
  ],
  transparent: [
    'image/webp',
    'UklGRjgCAABXRUJQVlA4WAoAAAAwAAAABAAAAgAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZBTFBIDAAAAAEPMIAREWI+IvofA1ZQOCA2AAAAEAIAnQEqBQADAAEAHiWYAnRrgMEA9f8EgAD+9L7rjGSoMwqt/Xb4d0NL+xv+sV1T0NL+wAAA',
  ],
  lossless: [
    'image/webp',
    'UklGRgICAABXRUJQVlA4WAoAAAAwAAAABAAAAgAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDhMFAAAAC8EgAAQDzAzwzwz8x/wmI+I/scA',
  ],
  jpeg: [
    'image/jpeg',
    '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAUEBAQEAwUEBAQGBQUGCA0ICAcHCBALDAkNExAUExIQEhIUFx0ZFBYcFhISGiMaHB4fISEhFBkkJyQgJh0gISD/2wBDAQUGBggHCA8ICA8gFRIVICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICD/wAARCAADAAUDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAaEAEAAQUAAAAAAAAAAAAAAAAAAwYWVaPS/8QAFQEBAQAAAAAAAAAAAAAAAAAAAwT/xAAfEQAAAwkAAAAAAAAAAAAAAAAAAQIDBBMVUlORktH/2gAMAwEAAhEDEQA/AJZv6rctoi5AFBZ0lgXzJ8vK2Po//9k=',
  ],
} as const

const text = (s: string) => Buffer.from(s, 'latin1')
const be = (size: number, n: number) => (size === 2 ? Buffer.from([n >> 8, n & 255]) : Buffer.from([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]))
const le = (size: number, n: number) => Buffer.from(Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255))

// Headers only: the reader looks at no pixels.
const chunk = (type: string, data: Buffer) => Buffer.concat([be(4, data.length), text(type), data, be(4, 0)])
const ihdr = (w: number, h: number) => chunk('IHDR', Buffer.concat([be(4, w), be(4, h), Buffer.from([1, 0, 0, 0, 0])]))
const png = (w: number, h: number, ...more: Buffer[]) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), ihdr(w, h), ...more])

const segment = (marker: number, data: Buffer) => Buffer.concat([Buffer.from([0xff, marker]), be(2, data.length + 2), data])
const frame = (w: number, h: number, marker = 0xc0) => segment(marker, Buffer.concat([Buffer.from([8]), be(2, h), be(2, w), Buffer.from([1, 1, 0x11, 0])]))
const jpeg = (...parts: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), ...parts])
const app0 = segment(0xe0, text('JFIF\0'))

const riff = (kind: string, data: Buffer) => Buffer.concat([text(kind), le(4, data.length), data, Buffer.alloc(data.length % 2)])
const webp = (...chunks: Buffer[]) => Buffer.concat([text('RIFF'), le(4, 4 + Buffer.concat(chunks).length), text('WEBP'), ...chunks])
const vp8 = (w: number, h: number) => riff('VP8 ', Buffer.concat([Buffer.from([0x10, 0, 0, 0x9d, 1, 0x2a]), le(2, w), le(2, h)]))
const vp8l = (w: number, h: number) => riff('VP8L', Buffer.concat([Buffer.from([0x2f]), le(4, (w - 1) | ((h - 1) << 14)), Buffer.alloc(1)]))
const vp8x = (w: number, h: number, flags = 0) => riff('VP8X', Buffer.concat([Buffer.from([flags, 0, 0, 0]), le(3, w - 1), le(3, h - 1)]))

const KINDS: [name: string, type: string, make: (w: number, h: number) => Buffer][] = [
  ['PNG', 'image/png', png],
  ['JPEG', 'image/jpeg', (w, h) => jpeg(app0, frame(w, h))],
  ['progressive JPEG', 'image/jpeg', (w, h) => jpeg(app0, frame(w, h, 0xc2))],
  ['WebP, lossy', 'image/webp', (w, h) => webp(vp8(w, h))],
  ['WebP, lossless', 'image/webp', (w, h) => webp(vp8l(w, h))],
  ['WebP, extended', 'image/webp', (w, h) => webp(vp8x(w, h, 0x30), riff('ICCP', Buffer.alloc(3)), riff('ALPH', Buffer.alloc(5)), vp8(w, h))],
]

describe('the size a picture says it has', () => {
  it.each(Object.entries(MADE))('takes what a browser makes: %s', (_, [type, data]) => {
    expect(pictureFits(type, Buffer.from(data, 'base64'))).toBe(true)
  })

  it.each(KINDS)('%s: up to the limit on each side, not above', (_, type, make) => {
    const max = MAX_IMAGE_SIDE
    for (const [w, h] of [
      [1, 1],
      [max, max],
      [1, max],
      [max, 1],
    ])
      expect(pictureFits(type, make(w, h)), `${w} × ${h}`).toBe(true)
    for (const [w, h] of [
      [max + 1, 1],
      [1, max + 1],
      [16383, 16383],
    ])
      expect(pictureFits(type, make(w, h)), `${w} × ${h}`).toBe(false)
  })

  it.each(KINDS)('%s: refuses a header cut off anywhere', (_, type, make) => {
    const whole = make(40, 30)
    // A JPEG's size stands before the end of its frame header; the rest is the decoder's to miss.
    const needed = type === 'image/jpeg' ? whole.length - 4 : whole.length
    for (let n = 0; n < needed; n++) expect(pictureFits(type, whole.subarray(0, n)), `${n} bytes`).toBe(false)
  })

  it('refuses no size at all, and one too large for a signed number', () => {
    for (const [w, h] of [
      [0, 5],
      [5, 0],
      [0xffffffff, 5],
    ])
      expect(pictureFits('image/png', png(w, h))).toBe(false)
    for (const [w, h] of [
      [0, 5],
      [5, 0],
    ]) {
      expect(pictureFits('image/jpeg', jpeg(frame(w, h)))).toBe(false)
      expect(pictureFits('image/webp', webp(vp8(w, h)))).toBe(false)
    }
  })

  it('PNG: refuses another header first, a second one and an animation', () => {
    const lying = png(40, 30)
    lying.writeUInt32BE(12, 8)
    expect(pictureFits('image/png', lying)).toBe(false)
    expect(pictureFits('image/png', png(40, 30, ihdr(9000, 9000)))).toBe(false)
    expect(pictureFits('image/png', png(40, 30, chunk('acTL', Buffer.alloc(8))))).toBe(false)
  })

  it('JPEG: reads past other segments, whatever they hold, and fill bytes', () => {
    const decoy = segment(0xe1, frame(9000, 9000))
    expect(pictureFits('image/jpeg', jpeg(app0, decoy, Buffer.from([0xff, 0xff]), frame(40, 30)))).toBe(true)
  })

  it('JPEG: refuses false lengths, no frame before the pixels, other frames and a second picture', () => {
    const small = frame(40, 30)
    const bad = {
      'length 0': jpeg(Buffer.from([0xff, 0xe0, 0, 0]), small),
      'length 1': jpeg(Buffer.from([0xff, 0xe0, 0, 1]), small),
      'past the end': jpeg(Buffer.from([0xff, 0xe0, 0xff, 0xff]), small),
      'pixels first': jpeg(segment(0xda, Buffer.alloc(6)), small),
      'end first': jpeg(Buffer.from([0xff, 0xd9]), small),
      lossless: jpeg(frame(40, 30, 0xc3)),
      'no marker': jpeg(Buffer.from([0, 0, 0, 0]), small),
      'only fill bytes': jpeg(Buffer.alloc(5000, 0xff)),
      'a second picture': jpeg(small, jpeg(app0, frame(9000, 9000))),
      'a preview inside': jpeg(segment(0xe1, jpeg(app0, frame(9000, 9000))), small),
    }
    for (const [name, bytes] of Object.entries(bad)) expect(pictureFits('image/jpeg', bytes), name).toBe(false)
  })

  it('WebP: refuses two sizes that differ, animations and false lengths', () => {
    const past = webp(vp8(40, 30))
    past.writeUInt32LE(0xffffffff, 16)
    const bad = {
      'larger inside': webp(vp8x(40, 30), vp8(9000, 9000)),
      'smaller inside': webp(vp8x(9000, 9000), vp8(40, 30)),
      'marked as animated': webp(vp8x(40, 30, 2), vp8(40, 30)),
      'frames of an animation': webp(vp8x(40, 30), riff('ANMF', Buffer.alloc(16)), vp8(40, 30)),
      'a second canvas': webp(vp8x(40, 30), vp8x(40, 30), vp8(40, 30)),
      'no picture': webp(vp8x(40, 30)),
      'past the end': past,
      'something else first': webp(riff('JUNK', Buffer.alloc(4)), vp8(40, 30)),
    }
    for (const [name, bytes] of Object.entries(bad)) expect(pictureFits('image/webp', bytes), name).toBe(false)
  })

  it('refuses any other type', () => {
    for (const type of ['image/gif', 'toString', '']) expect(pictureFits(type, png(1, 1))).toBe(false)
  })
})
