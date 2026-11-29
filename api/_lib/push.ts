import { createHash } from 'node:crypto'
import webpush, { type PushSubscription } from 'web-push'

/** A phone or browser that asked for the morning reminder, tied to a sync code (the server reads the planner from there). */
export interface Subscriber {
  code: string
  lang: string
  timeZone: string
  subscription: PushSubscription
  createdAt: number
}

export const pushKey = (endpoint: string) => `push:${createHash('sha256').update(endpoint).digest('hex').slice(0, 32)}`

const publicKey = process.env.VAPID_PUBLIC_KEY ?? ''
const privateKey = process.env.VAPID_PRIVATE_KEY ?? ''
export const pushReady = () => Boolean(publicKey && privateKey)
export const vapidPublicKey = () => publicKey

let configured = false
/** Sends one notification. Returns 'gone' when the browser dropped the subscription (delete it then). */
export async function send(sub: PushSubscription, message: { title: string; body: string; url?: string; tag?: string }) {
  if (!configured) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://semester-planner-five.vercel.app', publicKey, privateKey)
    configured = true
  }
  try {
    await webpush.sendNotification(sub, JSON.stringify(message), { TTL: 6 * 3600, urgency: 'normal' })
    return 'sent' as const
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) return 'gone' as const
    throw e
  }
}
