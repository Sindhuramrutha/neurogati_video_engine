// Real pictures from free archives and museums (plan item 27), for the Director: searched, shown to it
// small, kept full-size in a scene's assets/ with their credit. Only free licences: public domain, CC0, CC BY,
// CC BY-SA (no NC, no ND), and the free-to-use licences of Pexels and Pixabay. Sources and keys: next/config/media.json, keys.ts. Ported from the old app
// (app/core/scenes/picture-search.js); the agent itself looks and chooses.
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { key, media, withKeys } from "../keys.ts"
import { addCredit, drawSvg, get, getJson, safeName, sceneAssets, small, workFolder } from "./common.ts"
import { saveText } from "../../../../engine/src/safe.ts"

export interface Candidate {
  id: string
  source: string
  title: string
  author: string
  licence: string
  page: string
  /** Small first, then larger: the first that downloads is used. */
  thumb: string
  full: string
  /** A vector drawing (SVG): kept as it is, so its parts can be coloured, taken apart and animated. */
  vector?: boolean
}

const plain = (v: unknown, most = 200) =>
  String(v ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, most)
const idOf = (s: string) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 10)
const FREE = /^(public domain|pd\b|pdm|cc0|cc[ -]by(-sa)?\b)/i
const RESTRICTED = /\b(nc|nd|non-?commercial|no ?deriv)/i

type Search = (q: string, most: number) => Promise<Candidate[]>

const openverse: Search = async (q, most) => {
  const names: Record<string, string> = { pdm: "Public Domain Mark", cc0: "CC0", by: "CC BY", "by-sa": "CC BY-SA" }
  const data = await getJson<{ results?: Record<string, string>[] }>("https://api.openverse.org/v1/images/", { q, license: Object.keys(names).join(","), page_size: most, mature: "false" })
  return (data.results ?? []).map((i) => ({
    id: idOf(i.id ?? i.url ?? ""),
    source: `${i.source ?? "Openverse"} (via Openverse)`,
    title: plain(i.title),
    author: plain(i.creator, 120),
    licence: `${names[i.license ?? ""] ?? i.license} ${i.license_version ?? ""}`.trim(),
    page: i.foreign_landing_url ?? "",
    thumb: i.thumbnail ?? i.url ?? "",
    full: i.url ?? "",
  }))
}

const wikimediaOf = (kind: "bitmap" | "drawing"): Search => async (q, most) => {
  const data = await getJson<{ query?: { pages?: Record<string, { title?: string; index?: number; imageinfo?: { thumburl?: string; url?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] }> } }>(
    "https://commons.wikimedia.org/w/api.php",
    { action: "query", format: "json", generator: "search", gsrsearch: `${q} filetype:${kind}`, gsrnamespace: 6, gsrlimit: most * 2, prop: "imageinfo", iiprop: "url|extmetadata|size", iiurlwidth: 1600 },
  )
  const out: Candidate[] = []
  for (const page of Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))) {
    const info = page.imageinfo?.[0]
    const meta = (k: string) => plain(info?.extmetadata?.[k]?.value)
    const licence = meta("LicenseShortName")
    if (!info || !FREE.test(licence) || RESTRICTED.test(licence)) continue
    out.push({
      id: idOf(info.descriptionurl ?? page.title ?? ""),
      source: "Wikimedia Commons",
      title: meta("ObjectName") || plain(page.title).replace(/^File:/, ""),
      author: meta("Artist").slice(0, 120),
      licence,
      page: info.descriptionurl ?? "",
      thumb: info.thumburl ?? info.url ?? "",
      full: kind === "drawing" ? (info.url ?? "") : (info.thumburl ?? info.url ?? ""),
      ...(kind === "drawing" ? { vector: true } : {}),
    })
    if (out.length >= most) break
  }
  return out
}
const wikimedia = wikimediaOf("bitmap")
/** Wikimedia's vector drawings: labelled lobes, synapses, circuits, maps. */
const wikimediaVector = wikimediaOf("drawing")

