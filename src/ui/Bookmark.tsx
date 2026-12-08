/**
 * The "Add to Propario" bookmark, to drag to the bookmarks bar or – on a phone – to copy into a
 * bookmark's address. What it does on a shop page is src/page-reader.js.
 */
import { bookmarklet } from '../domain/shared-page'
import { useI18n } from '../i18n'
import reader from '../page-reader.js?raw'
import { BASE } from '../site'
import { useToast } from './Dialog'
import { Glyph } from './Glyph'
import { InfoTip } from './InfoTip'

export function BookmarkSection() {
  const { m } = useI18n()
  const toast = useToast()
  const code = bookmarklet(reader, `${location.origin}${BASE}share`)
  return (
    <section className="panel stack">
      <h2>
        {m.bookmark.title} <InfoTip text={m.bookmark.hint} />
      </h2>
      {/* A phone cannot drag: it only gets what it can do. */}
      <p className="muted small fine-only">{m.bookmark.how}</p>
      <p className="muted small coarse-only">{m.bookmark.howTouch}</p>
      <div className="row">
        {/* React replaces javascript: addresses, so this one is set on the element itself. */}
        <a
          className="btn fine-only"
          ref={(a) => a?.setAttribute('href', code)}
          onClick={(e) => {
            e.preventDefault()
            toast(m.bookmark.drag)
          }}
        >
          {m.bookmark.link}
        </a>
        <button
          type="button"
          className="btn"
          onClick={() =>
            navigator.clipboard?.writeText(code).then(
              () => toast(m.bookmark.copied),
              () => toast(m.ai.failed),
            )
          }
        >
          <Glyph name="copy" /> {m.bookmark.copy}
        </button>
      </div>
    </section>
  )
}
