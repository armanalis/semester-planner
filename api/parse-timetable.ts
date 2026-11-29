import { rateLimit } from './_lib/limit.js'
import { json } from './_lib/store.js'

/**
 * Reads a timetable screenshot with a free AI vision model and returns the classes as JSON.
 * Gemini (free tier) first; Groq (free tier) when Gemini is out of quota or down and GROQ_API_KEY is set.
 * The browser sends a downscaled JPEG (~300 KB) and falls back to its own reader if this fails.
 */

// base64 grows a file by 4/3; the client sends far less, this only turns away abuse (Vercel's own cap is 4.5 MB)
const MAX_BYTES = 4_000_000
const MIME = /^image\/(jpeg|png|webp)$/
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
const GROQ_MODEL = process.env.GROQ_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct'
const TIMEOUT_MS = 50_000

/** One class as the model reports it. The browser checks every field again before using it. */
export interface AiSlot {
  courseName: string
  courseCode: string
  dayOfWeek: number
  startTime: string
  endTime: string
  location: string
  kind: string
  color: string
}

const PROMPT = `You read screenshots of university weekly timetables (week, 3-day or day views from a phone, a web portal or a calendar app) and list every class in them.

Return JSON: {"slots": [...]}, one entry per class block. If the same course appears in several blocks, list each block separately.

Each entry:
- courseName: the course title only, cleaned up: no course code, room, teacher, time or type in it. Keep the original language and capitalization (Italian, Turkish, English…). Fix obvious line-break splits ("Machine learn-\\ning" → "Machine learning").
- courseCode: the official course code if one is printed (e.g. "01DTBND", "CENG 213"), else "".
- dayOfWeek: 0 = Monday, 1 = Tuesday, 2 = Wednesday, 3 = Thursday, 4 = Friday, 5 = Saturday, 6 = Sunday. Work out which column the block sits in from the day headers (any language or abbreviation: Lun/Mar/Mer/Gio/Ven, Pzt/Sal/Çar/Per/Cum, Mon/Tue…, or dates). Columns are read left to right; a block belongs to the column its horizontal center falls in. In a single-day view, use that day.
- startTime, endTime: 24-hour "HH:MM". Align the block's TOP edge and BOTTOM edge with the hour labels on the vertical time axis; blocks often span several rows, so measure the whole height, don't just copy the first label. Interpolate between gridlines (half and quarter hours are common: 08:30, 10:00, 11:30, 13:00, 14:30, 16:00, 17:30 at Italian universities). Convert 12-hour times (2pm → 14:00). If the block itself prints its times, trust those.
- location: room / classroom / building / lab if printed (e.g. "Aula 7T", "Lab 3", "B-204"), else "".
- kind: "lab" for laboratory sessions; "practice" for exercises, tutorials, esercitazioni, uygulama, problem sessions; otherwise "lecture".
- color: the block's fill color as "#RRGGBB", or "" if it has none.

Rules:
- Dark-mode screenshots, colored or striped cells and overlapping blocks are normal; read them the same way.
- Ignore empty cells, legends, headers, week pickers, navigation bars, clocks, battery icons and any other app or browser interface.
- Never invent classes. If nothing in the image is a timetable, return {"slots": []}.`

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    slots: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          courseName: { type: 'STRING' },
          courseCode: { type: 'STRING' },
          dayOfWeek: { type: 'INTEGER', minimum: 0, maximum: 6 },
          startTime: { type: 'STRING', description: '24-hour HH:MM' },
          endTime: { type: 'STRING', description: '24-hour HH:MM' },
          location: { type: 'STRING' },
          kind: { type: 'STRING', enum: ['lecture', 'lab', 'practice'] },
          color: { type: 'STRING', description: '#RRGGBB or empty' },
        },
        required: ['courseName', 'courseCode', 'dayOfWeek', 'startTime', 'endTime', 'location', 'kind', 'color'],
        propertyOrdering: ['dayOfWeek', 'startTime', 'endTime', 'courseName', 'courseCode', 'location', 'kind', 'color'],
      },
    },
  },
  required: ['slots'],
}

