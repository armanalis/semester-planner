import clsx from 'clsx'
import { ChevronRight, Flag, ImageUp, LoaderCircle, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { PrefSwitches } from '../components/Layout'
import { Logo } from '../components/Logo'
import { MiniWeek } from '../components/MiniWeek'
import { kindOptions } from '../components/SlotDialog'
import { Label, Segmented } from '../components/ui'
import { programById, programsFor, templateFor, UNIVERSITIES, YEARS, type Level, type UniKey } from '../data/catalog'
import { loadOffer, preselected, reportCourse, shareCourses, type Offer, type OfferCourse } from '../lib/templates'
import { HUES, swatch } from '../lib/hues'
import { useT } from '../lib/i18n'
import { uid } from '../lib/id'
import { useUI } from '../lib/ui'
import { usePlanner } from '../store'
import type { Course, HueKey, Profile, Slot, SlotKind } from '../types'

interface DraftCourse {
  id: string
  name: string
  short: string
  hue: HueKey
}
interface DraftSlot {
  id: string
  courseId: string
  day: number
  start: number
  end: number
  kind: SlotKind
  room: string
}

const PASTE_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘V' : 'Ctrl+V'
/** What the student picked on the first step. programId 'other' = typed by hand, '' = not picked yet. */
interface Choice {
  uni: UniKey
  level: Level
  programId: string
  year: number
}

const HUE_ORDER: HueKey[] = ['yellow', 'cyan', 'orange', 'pink', 'slate', 'green', 'violet']
const toInput = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const fromInput = (s: string) => {
  const [h, m] = s.split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN
}
const shortFrom = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => w.length > 3 || /^[A-Z]/.test(w))
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 5) || name.slice(0, 4).toUpperCase()

/** Keep screenshots sharp (PNG): thin gaps between classes matter. Only very large images shrink. */
async function toDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/**
 * A color per course, close to its color in the screenshot. Each course gets its own color while
 * there are enough to go round (most confident matches pick first).
 */
function assignHues(colors: ([number, number, number] | undefined)[]): HueKey[] {
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const keys = Object.keys(HUES) as HueKey[]
  const d = (c: [number, number, number], h: HueKey) => {
    const [hr, hg, hb] = hex(HUES[h].hl[0])
    return (hr - c[0]) ** 2 + (hg - c[1]) ** 2 + (hb - c[2]) ** 2
  }
  const out: HueKey[] = colors.map((_, i) => HUE_ORDER[i % HUE_ORDER.length])
  const used = new Set<HueKey>()
  const order = colors
    .map((c, i) => ({ c, i, best: c ? Math.min(...keys.map((h) => d(c, h))) : Infinity }))
    .filter((x): x is { c: [number, number, number]; i: number; best: number } => !!x.c)
    .sort((a, b) => a.best - b.best)
  for (const { c, i } of order) {
    const free = keys.filter((h) => !used.has(h))
    const pick = (free.length ? free : keys).reduce((a, h) => (d(c, h) < d(c, a) ? h : a))
    used.add(pick)
    out[i] = pick
  }
  return out
}

