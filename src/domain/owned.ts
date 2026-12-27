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

/**
 * A product's values for another comparison: a value comes along when that comparison has a field
 * of the same name, type and unit (any case). The rest is returned apart, by the field it was in.
 */
export function carryValues(
  source: Product,
  sourceFields: PropertyDef[],
  targetFields: PropertyDef[],
): { values: Product['values']; left: { field: PropertyDef; value: NonNullable<Product['values'][string]> }[] } {
  const target = new Map(targetFields.filter((f) => !f.formula).map((f) => [key(f), f.id]))
  const values: Product['values'] = {}
  const left: { field: PropertyDef; value: NonNullable<Product['values'][string]> }[] = []
  for (const f of sourceFields) {
    const to = target.get(key(f))
    const v = source.values?.[f.id]
    if (v === undefined || v === null || v === '') continue
    if (to) values[to] = v
    else left.push({ field: f, value: v })
  }
  return { values, left }
}

export function asReference(source: Product, sourceFields: PropertyDef[], targetFields: PropertyDef[]): Partial<Product> {
  const { values } = carryValues(source, sourceFields, targetFields)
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