/** Bioicons: 2,829 science drawings in vector (Servier's among them), each with its own free licence. */
let bioiconsList: Promise<{ name: string; category: string; license: string; author: string }[]> | undefined
const bioicons: Search = async (q, most) => {
  bioiconsList ??= getJson<{ name: string; category: string; license: string; author: string }[]>("https://bioicons.com/icons/icons.json").catch((e: Error) => {
    bioiconsList = undefined
    throw e
  })
  const terms = q.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2)
  const score = (x: { name: string; category: string }) => terms.reduce((n, t) => n + (x.name.toLowerCase().includes(t.replace(/s$/, "")) ? 3 : x.category.toLowerCase().includes(t) ? 1 : 0), 0)
  return (await bioiconsList)
    .map((x) => ({ x, s: score(x) }))
    .filter((y) => y.s >= 3)
    .sort((a, b) => b.s - a.s)
    .slice(0, most)
    .map(({ x }) => {
      const url = `https://bioicons.com/icons/${x.license}/${encodeURIComponent(x.category)}/${encodeURIComponent(x.author)}/${encodeURIComponent(x.name)}.svg`
      return { id: idOf(url), source: "Bioicons", title: x.name.replace(/[_-]+/g, " "), author: x.author.replace(/[_-]+/g, " "), licence: x.license.replace(/^cc-/, "CC ").replace(/^CC 0$/, "CC0").toUpperCase().replace("-", "-"), page: "https://bioicons.com", thumb: url, full: url, vector: true }
    })
}

/** Iconify: over 200,000 small marks in about 200 sets; only sets under a free licence. */
const iconify: Search = async (q, most) => {
  const found = await getJson<{ icons?: string[]; collections?: Record<string, { name?: string; author?: { name?: string }; license?: { title?: string; spdx?: string; url?: string } }> }>("https://api.iconify.design/search", { query: q.split(/\s+/).slice(0, 2).join(" "), limit: 48 })
  const seen = new Set<string>()
  const out: Candidate[] = []
  for (const icon of found.icons ?? []) {
    const [set = "", name = ""] = icon.split(":")
    const c = found.collections?.[set]
    if (!c?.license?.spdx || /NC|ND|GPL/i.test(c.license.spdx) || seen.has(set)) continue
    seen.add(set) // one drawing of each set, to choose the set by its style
    const url = `https://api.iconify.design/${set}/${name}.svg?height=512`
    out.push({ id: idOf(url), source: `${c.name ?? set} (Iconify)`, title: name.replace(/-/g, " "), author: c.author?.name ?? "", licence: c.license.title ?? c.license.spdx, page: `https://icon-sets.iconify.design/${set}/${name}/`, thumb: url, full: url, vector: true })
    if (out.length >= most) break
  }
  return out
}

/** PhyloPic: silhouettes of living things, by name. */
const phylopic: Search = async (q, most) => {
  const { build } = await getJson<{ build: number }>("https://api.phylopic.org/")
  const name = q.toLowerCase().replace(/[^a-z ]/g, "").trim()
  const page = await getJson<{ _embedded?: { items?: { uuid: string; attribution?: string | null; _links?: { self?: { title?: string }; license?: { href?: string }; rasterFiles?: { href: string; sizes: string }[]; vectorFile?: { href: string } } }[] } }>("https://api.phylopic.org/images", { build, filter_name: name, page: 0, embed_items: "true" })
  return (page._embedded?.items ?? []).flatMap((i) => {
    const licence = i._links?.license?.href ?? ""
    if (/\/by-nc|-nd/.test(licence) || !i._links?.vectorFile) return []
    return [{ id: idOf(i.uuid), source: "PhyloPic", title: plain(i._links.self?.title) || q, author: plain(i.attribution, 120), licence: /zero/.test(licence) ? "CC0" : /mark/.test(licence) ? "Public Domain Mark" : /by-sa/.test(licence) ? "CC BY-SA" : "CC BY", page: `https://www.phylopic.org/images/${i.uuid}`, thumb: i._links.vectorFile.href, full: i._links.vectorFile.href, vector: true }]
  }).slice(0, most)
}

/** SMK, Denmark's national gallery: prints, anatomy lessons, portraits, in the public domain. */
const smk: Search = async (q, most) => {
  const data = await getJson<{ items?: { id: string; object_number?: string; titles?: { title?: string }[]; artist?: string[]; image_native?: string; image_thumbnail?: string; frontend_url?: string }[] }>("https://api.smk.dk/api/v1/art/search/", { keys: q, filters: "[has_image:true],[public_domain:true]", offset: 0, rows: most })
  return (data.items ?? []).filter((i) => i.image_native).map((i) => ({ id: idOf(`smk-${i.id}`), source: "SMK, Denmark", title: plain(i.titles?.[0]?.title), author: plain(i.artist?.[0], 120), licence: "CC0", page: i.frontend_url ?? "https://open.smk.dk", thumb: i.image_thumbnail ?? i.image_native!, full: i.image_native! }))
}

