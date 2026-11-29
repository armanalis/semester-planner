import { digest } from './_lib/digest.js'
import { pushReady, send, type Subscriber } from './_lib/push.js'
import { deleteJson, getJson, getRecord, json, listKeys } from './_lib/store.js'

/**
 * Runs every morning (vercel.json "crons"): sends each subscribed device its day.
 * Vercel calls it with "Authorization: Bearer $CRON_SECRET"; anyone else is turned away.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401)
  if (!pushReady()) return json({ error: 'not_configured' }, 503)

  const counts = { sent: 0, empty: 0, removed: 0, failed: 0 }
  for (const key of await listKeys('push:')) {
    const sub = await getJson<Subscriber>(key)
    const record = sub && (await getRecord(sub.code))
    if (!sub || !record) {
      await deleteJson(key)
      counts.removed++
      continue
    }
    const message = digest(record.data, sub.lang, sub.timeZone)
    if (!message) {
      counts.empty++
      continue
    }
    try {
      if ((await send(sub.subscription, { ...message, url: '/', tag: 'daily' })) === 'gone') {
        await deleteJson(key)
        counts.removed++
      } else counts.sent++
    } catch (e) {
      console.error('reminder failed', (e as Error).message)
      counts.failed++
    }
  }
  return json(counts)
}
