import { addDays, addWeeks, format, parseISO, startOfWeek } from 'date-fns'

/** Shared by the browser ("Export to calendar") and api/calendar.ts (the subscription link). */

export interface CalendarData {
  profile?: { semesterStart: string }
  courses: { id: string; name: string; short: string; examDate: string; examFormat: string }[]
  slots?: { id: string; courseId: string; day: number; start: number; end: number; kind: string; room: string; attending: boolean }[]
  blocks?: { id: string; courseId: string; day: number; start: number; end: number; title: string; repeat: 'weekly' | 'once'; week: string }[]
  skips?: Record<string, string>
  tasks?: { id: string; courseId: string; title: string; due: string; done: boolean }[]
  projects?: { id: string; courseId: string; title: string; due: string }[]
}

export interface CalendarWords {
  appName: string
  kind: Record<string, string>
  defaultTitle: (short: string) => string
  examOf: (short: string) => string
  due: string
}

export const CALENDAR_WORDS: Record<'en' | 'it', CalendarWords> = {
  en: {
    appName: 'Semester planner',
    kind: { lecture: 'Lecture', lab: 'Lab', practice: 'Practice' },
    defaultTitle: (s) => `Study ${s}`,
    examOf: (s) => `${s} exam`,
    due: 'Due',
  },
  it: {
    appName: 'Planner del semestre',
    kind: { lecture: 'Lezione', lab: 'Laboratorio', practice: 'Esercitazione' },
    defaultTitle: (s) => `Studiare ${s}`,
    examOf: (s) => `Esame di ${s}`,
    due: 'Scadenza',
  },
}

const mondayOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 })

/**
 * The planner as an .ics file: classes and weekly study blocks repeat every week until the semester ends,
 * exams and deadlines are all-day events. Google Calendar, Apple Calendar and Outlook all import it.
 * Times are "floating" (no time zone), so they show at the same clock time wherever the calendar is.
 */

/** Polito and UniTo semesters run 14 lecture weeks; a little extra covers the catch-up week. */
const SEMESTER_WEEKS = 15

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1')

/** Lines longer than 75 bytes continue on the next line after a space (RFC 5545). */
function fold(line: string) {
  const bytes = new TextEncoder()
  const out: string[] = []
  let cur = ''
  for (const ch of line) {
    if (bytes.encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ''
    }
    cur += ch
  }
  out.push(cur)
  return out.join('\r\n ')
}

const stamp = (d: Date) => format(d, "yyyyMMdd'T'HHmmss")
const dayStamp = (d: Date) => format(d, 'yyyyMMdd')
const at = (date: Date, minutes: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minutes)

export function buildCalendar(data: CalendarData, w: CalendarWords, now = new Date()) {
  const course = (id: string) => data.courses.find((c) => c.id === id)
  const skips = data.skips ?? {}
  const start = data.profile?.semesterStart ? mondayOf(parseISO(data.profile!.semesterStart)) : mondayOf(now)
  // the semester's last day, or 15 weeks from now if that's already past
  let until = addDays(addWeeks(start, SEMESTER_WEEKS), -1)
  if (until < now) until = addWeeks(mondayOf(now), SEMESTER_WEEKS)
  const untilRule = `${dayStamp(until)}T235959`
  const created = format(now, "yyyyMMdd'T'HHmmss'Z'")

  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Semester planner//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(w.appName)}`]
  const event = (uid: string, props: string[]) => lines.push('BEGIN:VEVENT', `UID:${uid}@semester-planner`, `DTSTAMP:${created}`, ...props, 'END:VEVENT')

  // classes you go to, every week; weeks you skip become exceptions
  for (const s of data.slots ?? []) {
    const c = course(s.courseId)
    if (!c || !s.attending) continue
    const first = addDays(start, s.day)
    const skipped = Object.keys(skips)
      .filter((k) => k.startsWith(`${s.id}|`))
      .map((k) => stamp(at(addDays(parseISO(k.split('|')[1]), s.day), s.start)))
    event(`slot-${s.id}`, [
      `DTSTART:${stamp(at(first, s.start))}`,
      `DTEND:${stamp(at(first, s.end))}`,
      `RRULE:FREQ=WEEKLY;UNTIL=${untilRule}`,
      ...(skipped.length ? [`EXDATE:${skipped.join(',')}`] : []),
      `SUMMARY:${esc(`${c.short} · ${w.kind[s.kind] ?? s.kind}`)}`,
      `DESCRIPTION:${esc(c.name)}`,
      ...(s.room ? [`LOCATION:${esc(s.room)}`] : []),
      'CATEGORIES:CLASS',
    ])
  }

  // study blocks: weekly ones from the week they were made, one-off ones on their day
  for (const b of data.blocks ?? []) {
    const c = course(b.courseId)
    const day = addDays(parseISO(b.week), b.day)
    const title = b.title || (c ? w.defaultTitle(c.short) : '')
    event(`block-${b.id}`, [
      `DTSTART:${stamp(at(day, b.start))}`,
      `DTEND:${stamp(at(day, b.end))}`,
      ...(b.repeat === 'weekly' ? [`RRULE:FREQ=WEEKLY;UNTIL=${untilRule}`] : []),
      `SUMMARY:${esc(c && !title.includes(c.short) ? `${c.short} · ${title}` : title)}`,
      ...(c ? [`DESCRIPTION:${esc(c.name)}`] : []),
    ])
  }

  const allDay = (uid: string, date: string, summary: string, description = '') =>
    event(uid, [
      `DTSTART;VALUE=DATE:${dayStamp(parseISO(date))}`,
      `DTEND;VALUE=DATE:${dayStamp(addDays(parseISO(date), 1))}`,
      `SUMMARY:${esc(summary)}`,
      ...(description ? [`DESCRIPTION:${esc(description)}`] : []),
      'TRANSP:TRANSPARENT',
    ])
  for (const c of data.courses) if (c.examDate) allDay(`exam-${c.id}`, c.examDate, w.examOf(c.short), [c.name, c.examFormat].filter(Boolean).join(' · '))
  for (const p of data.projects ?? []) if (p.due) allDay(`project-${p.id}`, p.due, `${course(p.courseId)?.short ?? ''} · ${p.title}`.replace(/^ · /, ''))
  for (const x of data.tasks ?? [])
    if (x.due && !x.done) allDay(`task-${x.id}`, x.due, `${w.due}: ${course(x.courseId)?.short ?? ''} ${x.title}`.replace(/\s+/g, ' '))

  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

