import { AsyncLocalStorage } from "node:async_hooks"
import fs from "node:fs"
import path from "node:path"
import { pipeline } from "./places.ts"
import { readJson, saveText } from "./safe.ts"

export const keysFile = path.join(pipeline, "runtime-data", "app", "keys.json")

export const readKeys = (): Record<string, string> => (fs.existsSync(keysFile) ? readJson<Record<string, string>>(keysFile) : {})

export function keysOf(id: string): string[] {
  const all = readKeys()
  const extra = Object.keys(all)
    .filter((k) => k.startsWith(`${id}#`) && /^\d+$/.test(k.slice(id.length + 1)))
    .sort((a, b) => Number(a.slice(id.length + 1)) - Number(b.slice(id.length + 1)))
  return [all[id], ...extra.map((k) => all[k])].filter((k): k is string => !!k)
}

const trying = new AsyncLocalStorage<{ id: string; key: string }>()

export const key = (id: string): string | undefined => {
  const t = trying.getStore()
  if (t?.id === id) return t.key
  return keysOf(id)[0] || (id === "gemini" ? process.env.GEMINI_API_KEY : undefined) || undefined
}

const keysFault = (e: unknown) =>
  /\b(401|402|403|429)\b|quota|credit|insufficient|billing|rate.?limit|exceeded|unauthori[sz]ed|invalid.{0,12}key|key was refused|payment/i.test(String((e as Error)?.message ?? e))
const resting = new Map<string, number>()
const REST_MS = 30 * 60_000

export async function withKeys<T>(id: string, job: () => Promise<T>): Promise<T> {
  const all = keysOf(id)
  if (all.length <= 1) return job()
  const now = Date.now()
  const order = [...all.filter((k) => (resting.get(k) ?? 0) < now), ...all.filter((k) => (resting.get(k) ?? 0) >= now)]
  const why: string[] = []
  for (const [i, k] of order.entries()) {
    try {
      const done = await trying.run({ id, key: k }, job)
      resting.delete(k)
      return done
    } catch (e) {
      if (!keysFault(e)) throw e
      resting.set(k, Date.now() + REST_MS)
      why.push(`key ${all.indexOf(k) + 1}: ${String((e as Error).message ?? e).slice(0, 160)}`)
      if (i === order.length - 1) throw new Error(`every ${id} key was refused (${why.join("; ")})`)
    }
  }
  throw new Error(`no ${id} key`)
}

export function writeKeys(keys: Record<string, string>) {
  fs.mkdirSync(path.dirname(keysFile), { recursive: true })
  saveText(keysFile, JSON.stringify(keys, null, 2) + "\n")
}
