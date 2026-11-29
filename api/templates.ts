import { rateLimit } from './_lib/limit.js'
import { getJson, json, putJson, storageReady } from './_lib/store.js'

/**
 * Course lists shared by students of the same program and year.
 * Each student's list is kept anonymously (a random device id, no names); the GET merges them
 * and says how many students take each course, so a newcomer can tick the ones they take.
 */

const PROGRAM = /^(polito|unito)-(bachelor|master)-[a-z0-9-]{2,90}$/
const CLIENT = /^[A-Za-z0-9-]{8,40}$/
const HUES = ['pink', 'orange', 'yellow', 'cyan', 'slate', 'green', 'violet']
const KINDS = ['lecture', 'lab', 'practice']
const MAX_BYTES = 60_000
/** newest lists kept per program-year; older ones drop off so a past year's timetable fades out */
const KEEP = 40

interface SharedSlot {
  day: number
  start: number
  end: number
  kind: string
  room: string
}
interface SharedCourse {
  name: string
  short: string
  hue: string
  slots: SharedSlot[]
}
interface Submission {
  client: string
  at: number
  courses: SharedCourse[]
}

const keyOf = (program: string, year: number) => `tpl:${program}:${year}`
/** course name key → devices that said "this course is wrong" */
const reportsOf = (program: string, year: number) => `tplr:${program}:${year}`
/** A course stays hidden once at least 2 students, and at least half as many as take it, report it. */
const hidden = (reports: number, takenBy: number) => reports >= 2 && reports * 2 >= takenBy
const nameKey = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '')
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const int = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null

function params(url: URL | Record<string, unknown>) {
  const get = (k: string) => (url instanceof URL ? url.searchParams.get(k) : url[k])
  const program = typeof get('program') === 'string' ? (get('program') as string) : ''
  const year = Number(get('year'))
  return PROGRAM.test(program) && Number.isInteger(year) && year >= 1 && year <= 3 ? { program, year } : null
}

/** Only well-formed courses and slots get stored; everything else is dropped quietly. */
function cleanCourses(raw: unknown): SharedCourse[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SharedCourse[] = []
  for (const c of raw.slice(0, 15)) {
    if (!c || typeof c !== 'object') continue
    const r = c as Record<string, unknown>
    const name = str(r.name, 120)
    if (name.length < 2 || seen.has(nameKey(name))) continue
    seen.add(nameKey(name))
    const slots: SharedSlot[] = []
    for (const s of Array.isArray(r.slots) ? r.slots.slice(0, 20) : []) {
      const x = (s ?? {}) as Record<string, unknown>
      const day = int(x.day, 0, 6)
      const start = int(x.start, 0, 1440)
      const end = int(x.end, 0, 1440)
      if (day === null || start === null || end === null || end <= start) continue
      slots.push({ day, start, end, kind: KINDS.includes(x.kind as string) ? (x.kind as string) : 'lecture', room: str(x.room, 60) })
    }
    out.push({ name, short: str(r.short, 8), hue: HUES.includes(r.hue as string) ? (r.hue as string) : 'slate', slots })
  }
  return out
}

/** Every student's list → one list with how many students take each course (newest timetable wins). */
function merge(subs: Submission[]) {
  const byName = new Map<string, { course: SharedCourse; takenBy: number; at: number }>()
  for (const sub of subs)
    for (const c of sub.courses) {
      const k = nameKey(c.name)
      const prev = byName.get(k)
      if (!prev) byName.set(k, { course: c, takenBy: 1, at: sub.at })
      else {
        prev.takenBy++
        if (sub.at > prev.at) Object.assign(prev, { course: c, at: sub.at })
      }
    }
  return [...byName.values()]
    .sort((a, b) => b.takenBy - a.takenBy || a.course.name.localeCompare(b.course.name))
    .map(({ course, takenBy }) => ({ ...course, takenBy }))
}

/** The merged course list for a program and year. */
export async function GET(request: Request) {
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  const p = params(new URL(request.url))
  if (!p) return json({ error: 'bad_request' }, 400)
  const limited = await rateLimit(request, 'sync')
  if (limited) return limited
  const subs = (await getJson<Submission[]>(keyOf(p.program, p.year))) ?? []
  const reports = (await getJson<Record<string, string[]>>(reportsOf(p.program, p.year))) ?? {}
  const courses = merge(subs).filter((c) => !hidden(reports[nameKey(c.name)]?.length ?? 0, c.takenBy))
  return json({ students: subs.length, courses })
}

/** Share (or replace) this device's course list for its program and year. */
export async function POST(request: Request) {
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  const text = await request.text()
  if (text.length > MAX_BYTES) return json({ error: 'too_large' }, 413)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(text)
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const p = params(body)
  const client = typeof body.client === 'string' && CLIENT.test(body.client) ? body.client : ''
  const courses = cleanCourses(body.courses)
  if (!p || !client || !courses.length) return json({ error: 'bad_request' }, 400)
  const limited = await rateLimit(request, 'share')
  if (limited) return limited

  const key = keyOf(p.program, p.year)
  const subs = ((await getJson<Submission[]>(key)) ?? []).filter((s) => s.client !== client)
  subs.push({ client, at: Date.now(), courses })
  await putJson(key, subs.slice(-KEEP))
  return json({ ok: true })
}

/** Take this device's shared course list back out. */
export async function DELETE(request: Request) {
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  let body: Record<string, unknown>
  try {
    body = JSON.parse(await request.text())
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const p = params(body)
  const client = typeof body.client === 'string' && CLIENT.test(body.client) ? body.client : ''
  if (!p || !client) return json({ error: 'bad_request' }, 400)
  const limited = await rateLimit(request, 'share')
  if (limited) return limited
  const key = keyOf(p.program, p.year)
  const subs = (await getJson<Submission[]>(key)) ?? []
  await putJson(key, subs.filter((s) => s.client !== client))
  return json({ ok: true })
}

/** "This course is wrong / doesn't exist": one vote per device and course. */
export async function PATCH(request: Request) {
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  let body: Record<string, unknown>
  try {
    body = JSON.parse((await request.text()).slice(0, 2_000))
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const p = params(body)
  const client = typeof body.client === 'string' && CLIENT.test(body.client) ? body.client : ''
  const course = nameKey(str(body.course, 120))
  if (!p || !client || !course) return json({ error: 'bad_request' }, 400)
  const limited = await rateLimit(request, 'share')
  if (limited) return limited
  const key = reportsOf(p.program, p.year)
  const reports = (await getJson<Record<string, string[]>>(key)) ?? {}
  reports[course] = [...new Set([...(reports[course] ?? []), client])].slice(-50)
  await putJson(key, reports)
  return json({ ok: true })
}
