import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import { blocksForWeek, isAttending, type PlannerData } from '../store'
import type { Course, Topic } from '../types'
import { dayIndex, isoDay, weekKey } from './time'

export interface ProposedBlock {
  key: string
  courseId: string
  date: Date
  start: number
  end: number
  title: string
}

const LENGTH = 90
const FIRST = 9 * 60
const LAST_END = 20 * 60 + 30
/** at most this many review blocks a day, all exams together */
const PER_DAY = 2
/** review starts at most this many days before an exam */
const WINDOW = 14

export const upcomingExams = (courses: Course[], today = new Date()) =>
  courses
    .filter((c) => !c.grade && c.examDate && differenceInCalendarDays(parseISO(c.examDate), today) >= 0)
    .sort((a, b) => a.examDate.localeCompare(b.examDate))

/** Weakest first: not started, seen in class, reviewed. Confident topics need no block. */
export const weakTopics = (topics: Topic[], courseId: string) =>
  topics.filter((x) => x.courseId === courseId && x.level < 3).sort((a, b) => a.level - b.level)

/** Is [start, end) free on that date: no class you go to, no study block, nothing proposed already? */
function freeAt(data: PlannerData, taken: ProposedBlock[], date: Date, start: number, end: number) {
  const week = weekKey(date)
  const day = dayIndex(date)
  const overlaps = (s: number, e: number) => s < end && start < e
  if (data.slots.some((s) => s.day === day && isAttending(s, data.skips, week) && overlaps(s.start, s.end))) return false
  if (blocksForWeek(data.blocks, week).some((b) => b.day === day && overlaps(b.start, b.end))) return false
  return !taken.some((p) => isoDay(p.date) === isoDay(date) && overlaps(p.start, p.end))
}

/**
 * Review blocks for each upcoming exam: one per weak topic (at least one), spread over the days before it,
 * at the first free 90-minute slot between 9:00 and 20:30, never on Sundays, at most two a day.
 */
export function planReview(data: PlannerData, courseIds: string[], t: (k: 'reviewBlock' | 'reviewAll', v: Record<string, string>) => string, today = new Date()) {
  const proposed: ProposedBlock[] = []
  const exams = upcomingExams(data.courses, today).filter((c) => courseIds.includes(c.id))
  for (const c of exams) {
    const exam = parseISO(c.examDate)
    const days: Date[] = []
    for (let d = Math.max(1, differenceInCalendarDays(exam, today) - WINDOW); d < differenceInCalendarDays(exam, today); d++) {
      const date = addDays(today, d)
      if (dayIndex(date) !== 6) days.push(date)
    }
    if (!days.length) continue
    const topics = weakTopics(data.topics, c.id)
    // weakest topics first; the last block before the exam is for going over everything
    const want = Math.min(topics.length + 1, days.length * PER_DAY)
    const titles = [...topics.slice(0, want - 1).map((x) => t('reviewBlock', { short: c.short, topic: x.title })), t('reviewAll', { short: c.short })]
    // spread evenly, ending the day before the exam
    const picks = Array.from({ length: want }, (_, i) => days[Math.floor(((i + 1) * days.length) / want) - 1])
    picks.forEach((date, i) => {
      if (proposed.filter((p) => isoDay(p.date) === isoDay(date)).length >= PER_DAY) return
      for (let start = FIRST; start + LENGTH <= LAST_END; start += 30)
        if (freeAt(data, proposed, date, start, start + LENGTH)) {
          proposed.push({ key: `${c.id}-${i}`, courseId: c.id, date, start, end: start + LENGTH, title: titles[i] })
          return
        }
    })
  }
  return proposed.sort((a, b) => a.date.getTime() - b.date.getTime() || a.start - b.start)
}
