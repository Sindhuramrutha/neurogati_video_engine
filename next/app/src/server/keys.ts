import fs from "node:fs"
import path from "node:path"
import { key, keysOf, readKeys, withKeys, writeKeys } from "../../../engine/src/keys.ts"
import { repo } from "../../../engine/src/places.ts"

export { key, withKeys }

export interface Service {
  id: string
  name: string
  key: boolean
  about: string
  model?: string
  quality?: string
  price?: number
  free?: boolean
}
export interface Media {
  generators: Service[]
  pictures: Service[]
  voices: Service[]
  music: { id: string; about: string }
}

export const media = (): Media => JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "media.json"), "utf8")) as Media

const mask = (k: string) => (k.length <= 8 ? "••••" : `${k.slice(0, 3)}••••${k.slice(-4)}`)

export interface KeyHelp {
  url?: string
  steps?: string[]
  join?: string
  fields?: { label: string; placeholder?: string; pattern?: string; wrong?: string }[]
  check?: string
}
const help = (): Record<string, KeyHelp> => {
  try {
    return JSON.parse(fs.readFileSync(path.join(repo, "next", "config", "key-help.json"), "utf8")) as Record<string, KeyHelp>
  } catch {
    return {}
  }
}

export function keysView() {
  const keys = readKeys()
  const all = media()
  const how = help()
  const services = new Map<string, Service & { kinds: string[] }>()
  for (const [kind, list] of [["voices", all.voices], ["images", all.generators], ["pictures", all.pictures]] as const)
    for (const s of list) services.set(s.id, { ...s, ...services.get(s.id), kinds: [...(services.get(s.id)?.kinds ?? []), kind] })
  return [...services.values()].map((s) => {
    const all = keysOf(s.id)
    return { id: s.id, name: s.name, about: s.about, kinds: s.kinds, needsKey: s.key, set: all[0] ? mask(all[0]) : null, fallbacks: all.slice(1).map(mask), ...(how[s.id] ? { help: how[s.id] } : {}) }
  })
}

export function saveKey(id: string, value: string, slot: number | "new" = 0) {
  if (!keysView().some((s) => s.id === id)) throw new Error(`no such service: ${id}`)
  const h = help()[id]
  if (value.trim() && h?.fields?.length) {
    const parts = value.trim().split(h.join ?? ":")
    if (parts.length !== h.fields.length) throw new Error(`this key has ${h.fields.length} parts: ${h.fields.map((f) => f.label).join(" and ")}`)
    h.fields.forEach((f, i) => {
      if (f.pattern && !new RegExp(f.pattern).test(parts[i]!.trim())) throw new Error(f.wrong ?? `the ${f.label} does not look right`)
    })
  }
  const list = keysOf(id)
  const at = slot === "new" ? list.length : slot
  if (value.trim()) {
    if (list.includes(value.trim()) && list[at] !== value.trim()) throw new Error("that key is already saved here")
    list[Math.min(at, list.length)] = value.trim()
  } else list.splice(at, 1)
  const keys = readKeys()
  for (const k of Object.keys(keys)) if (k === id || (k.startsWith(`${id}#`) && /^\d+$/.test(k.slice(id.length + 1)))) delete keys[k]
  list.forEach((v, i) => (keys[i === 0 ? id : `${id}#${i + 1}`] = v))
  writeKeys(keys)
  return keysView()
}
