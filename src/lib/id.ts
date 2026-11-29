/**
 * Random id. crypto.randomUUID only exists on HTTPS or localhost, but the app is also opened
 * from a phone over plain http on the local network, so fall back to getRandomValues there.
 */
export function uid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** A random id for this browser, kept across visits. Lets the server replace this device's earlier shares; says nothing about who you are. */
export function deviceId() {
  const key = 'polito-device'
  let id = localStorage.getItem(key)
  if (!id) {
    id = uid()
    localStorage.setItem(key, id)
  }
  return id
}
