import { templateFor } from '../data/catalog'
import type { HueKey, SlotKind } from '../types'
import { deviceId } from './id'

export interface OfferSlot {
  day: number
  start: number
  end: number
  kind: SlotKind
  room: string
}
export interface OfferCourse {
  name: string
  short: string
  hue: HueKey
  /** how many students who shared their list take this course (0 for the built-in template) */
  takenBy: number
  slots: OfferSlot[]
}
/** Courses a new student can pick from: shared by others in the same program and year, or our own template. */
export interface Offer {
  source: 'shared' | 'builtin'
  students: number
  courses: OfferCourse[]
}

function builtin(programId: string, year: number): Offer | null {
  const tpl = templateFor(programId, year)
  if (!tpl) return null
  return {
    source: 'builtin',
    students: 0,
    courses: tpl.courses.map((c) => ({
      name: c.name,
      short: c.short,
      hue: c.hue,
      takenBy: 0,
      slots: tpl.slots.filter((s) => s.courseId === c.id).map(({ day, start, end, kind, room }) => ({ day, start, end, kind, room })),
    })),
  }
}

/** Shared lists first; the built-in template when nobody has shared yet or the server can't be reached. */
export async function loadOffer(programId: string, year: number): Promise<Offer | null> {
  if (!programId || programId === 'other') return null
  try {
    const res = await fetch(`/api/templates?program=${encodeURIComponent(programId)}&year=${year}`)
    if (res.ok) {
      const body = (await res.json()) as { students: number; courses: OfferCourse[] }
      if (body.students > 0 && body.courses.length) return { source: 'shared', students: body.students, courses: body.courses }
    }
  } catch {
    // offline or no server (static preview): fall through
  }
  return builtin(programId, year)
}

/** A course is pre-ticked when at least half the students who shared take it (or it's our own template). */
export const preselected = (offer: Offer, c: OfferCourse) => offer.source === 'builtin' || c.takenBy * 2 >= offer.students

/** Share this student's course list with the next students of the same program and year. Course names and times only. */
export function shareCourses(
  programId: string,
  year: number,
  courses: { id: string; name: string; short: string; hue: HueKey }[],
  slots: { courseId: string; day: number; start: number; end: number; kind: SlotKind; room: string }[],
) {
  const body = {
    program: programId,
    year,
    client: deviceId(),
    courses: courses.map((c) => ({
      name: c.name,
      short: c.short,
      hue: c.hue,
      slots: slots.filter((s) => s.courseId === c.id).map(({ day, start, end, kind, room }) => ({ day, start, end, kind, room })),
    })),
  }
  // keepalive: the page navigates away right after finishing setup
  return fetch('/api/templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(
    () => undefined,
  )
}

/** Take this device's shared course list back out of its program and year. */
export async function unshareCourses(programId: string, year: number) {
  const res = await fetch('/api/templates', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ program: programId, year, client: deviceId() }),
  })
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `http_${res.status}`)
}

/** Flag a shared course as wrong; enough flags hide it for everyone. */
export function reportCourse(programId: string, year: number, course: string) {
  return fetch('/api/templates', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ program: programId, year, client: deviceId(), course }),
  }).catch(() => undefined)
}
