import { Bell, BellOff, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '../lib/i18n'
import { currentSubscription, disableReminders, enableReminders, reminderSupport } from '../lib/reminders'
import { useSync } from '../lib/sync'
import { useUI } from '../lib/ui'
import { Dialog } from './ui'

/** Morning reminder settings: today's classes, study blocks, deadlines and exams as a notification. */
export function RemindersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useT()
  const code = useSync((s) => s.code)
  const openSync = useUI((s) => s.openSync)
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const support = open ? reminderSupport() : 'ok'

  useEffect(() => {
    if (!open) return
    let live = true
    currentSubscription().then((s) => live && setOn(!!s))
    return () => {
      live = false
    }
  }, [open])

  const run = async (fn: () => Promise<void>, next: boolean) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      setOn(next)
    } catch (e) {
      const k = (e as Error).message
      setError(
        k === 'denied' ? t('remindersDenied') : k === 'need_sync' ? t('remindersNeedSync') : k === 'not_configured' ? t('remindersNotSetUp') : t('remindersFailed', { error: k }),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('remindersTitle')}>
      <p className="text-sm text-ink-soft">{t('remindersIntro')}</p>
      <div className="mt-4 space-y-3">
        {support === 'install-first' && <p className="rounded-lg bg-pen-soft px-3 py-2 text-sm">{t('remindersInstall')}</p>}
        {support === 'unsupported' && <p className="rounded-lg bg-pen-soft px-3 py-2 text-sm">{t('remindersUnsupported')}</p>}
        {support === 'denied' && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{t('remindersDenied')}</p>}
        {support === 'ok' && !code && (
          <div className="rounded-lg bg-pen-soft px-3 py-2 text-sm">
            <p>{t('remindersNeedSync')}</p>
            <button
              className="btn btn-primary mt-2"
              onClick={() => {
                onClose()
                openSync()
              }}
            >
              {t('createCode')}
            </button>
          </div>
        )}
        {support === 'ok' && code && (
          <button
            className={on ? 'btn btn-outline w-full justify-center' : 'btn btn-primary w-full justify-center'}
            disabled={busy || on === null}
            data-autofocus
            onClick={() => (on ? run(disableReminders, false) : run(() => enableReminders(lang), true))}
          >
            {busy ? <LoaderCircle size={16} className="animate-spin" /> : on ? <BellOff size={16} /> : <Bell size={16} />}{' '}
            {on ? t('remindersOff') : t('remindersOn')}
          </button>
        )}
        {on && <p className="text-sm font-semibold text-pen">{t('remindersActive')}</p>}
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
