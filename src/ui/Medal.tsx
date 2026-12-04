/** A place from the duels; the first three wear gold, silver and bronze. */
export function Medal({ place }: { place: number }) {
  return <span className={place <= 3 ? `medal medal-${place}` : 'medal-none'}>{place}</span>
}