export default function Welcome() {
  const T = useT()
  const { t } = T
  const navigate = useNavigate()
  const onboarded = usePlanner((s) => s.onboarded)
  const finishOnboarding = usePlanner((s) => s.finishOnboarding)
  const openSync = useUI((s) => s.openSync)

  const [step, setStep] = useState(1)
  const [profile, setProfile] = useState<Profile>({ name: '', university: UNIVERSITIES.polito, program: '', semesterStart: '' })
  const [choice, setChoice] = useState<Choice>({ uni: 'polito', level: 'master', programId: '', year: 1 })
  const offerKey = `${choice.programId}|${choice.year}`
  const [loaded, setLoaded] = useState<{ key: string; offer: Offer | null }>({ key: '', offer: null })
  const offer = loaded.key === offerKey ? loaded.offer : null
  const [share, setShare] = useState(true)
  const canShare = !!programById(choice.programId)
  const [image, setImage] = useState('')
  const [parsing, setParsing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState<'ai' | 'local'>('ai')
  const [parseError, setParseError] = useState('')
  const [note, setNote] = useState('')
  const [courses, setCourses] = useState<DraftCourse[]>([])
  const [slots, setSlots] = useState<DraftSlot[]>([])
  const [finishError, setFinishError] = useState('')

  // course lists other students of this program and year shared (or our built-in one)
  useEffect(() => {
    let live = true
    loadOffer(choice.programId, choice.year).then((o) => live && setLoaded({ key: `${choice.programId}|${choice.year}`, offer: o }))
    return () => {
      live = false
    }
  }, [choice.programId, choice.year])

  if (onboarded) return <Navigate to="/" replace />

  const useTemplate = (picked: OfferCourse[]) => {
    // new ids, so going back and loading it again can't clash with courses added meanwhile
    const withIds = picked.map((c) => ({ ...c, id: uid() }))
    setCourses(withIds.map(({ id, name, short, hue }) => ({ id, name, short: short || shortFrom(name), hue })))
    setSlots(withIds.flatMap((c) => c.slots.map((s) => ({ ...s, id: uid(), courseId: c.id }))))
    const start = templateFor(choice.programId, choice.year)?.semesterStart ?? ''
    setProfile((p) => ({ ...p, semesterStart: p.semesterStart || start }))
    setNote('')
    setStep(3)
  }

  const read = async () => {
    setParsing(true)
    setParseError('')
    setProgress(0)
    try {
      // free AI reader first; the in-browser reader if it's offline, busy or not set up
      const { readTimetableAuto } = await import('../lib/readTimetable')
      const body = await readTimetableAuto(image, setProgress, setStage)
      const hues = assignHues((body.courses ?? []).map((c) => c.color))
      const draftCourses: DraftCourse[] = (body.courses ?? []).map((c, i) => ({
        id: uid(),
        name: c.name.trim(),
        short: (c.short || shortFrom(c.name)).trim().slice(0, 8),
        hue: hues[i],
      }))
      const byName = (name: string) => draftCourses.find((c) => c.name.toLowerCase() === name.trim().toLowerCase())
      const draftSlots: DraftSlot[] = []
      for (const s of body.slots ?? []) {
        let course = byName(s.course)
        if (!course) {
          course = { id: uid(), name: s.course.trim(), short: shortFrom(s.course), hue: HUE_ORDER[draftCourses.length % HUE_ORDER.length] }
          draftCourses.push(course)
        }
        const start = fromInput(s.start)
        const end = fromInput(s.end)
        if (!(end > start) || s.day < 0 || s.day > 6) continue
        draftSlots.push({ id: uid(), courseId: course.id, day: s.day, start, end, kind: s.kind, room: s.room ?? '' })
      }
      if (draftSlots.length === 0 && draftCourses.length === 0) {
        setParseError(t('parseEmpty'))
        return
      }
      setCourses(draftCourses)
      setSlots(draftSlots)
      const notes = [
        body.source === 'ai' && t('readByAI'),
        body.fallback === 'rate_limited' && t('aiBusy'),
        body.fallback === 'offline' && t('aiOffline'),
        body.fallback === 'failed' && t('aiFailed'),
        body.note?.includes('days_guessed') && t('daysGuessed'),
      ]
      setNote(notes.filter(Boolean).join(' '))
      setStep(3)
    } catch (e) {
      const code = (e as Error).message
      setParseError(
        code === 'no_time_axis' ? t('parseNoTimes') : code === 'no_blocks' ? t('parseEmpty') : t('parseFailed', { error: code }),
      )
    } finally {
      setParsing(false)
    }
  }

  const finish = () => {
    if (courses.length === 0) return setFinishError(t('needOneCourse'))
    const fullCourses: Course[] = courses.map((c) => ({
      ...c,
      name: c.name.trim() || c.short,
      short: c.short.trim() || shortFrom(c.name),
      professor: '',
      credits: '',
      examDate: '',
      examFormat: '',
      notes: '',
      links: [],
    }))
    const ids = new Set(courses.map((c) => c.id))
    const fullSlots: Slot[] = slots
      .filter((s) => ids.has(s.courseId) && s.end > s.start)
      .map((s) => ({ ...s, room: s.room.trim(), attending: true }))
    finishOnboarding(
      {
        ...profile,
        name: profile.name.trim(),
        university: profile.university.trim(),
        program: profile.program.trim(),
        level: choice.level,
        year: choice.year,
        programId: programById(choice.programId) ? choice.programId : '',
      },
      fullCourses,
      fullSlots,
    )
    if (share && canShare) shareCourses(choice.programId, choice.year, fullCourses, fullSlots)
    navigate('/', { replace: true })
  }

  const steps = [t('stepAbout'), t('stepTimetable'), t('stepCheck')]
  const heading = [
    { title: t('welcomeTitle'), intro: t('welcomeIntro') },
    { title: t('timetableTitle'), intro: t('timetableIntro') },
    { title: t('checkTitle'), intro: t('checkIntro') },
  ][step - 1]

  return (
    <div className="flex min-h-dvh flex-col px-5 py-5 sm:px-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="font-semibold">{t('appName')}</span>
        </div>
        <PrefSwitches />
      </header>

      <main className="flex flex-1 items-start justify-center py-8 sm:items-center sm:py-12">
        <div className={clsx('w-full', step === 3 ? 'max-w-5xl' : 'max-w-lg')}>
          <div className="rounded-2xl border border-rule bg-sheet p-6 shadow-[0_1px_2px_rgb(10_12_16/0.04),0_16px_48px_-28px_rgb(10_12_16/0.3)] sm:p-9">
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-soft">{t('stepOf', { n: step, total: steps.length })}</span>
              <span className="font-medium">{steps[step - 1]}</span>
            </div>
            <div className="mt-2.5 flex gap-1.5" aria-hidden>
              {steps.map((label, i) => (
                <span key={label} className={clsx('h-1 flex-1 rounded-full transition-colors', i < step ? 'bg-primary' : 'bg-rule')} />
              ))}
            </div>

            <h1 className="mt-8 text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-[2rem]">{heading.title}</h1>
            <p className="mt-2 text-ink-soft">{heading.intro}</p>

            <div className="mt-8">
              {step === 1 && <AboutStep profile={profile} choice={choice} onChange={setProfile} onChoice={setChoice} onNext={() => setStep(2)} />}
              {step === 2 && (
                <TimetableStep
                  image={image}
                  setImage={(img) => {
                    setImage(img)
                    setParseError('')
                  }}
                  parsing={parsing}
                  progress={progress}
                  stage={stage}
                  error={parseError}
                  onRead={read}
                  offer={offer}
                  programId={choice.programId}
                  program={programById(choice.programId)?.name ?? ''}
                  year={choice.year}
                  onTemplate={useTemplate}
                  onEmpty={() => {
                    setCourses([])
                    setSlots([])
                    setNote('')
                    setStep(3)
                  }}
                  onBack={() => setStep(1)}
                />
              )}
              {step === 3 && (
                <CheckStep
                  image={image}
                  note={note}
                  courses={courses}
                  slots={slots}
                  setCourses={setCourses}
                  setSlots={setSlots}
                  error={finishError}
                  share={canShare ? share : null}
                  setShare={setShare}
                  program={programById(choice.programId)?.name ?? ''}
                  onBack={() => setStep(2)}
                  onFinish={finish}
                />
              )}
            </div>
          </div>

          {step === 1 && (
            <p className="mt-5 text-center text-sm text-ink-soft">
              {t('haveSyncQuestion')}{' '}
              <button type="button" onClick={() => openSync()} className="font-medium text-ink underline underline-offset-4 hover:text-pen">
                {t('connectWithCode')}
              </button>
            </p>
          )}
          {step === 1 && (
            <p className="mt-3 text-center text-xs">
              <Link to="/privacy" className="text-ink-faint underline underline-offset-2 hover:text-ink-soft">
                {t('privacyTitle')}
              </Link>
            </p>
          )}
        </div>
      </main>
    </div>
  )
}

function AboutStep({
  profile,
  choice,
  onChange,
  onChoice,
  onNext,
}: {
  profile: Profile
  choice: Choice
  onChange: (p: Profile) => void
  onChoice: (c: Choice) => void
  onNext: () => void
}) {
  const { t } = useT()
  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...profile, [k]: e.target.value })
  const suffix = (level: Level) => (level === 'master' ? 'MSc' : 'BSc')
  const programs = choice.uni === 'other' ? [] : programsFor(choice.uni, choice.level)
  const typed = choice.uni === 'other' || choice.programId === 'other'

  /** Changing university or level clears the program: the old one may not exist there. */
  const pick = (next: Partial<Choice>) => {
    const c = { ...choice, ...next }
    if (!YEARS[c.level].includes(c.year)) c.year = 1
    const program = programById(c.programId)
    if (program && (program.uni !== c.uni || program.level !== c.level)) c.programId = ''
    if (c.uni === 'other') c.programId = 'other'
    else if (choice.uni === 'other') c.programId = ''
    onChoice(c)
    const chosen = programById(c.programId)
    onChange({
      ...profile,
      university: c.uni === 'other' ? (choice.uni === 'other' ? profile.university : '') : UNIVERSITIES[c.uni],
      program: chosen ? `${chosen.name} (${suffix(c.level)})` : c.programId === 'other' && typed ? profile.program : '',
    })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    onNext()
  }
  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <Label>{t('university')}</Label>
          <Segmented
            label={t('university')}
            value={choice.uni}
            onChange={(uni) => pick({ uni })}
            options={[
              { value: 'polito', label: 'PoliTo' },
              { value: 'unito', label: 'UniTo' },
              { value: 'other', label: t('otherOption') },
            ]}
          />
        </div>
        <div>
          <Label>{t('degreeLevel')}</Label>
          <Segmented
            label={t('degreeLevel')}
            value={choice.level}
            onChange={(level) => pick({ level })}
            options={[
              { value: 'bachelor', label: t('bachelor') },
              { value: 'master', label: t('master') },
            ]}
          />
        </div>
      </div>
      {choice.uni === 'other' && (
        <div>
          <Label htmlFor="w-uni">{t('universityName')}</Label>
          <input id="w-uni" className="field" value={profile.university} onChange={set('university')} placeholder={t('universityPlaceholder')} required />
        </div>
      )}
      {choice.uni !== 'other' && (
        <div>
          <Label htmlFor="w-program">{t('program')}</Label>
          <select
            id="w-program"
            className="field"
            value={choice.programId}
            onChange={(e) => pick({ programId: e.target.value })}
            required
            autoFocus
          >
            <option value="" disabled>
              {t('chooseProgram')}
            </option>
            {programs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.years ? ` · ${t('templateTag')}` : ''}
              </option>
            ))}
            <option value="other">{t('programNotListed')}</option>
          </select>
        </div>
      )}
      {typed && (
        <div>
          <Label htmlFor="w-program-name">{choice.uni === 'other' ? t('program') : t('programName')}</Label>
          <input
            id="w-program-name"
            className="field"
            value={profile.program}
            onChange={set('program')}
            placeholder={t('programPlaceholder')}
            required
            autoFocus={choice.uni !== 'other'}
          />
        </div>
      )}
      <div>
        <Label>{t('yearOfStudy')}</Label>
        <Segmented
          label={t('yearOfStudy')}
          value={String(choice.year)}
          onChange={(y) => pick({ year: Number(y) })}
          options={YEARS[choice.level].map((y) => ({ value: String(y), label: t('yearN', { n: y }) }))}
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <Label htmlFor="w-name">
            {t('yourName')} <span className="font-normal text-ink-faint">{t('optional')}</span>
          </Label>
          <input id="w-name" className="field" value={profile.name} onChange={set('name')} autoComplete="given-name" />
        </div>
        <div>
          <Label htmlFor="w-start">
            {t('semesterStart')} <span className="font-normal text-ink-faint">{t('optional')}</span>
          </Label>
          <input id="w-start" type="date" className="field" value={profile.semesterStart} onChange={set('semesterStart')} />
        </div>
      </div>
      <button className="btn btn-primary btn-lg mt-2 w-full justify-center">
        {t('next')} <ChevronRight size={18} />
      </button>
    </form>
  )
}

