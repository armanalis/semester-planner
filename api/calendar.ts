import { randomBytes } from 'node:crypto'
import { CALENDAR_WORDS, buildCalendar } from './_lib/ics.js'
import { rateLimit } from './_lib/limit.js'
import { deleteJson, getJson, getRecord, json, putJson, storageReady } from './_lib/store.js'

/**
 * A read-only calendar feed (Google Calendar "From URL", Apple Calendar "Subscribe") built from the synced planner.
 * It uses its own random token, never the sync code, so sharing the link can't give anyone edit access.
 */

const CODE = /^[A-HJ-NP-Z2-9]{8}$/
const TOKEN = /^[A-Za-z0-9_-]{20,40}$/

interface Feed {
  code: string
  lang: 'en' | 'it'
}

/** Make (or, with rotate, replace) the calendar link for a sync code. */
export async function POST(request: Request) {
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  let body: Record<string, unknown>
  try {
    body = JSON.parse((await request.text()).slice(0, 2_000))
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const code = typeof body.code === 'string' && CODE.test(body.code) ? body.code : ''
  if (!code) return json({ error: 'invalid_code' }, 400)
  const limited = await rateLimit(request, 'share')
  if (limited) return limited
  if (!(await getRecord(code))) return json({ error: 'not_found' }, 404)

  const lang = body.lang === 'it' ? 'it' : 'en'
  const old = await getJson<string>(`calfor:${code}`)
  if (old && !body.rotate) {
    await putJson(`cal:${old}`, { code, lang } satisfies Feed)
    return json({ token: old })
  }
  if (old) await deleteJson(`cal:${old}`)
  const token = randomBytes(18).toString('base64url')
  await putJson(`cal:${token}`, { code, lang } satisfies Feed)
  await putJson(`calfor:${code}`, token)
  return json({ token })
}

/** The feed itself. Calendar apps fetch it every few hours. */
export async function GET(request: Request) {
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  const token = new URL(request.url).searchParams.get('t') ?? ''
  if (!TOKEN.test(token)) return json({ error: 'not_found' }, 404)
  const limited = await rateLimit(request, 'sync')
  if (limited) return limited
  const feed = await getJson<Feed>(`cal:${token}`)
  const record = feed && (await getRecord(feed.code))
  if (!feed || !record) return json({ error: 'not_found' }, 404)
  const ics = buildCalendar(record.data as unknown as Parameters<typeof buildCalendar>[0], CALENDAR_WORDS[feed.lang])
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="semester-planner.ics"',
      'Cache-Control': 'public, max-age=900',
    },
  })
}
