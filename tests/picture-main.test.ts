import { describe, expect, it } from 'vitest'
import { makeProduct } from '../src/db/factories'
import { mainOf, usedIn3D, usesOf } from '../src/ui/pictures'

const path = (n: number) => `/api/images/00000000-0000-4000-8000-00000000000${n}`
const [a, b, c] = [path(1), path(2), path(3)]
const p = { ...makeProduct('project'), image: a, images: [b, c] }

describe('what a picture is', () => {
  it('names the main picture only when all are there: the first may be another one until then', () => {
    expect(mainOf(p, ['A', 'B', 'C'])).toBe('A')
    expect(mainOf(p, [undefined, 'B', 'C'])).toBeNull()
    expect(mainOf(p, ['B', 'C'])).toBeNull()
  })

  it('says for 3D also when only a view of the drawing is used', () => {
    const crop = { x: 0, y: 0, w: 1, h: 1 }
    const drawn = { ...p, drawing: { src: b, front: crop, side: null } }
    expect(usesOf(drawn, b)).toEqual(['drawing'])
    expect(usedIn3D(drawn, b)).toBe(true)
    expect(usedIn3D({ ...drawn, drawing: { src: b, front: null, side: null } }, b)).toBe(false)
    expect(usesOf({ ...p, views: { front: { src: a, crop } } }, a)).toEqual(['model'])
  })
})