function TimetableStep({
  image,
  setImage,
  parsing,
  progress,
  stage,
  error,
  onRead,
  offer,
  programId,
  program,
  year,
  onTemplate,
  onEmpty,
  onBack,
}: {
  image: string
  setImage: (img: string) => void
  parsing: boolean
  progress: number
  stage: 'ai' | 'local'
  error: string
  onRead: () => void
  offer: Offer | null
  programId: string
  program: string
  year: number
  onTemplate: (picked: OfferCourse[]) => void
  onEmpty: () => void
  onBack: () => void
}) {
  const { t } = useT()
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)

  const take = useCallback(
    async (file: File | undefined | null) => {
      if (file && file.type.startsWith('image/')) setImage(await toDataUrl(file))
    },
    [setImage],
  )

  // paste a screenshot straight from the clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      if (file) take(file)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [take])

  return (
    <div className="space-y-5">
      {offer && (
        <TemplatePicker key={`${programId}|${year}`} offer={offer} programId={programId} program={program} year={year} disabled={parsing} onLoad={onTemplate} />
      )}

      {image ? (
        <div>
          <img src={image} alt={t('yourScreenshot')} className="max-h-80 w-full rounded-xl border border-rule-strong object-contain" />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-primary btn-lg" onClick={onRead} disabled={parsing}>
              {parsing ? <LoaderCircle size={16} className="animate-spin" /> : <ImageUp size={16} />} {t('readTimetable')}
            </button>
            <button className="btn btn-quiet" onClick={() => inputRef.current?.click()} disabled={parsing}>
              <RefreshCw size={15} /> {t('changeImage')}
            </button>
          </div>
          {parsing && (
            <div className="mt-3" role="status">
              <p className="text-sm text-ink-soft">{t(stage === 'ai' ? 'readingAI' : 'reading', { pct: Math.round(progress * 100) })}</p>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-rule">
                <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            take(e.dataTransfer.files[0])
          }}
          className={clsx(
            'flex w-full flex-col items-center gap-2 rounded-xl border border-dashed bg-paper px-6 py-12 text-center transition-colors',
            over ? 'border-pen bg-pen-soft' : 'border-rule-strong hover:border-ink-faint',
          )}
        >
          <ImageUp size={26} className="text-ink-soft" />
          <span className="font-medium">{t('dropHere')}</span>
          <span className="text-sm text-ink-soft">{t('uploadHint', { key: PASTE_KEY })}</span>
        </button>
      )}
      <input ref={inputRef} type="file" accept="image/*" hidden onChange={(e) => take(e.target.files?.[0])} />
      <p className="text-xs text-ink-soft">
        {t('uploadTip')} {t('aiPrivacy')}{' '}
        <Link to="/privacy" className="underline underline-offset-2 hover:text-ink">
          {t('privacyTitle')}
        </Link>
      </p>

      {error && (
        <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <div className="flex items-center gap-3 text-sm text-ink-faint">
        <span className="h-px flex-1 bg-rule" /> {t('orWord')} <span className="h-px flex-1 bg-rule" />
      </div>
      <div className="flex flex-col gap-2">
        <button className="btn btn-quiet w-full justify-center" onClick={onEmpty}>
          {t('startEmpty')}
        </button>
      </div>
      <div className="border-t border-rule pt-4">
        <button className="btn btn-quiet -ml-3" onClick={onBack}>
          {t('back')}
        </button>
      </div>
    </div>
  )
}

function CheckStep({
  image,
  note,
  courses,
  slots,
  setCourses,
  setSlots,
  error,
  share,
  setShare,
  program,
  onBack,
  onFinish,
}: {
  image: string
  note: string
  courses: DraftCourse[]
  slots: DraftSlot[]
  setCourses: (c: DraftCourse[]) => void
  setSlots: (s: DraftSlot[]) => void
  error: string
  /** null = nothing to share (program typed by hand) */
  share: boolean | null
  setShare: (v: boolean) => void
  program: string
  onBack: () => void
  onFinish: () => void
}) {
  const T = useT()
  const { t } = T
  const sorted = [...slots].sort((a, b) => a.day - b.day || a.start - b.start)
  const patchCourse = (id: string, p: Partial<DraftCourse>) => setCourses(courses.map((c) => (c.id === id ? { ...c, ...p } : c)))
  const patchSlot = (id: string, p: Partial<DraftSlot>) => setSlots(slots.map((s) => (s.id === id ? { ...s, ...p } : s)))
  const nextHue = (h: HueKey) => (Object.keys(HUES) as HueKey[])[((Object.keys(HUES) as HueKey[]).indexOf(h) + 1) % 7]

  return (
    <div className="grid gap-8">
      {slots.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="font-semibold">{t('preview')}</h2>
            <span className="text-sm text-ink-soft">{t('foundSummary', { courses: courses.length, slots: slots.length })}</span>
          </div>
          <MiniWeek courses={courses} slots={slots} />
        </section>
      )}
      {note && <p className="rounded-lg bg-pen-soft px-3 py-2 text-sm">{t('aiNote', { note })}</p>}
      {image && (
        <details className="rounded-xl border border-rule px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">{t('yourScreenshot')}</summary>
          <img src={image} alt={t('yourScreenshot')} className="mt-3 w-full rounded-lg border border-rule" />
        </details>
      )}

      <div className="min-w-0 space-y-8">

        <section>
          <h2 className="mb-2 text-lg font-bold">{t('courses')}</h2>
          <ul className="space-y-2">
            {courses.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => patchCourse(c.id, { hue: nextHue(c.hue) })}
                  className="size-8 shrink-0 rounded-md ring-1 ring-rule-strong"
                  style={{ background: swatch(c.hue) }}
                  aria-label={t('changeColor')}
                  title={t('changeColor')}
                />
                <input className="field min-w-0 flex-1" value={c.name} onChange={(e) => patchCourse(c.id, { name: e.target.value })} aria-label={t('courseName')} placeholder={t('courseName')} />
                <input className="field w-20 font-bold" value={c.short} maxLength={8} onChange={(e) => patchCourse(c.id, { short: e.target.value })} aria-label={t('shortName')} />
                <button
                  className="btn btn-danger p-1.5"
                  onClick={() => {
                    setCourses(courses.filter((x) => x.id !== c.id))
                    setSlots(slots.filter((s) => s.courseId !== c.id))
                  }}
                  aria-label={t('removeNamed', { name: c.name })}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
          <button
            className="btn btn-quiet mt-2 -ml-3 text-pen"
            onClick={() => setCourses([...courses, { id: uid(), name: '', short: '', hue: HUE_ORDER[courses.length % HUE_ORDER.length] }])}
          >
            <Plus size={16} /> {t('addCourse')}
          </button>
        </section>

        {courses.length > 0 && (
          <section>
            <h2 className="mb-2 text-lg font-bold">{t('classTimes')}</h2>
            {sorted.length === 0 && <p className="text-sm text-ink-soft">{t('noClassesYet')}</p>}
            <ul className="space-y-2">
              {sorted.map((s) => (
                <li key={s.id} className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_8.5rem_6.5rem_6.5rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <select className="field" value={s.courseId} onChange={(e) => patchSlot(s.id, { courseId: e.target.value })} aria-label={t('course')}>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.short || c.name}
                      </option>
                    ))}
                  </select>
                  <select className="field" value={s.day} onChange={(e) => patchSlot(s.id, { day: Number(e.target.value) })} aria-label={t('day')}>
                    {T.daysLong.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <input type="time" step={900} className="field" value={toInput(s.start)} onChange={(e) => patchSlot(s.id, { start: fromInput(e.target.value) })} aria-label={t('from')} />
                  <input type="time" step={900} className="field" value={toInput(s.end)} onChange={(e) => patchSlot(s.id, { end: fromInput(e.target.value) })} aria-label={t('to')} />
                  <select className="field" value={s.kind} onChange={(e) => patchSlot(s.id, { kind: e.target.value as SlotKind })} aria-label={t('type')}>
                    {kindOptions(T).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <input className="field" value={s.room} onChange={(e) => patchSlot(s.id, { room: e.target.value })} aria-label={t('room')} placeholder={t('room')} />
                  <button className="btn btn-danger justify-self-start p-1.5" onClick={() => setSlots(slots.filter((x) => x.id !== s.id))} aria-label={t('delete')}>
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
            <button
              className="btn btn-quiet mt-2 -ml-3 text-pen"
              onClick={() => setSlots([...slots, { id: uid(), courseId: courses[0].id, day: 0, start: 9 * 60, end: 10 * 60 + 30, kind: 'lecture', room: '' }])}
            >
              <Plus size={16} /> {t('addClassTime')}
            </button>
          </section>
        )}

        {error && (
          <p className="text-sm font-semibold text-danger" role="alert">
            {error}
          </p>
        )}
        {share !== null && courses.length > 0 && (
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-primary)]" checked={share} onChange={(e) => setShare(e.target.checked)} />
            <span>
              {t('shareTemplate', { program })} <span className="text-ink-soft">{t('shareTemplateHint')}</span>
            </span>
          </label>
        )}
        <div className="flex items-center justify-between border-t border-rule pt-4">
          <button className="btn btn-quiet -ml-3" onClick={onBack}>
            {t('back')}
          </button>
          <button className="btn btn-primary btn-lg" onClick={onFinish}>
            {t('finish')} <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </div>
  )
}

