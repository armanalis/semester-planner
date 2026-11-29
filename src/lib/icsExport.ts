import { addDays, addWeeks, format, parseISO } from 'date-fns'
import type { PlannerData } from '../store'
import type { T } from './i18n'
import { mondayOf, weekKey } from './time'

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

export function buildCalendar(data: PlannerData, T: T, now = new Date()) {
  const { t } = T
  const course = (id: string) => data.courses.find((c) => c.id === id)
  const start = data.profile.semesterStart ? mondayOf(parseISO(data.profile.semesterStart)) : mondayOf(now)
  // the semester's last day, or 15 weeks from now if that's already past
  let until = addDays(addWeeks(start, SEMESTER_WEEKS), -1)
  if (until < now) until = addWeeks(mondayOf(now), SEMESTER_WEEKS)
  const untilRule = `${dayStamp(until)}T235959`
  const created = format(now, "yyyyMMdd'T'HHmmss'Z'")

  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Semester planner//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(t('appName'))}`]
  const event = (uid: string, props: string[]) => lines.push('BEGIN:VEVENT', `UID:${uid}@semester-planner`, `DTSTAMP:${created}`, ...props, 'END:VEVENT')

  // classes you go to, every week; weeks you skip become exceptions
  for (const s of data.slots) {
    const c = course(s.courseId)
    if (!c || !s.attending) continue
    const first = addDays(start, s.day)
    const skipped = Object.keys(data.skips)
      .filter((k) => k.startsWith(`${s.id}|`))
      .map((k) => stamp(at(addDays(parseISO(k.split('|')[1]), s.day), s.start)))
    event(`slot-${s.id}`, [
      `DTSTART:${stamp(at(first, s.start))}`,
      `DTEND:${stamp(at(first, s.end))}`,
      `RRULE:FREQ=WEEKLY;UNTIL=${untilRule}`,
      ...(skipped.length ? [`EXDATE:${skipped.join(',')}`] : []),
      `SUMMARY:${esc(`${c.short} · ${T.kind(s.kind)}`)}`,
      `DESCRIPTION:${esc(c.name)}`,
      ...(s.room ? [`LOCATION:${esc(s.room)}`] : []),
      'CATEGORIES:CLASS',
    ])
  }

  // study blocks: weekly ones from the week they were made, one-off ones on their day
  for (const b of data.blocks) {
    const c = course(b.courseId)
    const day = addDays(parseISO(b.week), b.day)
    const title = b.title || (c ? t('defaultTitle', { short: c.short }) : '')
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
  for (const c of data.courses) if (c.examDate) allDay(`exam-${c.id}`, c.examDate, t('examOf', { short: c.short }), [c.name, c.examFormat].filter(Boolean).join(' · '))
  for (const p of data.projects) if (p.due) allDay(`project-${p.id}`, p.due, `${course(p.courseId)?.short ?? ''} · ${p.title}`.replace(/^ · /, ''))
  for (const x of data.tasks)
    if (x.due && !x.done) allDay(`task-${x.id}`, x.due, `${t('due')}: ${course(x.courseId)?.short ?? ''} ${x.title}`.replace(/\s+/g, ' '))

  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

/** Saves the calendar file. On iPhone this opens "Add to Calendar"; on a computer it lands in Downloads. */
export function downloadCalendar(data: PlannerData, T: T) {
  const blob = new Blob([buildCalendar(data, T)], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `semester-planner-${weekKey(new Date())}.ics`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
