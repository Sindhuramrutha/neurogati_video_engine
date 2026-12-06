// The owner's keys for outside services (image generators, archives, cloud voices): entered on the app's Keys page,
// kept outside the repo in …\pipeline\runtime-data\app\keys.json, never written into a chapter, a log or a commit.
// A service may have fallback keys (30 Nov, the owner: "an option to add more ... as a fallback, for all the others
// also"): kept as "<id>#2", "<id>#3"...; when a key is refused or out of credit, the next is tried, and the refused one
// rests for a while.
import { AsyncLocalStorage } from "node:async_hooks"
import fs from "node:fs"
import path from "node:path"
import { pipeline } from "./places.ts"
import { readJson, saveText } from "./safe.ts"

export const keysFile = path.join(pipeline, "runtime-data", "app", "keys.json")

export const readKeys = (): Record<string, string> => (fs.existsSync(keysFile) ? readJson<Record<string, string>>(keysFile) : {})

/** A service's keys in order: its own first, then its fallbacks. */
export function keysOf(id: string): string[] {
  const all = readKeys()
  const extra = Object.keys(all)
    .filter((k) => k.startsWith(`${id}#`) && /^\d+$/.test(k.slice(id.length + 1)))
    .sort((a, b) => Number(a.slice(id.length + 1)) - Number(b.slice(id.length + 1)))
  return [all[id], ...extra.map((k) => all[k])].filter((k): k is string => !!k)
}

/** The key being tried now, inside withKeys. */
const trying = new AsyncLocalStorage<{ id: string; key: string }>()

/** A service's key, or undefined: the one being tried, else its first. Gemini's also comes from the environment, as
 *  HyperFrames reads it. */
export const key = (id: string): string | undefined => {
  const t = trying.getStore()
  if (t?.id === id) return t.key
  return keysOf(id)[0] || (id === "gemini" ? process.env.GEMINI_API_KEY : undefined) || undefined
}

/** Whether a failure is the key's (refused, out of credit, over its limit), so another key may do. */
const keysFault = (e: unknown) =>
  /\b(401|402|403|429)\b|quota|credit|insufficient|billing|rate.?limit|exceeded|unauthori[sz]ed|invalid.{0,12}key|key was refused|payment/i.test(String((e as Error)?.message ?? e))
/** Keys refused lately, resting until then (in this run of the app only). */
const resting = new Map<string, number>()
const REST_MS = 30 * 60_000

/** Runs `job` with the service's keys in turn: the first that is not the key's fault answers. With one key or none,
 *  just runs it. */
export async function withKeys<T>(id: string, job: () => Promise<T>): Promise<T> {
  const all = keysOf(id)
  if (all.length <= 1) return job()
  const now = Date.now()
  // the ones not resting first, in the owner's order; the resting ones after, in case all are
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
