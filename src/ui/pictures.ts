import { createContext, useContext, useEffect, useState } from 'react'
import type { Product } from '../db/types'
import { drawingLast, viewsOf } from '../domain/pictures'
import { isPicture, productImage } from '../images'

/** All pictures of a product, the main one first, its dimension drawing last. */
export const picturesOf = (p: Product) =>
  drawingLast(
    [productImage(p), ...(p.images ?? []).filter(isPicture)].filter((x): x is string => !!x),
    p.drawing?.src,
  )

/** What a picture is used for beside being the main one: the dimension drawing, a photo in 3D. */
export type PictureUse = 'drawing' | 'model'
export const usesOf = (p: Product, path: string): PictureUse[] => [
  ...(p.drawing?.src === path ? (['drawing'] as const) : []),
  ...(viewsOf(p.views, path).length ? (['model'] as const) : []),
]

/** Whether 3D takes something from it: a photo marked for a side, or the drawing's front or side view. */
export const usedIn3D = (p: Product, path: string) => viewsOf(p.views, path).length > 0 || (p.drawing?.src === path && !!(p.drawing.front || p.drawing.side))

/** The main one among the pictures shown; none while one is still on its way or missing: the first may be another then. */
export const mainOf = (p: Product, shown: (string | undefined)[]) => (shown.length === picturesOf(p).length ? shown[0] : undefined) ?? null

/**
 * Where pictures come from when an <img> cannot fetch them itself: a guest's need the link's token in
 * a header (src/pages/Guest.tsx). Gives an address to show, or null when there is none to be had.
 */
export const PictureSource = createContext<((path: string) => Promise<string | null>) | null>(null)

/** A product's pictures to show; undefined for one still on its way. */
export function usePictures(p: Product | null | undefined): (string | undefined)[] {
  const load = useContext(PictureSource)
  const [loaded, setLoaded] = useState<Record<string, string | null>>({})
  const paths = p ? picturesOf(p) : []
  const wanted = paths.join()
  useEffect(() => {
    if (!load || !wanted) return
    let left = false
    for (const path of wanted.split(',')) void load(path).then((url) => !left && setLoaded((x) => ({ ...x, [path]: url })))
    return () => {
      left = true
    }
  }, [load, wanted])
  return load ? paths.map((path) => loaded[path]).filter((x) => x !== null) : paths
}
