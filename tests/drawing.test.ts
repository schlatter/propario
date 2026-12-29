import { describe, expect, it } from 'vitest'
import { drawingViews, isAnnotation, isDrawn, isInk, objectColor } from '../src/domain/drawing'

/** A white picture; boxes [x0, x1, y0, y1] filled with a colour. */
function picture(w: number, h: number, boxes: [number, number, number, number, [number, number, number]][]) {
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255)
  for (const [x0, x1, y0, y1, c] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) rgba.set([...c, 255], (y * w + x) * 4)
  return rgba
}
const black: [number, number, number] = [30, 30, 30]
const blue: [number, number, number] = [30, 80, 170]

describe('a dimension drawing', () => {
  it('tells product lines from dimension lines by colour', () => {
    expect(isInk(...black)).toBe(true)
    expect(isInk(...blue)).toBe(false)
    expect(isInk(250, 250, 250)).toBe(false)
    expect(isAnnotation(...blue)).toBe(true)
    expect(isAnnotation(...black)).toBe(false)
    // The muted blue of a downscaled IKEA drawing is still a dimension line.
    expect(isInk(75, 99, 120)).toBe(false)
    expect(isAnnotation(75, 99, 120)).toBe(true)
  })

  it('finds the front and the side as IKEA draws them, ignoring the blue dimension lines between', () => {
    // 200 × 100 px: the front 60 px wide, the side 25 px wide, blue lines and a figure around them.
    const rgba = picture(200, 100, [
      [20, 80, 10, 90, black],
      [140, 165, 10, 90, black],
      [20, 80, 2, 4, blue],
      [100, 102, 10, 90, blue],
      [110, 130, 40, 50, blue],
    ])
    const v = drawingViews(rgba, 200, 100)
    expect(v.front).toEqual({ x: 0.1, y: 0.1, w: 0.3, h: 0.8 })
    expect(v.side).toEqual({ x: 0.7, y: 0.1, w: 0.125, h: 0.8 })
  })

  it('gives a drawing of one view as the front, and leaves out small marks', () => {
    const one = picture(100, 100, [
      [10, 60, 5, 95, black],
      [80, 85, 10, 14, black],
    ])
    expect(drawingViews(one, 100, 100)).toEqual({ front: { x: 0.1, y: 0.05, w: 0.5, h: 0.9 }, side: null })
    expect(drawingViews(picture(10, 10, []), 10, 10)).toEqual({ front: null, side: null })
  })

  it('takes no lone tall line for a side view – a dimension line drawn dark', () => {
    const rgba = picture(200, 100, [
      [40, 140, 10, 90, black],
      [20, 22, 10, 90, black],
    ])
    expect(drawingViews(rgba, 200, 100).side).toBeNull()
  })

  it('takes no photo of a room for a drawing, though a front and a side are "found" in it', () => {
    const room = (wall: [number, number, number]) =>
      picture(200, 100, [
        [0, 200, 0, 100, wall],
        [20, 90, 30, 90, [60, 55, 50]],
        [120, 160, 25, 90, [70, 70, 70]],
      ])
    for (const rgba of [room([205, 200, 195]), room([250, 250, 250])]) {
      const v = drawingViews(rgba, 200, 100)
      expect(v.front && v.side).toBeTruthy()
      expect(isDrawn(rgba, 200, 100)).toBe(false)
    }
  })

  it('knows a drawing with a front and a side view, also with more grey than thin lines leave', () => {
    const outline = (x0: number, x1: number): [number, number, number, number, [number, number, number]][] => [
      [x0, x1, 10, 11, black],
      [x0, x1, 89, 90, black],
      [x0, x0 + 1, 10, 90, black],
      [x1 - 1, x1, 10, 90, black],
    ]
    const lines = [...outline(20, 80), ...outline(140, 165)]
    expect(isDrawn(picture(200, 100, lines), 200, 100)).toBe(true)
    const shaded = picture(200, 100, [[21, 79, 60, 88, [200, 200, 200]], ...lines])
    expect(isDrawn(shaded, 200, 100)).toBe(true)
  })

  it('takes the product’s colour from a photo on white', () => {
    const photo = picture(10, 10, [[2, 8, 2, 8, [110, 140, 100]]])
    expect(objectColor(photo)).toEqual([110, 140, 100])
    expect(objectColor(picture(4, 4, []))).toBeNull()
  })
})
