import { createContext, useContext, useEffect, useState } from 'react'
import type { Product } from '../db/types'
import { isPicture, productImage } from '../images'

/** All pictures of a product, the main one first. */
export const picturesOf = (p: Product) => [productImage(p), ...(p.images ?? []).filter(isPicture)].filter((x): x is string => !!x)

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
