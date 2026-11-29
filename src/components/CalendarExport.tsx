import { Download } from 'lucide-react'
import { useState } from 'react'
import { useT } from '../lib/i18n'
import { downloadCalendar } from '../lib/icsExport'
import { pickData, usePlanner } from '../store'
import { Dialog } from './ui'

/** "Export to calendar": one .ics file with classes, study blocks, exams and deadlines, plus how to add it. */
export function CalendarExport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const T = useT()
  const { t } = T
  const [done, setDone] = useState(false)
  return (
    <Dialog
      open={open}
      onClose={() => {
        setDone(false)
        onClose()
      }}
      title={t('exportTitle')}
    >
      <p className="text-sm text-ink-soft">{t('exportIntro')}</p>
      <button
        className="btn btn-primary mt-4 w-full justify-center"
        data-autofocus
        onClick={() => {
          downloadCalendar(pickData(usePlanner.getState()), T)
          setDone(true)
        }}
      >
        <Download size={16} /> {t('exportDownload')}
      </button>
      {done && <p className="mt-2 text-sm font-semibold text-pen">{t('exportDone')}</p>}
      <div className="mt-5 space-y-3 text-sm">
        <div>
          <p className="font-semibold">Google Calendar</p>
          <p className="text-ink-soft">{t('exportGoogle')}</p>
        </div>
        <div>
          <p className="font-semibold">Apple Calendar</p>
          <p className="text-ink-soft">{t('exportApple')}</p>
        </div>
        <p className="text-xs text-ink-faint">{t('exportNote')}</p>
      </div>
    </Dialog>
  )
}
