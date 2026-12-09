import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { key, media, withKeys, type Service } from "../keys.ts"
import { addCredit, addSpend, get, runFfmpeg, safeName, sceneAssets, small, workFolder } from "./common.ts"
import { hyperframes } from "./hyperframes.ts"

export type Size = "landscape" | "portrait" | "square"
const pixels: Record<Size, [number, number]> = { landscape: [1536, 864], portrait: [864, 1536], square: [1024, 1024] }
const openaiSize: Record<Size, string> = { landscape: "1536x1024", portrait: "1024x1536", square: "1024x1024" }
const ratio: Record<Size, string> = { landscape: "16:9", portrait: "9:16", square: "1:1" }

const need = (id: string) => {
  const k = key(id)
  if (!k) throw new Error(`no key for ${id}: the owner enters it on the app's Keys page`)
  return k
}
const bytes = async (url: string, init: RequestInit = {}) => Buffer.from(await (await get(url, {}, init, 180000)).arrayBuffer())
const json = async <T,>(url: string, body: unknown, headers: Record<string, string>) =>
  (await (await get(url, {}, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, 180000)).json()) as T

export interface Reference {
  data: Buffer
  mime: string
}
type Make = (s: Service, prompt: string, size: Size, refs: readonly Reference[]) => Promise<Buffer>
export const takesReferences: Record<string, number> = { gemini: 3, openai: 4, cloudflare: 4 }

const STAMP = 1.07

