import { wordsFor } from './_lib/digest.js'
import { rateLimit } from './_lib/limit.js'
import { pushKey, pushReady, send, vapidPublicKey, type Subscriber } from './_lib/push.js'
import { deleteJson, getRecord, json, putJson, storageReady } from './_lib/store.js'

const CODE = /^[A-HJ-NP-Z2-9]{8}$/

/** The key a browser needs to subscribe. */
export async function GET() {
  if (!pushReady()) return json({ error: 'not_configured' }, 503)
  return json({ publicKey: vapidPublicKey() })
}

async function body(request: Request) {
  const text = await request.text()
  if (text.length > 5_000) return null
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
}

/** Turn the morning reminder on for this browser, and send a first notification to show it works. */
export async function POST(request: Request) {
  if (!pushReady()) return json({ error: 'not_configured' }, 503)
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  const b = await body(request)
  const sub = b?.subscription as Subscriber['subscription'] | undefined
  const code = typeof b?.code === 'string' ? b.code : ''
  if (!b || !CODE.test(code) || !sub || typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://') || sub.endpoint.length > 1000 || !sub.keys?.p256dh || !sub.keys?.auth)
    return json({ error: 'bad_request' }, 400)
  const limited = await rateLimit(request, 'share')
  if (limited) return limited
  if (!(await getRecord(code))) return json({ error: 'not_found' }, 404)

  const lang = b.lang === 'it' ? 'it' : 'en'
  const timeZone = typeof b.timeZone === 'string' && b.timeZone.length < 60 ? b.timeZone : 'Europe/Rome'
  const record: Subscriber = {
    code,
    lang,
    timeZone,
    subscription: { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } },
    createdAt: Date.now(),
  }
  const w = wordsFor(lang)
  if ((await send(record.subscription, { title: w.onTitle, body: w.onBody, tag: 'welcome' })) === 'gone') return json({ error: 'subscription_gone' }, 410)
  await putJson(pushKey(sub.endpoint), record)
  return json({ ok: true })
}

/** Turn it off for this browser. */
export async function DELETE(request: Request) {
  if (!storageReady()) return json({ error: 'storage_missing' }, 503)
  const b = await body(request)
  if (typeof b?.endpoint !== 'string') return json({ error: 'bad_request' }, 400)
  await deleteJson(pushKey(b.endpoint))
  return json({ ok: true })
}