/** iNaturalist: photographs of living things, only CC0 and CC BY. */
const inaturalist: Search = async (q, most) => {
  const data = await getJson<{ results?: { uri?: string; taxon?: { name?: string; preferred_common_name?: string }; photos?: { id: number; url?: string; license_code?: string; attribution?: string }[] }[] }>("https://api.inaturalist.org/v1/observations", { q, photo_license: "cc0,cc-by", quality_grade: "research", order_by: "votes", per_page: most })
  return (data.results ?? []).flatMap((r) => {
    const p = (r.photos ?? []).find((x) => /^(cc0|cc-by)$/.test(x.license_code ?? ""))
    return p?.url ? [{ id: idOf(`inat-${p.id}`), source: "iNaturalist", title: plain(r.taxon?.preferred_common_name ?? r.taxon?.name ?? q), author: plain(p.attribution, 120), licence: p.license_code === "cc0" ? "CC0" : "CC BY", page: r.uri ?? "", thumb: p.url.replace("square", "medium"), full: p.url.replace("square", "original") }] : []
  })
}

const wellcome: Search = async (q, most) => {
  const licences: Record<string, string> = { pdm: "Public Domain Mark", "cc-0": "CC0", "cc-by": "CC BY 4.0", "cc-by-sa": "CC BY-SA 4.0" }
  const data = await getJson<{ results?: { id: string; title?: string; contributors?: { agent?: { label?: string } }[]; items?: { locations?: { locationType?: { id?: string }; url?: string; license?: { id?: string } }[] }[] }[] }>(
    "https://api.wellcomecollection.org/catalogue/v2/works",
    { query: q, workType: "k", "items.locations.license": Object.keys(licences).join(","), include: "items,contributors", pageSize: most * 2 },
  )
  const out: Candidate[] = []
  for (const w of data.results ?? []) {
    const locations = (w.items ?? []).flatMap((i) => i.locations ?? [])
    const image = locations.find((l) => l.locationType?.id === "iiif-image")
    const licence = locations.map((l) => l.license?.id ?? "").find((id) => id in licences)
    if (!image?.url || !licence) continue
    const base = image.url.replace(/\/info\.json$/, "")
    out.push({
      id: idOf(w.id),
      source: "Wellcome Collection",
      title: plain(w.title, 240),
      author: plain((w.contributors ?? []).map((c) => c.agent?.label).filter(Boolean).join("; "), 160),
      licence: licences[licence]!,
      page: `https://wellcomecollection.org/works/${w.id}`,
      thumb: `${base}/full/!640,640/0/default.jpg`,
      full: `${base}/full/!1600,1600/0/default.jpg`,
    })
    if (out.length >= most) break
  }
  return out
}

const servier: Search = async (q, most) => {
  const hits = await getJson<{ url: string; title: string; subtype: string }[]>("https://smart.servier.com/wp-json/wp/v2/search", { search: q, per_page: most * 2 })
  const out: Candidate[] = []
  for (const hit of (Array.isArray(hits) ? hits : []).filter((h) => h.subtype === "smart_image").slice(0, most)) {
    try {
      const html = await (await get(hit.url)).text()
      const image = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
      if (image)
        out.push({ id: idOf(hit.url), source: "Servier Medical Art", title: plain(hit.title), author: "Servier Medical Art", licence: "CC BY 4.0", page: hit.url, thumb: image, full: image })
    } catch {
      /* a page that does not answer is skipped */
    }
  }
  return out
}

const nasa: Search = async (q, most) => {
  const data = await getJson<{ collection?: { items?: { href: string; data?: { nasa_id: string; title?: string; photographer?: string; center?: string }[]; links?: { href: string }[] }[] } }>(
    "https://images-api.nasa.gov/search",
    { q, media_type: "image", page_size: most },
  )
  return (data.collection?.items ?? []).slice(0, most).flatMap((i) => {
    const d = i.data?.[0]
    const thumb = i.links?.[0]?.href
    if (!d || !thumb) return []
    return [
      {
        id: idOf(d.nasa_id),
        source: "NASA Image Library",
        title: plain(d.title),
        author: plain(d.photographer || d.center || "NASA", 120),
        licence: "Public domain (NASA)",
        page: `https://images.nasa.gov/details/${encodeURIComponent(d.nasa_id)}`,
        thumb,
        full: thumb.replace("~thumb", "~medium"),
      },
    ]
  })
}

