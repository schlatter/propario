/**
 * What you already have, as a reference in another comparison: the old sideboard with its
 * measurements next to the new candidates, the last tripod's price. A copy, not a link – the
 * comparison it lands in may be shared with people who cannot see the one it came from, and
 * the copy is theirs to see on purpose. It keeps what describes the thing and what was found
 * about it, and leaves behind what belongs to its old comparison: votes, ratings, checks,
 * offers and the purchase (so it is not counted as bought twice). `ownedFrom` names the original.
 */
import type { Product, PropertyDef } from '../db/types'

const key = (p: PropertyDef) => `${p.name.trim().toLowerCase()}\u0000${p.type}\u0000${p.unit.trim().toLowerCase()}`

export function asReference(source: Product, sourceFields: PropertyDef[], targetFields: PropertyDef[]): Partial<Product> {
  // A value comes along when the comparison has a field of the same name, type and unit.
  const target = new Map(targetFields.map((f) => [key(f), f.id]))
  const values: Product['values'] = {}
  for (const f of sourceFields) {
    const to = target.get(key(f))
    const v = source.values?.[f.id]
    if (to && v !== undefined && v !== null && v !== '') values[to] = v
  }
  return {
    brand: source.brand,
    model: source.model,
    productType: source.productType,
    variant: source.variant,
    description: source.description,
    gtin: source.gtin,
    mpn: source.mpn,
    url: source.url,
    imageUrl: source.imageUrl,
    image: source.image,
    images: source.images,
    views: source.views,
    drawing: source.drawing,
    shape: source.shape,
    reviews: source.reviews,
    links: source.links,
    extra: source.extra,
    pros: source.pros,
    cons: source.cons,
    overall: source.overall,
    // What it cost then, where and when.
    price: source.purchase.price ?? source.price,
    priceDate: source.purchase.date || source.priceDate,
    retailer: source.purchase.retailer || source.retailer,
    values,
    ownedFrom: source.id,
  }
}
