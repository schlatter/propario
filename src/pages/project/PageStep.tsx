import { useI18n } from '../../i18n'
import { BookmarkButtons } from '../../ui/Bookmark'
import { Modal } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'

/** What to do on the shop page: with a mouse the bookmarks bar, on a phone the address bar. */
function How() {
  const { m } = useI18n()
  return (
    <>
      <p className="small fine-only">{m.pageStep.how}</p>
      <p className="small coarse-only">{m.pageStep.howTouch}</p>
    </>
  )
}

function OpenPage({ href, plain }: { href: string; plain?: boolean }) {
  const { m } = useI18n()
  return (
    <a className={plain ? 'btn' : 'btn primary'} href={href} target="_blank" rel="noopener noreferrer">
      <Glyph name="out" /> {m.common.openLink}
    </a>
  )
}

/**
 * In the picture's place while picture and price are missing: the server could not read the shop
 * page, the person's own browser can, with the "Add to Propario" bookmark (src/page-reader.js).
 * For a LEGO set Brickset is one click away and comes first.
 */
export function PageStep({ href, refused, onSetup, onBrickset }: { href: string; refused: boolean; onSetup: () => void; onBrickset?: () => void }) {
  const { m } = useI18n()
  return (
    <div className="page-step">
      <b>{refused ? m.pageStep.refused : m.pageStep.missing}</b>
      {onBrickset && (
        <button type="button" className="btn primary" title={m.lego.hint} onClick={onBrickset}>
          <Glyph name="brick" /> {m.lego.button}
        </button>
      )}
      <How />
      <OpenPage href={href} plain={!!onBrickset} />
      <button type="button" className="link-btn" onClick={onSetup}>
        {m.pageStep.setup}
      </button>
    </div>
  )
}

/** The two steps, the bookmark first; with `renew` it takes the place of an older one. Outside the picture's box, which takes whatever is dragged over it. */
export function BookmarkSetup({ href, open, onClose, renew }: { href: string; open: boolean; onClose: () => void; renew?: boolean }) {
  const { m } = useI18n()
  return (
    <Modal open={open} onClose={onClose} labelledBy="page-step-title">
      <div className="dialog page-setup">
        <div className="dialog-head">
          {/* The first focus: on the ⓘ it would open its text over the steps. React sets no `autofocus` attribute itself. */}
          <h2 id="page-step-title" tabIndex={-1} ref={(h) => h?.setAttribute('autofocus', '')}>
            {m.pageStep.setup}
          </h2>
          <InfoTip text={m.bookmark.hint} />
        </div>
        <ol className="page-steps">
          <li>
            <p className="small fine-only">{renew ? m.pageStep.again : m.pageStep.once}</p>
            <p className="small coarse-only">{renew ? m.pageStep.againTouch : m.pageStep.onceTouch}</p>
            <BookmarkButtons renew={renew} />
          </li>
          <li>
            <How />
            <div className="row">
              <OpenPage href={href} />
            </div>
          </li>
        </ol>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {m.common.close}
          </button>
        </div>
      </div>
    </Modal>
  )
}
