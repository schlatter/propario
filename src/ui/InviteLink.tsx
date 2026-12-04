import { useI18n } from '../i18n'
import { useToast } from './Dialog'
import { Glyph } from './Glyph'

/** A fresh invitation link, shown this one time, to send on. */
export function InviteLink({ link }: { link: string }) {
  const { m } = useI18n()
  const toast = useToast()
  return (
    <div className="invite-box stack" role="status">
      <p>{m.members.inviteCreated}</p>
      <output className="recovery-key small-key">{link}</output>
      <div>
        <button
          type="button"
          className="btn sm"
          onClick={async () => {
            await navigator.clipboard?.writeText(link)
            toast(m.members.copied)
          }}
        >
          <Glyph name="copy" /> {m.members.copy}
        </button>
      </div>
    </div>
  )
}
