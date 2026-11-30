/**
 * Moving a product into another comparison: it arrives there as a new record and leaves the old
 * one. Everything written about it comes along – facts, pictures, offers, reviews, comments,
 * ratings, the purchase. What belongs to the old comparison stays behind: the requirement checks
 * (its requirements stay there) and the marks of its people – verdicts and stars, keyed by
 * account, and the places from duels – since the new comparison may be shared with others.
 * Values go into fields of the same name, type and unit; a value without such a field is kept
 * under _More_ (`extra`) with its field's name, so nothing is lost.
 */
import type { Product, PropertyDef } from '../db/types'
import { carryValues } from './owned'

export function asMoved(source: Product, sourceFields: PropertyDef[], targetFields: PropertyDef[]): Partial<Product> {
  const {
    id: _id,
    projectId: _projectId,
    order: _order,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    votes: _votes,
    favorites: _favorites,
    favorite: _favorite,
    favoriteRank: _favoriteRank,
    checks: _checks,
    values: _values,
    ...rest
  } = source
  const { values, left } = carryValues(source, sourceFields, targetFields)
  const extra = { ...(source.extra ?? {}) }
  for (const { field, value } of left) {
    const name = field.unit.trim() ? `${field.name.trim()} (${field.unit.trim()})` : field.name.trim()
    let k = name
    for (let i = 2; k in extra && extra[k] !== String(value); i++) k = `${name} ${i}`
    extra[k] = String(value)
  }
  // A star from before stars were personal (0.12) also stays behind.
  return { ...rest, candidate: source.candidate === 'favorite' ? 'checked' : source.candidate, values, extra }
}
