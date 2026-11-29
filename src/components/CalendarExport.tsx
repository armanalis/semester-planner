import { Copy, Download, Link2, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useT } from '../lib/i18n'
import { downloadCalendar } from '../lib/icsExport'
import { calendarLink, useSync } from '../lib/sync'
import { useUI } from '../lib/ui'
import { pickData, usePlanner } from '../store'
import { Dialog } from './ui'

/** "Export to calendar": a link calendar apps keep in step (needs sync), or a one-off .ics file. */
export function CalendarExport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useT()
  const code = useSync((s) => s.code)
  const openSync = useUI((s) => s.openSync)
  const [done, setDone] = useState(false)
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  const make = async (rotate = false) => {
    setError('')
    try {
      setLink(await calendarLink(lang, rotate))
      setCopied(false)
    } catch (e) {
      setError(t('syncError', { error: (e as Error).message }))
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        setDone(false)
        onClose()
      }}
      title={t('exportTitle')}
      wide
    >
      <p className="text-sm text-ink-soft">{t('exportIntro')}</p>

      <section className="mt-5">
        <h3 className="font-semibold">{t('calLinkTitle')}</h3>
        <p className="mt-1 text-sm text-ink-soft">{t('calLinkIntro')}</p>
        {!code ? (
          <button
            className="btn btn-outline mt-3"
            onClick={() => {
              onClose()
              openSync()
            }}
          >
            {t('calLinkNeedSync')}
          </button>
        ) : !link ? (
          <button className="btn btn-primary mt-3" data-autofocus onClick={() => make()}>
            <Link2 size={16} /> {t('calLinkMake')}
          </button>
        ) : (
          <div className="mt-3 space-y-2">
            <div className="flex gap-2">
              <input className="field min-w-0 flex-1 font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
              <button
                className="btn btn-outline"
                onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}
              >
                <Copy size={15} /> {copied ? t('copied') : t('copy')}
              </button>
            </div>
            <a className="btn btn-primary" href={link.replace(/^https?:/, 'webcal:')}>
              {t('calLinkApple')}
            </a>
            <p className="text-sm text-ink-soft">{t('calLinkGoogle')}</p>
            <button className="btn btn-quiet -ml-3 text-sm" onClick={() => make(true)}>
              <RefreshCw size={14} /> {t('calLinkRotate')}
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      </section>

      <section className="mt-6 border-t border-rule pt-5">
        <h3 className="font-semibold">{t('calFileTitle')}</h3>
        <button
          className="btn btn-outline mt-3"
          onClick={() => {
            downloadCalendar(pickData(usePlanner.getState()), lang)
            setDone(true)
          }}
        >
          <Download size={16} /> {t('exportDownload')}
        </button>
        {done && <p className="mt-2 text-sm font-semibold text-pen">{t('exportDone')}</p>}
        <div className="mt-3 space-y-2 text-sm">
          <p className="text-ink-soft">
            <span className="font-semibold text-ink">Google Calendar: </span>
            {t('exportGoogle')}
          </p>
          <p className="text-ink-soft">
            <span className="font-semibold text-ink">Apple Calendar: </span>
            {t('exportApple')}
          </p>
          <p className="text-xs text-ink-faint">{t('exportNote')}</p>
        </div>
      </section>
    </Dialog>
  )
}
