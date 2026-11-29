import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** One synced planner: the data plus when it last changed (client clock, ms). */
export interface SyncRecord {
  data: Record<string, unknown>
  updatedAt: number
}

// Upstash Redis (Vercel Marketplace) when its env vars exist; a local folder otherwise (dev server).
const redisUrl = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
const redisToken = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
const useRedis = Boolean(redisUrl && redisToken)
export const redisAuth = useRedis ? { url: redisUrl!, token: redisToken! } : null
const localDir = path.join(process.cwd(), '.data', 'sync')

/** On Vercel there's no writable disk, so sync needs Redis there. */
export const storageReady = () => useRedis || !process.env.VERCEL

async function redis(command: (string | number)[]) {
  const res = await fetch(redisUrl!, {
    method: 'POST',
    headers: { Authorization: `Bearer ${redisToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  })
  if (!res.ok) throw new Error(`storage responded ${res.status}`)
  return ((await res.json()) as { result: unknown }).result
}

/** "sync:ABCD" → .data/sync/ABCD.json (keys are built by our own code, never straight from a request). */
const localPath = (key: string) => {
  const [dir, ...rest] = key.split(':')
  return path.join(localDir, '..', dir, `${rest.join('_')}.json`)
}

/** Any JSON value under a key: Redis on Vercel, a local file in dev. */
export async function getJson<T>(key: string): Promise<T | null> {
  if (useRedis) {
    const value = await redis(['GET', key])
    return typeof value === 'string' ? (JSON.parse(value) as T) : null
  }
  try {
    return JSON.parse(await readFile(localPath(key), 'utf8')) as T
  } catch {
    return null
  }
}

export async function putJson(key: string, value: unknown) {
  if (useRedis) {
    await redis(['SET', key, JSON.stringify(value)])
    return
  }
  await mkdir(path.dirname(localPath(key)), { recursive: true })
  await writeFile(localPath(key), JSON.stringify(value))
}

export async function deleteJson(key: string) {
  if (useRedis) {
    await redis(['DEL', key])
    return
  }
  await rm(localPath(key), { force: true })
}

/** Every key that starts with `prefix` (SCAN on Redis, the folder listing in dev). */
export async function listKeys(prefix: string): Promise<string[]> {
  if (useRedis) {
    const keys: string[] = []
    let cursor = '0'
    do {
      const [next, batch] = (await redis(['SCAN', cursor, 'MATCH', `${prefix}*`, 'COUNT', 200])) as [string, string[]]
      cursor = next
      keys.push(...batch)
    } while (cursor !== '0')
    return keys
  }
  const [dir, ...rest] = prefix.split(':')
  const start = rest.join('_')
  try {
    return (await readdir(path.join(localDir, '..', dir)))
      .filter((f) => f.endsWith('.json') && f.startsWith(start))
      .map((f) => `${dir}:${f.slice(0, -5)}`)
  } catch {
    return []
  }
}

export const getRecord = (code: string) => getJson<SyncRecord>(`sync:${code}`)
export const putRecord = (code: string, record: SyncRecord) => putJson(`sync:${code}`, record)

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  })