/** An upstream failure. `retryable` = quota or outage, so another provider may still work. */
class ProviderError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
  get retryable() {
    return this.status === 429 || this.status >= 500
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

/** Whatever the model sent → the AiSlot shape. Wrong types become empty values, not errors. */
function toSlots(raw: unknown): AiSlot[] {
  const list = Array.isArray(raw) ? raw : (raw as { slots?: unknown })?.slots
  if (!Array.isArray(list)) throw new ProviderError('bad_ai_output', 502)
  return list
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .map((s) => ({
      courseName: str(s.courseName ?? s.name ?? s.course),
      courseCode: str(s.courseCode ?? s.code),
      dayOfWeek: Number(s.dayOfWeek ?? s.day),
      startTime: str(s.startTime ?? s.start),
      endTime: str(s.endTime ?? s.end),
      location: str(s.location ?? s.room),
      kind: str(s.kind ?? s.type),
      color: str(s.color),
    }))
}

function parseJson(text: string) {
  try {
    // models sometimes wrap JSON in a ```json fence even when asked not to
    return JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''))
  } catch {
    throw new ProviderError('bad_ai_output', 502)
  }
}

async function post(url: string, body: unknown, headers: Record<string, string> = {}) {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    throw new ProviderError(`unreachable: ${(e as Error).name}`, 504)
  }
  if (!res.ok) throw new ProviderError(`upstream ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status)
  return res.json() as Promise<unknown>
}

async function gemini(apiKey: string, imageBase64: string, mimeType: string) {
  const data = (await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mimeType, data: imageBase64 } }, { text: PROMPT }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json', responseSchema: SCHEMA },
    },
    // header instead of ?key= so the key never ends up in a logged URL
    { 'x-goog-api-key': apiKey },
  )) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
  if (!text) throw new ProviderError('empty_ai_output', 502)
  return toSlots(parseJson(text))
}

async function groq(apiKey: string, imageBase64: string, mimeType: string) {
  const data = (await post(
    'https://api.groq.com/openai/v1/chat/completions',
    {
      model: GROQ_MODEL,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `${PROMPT}\n\nAnswer with the JSON object only.` },
            { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
          ],
        },
      ],
    },
    { Authorization: `Bearer ${apiKey}` },
  )) as { choices?: { message?: { content?: string } }[] }
  const text = data.choices?.[0]?.message?.content ?? ''
  if (!text) throw new ProviderError('empty_ai_output', 502)
  return toSlots(parseJson(text))
}

export async function POST(request: Request) {
  const geminiKey = process.env.GEMINI_API_KEY
  const groqKey = process.env.GROQ_API_KEY
  if (!geminiKey && !groqKey) return json({ error: 'not_configured' }, 503)

  const text = await request.text()
  if (text.length > MAX_BYTES) return json({ error: 'too_large' }, 413)
  let body: { imageBase64?: unknown; mimeType?: unknown }
  try {
    body = JSON.parse(text)
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  const { imageBase64, mimeType } = body
  if (typeof imageBase64 !== 'string' || !imageBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(imageBase64))
    return json({ error: 'bad_request' }, 400)
  if (typeof mimeType !== 'string' || !MIME.test(mimeType)) return json({ error: 'bad_request' }, 400)

  const limited = await rateLimit(request, 'parse')
  if (limited) return limited

  const providers = [
    geminiKey && { name: 'gemini', run: () => gemini(geminiKey, imageBase64, mimeType) },
    groqKey && { name: 'groq', run: () => groq(groqKey, imageBase64, mimeType) },
  ].filter((p) => !!p)

  let last: ProviderError | null = null
  for (const provider of providers) {
    try {
      const slots = await provider.run()
      return json({ provider: provider.name, slots })
    } catch (e) {
      last = e instanceof ProviderError ? e : new ProviderError(String(e), 500)
      console.error(`parse-timetable: ${provider.name} failed:`, last.message)
      // a bad image or bad key won't get better on another provider; quota and outages might
      if (!last.retryable) break
    }
  }
  return last?.status === 429 ? json({ error: 'ai_busy' }, 429) : json({ error: 'ai_failed' }, 502)
}
