import { useRef, useState } from 'react'
import { db } from '../../db/db'
import { addProduct, updateProject } from '../../db/repo'
import { filledLabels, productName } from '../../domain/display'
import { hasLink, withoutTracking } from '../../domain/links'
import type { SharedNames } from '../../domain/shared-page'
import { hostOf, looksLikeUrl, normalizeUrl } from '../../domain/values'
import { useI18n } from '../../i18n'
import { ImageError, loadProductImage } from '../../images'
import { useToast } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { Menu } from '../../ui/Menu'
import type { ProjectData } from './useProjectData'
import type { Messages } from '../../i18n/en'
import { usePageUpdate } from './usePageUpdate'

/**
 * Adding a product: type a name ("Brand Model" is split when the brand is known) or paste a
 * link (opens the new product and fetches its picture). As a button in the toolbar, `floating` as
 * a round + next to "Find and ask", or inline while the comparison has no products yet.
 */
export function QuickAdd({
  data,
  onOpen,
  inline = false,
  floating = false,
}: {
  data: ProjectData
  onOpen: (id: string) => void
  inline?: boolean
  floating?: boolean
}) {
  const { m } = useI18n()
  if (inline) return <QuickAddForm data={data} onOpen={onOpen} />
  return (
    <Menu
      label={m.project.addProduct}
      className={`btn sm primary quick-add-btn${floating ? ' round' : ''}`}
      listClassName="quick-add-pop"
      trigger={
        <>
          <Glyph name="plus" /> {!floating && m.project.addShort}
        </>
      }
    >
      {(close) => (
        <QuickAddForm
          data={data}
          autoFocus
          onOpen={(id) => {
            close()
            onOpen(id)
          }}
        />
      )}
    </Menu>
  )
}

/**
 * A product from its shop link: added at once, its page read in the background for picture,
 * price and dimensions (only empty fields are filled). Failures are said, never swallowed; with
 * `quiet`, only failures are. `opens`: its details open next and say themselves that the shop
 * refused (PageStep.tsx). `shared` is what it was shared as, used when the page names none.
 */
export async function addFromLink(
  projectId: string,
  link: string,
  m: Messages,
  toast: (text: string) => void,
  { quiet = false, opens = false, shared }: { quiet?: boolean; opens?: boolean; shared?: SharedNames } = {},
): Promise<string> {
  const url = withoutTracking(link)
  const created = await addProduct(projectId, { url, retailer: hostOf(url) })
  // A short link shows only once it was followed that its product is already here.
  const twin = async () => {
    const all = await db.products.where('projectId').equals(projectId).toArray()
    const now = all.find((p) => p.id === created.id)
    return !!now && now.url !== created.url && all.some((p) => p.id !== now.id && hasLink(p, now.url))
  }
  void loadProductImage(created, undefined, undefined, shared)
    .then(async (r) => {
      if (await twin()) toast(m.pageImport.twice)
      else if (!quiet && r.filled.length) toast(m.pageImport.filled(filledLabels(r.filled, m)))
    })
    // Never silent: say why nothing came, and what the address gave instead.
    .catch(async (e) => {
      if (await twin()) return toast(m.pageImport.twice)
      const filled = e instanceof ImageError && e.filled?.length ? m.pageImport.fromAddress(filledLabels(e.filled, m)) : ''
      if (opens && e instanceof ImageError && e.code === 'blocked') return void (filled && toast(filled))
      const why = e instanceof ImageError ? m.image.error[e.code] : m.image.error.failed
      toast([`${hostOf(url)}: ${why}`, filled].filter(Boolean).join(' '))
    })
  return created.id
}

function QuickAddForm({ data, onOpen, autoFocus }: { data: ProjectData; onOpen: (id: string) => void; autoFocus?: boolean }) {
  const { m } = useI18n()
  const { project, products } = data
  const [text, setText] = useState('')
  const [added, setAdded] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  const toast = useToast()
  const pageUpdate = usePageUpdate(data.properties)
  const knownBrands = [...new Set(products.map((p) => p.brand.trim()).filter(Boolean))]

  const submit = async () => {
    const value = text.trim()
    if (!value) return
    if (looksLikeUrl(value)) {
      const url = normalizeUrl(value)
      // The same page again: no second entry – offer what the page adds to the existing one.
      const existing = products.find((x) => hasLink(x, url))
      if (existing) {
        setText('')
        onOpen(existing.id)
        const name = productName(existing, hostOf(url))
        void pageUpdate(existing, { title: m.pageUpdate.duplicateTitle(name), text: m.pageUpdate.duplicateText })
        return
      }
      const createdId = await addFromLink(project.id, url, m, toast, { opens: true })
      setText('')
      onOpen(createdId)
    } else {
      const brand = knownBrands.find((b) => value.toLowerCase().startsWith(`${b.toLowerCase()} `))
      await addProduct(project.id, brand ? { brand, model: value.slice(brand.length).trim() } : { model: value })
      setText('')
      setAdded(value)
      ref.current?.focus()
    }
    if (project.status === 'research' && products.length >= 1) void updateProject(project.id, { status: 'comparing' })
  }

  return (
    <form
      className="quick-add"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Glyph name="plus" />
      <input
        ref={ref}
        value={text}
        autoFocus={autoFocus}
        onChange={(e) => setText(e.target.value)}
        placeholder={m.project.addPlaceholder}
        aria-label={m.project.addPlaceholder}
      />
      <button className="btn primary sm" type="submit" disabled={!text.trim()}>
        {m.common.add}
      </button>
      {added && (
        <span className="sr-only" role="status">
          {m.project.added(added)}
        </span>
      )}
    </form>
  )
}