const met: Search = async (q, most) => {
  const found = await getJson<{ objectIDs?: number[] }>("https://collectionapi.metmuseum.org/public/collection/v1/search", { hasImages: "true", q })
  const out: Candidate[] = []
  for (const oid of (found.objectIDs ?? []).slice(0, most * 3)) {
    const o = await getJson<{ isPublicDomain?: boolean; primaryImageSmall?: string; primaryImage?: string; title?: string; artistDisplayName?: string; objectDate?: string; objectURL?: string }>(
      `https://collectionapi.metmuseum.org/public/collection/v1/objects/${oid}`,
    ).catch(() => undefined)
    if (!o?.isPublicDomain || !o.primaryImageSmall) continue
    out.push({
      id: idOf(`met-${oid}`),
      source: "The Metropolitan Museum of Art",
      title: plain(`${o.title ?? ""}${o.objectDate ? ` (${o.objectDate})` : ""}`),
      author: plain(o.artistDisplayName, 120),
      licence: "CC0 (public domain)",
      page: o.objectURL ?? "",
      thumb: o.primaryImageSmall,
      full: o.primaryImage || o.primaryImageSmall,
    })
    if (out.length >= most) break
  }
  return out
}

const smithsonian: Search = async (q, most) => {
  const k = key("smithsonian")
  if (!k) return []
  const data = await getJson<{ response?: { rows?: { id: string; title?: string; content?: { descriptiveNonRepeating?: { record_link?: string; online_media?: { media?: { content?: string; thumbnail?: string; usage?: { access?: string } }[] } }; freetext?: { name?: { content?: string }[] } } }[] } }>(
    "https://api.si.edu/openaccess/api/v1.0/search",
    { q: `${q} AND online_media_type:"Images"`, rows: most * 2, api_key: k },
  )
  const out: Candidate[] = []
  for (const r of data.response?.rows ?? []) {
    const m = r.content?.descriptiveNonRepeating?.online_media?.media?.find((x) => x.usage?.access === "CC0" && x.content)
    if (!m?.content) continue
    out.push({
      id: idOf(r.id),
      source: "Smithsonian Open Access",
      title: plain(r.title),
      author: plain(r.content?.freetext?.name?.[0]?.content, 120),
      licence: "CC0",
      page: r.content?.descriptiveNonRepeating?.record_link ?? "",
      thumb: m.thumbnail || m.content,
      full: m.content,
    })
    if (out.length >= most) break
  }
  return out
}

/* ---- more archives (the owner, 21 Nov: "more like this") ---------------------------------------- */

/** The Art Institute of Chicago: its public-domain works (CC0), through its IIIF images. No key. */
const aic: Search = async (q, most) => {
  const data = await getJson<{ data?: { id: number; title?: string; artist_display?: string; image_id?: string; is_public_domain?: boolean }[] }>(
    "https://api.artic.edu/api/v1/artworks/search",
    { q, "query[term][is_public_domain]": "true", fields: "id,title,artist_display,image_id,is_public_domain", limit: most * 2 },
    // its firewall turns away a request without its own header (21 Nov: 403)
    { headers: { "AIC-User-Agent": "ExplainerApp (open-source educational video tool)" } },
  )
  return (data.data ?? [])
    .filter((a) => a.is_public_domain && a.image_id)
    .slice(0, most)
    .map((a) => ({
      id: idOf(`aic-${a.id}`),
      source: "Art Institute of Chicago",
      title: plain(a.title),
      author: plain(a.artist_display?.split("\n")[0], 120),
      licence: "CC0 (public domain)",
      page: `https://www.artic.edu/artworks/${a.id}`,
      thumb: `https://www.artic.edu/iiif/2/${a.image_id}/full/400,/0/default.jpg`,
      full: `https://www.artic.edu/iiif/2/${a.image_id}/full/1686,/0/default.jpg`,
    }))
}

/** The Cleveland Museum of Art's open access (CC0). No key. */
const cleveland: Search = async (q, most) => {
  const data = await getJson<{ data?: { id: number; title?: string; creation_date?: string; url?: string; share_license_status?: string; creators?: { description?: string }[]; images?: { web?: { url?: string }; print?: { url?: string } } }[] }>(
    "https://openaccess-api.clevelandart.org/api/artworks/",
    { q, cc0: 1, has_image: 1, limit: most },
  )
  return (data.data ?? [])
    .filter((a) => a.share_license_status === "CC0" && a.images?.web?.url)
    .map((a) => ({
      id: idOf(`cma-${a.id}`),
      source: "Cleveland Museum of Art",
      title: plain(`${a.title ?? ""}${a.creation_date ? ` (${a.creation_date})` : ""}`),
      author: plain(a.creators?.[0]?.description, 120),
      licence: "CC0",
      page: a.url ?? "",
      thumb: a.images!.web!.url!,
      full: a.images?.print?.url || a.images!.web!.url!,
    }))
}

