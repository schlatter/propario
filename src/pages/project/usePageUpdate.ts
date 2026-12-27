/**
 * "Update from the shop page" for one product: read the page, show what would change, take it
 * after a yes. Used by the details, and when a link that is already there is added again.
 * With `set`, a LEGO set number, the set's page (and parts list) at Brickset is read instead of the product's own.
 */
import { db } from '../../db/db'
import { addLegoFields } from '../../db/repo'
import type { Product, PropertyDef } from '../../db/types'
import { describePlan, filledLabels, formatValue } from '../../domain/display'
import { withCalculated } from '../../domain/formula'
import { bricksetUrl, LEGO_FIELDS, legoField, makeLegoFields, missingLegoFields } from '../../domain/lego'
import { planFacts } from '../../domain/page-import'
import { furtherCandidates } from '../../domain/pictures'
import { useI18n } from '../../i18n'
import { applyProductPage, ImageError, readProductPage, readSetFigures, whileReading } from '../../images'
import { figuresText } from '../../shared/set-figures.ts'
import { useConfirm, useToast } from '../../ui/Dialog'

export function usePageUpdate(properties: PropertyDef[]) {
  const { m, fmt } = useI18n()
  const confirm = useConfirm()
  const toast = useToast()
  return async (product: Product, opts: { title?: string; text?: string; set?: string } = {}) => {
    const { set } = opts
    // The first set brings the LEGO fields along; once one is there, what someone removed stays removed.
    const first = missingLegoFields(properties).length === LEGO_FIELDS.length
    const added = set && first ? makeLegoFields(product.projectId, properties, m.lego.field) : []
    let page: Awaited<ReturnType<typeof readProductPage>>
    let unread = false
    try {
      page = await whileReading(product.id, async () => {
        if (!set) return readProductPage(product.url)
        // Other figures stand in the set's parts list only: read when a field waits for them.
        const waits = [...properties, ...added].some((p) => legoField(p.name) === 'figures' && !product.values?.[p.id])
        const [read, figures] = await Promise.all([readProductPage(bricksetUrl(set)), waits ? readSetFigures(set) : []])
        unread = !figures
        const value = figuresText(figures ?? [], m.lego.figure)
        return value ? { ...read, facts: { ...read.facts, specs: [...(read.facts.specs ?? []), { name: m.lego.field.figures, value }] } } : read
      })
    } catch (e) {
      const code = e instanceof ImageError ? e.code : 'failed'
      if (set && code === 'not-found') return toast(m.lego.notFound(set))
      // The other texts speak of a shop or a picture.
      if (set && ['blocked', 'timeout', 'failed'].includes(code)) return toast(m.lego.refused(set))
      toast(m.image.error[code])
      return
    }
    const current = (await db.products.get(product.id)) ?? product
    const plan = planFacts(current, page.facts, [...properties, ...added], { refreshPrice: true, newOptions: !!set })
    const lines = describePlan(current, plan, properties, m, fmt)
    const [after] = withCalculated([{ ...current, ...plan.patch, values: { ...current.values, ...plan.patch.values } }], added)
    for (const prop of added) {
      const value = formatValue(prop, after.values[prop.id], m, fmt)
      lines.push(`${prop.name}: ${value || (unread && legoField(prop.name) === 'figures' ? m.lego.notRead : m.lego.notStated)} (${m.pageUpdate.newField})`)
    }
    if (!current.image && page.blob) lines.push(m.field.image)
    // A product without further pictures gets one from the page's gallery (a dimension drawing if there is one).
    if (!current.images?.length && furtherCandidates(page.facts.images ?? [], page.source ?? '').others.length) lines.push(m.pageUpdate.furtherPicture)
    if (!lines.length) {
      if (set) toast(unread ? m.lego.refused(set) : m.lego.nothing(set))
      else toast(opts.title ? `${opts.title} – ${m.pageUpdate.nothing}` : m.pageUpdate.nothing)
      return
    }
    const ok = await confirm({
      title: set ? m.lego.title : (opts.title ?? m.pageUpdate.title),
      text: set ? m.lego.text(set, page.facts.name ?? '') : (opts.text ?? m.pageUpdate.text),
      items: lines,
      confirmLabel: m.pageUpdate.apply,
      cancelLabel: m.pageUpdate.keep,
    })
    if (!ok) return
    if (added.length) await addLegoFields(product.projectId)
    const filled = await applyProductPage(current, page, { newOptions: !!set })
    toast((set ? m.lego.filled : m.pageImport.filled)(filledLabels(filled, m)))
  }
}
