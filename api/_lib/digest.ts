/**
 * The morning reminder: today's classes and study blocks, deadlines, and exams coming up,
 * worked out on the server from the synced planner, in the student's own time zone and language.
 */

interface Slot { id: string; courseId: string; day: number; start: number; end: number; room: string; attending: boolean }
interface Block { courseId: string; day: number; start: number; title: string; repeat: 'weekly' | 'once'; week: string }
interface Course { id: string; short: string; examDate: string }
interface Task { courseId: string; title: string; due: string; done: boolean }
interface Project { courseId: string; title: string; due: string }
export interface DigestData {
  courses?: Course[]
  slots?: Slot[]
  blocks?: Block[]
  skips?: Record<string, string>
  tasks?: Task[]
  projects?: Project[]
}

const WORDS = {
  en: {
    classes: (n: number) => (n === 1 ? '1 class' : `${n} classes`),
    study: (n: number) => (n === 1 ? '1 study block' : `${n} study blocks`),
    due: (n: number) => (n === 1 ? '1 deadline' : `${n} deadlines`),
    today: 'Today',
    dueLabel: 'Due today',
    exam: (s: string, d: number) => (d === 0 ? `${s} exam today` : d === 1 ? `${s} exam tomorrow` : `${s} exam in ${d} days`),
    study1: 'Study',
    onTitle: 'Reminders are on',
    onBody: 'Every morning you’ll get your day: classes, study blocks, deadlines and exams.',
  },
  it: {
    classes: (n: number) => (n === 1 ? '1 lezione' : `${n} lezioni`),
    study: (n: number) => (n === 1 ? '1 blocco di studio' : `${n} blocchi di studio`),
    due: (n: number) => (n === 1 ? '1 scadenza' : `${n} scadenze`),
    today: 'Oggi',
    dueLabel: 'In scadenza oggi',
    exam: (s: string, d: number) => (d === 0 ? `Esame di ${s} oggi` : d === 1 ? `Esame di ${s} domani` : `Esame di ${s} tra ${d} giorni`),
    study1: 'Studio',
    onTitle: 'Promemoria attivi',
    onBody: 'Ogni mattina riceverai la tua giornata: lezioni, blocchi di studio, scadenze ed esami.',
  },
}
export type Lang = keyof typeof WORDS
export const wordsFor = (lang: string) => WORDS[lang === 'it' ? 'it' : 'en']

const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Today's date in a time zone, as a UTC-midnight timestamp, plus Monday-based weekday. */
function todayIn(timeZone: string, now: Date) {
  let parts: Record<string, string>
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(now).map((p) => [p.type, p.value]))
  } catch {
    return todayIn('Europe/Rome', now)
  }
  const day = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day))
  const weekday = (new Date(day).getUTCDay() + 6) % 7
  return { day, weekday, monday: day - weekday * 86_400_000 }
}

export function digest(data: DigestData, lang: string, timeZone: string, now = new Date()) {
  const w = wordsFor(lang)
  const { day, weekday, monday } = todayIn(timeZone, now)
  const today = iso(day)
  const week = iso(monday)
  const short = (id: string) => data.courses?.find((c) => c.id === id)?.short ?? ''

  const classes = (data.slots ?? [])
    .filter((s) => s.day === weekday && s.attending && !(`${s.id}|${week}` in (data.skips ?? {})))
    .sort((a, b) => a.start - b.start)
  const blocks = (data.blocks ?? [])
    .filter((b) => b.day === weekday && (b.repeat === 'weekly' ? b.week <= week : b.week === week))
    .sort((a, b) => a.start - b.start)
  const due = [...(data.tasks ?? []).filter((x) => !x.done && x.due === today), ...(data.projects ?? []).filter((p) => p.due === today)]
  const exams = (data.courses ?? [])
    .map((c) => ({ c, d: c.examDate ? Math.round((Date.parse(c.examDate) - day) / 86_400_000) : -1 }))
    .filter((x) => x.d >= 0 && x.d <= 3)
    .sort((a, b) => a.d - b.d)

  if (!classes.length && !blocks.length && !due.length && !exams.length) return null

  const counts = [classes.length && w.classes(classes.length), blocks.length && w.study(blocks.length), due.length && w.due(due.length)].filter(Boolean)
  const lines = [
    ...exams.map((x) => `🎓 ${w.exam(x.c.short, x.d)}`),
    ...classes.map((s) => `${hm(s.start)} ${short(s.courseId)}${s.room ? ` · ${s.room}` : ''}`),
    ...blocks.map((b) => `${hm(b.start)} ${w.study1}: ${b.title || short(b.courseId)}`),
    ...(due.length ? [`${w.dueLabel}: ${due.map((x) => `${short(x.courseId)} ${x.title}`.trim()).join(', ')}`] : []),
  ]
  return { title: counts.length ? `${w.today}: ${counts.join(', ')}` : w.exam(exams[0].c.short, exams[0].d), body: lines.slice(0, 8).join('\n') }
}
