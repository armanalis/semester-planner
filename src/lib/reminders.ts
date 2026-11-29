import { useSync } from './sync'

/** Turning the morning reminder on and off for this browser (Web Push through the service worker). */

export type ReminderSupport = 'ok' | 'unsupported' | 'install-first' | 'denied'

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export function reminderSupport(): ReminderSupport {
  // iPhone only allows notifications for apps added to the home screen
  if (isIOS() && !installed()) return 'install-first'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return 'ok'
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) ?? navigator.serviceWorker.register('/sw.js')
}

export async function currentSubscription() {
  if (reminderSupport() !== 'ok') return null
  return (await (await registration()).pushManager.getSubscription()) ?? null
}

const toKey = (base64: string) => {
  const raw = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** Asks for permission, subscribes, and registers with the server (which sends a first notification). Throws an error key. */
export async function enableReminders(lang: string) {
  const code = useSync.getState().code
  if (!code) throw new Error('need_sync')
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('denied')
  const res = await fetch('/api/push')
  if (!res.ok) throw new Error('not_configured')
  const { publicKey } = (await res.json()) as { publicKey: string }
  const reg = await registration()
  await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) }))
  const saved = await fetch('/api/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, subscription: sub.toJSON(), lang, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
  })
  if (!saved.ok) throw new Error(((await saved.json().catch(() => ({}))) as { error?: string }).error ?? 'failed')
}

export async function disableReminders() {
  const sub = await currentSubscription()
  if (!sub) return
  await fetch('/api/push', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined)
  await sub.unsubscribe()
}
