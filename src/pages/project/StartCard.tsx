import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { addRequirementsWithRules, deleteProject, loadBundle, updateProject } from '../../db/repo'
import { hasLink, linksIn } from '../../domain/links'
import { isNamed, startNeeded, startSteps, untouched } from '../../domain/start'
import { factsFromUrl } from '../../domain/url-facts'
import { hostOf, normalizeUrl, parsePrice } from '../../domain/values'
import { useI18n } from '../../i18n'
import { useToast } from '../../ui/Dialog'
import { PriorityTag } from '../../ui/Marks'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { CommitInput, CommitTextarea } from '../../ui/inputs'
import { addFromLink, QuickAdd } from './QuickAdd'
import { StartWithAi } from './StartWithAi'
import { shownOf, type ProjectData } from './useProjectData'

/** Closed start cards, per comparison: a convenience of this device, so in its browser storage. */
const closedKey = (projectId: string) => `propario.start-closed.${projectId}`
function readClosed(projectId: string): boolean {
  try {
    return localStorage.getItem(closedKey(projectId)) === '1'
  } catch {
    return false
  }
}

/**
 * Whether the start card shows. Decided when a comparison is opened: something is still missing
 * and the card was not closed here. While one works in it, it stays, so nothing vanishes under
 * one's hands; it goes when closed.
 */
export function useStartCard(data: ProjectData | null | undefined, canEdit: boolean) {
  const [shown, setShown] = useState<{ id: string; open: boolean } | null>(null)
  const id = data?.project.id ?? ''
  if (data && canEdit && shown?.id !== id) {
    setShown({ id, open: !readClosed(id) && startNeeded(startSteps(data.project, data.products)) })
  }
  const close = () => {
    try {
      localStorage.setItem(closedKey(id), '1')
    } catch {
      // Without storage it stays closed until the page is left.
    }
    setShown({ id, open: false })
  }
  return { open: !!data && canEdit && shown?.id === id && shown.open, close }
}

/** Comparisons whose page is shown right now; React may unmount and mount again at once. */
const shownNow = new Set<string>()

/**
 * A comparison made by "New comparison" (`firstName` is the name it got) that is left without
 * anything in it is removed again, so a click by mistake leaves nothing behind. Leaving means
 * closing its start card, going back or going anywhere else. A comparison that existed before
 * is never touched.
 */
export function useDropIfUntouched(data: ProjectData | null | undefined, firstName: string | undefined) {
  const id = data?.project.id
  useEffect(() => {
    if (!id || !firstName) return
    shownNow.add(id)
    return () => {
      shownNow.delete(id)
      // Checked a moment later and as stored, so a name typed just before leaving is saved first
      // and counts; shown again by then means it was not left.
      setTimeout(async () => {
        if (shownNow.has(id)) return
        const b = await loadBundle(id)
        if (b && untouched(b.project, firstName, b.products, b.requirements, b.properties)) await deleteProject(id)
      }, LEAVE_DELAY)
    }
  }, [id, firstName])
  return !!data && !!firstName && untouched(data.project, firstName, data.products, data.requirements, data.properties)
}

/** A budget as typed; none when it is no amount. */
function budgetOf(text: string): number | null {
  const n = parsePrice(text)
  return n !== null && n >= 0 ? n : null
}

/** How long after leaving a new comparison it is checked: enough for a last edit to be stored. */
const LEAVE_DELAY = 300

/**
 * Instead of an empty table: the shortest way to something to swipe. Its name, what one is
 * looking for, in one's own words (the comparison's goal; its links can become products), and how
 * much it may cost; the candidates; and, optionally, what a product must be. Each is the same
 * input as in its own tab. A requirement typed here is a must; with a limit and a number ("Width
 * at most 60 cm") it gets its number field and an automatic check, as the requirements tab would
 * offer. Its other priorities wait in the requirements tab, for whoever needs them.
 */