/** Europeana: Europe's museums, libraries and archives; only openly licensed items (reusability "open"). Free key. */
const europeana: Search = async (q, most) => {
  const k = key("europeana")
  if (!k) return []
  const names: [RegExp, string][] = [
    [/publicdomain\/zero/, "CC0"],
    [/publicdomain\/mark/, "Public Domain Mark"],
    [/licenses\/by-sa\/([\d.]+)/, "CC BY-SA"],
    [/licenses\/by\/([\d.]+)/, "CC BY"],
  ]
  const data = await getJson<{ items?: { id: string; title?: string[]; dcCreator?: string[]; rights?: string[]; edmIsShownBy?: string[]; edmPreview?: string[]; guid?: string }[] }>(
    "https://api.europeana.eu/record/v2/search.json",
    { wskey: k, query: q, reusability: "open", media: "true", qf: "TYPE:IMAGE", rows: most * 2 },
  )
  const out: Candidate[] = []
  for (const i of data.items ?? []) {
    const rights = i.rights?.[0] ?? ""
    const hit = names.find(([re]) => re.test(rights))
    const full = i.edmIsShownBy?.[0]
    if (!hit || !full) continue
    const version = hit[0].exec(rights)?.[1]
    out.push({
      id: idOf(`eu-${i.id}`),
      source: "Europeana",
      title: plain(i.title?.[0]),
      author: plain((i.dcCreator ?? []).find((c) => !/^https?:/.test(c)), 120),
      licence: `${hit[1]}${version ? ` ${version}` : ""}`,
      page: (i.guid ?? "").split("?")[0],
      thumb: i.edmPreview?.[0] || full,
      full,
    })
    if (out.length >= most) break
  }
  return out
}

/** Pexels: modern photographs, free to use under the Pexels License (no attribution needed; credited anyway). Free key. */
const pexels: Search = async (q, most) => {
  const k = key("pexels")
  if (!k) return []
  const data = await getJson<{ photos?: { id: number; url?: string; photographer?: string; alt?: string; src?: { medium?: string; large2x?: string; original?: string } }[] }>(
    "https://api.pexels.com/v1/search",
    { query: q, per_page: most, orientation: "landscape" },
    { headers: { Authorization: k } },
  )
  return (data.photos ?? []).flatMap((p) =>
    p.src?.medium
      ? [{ id: idOf(`pexels-${p.id}`), source: "Pexels", title: plain(p.alt) || q, author: plain(p.photographer, 120), licence: "Pexels License (free to use)", page: p.url ?? "", thumb: p.src.medium, full: p.src.large2x || p.src.original || p.src.medium }]
      : [],
  )
}

/** Pixabay: photographs and illustrations under the Pixabay Content License (free to use). Free key. */
const pixabay: Search = async (q, most) => {
  const k = key("pixabay")
  if (!k) return []
  const data = await getJson<{ hits?: { id: number; pageURL?: string; tags?: string; user?: string; webformatURL?: string; largeImageURL?: string }[] }>(
    "https://pixabay.com/api/",
    { key: k, q: q.slice(0, 100), image_type: "all", safesearch: "true", per_page: Math.max(3, most) },
  )
  return (data.hits ?? []).slice(0, most).flatMap((h) =>
    h.webformatURL
      ? [{ id: idOf(`pixabay-${h.id}`), source: "Pixabay", title: plain(h.tags) || q, author: plain(h.user, 120), licence: "Pixabay Content License (free to use)", page: h.pageURL ?? "", thumb: h.webformatURL, full: h.largeImageURL || h.webformatURL }]
      : [],
  )
}

const searches: Record<string, Search> = { bioicons, "wikimedia-vector": wikimediaVector, iconify, phylopic, smk, inaturalist, openverse, wikimedia, wellcome, servier, nasa, met, aic, cleveland, smithsonian, europeana, pexels, pixabay }

/** The sources the agents may search now (keyed ones only with their key). */
export const pictureSources = () => media().pictures.filter((s) => !s.key || key(s.id)).map((s) => s.id)

const candidatesFile = (chapter: string) => path.join(workFolder(chapter), "candidates.json")

