import { CALENDAR_WORDS, buildCalendar } from '../../api/_lib/ics'
import type { PlannerData } from '../store'
import type { Lang } from '../types'
import { weekKey } from './time'

export { buildCalendar }

/** Saves the calendar file. On iPhone this opens "Add to Calendar"; on a computer it lands in Downloads. */
export function downloadCalendar(data: PlannerData, lang: Lang) {
  const blob = new Blob([buildCalendar(data, CALENDAR_WORDS[lang])], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `semester-planner-${weekKey(new Date())}.ics`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