export function StartCard({ data, onOpen, onClose }: { data: ProjectData; onOpen: (id: string) => void; onClose: () => void }) {
  const { m, fmt } = useI18n()
  const toast = useToast()
  const { project, products, requirements } = data
  const steps = startSteps(project, products)
  /**
   * The comparison as it stands in the fields right now, for the AI: a click straight after typing
   * comes before it is stored, and what could not be saved still stands there.
   */
  const first = useRef<HTMLLIElement>(null)
  const latest = () => {
    const typed = (field: string) => first.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${field}"]`)?.value ?? ''
    return shownOf(
      { ...data, project: { ...project, name: typed('name').trim() || project.name, description: typed('goal'), budget: budgetOf(typed('budget')) } },
      m,
      fmt,
    )
  }
  /** Something says what is wanted: the goal, or at least a name of its own. */
  const described = steps.goal || isNamed(project.name, m.home.newTitle)
  const links = linksIn(project.description).filter((url) => !products.some((p) => hasLink(p, url)))
  const [label, setLabel] = useState('')
  /** The unit of the common criterion chosen last, for a number typed without one. */
  const [unit, setUnit] = useState('')
  const input = useRef<HTMLInputElement>(null)
  /** Nothing written or added yet: the name is the first thing to type (also when started like another). */
  const fresh = !project.description && !products.length

  const addCriterion = async () => {
    const text = label.trim()
    if (!text) return
    // Cleared at once, so what is typed next while this one is saved is kept.
    setLabel('')
    setUnit('')
    await addRequirementsWithRules(project.id, [{ label: text, priority: 'must', unit }])
  }

  const mark = (n: number, done: boolean) => (
    <span className={`start-mark${done ? ' done' : ''}`}>
      {done ? (
        <>
          <Glyph name="check" />
          <span className="sr-only">{m.firstSteps.done}</span>
        </>
      ) : (
        n
      )}
    </span>
  )

  return (
    <section className="start-card" aria-labelledby="start-title">
      <div className="start-head">
        <h2 id="start-title">{m.firstSteps.title}</h2>
        <button type="button" className="icon-btn" aria-label={m.firstSteps.close} title={m.firstSteps.close} onClick={onClose}>
          <Glyph name="close" />
        </button>
      </div>
      <ol className="start-steps">
        <li ref={first}>
          {mark(1, described)}
          <div className="start-body">
            <label className="start-inline start-name">
              <span className="start-label">{m.firstSteps.name}</span>
              <CommitInput
                saves={`${project.id}.name`}
                className="input"
                name="name"
                value={project.name}
                placeholder={m.home.namePlaceholder}
                autoFocus={fresh}
                onFocus={(e) => e.currentTarget.select()}
                onCommit={(v) => v.trim() && updateProject(project.id, { name: v.trim() })}
              />
            </label>
            {/* The ⓘ beside the question, not in its label: writing should not keep the hint open. */}
            <div className="start-field">
              <div className="start-inline">
                <label htmlFor="start-goal" className="start-label">
                  {m.firstSteps.goal}
                </label>
                <InfoTip text={m.firstSteps.goalHint} />
              </div>
              <CommitTextarea
                saves={`${project.id}.description`}
                id="start-goal"
                name="goal"
                className="textarea"
                rows={4}
                value={project.description}
                placeholder={m.firstSteps.goalPlaceholder}
                onCommit={(v) => updateProject(project.id, { description: v })}
              />
            </div>
            {links.length > 0 && (
              <div className="start-links">
                <span className="small muted">{m.firstSteps.links}</span>
                {links.map((url) => (
                  <button key={url} type="button" className="btn sm" title={url} onClick={() => void addFromLink(project.id, normalizeUrl(url), m, toast)}>
                    <Glyph name="plus" /> {m.firstSteps.addLink(factsFromUrl(url).name || hostOf(url))}
                  </button>
                ))}
              </div>
            )}
            <label className="start-inline start-budget">
              <span className="start-label">{m.firstSteps.budget}</span>
              <CommitInput
                saves={`${project.id}.budget`}
                className="input num"
                name="budget"
                inputMode="decimal"
                value={fmt.amount(project.budget)}
                onCommit={(v) => updateProject(project.id, { budget: budgetOf(v) })}
              />
            </label>
            {/* The AI works from what was written; a name is enough. */}
            {described && <StartWithAi data={data} latest={latest} />}
          </div>
        </li>
        <li>
          {mark(2, steps.product)}
          <div className="start-body">
            <div className="start-inline">
              <h3>{m.firstSteps.product}</h3>
              <InfoTip text={m.firstSteps.productHint} />
            </div>
            <QuickAdd data={data} onOpen={onOpen} inline />
          </div>
        </li>
        <li>
          {mark(3, requirements.length > 0)}
          <div className="start-body">
            <div className="start-inline">
              <h3>{m.firstSteps.criteria}</h3>
              <InfoTip text={m.firstSteps.criteriaHint} />
              <span className="start-optional">{m.firstSteps.optional}</span>
            </div>
            {requirements.length > 0 && (
              <ul className="start-reqs">
                {requirements.map((r) => (
                  <li key={r.id}>
                    <PriorityTag p={r.priority} /> {r.label}
                  </li>
                ))}
              </ul>
            )}
            <div className="start-links">
              <span className="small muted">{m.firstSteps.common}</span>
              {m.firstSteps.suggestions.map((s) => {
                const [text, u] = s.split('|')
                return (
                  <button
                    key={text}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setLabel(`${text} `)
                      setUnit(u)
                      input.current?.focus()
                    }}
                  >
                    {text} … {u}
                  </button>
                )
              })}
            </div>
            <form
              className="quick-add"
              onSubmit={(e) => {
                e.preventDefault()
                void addCriterion()
              }}
            >
              <Glyph name="plus" />
              <input
                ref={input}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={m.requirements.labelPlaceholder}
                aria-label={m.field.requirement}
              />
              <button className="btn primary sm" type="submit" disabled={!label.trim()}>
                {m.requirements.add}
              </button>
            </form>
          </div>
        </li>
      </ol>
      {!startNeeded(steps) && (
        <div className="start-finish">
          {/* What the start leads to: going through the candidates. The card is done then; ✕ closes it without. */}
          <Link className="btn primary" to={`/p/${project.id}/swipe`} title={m.swipe.openHint} onClick={onClose}>
            <Glyph name="swipe" /> {m.swipe.open}
          </Link>
        </div>
      )}
    </section>
  )
}