/** Searches the sources side by side, downloads each candidate's small picture; returns them with their files. */
export async function findPictures(chapter: string, subject: string, sources: string[] | undefined, count: number) {
  const use = (sources?.length ? sources : pictureSources()).filter((s) => s in searches)
  const per = Math.max(2, Math.ceil(count / Math.max(1, use.length)) + 1)
  const results = await Promise.all(use.map((s) => withKeys(s, () => searches[s]!(subject, per)).catch((e: Error) => ({ error: `${s}: ${e.message.slice(0, 120)}` }))))
  const errors = results.flatMap((r) => ("error" in r ? [r.error] : []))
  const all = results.flatMap((r) => ("error" in r ? [] : r))
  // take turns between the sources, so one archive does not fill the list
  const mixed: Candidate[] = []
  for (let i = 0; mixed.length < count && i < per; i++) for (const r of results) if (!("error" in r) && r[i] && mixed.length < count) mixed.push(r[i]!)
  const dir = workFolder(chapter, "candidates")
  const shown: { candidate: Candidate; file: string }[] = []
  for (const c of mixed) {
    try {
      const raw = path.join(dir, `${c.id}.raw`)
      const data = Buffer.from(await (await get(c.thumb)).arrayBuffer())
      // a drawing given only as SVG is drawn by Chrome, for the eyes
      if (/^\s*(<\?xml|<svg|<!DOCTYPE svg|<!--)/i.test(data.subarray(0, 200).toString("utf8"))) await drawSvg(data.toString("utf8"), raw)
      else fs.writeFileSync(raw, data)
      shown.push({ candidate: c, file: await small(raw, path.join(dir, `${c.id}.jpg`), 480) })
      fs.rmSync(raw, { force: true })
    } catch {
      /* a picture that will not download is not shown */
    }
  }
  const known = fs.existsSync(candidatesFile(chapter)) ? (JSON.parse(fs.readFileSync(candidatesFile(chapter), "utf8")) as Record<string, Candidate>) : {}
  for (const s of shown) known[s.candidate.id] = s.candidate
  saveText(candidatesFile(chapter), JSON.stringify(known, null, 2))
  return { shown, errors, found: all.length }
}

/** Keeps a candidate full-size in the scene's assets/, with its credit. */
export async function keepPicture(chapter: string, candidateId: string, scene: number, name: string) {
  const known = fs.existsSync(candidatesFile(chapter)) ? (JSON.parse(fs.readFileSync(candidatesFile(chapter), "utf8")) as Record<string, Candidate>) : {}
  const c = known[candidateId]
  if (!c) throw new Error(`no candidate ${candidateId}: find_pictures first, then use one of the ids it showed`)
  if (c.vector) {
    const svg = await (await get(c.full, {}, {}, 60000)).text()
    if (!/<svg[\s>]/i.test(svg)) throw new Error(`the drawing would not download from ${c.source}; choose another`)
    const file = path.join(sceneAssets(chapter, scene), `${safeName(name)}.svg`)
    fs.writeFileSync(file, svg)
    const rel = path.relative(chapter, file).replaceAll("\\", "/")
    addCredit(chapter, { file: rel, scene, title: c.title, author: c.author, source: c.source, licence: c.licence, url: c.page })
    return { file: rel, credit: `${c.title}${c.author ? `, ${c.author}` : ""} (${c.source}, ${c.licence}). A vector drawing: use it as a picture, or put its SVG in the scene to colour, take apart and animate its parts` }
  }
  const raw = path.join(workFolder(chapter, "candidates"), `${c.id}.full`)
  let ok = false
  for (const url of [c.full, c.thumb]) {
    try {
      fs.writeFileSync(raw, Buffer.from(await (await get(url, {}, {}, 60000)).arrayBuffer()))
      ok = true
      break
    } catch {
      /* try the smaller one */
    }
  }
  if (!ok) throw new Error(`the picture would not download from ${c.source}; choose another`)
  const file = path.join(sceneAssets(chapter, scene), `${safeName(name)}.jpg`)
  await small(raw, file, 1920)
  fs.rmSync(raw, { force: true })
  const rel = path.relative(chapter, file).replaceAll("\\", "/")
  addCredit(chapter, { file: rel, scene, title: c.title, author: c.author, source: c.source, licence: c.licence, url: c.page })
  return { file: rel, credit: `${c.title}${c.author ? `, ${c.author}` : ""} (${c.source}, ${c.licence})` }
}