/** Courses others in the same program and year take: tick yours, then load them. */
function TemplatePicker({
  offer,
  programId,
  program,
  year,
  disabled,
  onLoad,
}: {
  offer: Offer
  programId: string
  program: string
  year: number
  disabled: boolean
  onLoad: (picked: OfferCourse[]) => void
}) {
  const T = useT()
  const { t } = T
  const [picked, setPicked] = useState(() => new Set(offer.courses.filter((c) => preselected(offer, c)).map((c) => c.name)))
  const [reported, setReported] = useState<Set<string>>(new Set())
  const report = (name: string) => {
    reportCourse(programId, year, name)
    setReported((r) => new Set(r).add(name))
    setPicked((p) => {
      const n = new Set(p)
      n.delete(name)
      return n
    })
  }
  const toggle = (name: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(name)) n.delete(name)
      else n.add(name)
      return n
    })
  const when = (c: OfferCourse) =>
    [...c.slots]
      .sort((a, b) => a.day - b.day || a.start - b.start)
      .map((s) => `${T.days[s.day]} ${toInput(s.start)}`)
      .join(', ')

  return (
    <div className="rounded-xl border border-pen/40 bg-pen-soft px-4 py-4">
      <p className="font-medium">{t('templateReady', { program, n: year })}</p>
      <p className="mt-1 text-sm text-ink-soft">
        {offer.source === 'shared' ? t('templateShared', { n: offer.students }) : t('templateHint')} {t('templatePick')}
      </p>
      <ul className="mt-3 space-y-1">
        {offer.courses.map((c) => (
          <li key={c.name} className="flex items-start gap-1">
            <label className={clsx('flex flex-1 cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-sheet/60', reported.has(c.name) && 'opacity-50')}>
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 accent-[var(--color-primary)]"
                checked={picked.has(c.name)}
                onChange={() => toggle(c.name)}
              />
              <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: swatch(c.hue) }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{c.name}</span>
                <span className="block text-xs text-ink-soft">
                  {c.slots.length ? when(c) : t('noClassesYet')}
                  {offer.source === 'shared' && ` · ${t('takenBy', { n: c.takenBy, total: offer.students })}`}
                  {reported.has(c.name) && ` · ${t('reportedThanks')}`}
                </span>
              </span>
            </label>
            {offer.source === 'shared' && !reported.has(c.name) && (
              <button type="button" className="btn btn-quiet mt-0.5 p-1.5 text-ink-faint" onClick={() => report(c.name)} title={t('reportCourse')} aria-label={t('reportCourse')}>
                <Flag size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <button
        className="btn btn-primary mt-3"
        onClick={() => onLoad(offer.courses.filter((c) => picked.has(c.name)))}
        disabled={disabled || picked.size === 0}
      >
        {t('useProgramTemplate', { n: picked.size })} <ChevronRight size={16} />
      </button>
    </div>
  )
}