const makers: Record<string, Make> = {
  async cloudflare(s, prompt, size, refs) {
    const [account = "", token = ""] = need("cloudflare").split(":")
    if (!account || !token) throw new Error('the Cloudflare key is the account id and an API token, as "id:token"')
    const [w, h] = pixels[size]
    const form = new FormData()
    form.append("prompt", prompt)
    form.append("width", String(Math.round(w / 16) * 16))
    form.append("height", String(Math.round(h / 16) * 16))
    refs.forEach((r, i) => form.append(`input_image_${i}`, new Blob([new Uint8Array(r.data)], { type: r.mime }), `ref-${i}.${r.mime.endsWith("png") ? "png" : "jpg"}`))
    const reply = await get(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${s.model}`, {}, { method: "POST", body: form, headers: { authorization: `Bearer ${token}` } }, 180000)
    const r = (await reply.json()) as { result?: { image?: string }; image?: string }
    const b64 = r.result?.image ?? r.image
    if (!b64) throw new Error("Cloudflare sent no picture")
    return Buffer.from(b64, "base64")
  },
  async pollinations(s, prompt, size) {
    const [w, h] = pixels[size]
    const own = key("pollinations")
    if (own) return bytes(`https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}?model=${encodeURIComponent(s.model ?? "flux")}&width=${w}&height=${h}`, { headers: { authorization: `Bearer ${own}` } })
    const raw = await bytes(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${w}&height=${Math.round(h * STAMP)}&model=${encodeURIComponent(s.model ?? "flux")}&nologo=true&private=true`)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poll-"))
    try {
      fs.writeFileSync(path.join(dir, "in"), raw)
      await runFfmpeg(["-i", path.join(dir, "in"), "-vf", `crop=iw:trunc(ih/${STAMP}/2)*2:0:0`, "-frames:v", "1", path.join(dir, "out.png")])
      return fs.readFileSync(path.join(dir, "out.png"))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  },
  async gemini(s, prompt, size, refs) {
    const r = await json<{ candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[] }>(
      `https://generativelanguage.googleapis.com/v1beta/models/${s.model}:generateContent`,
      { contents: [{ parts: [...refs.map((x) => ({ inlineData: { mimeType: x.mime, data: x.data.toString("base64") } })), { text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: ratio[size] } } },
      { "x-goog-api-key": need("gemini") },
    )
    const data = r.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data
    if (!data) throw new Error("Gemini sent no image (it may have refused the description)")
    return Buffer.from(data, "base64")
  },
  async openai(s, prompt, size, refs) {
    if (refs.length) {
      const form = new FormData()
      form.append("model", s.model ?? "gpt-image-1")
      form.append("prompt", prompt)
      form.append("size", openaiSize[size])
      if (s.quality) form.append("quality", s.quality)
      refs.forEach((x, i) => form.append("image[]", new Blob([new Uint8Array(x.data)], { type: x.mime }), `ref-${i}.${x.mime.endsWith("png") ? "png" : "jpg"}`))
      const reply = await get("https://api.openai.com/v1/images/edits", {}, { method: "POST", body: form, headers: { authorization: `Bearer ${need("openai")}` } }, 180000)
      const data = ((await reply.json()) as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json
      if (!data) throw new Error("OpenAI sent no image")
      return Buffer.from(data, "base64")
    }
    const r = await json<{ data?: { b64_json?: string }[] }>("https://api.openai.com/v1/images/generations", { model: s.model, prompt, size: openaiSize[size], n: 1, ...(s.quality ? { quality: s.quality } : {}) }, { authorization: `Bearer ${need("openai")}` })
    const data = r.data?.[0]?.b64_json
    if (!data) throw new Error("OpenAI sent no image")
    return Buffer.from(data, "base64")
  },
  async replicate(s, prompt, size) {
    const r = await json<{ output?: string | string[]; error?: string }>(`https://api.replicate.com/v1/models/${s.model}/predictions`, { input: { prompt, aspect_ratio: ratio[size], output_format: "png" } }, {
      authorization: `Bearer ${need("replicate")}`,
      prefer: "wait",
    })
    const url = Array.isArray(r.output) ? r.output[0] : r.output
    if (!url) throw new Error(`Replicate: ${r.error ?? "no image yet (try again)"}`)
    return bytes(url)
  },
  async fal(s, prompt, size) {
    const r = await json<{ images?: { url: string }[] }>(`https://fal.run/${s.model}`, { prompt, image_size: size === "square" ? "square_hd" : size === "portrait" ? "portrait_16_9" : "landscape_16_9" }, { authorization: `Key ${need("fal")}` })
    const url = r.images?.[0]?.url
    if (!url) throw new Error("fal.ai sent no image")
    return bytes(url)
  },
  async stability(s, prompt, size) {
    const form = new FormData()
    form.set("prompt", prompt)
    form.set("aspect_ratio", ratio[size])
    form.set("output_format", "png")
    const reply = await get(`https://api.stability.ai/v2beta/stable-image/generate/${s.model}`, {}, { method: "POST", body: form, headers: { authorization: `Bearer ${need("stability")}`, accept: "image/*" } }, 180000)
    return Buffer.from(await reply.arrayBuffer())
  },
}

export const generators = () => media().generators.map((g) => ({ ...g, ready: !g.key || !!key(g.id) }))

export function estimate(generator: string, count: number) {
  const g = media().generators.find((x) => x.id === generator)
  if (!g) throw new Error(`no generator ${generator}`)
  return { generator: g.name, model: g.model, count, dollars: Math.round((g.price ?? 0) * count * 100) / 100, free: !g.price }
}

export async function makeImage(chapter: string, generator: string, prompt: string, size: Size, scene: number, name: string, references: readonly string[] = []) {
  const g = media().generators.find((x) => x.id === generator)
  if (!g) throw new Error(`no generator ${generator}: ${media().generators.map((x) => x.id).join(", ")}`)
  const make = makers[g.id]
  if (!make) throw new Error(`${g.name} is listed but not built in`)
  const refs = references.map((r) => referenceOf(chapter, r))
  if (refs.length && !takesReferences[g.id])
    throw new Error(`${g.name} makes no picture from references: ${Object.keys(takesReferences).join(", ")} do`)
  if (refs.length > (takesReferences[g.id] ?? 0)) throw new Error(`${g.name} takes at most ${takesReferences[g.id]} references`)
  const image = g.key ? await withKeys(g.id, () => make(g, prompt, size, refs)) : await make(g, prompt, size, refs)
  const file = path.join(sceneAssets(chapter, scene), `${safeName(name)}.png`)
  fs.writeFileSync(file, image)
  if (g.price) addSpend(chapter, { generator: g.id, model: g.model ?? "", images: 1, dollars: g.price, scene })
  const rel = path.relative(chapter, file).replaceAll("\\", "/")
  addCredit(chapter, { file: rel, scene, title: prompt.slice(0, 120), author: `${g.name} (${g.model})`, source: "AI-generated", licence: "generated for this video", url: "" })
  const look = await small(file, path.join(workFolder(chapter, "made"), `${safeName(name)}-${Date.now()}.jpg`), 640)
  return { file: rel, look, dollars: g.price ?? 0, generator: g.name }
}

function referenceOf(chapter: string, picture: string): Reference {
  const file = path.resolve(chapter, picture.replace(/\\/g, "/").replace(/^\.\//, ""))
  if (!file.startsWith(path.resolve(chapter) + path.sep) || !fs.existsSync(file)) throw new Error(`no picture ${picture} in the chapter`)
  if (!/\.(png|jpe?g|webp)$/i.test(file)) throw new Error(`${picture}: a reference is a PNG, JPEG or WebP`)
  const data = fs.readFileSync(file)
  const mime = /\.png$/i.test(file) ? "image/png" : /\.webp$/i.test(file) ? "image/webp" : "image/jpeg"
  if (data.length > 4 * 2 ** 20) throw new Error(`${picture} is over 4 MB: send a smaller copy`)
  return { data, mime }
}

export async function cutOut(chapter: string, scene: number, picture: string) {
  const clean = picture.replace(/\\/g, "/").replace(/^\.\//, "")
  const from = [path.join(sceneAssets(chapter, scene), "..", clean), path.join(chapter, clean)].find((f) => path.resolve(f).startsWith(path.resolve(chapter)) && fs.existsSync(f))
  if (!from) throw new Error(`no picture ${picture} (in the scene's folder or the chapter's)`)
  const to = path.join(sceneAssets(chapter, scene), `${safeName(path.basename(from, path.extname(from)))}-cut.png`)
  await hyperframes(["remove-background", from, "-o", to], chapter, 10 * 60_000)
  if (!fs.existsSync(to)) throw new Error("the cut-out was not made")
  return path.relative(path.join(sceneAssets(chapter, scene), ".."), to).replaceAll("\\", "/")
}
