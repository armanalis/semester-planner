import { ArrowLeft, Download, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Logo } from '../components/Logo'
import { useT } from '../lib/i18n'
import { deleteServerData, useSync } from '../lib/sync'
import { unshareCourses } from '../lib/templates'
import { pickData, usePlanner } from '../store'
import type { Lang } from '../types'

const CONTACT = 'https://github.com/armanalis/semester-planner/issues'

/** What leaves the browser, where it goes, for how long, and how to remove it. */
const TEXT: Record<Lang, { h: string; p: string[] }[]> = {
  en: [
    {
      h: 'In short',
      p: [
        'Your planner is saved in this browser. Nothing leaves it unless you use one of the features below. No ads, no tracking, no analytics, no cookies.',
      ],
    },
    {
      h: 'Reading timetable screenshots',
      p: [
        'When you read a screenshot, a smaller copy of the image goes through our server to Google’s Gemini API (and, if that is busy, to Groq) to find your classes. We don’t keep the image.',
        'On Gemini’s free tier Google may use what it receives to improve its products, and people may review it. Crop out your name, student number or anything else personal before uploading. Without a connection the image is read on your device instead.',
      ],
    },
    {
      h: 'Sync',
      p: [
        'If you turn on Sync, your whole planner is stored on our server (Upstash Redis, through Vercel) under your 8-character code, until you delete it below. Anyone who has the code can read and change it.',
      ],
    },
    {
      h: 'Calendar link',
      p: ['A calendar link shows your classes, study blocks, exams and deadlines (not your notes) to anyone who has it. You can replace it with a new link at any time.'],
    },
    {
      h: 'Shared course lists',
      p: [
        'If you leave “Share my course list” ticked at the end of setup, the names, times, rooms and colors of your courses are shared with the next students of your program and year, with a random device id so you can take them back. Nothing about you is included. A list drops off after 40 newer ones for the same program and year, or when you remove it below.',
      ],
    },
    {
      h: 'Morning reminders',
      p: [
        'For reminders we store your browser’s push address, your sync code, language and time zone. Turning reminders off, or deleting your synced data, removes them.',
      ],
    },
    {
      h: 'Abuse protection and hosting',
      p: [
        'Your IP address is used to limit how many requests one network can make; those counters expire within an hour. The host (Vercel) keeps short-lived request logs.',
      ],
    },
  ],
  it: [
    {
      h: 'In breve',
      p: [
        'Il tuo planner è salvato in questo browser. Non esce da qui a meno che tu non usi una delle funzioni qui sotto. Niente pubblicità, niente tracciamento, niente statistiche, niente cookie.',
      ],
    },
    {
      h: 'Lettura degli screenshot dell’orario',
      p: [
        'Quando leggi uno screenshot, una copia ridotta dell’immagine passa dal nostro server all’API Gemini di Google (e, se è occupata, a Groq) per trovare le tue lezioni. Non conserviamo l’immagine.',
        'Nel piano gratuito di Gemini, Google può usare ciò che riceve per migliorare i suoi prodotti e delle persone possono esaminarlo. Prima di caricarlo, ritaglia nome, matricola o altri dati personali. Senza connessione l’immagine viene letta sul tuo dispositivo.',
      ],
    },
    {
      h: 'Sincronizzazione',
      p: [
        'Se attivi la sincronizzazione, l’intero planner è salvato sul nostro server (Upstash Redis, tramite Vercel) con il tuo codice di 8 caratteri, finché non lo elimini qui sotto. Chiunque abbia il codice può leggerlo e modificarlo.',
      ],
    },
    {
      h: 'Link del calendario',
      p: ['Un link del calendario mostra lezioni, blocchi di studio, esami e scadenze (non i tuoi appunti) a chiunque lo abbia. Puoi sostituirlo con un nuovo link in qualsiasi momento.'],
    },
    {
      h: 'Liste di corsi condivise',
      p: [
        'Se alla fine della configurazione lasci spuntato “Condividi la mia lista di corsi”, nomi, orari, aule e colori dei tuoi corsi vengono condivisi con i prossimi studenti del tuo corso di studi e anno, con un identificativo casuale del dispositivo per poterli ritirare. Nulla su di te è incluso. Una lista esce dopo 40 liste più recenti dello stesso corso e anno, o quando la rimuovi qui sotto.',
      ],
    },
    {
      h: 'Promemoria del mattino',
      p: [
        'Per i promemoria salviamo l’indirizzo push del browser, il codice di sincronizzazione, la lingua e il fuso orario. Disattivando i promemoria, o eliminando i dati sincronizzati, vengono rimossi.',
      ],
    },
    {
      h: 'Protezione dagli abusi e hosting',
      p: [
        'L’indirizzo IP serve a limitare quante richieste può fare una rete; questi contatori scadono entro un’ora. L’hosting (Vercel) conserva registri delle richieste per poco tempo.',
      ],
    },
  ],
}

export default function Privacy() {
  const { t, lang } = useT()
  const code = useSync((s) => s.code)
  const profile = usePlanner((s) => s.profile)
  const onboarded = usePlanner((s) => s.onboarded)
  const [confirm, setConfirm] = useState(false)
  const [status, setStatus] = useState('')
  const canUnshare = !!profile.programId && !!profile.year

  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(pickData(usePlanner.getState()), null, 2)], { type: 'application/json' }))
    a.download = 'semester-planner-data.json'
    a.click()
  }
  const act = async (fn: () => Promise<void>, done: string) => {
    try {
      await fn()
      setStatus(done)
    } catch (e) {
      setStatus(t('privacyFailed', { error: (e as Error).message }))
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-5 py-8 sm:px-8">
      <Link to={onboarded ? '/' : '/welcome'} className="btn btn-quiet -ml-3">
        <ArrowLeft size={16} /> {t('back')}
      </Link>
      <h1 className="mt-6 flex items-center gap-3 text-3xl font-semibold tracking-tight">
        <Logo /> {t('privacyTitle')}
      </h1>
      <div className="mt-6 space-y-6">
        {TEXT[lang].map((s) => (
          <section key={s.h}>
            <h2 className="font-semibold">{s.h}</h2>
            {s.p.map((p) => (
              <p key={p} className="mt-1.5 text-ink-soft">
                {p}
              </p>
            ))}
          </section>
        ))}

        <section className="rounded-xl border border-rule p-4">
          <h2 className="font-semibold">{t('privacyYourData')}</h2>
          <div className="mt-3 flex flex-col items-start gap-2">
            <button className="btn btn-outline" onClick={download}>
              <Download size={15} /> {t('privacyDownload')}
            </button>
            {code && (
              <button
                className="btn btn-danger"
                onClick={() => (confirm ? act(deleteServerData, t('privacyDeleted')) : setConfirm(true))}
              >
                <Trash2 size={15} /> {confirm ? t('privacyDeleteConfirm') : t('privacyDeleteSync')}
              </button>
            )}
            {canUnshare && (
              <button className="btn btn-quiet" onClick={() => act(() => unshareCourses(profile.programId!, profile.year!), t('privacyUnshared'))}>
                {t('privacyUnshare')}
              </button>
            )}
            {status && (
              <p className="text-sm font-semibold text-pen" role="status">
                {status}
              </p>
            )}
          </div>
          <p className="mt-4 text-sm text-ink-soft">
            {t('privacyContact')}{' '}
            <a href={CONTACT} target="_blank" rel="noreferrer" className="font-medium text-ink underline underline-offset-4">
              GitHub
            </a>
          </p>
        </section>
      </div>
    </div>
  )
}
