// Splitting a Word document into parts at its top headings (27 Nov: a whole course in one .docx, "it needs divisions on
// the basis of modules"): one .docx per part, each a whole Word file with the original's styles, numbering, equations,
// tables and pictures, and only the pictures its own part shows. The top level is the highest heading the document
// uses (a document whose top headings are Heading 2 is cut at Heading 2). What comes before the first top heading
// (a title page, a table of contents) is its own part, "front".
import fs from "node:fs"
import path from "node:path"
import { DOMParser, XMLSerializer, type Document as XmlDocument, type Element as XmlElement } from "@xmldom/xmldom"
import JSZip from "jszip"

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
const RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
const parse = (text: string) => new DOMParser().parseFromString(text, "application/xml")
const serialise = (doc: XmlDocument) => new XMLSerializer().serializeToString(doc)
const kids = (el: XmlElement) => Array.from(el.childNodes).filter((n): n is XmlElement => n.nodeType === 1)

export interface Part {
  /** Its top heading, as written ("Module 3 — Functions and Graphs"); "front" for what comes before the first. */
  title: string
  /** The file written. */
  file: string
  /** Body paragraphs and tables in it. */
  blocks: number
}

/** The heading level of each paragraph style (from its name: "heading 1", "Heading 2", "Title" is not a heading). */
function headingLevels(styles: XmlDocument | null) {
  const level = new Map<string, number>()
  for (const s of styles ? Array.from(styles.getElementsByTagNameNS(W, "style")) : []) {
    const id = s.getAttributeNS(W, "styleId") || s.getAttribute("w:styleId") || ""
    const name = s.getElementsByTagNameNS(W, "name")[0]?.getAttributeNS(W, "val") || s.getElementsByTagNameNS(W, "name")[0]?.getAttribute("w:val") || ""
    const m = /^heading\s*(\d)$/i.exec(name) ?? /^Heading(\d)$/.exec(id)
    if (m) level.set(id, Number(m[1]))
  }
  return level
}

const paragraphStyle = (p: XmlElement) => {
  const pPr = kids(p).find((k) => k.localName === "pPr")
  const ps = pPr && kids(pPr).find((k) => k.localName === "pStyle")
  return ps ? ps.getAttributeNS(W, "val") || ps.getAttribute("w:val") || "" : ""
}
const textOf = (el: XmlElement) => Array.from(el.getElementsByTagNameNS(W, "t")).map((t) => t.textContent ?? "").join("").trim()
const safeName = (s: string) => s.replace(/[—–]/g, "-").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80)

/** Writes one .docx per top-level part of `file` into `outDir`; returns the parts in order. */
export async function splitDocument(file: string, outDir: string): Promise<Part[]> {
  const original = await fs.promises.readFile(file)
  const first = await JSZip.loadAsync(original)
  const doc = parse(await first.file("word/document.xml")!.async("string"))
  const styles = first.file("word/styles.xml") ? parse(await first.file("word/styles.xml")!.async("string")) : null
  const levels = headingLevels(styles)
  const body = doc.getElementsByTagNameNS(W, "body")[0]!
  const elements = kids(body)
  const sectPr = elements.find((e) => e.localName === "sectPr")
  const content = elements.filter((e) => e !== sectPr)
  const levelOf = (e: XmlElement) => (e.localName === "p" ? levels.get(paragraphStyle(e)) : undefined)
  const used = content.map(levelOf).filter((l): l is number => l !== undefined)
  if (!used.length) throw new Error(`${path.basename(file)} has no headings to divide it by`)
  const top = Math.min(...used)

  // the runs of body elements, each from one top heading to the next
  const runs: { title: string; items: XmlElement[] }[] = []
  for (const e of content) {
    if (levelOf(e) === top) runs.push({ title: textOf(e), items: [e] })
    else if (runs.length) runs.at(-1)!.items.push(e)
    else (runs[0]?.title === "front" ? runs[0] : (runs.unshift({ title: "front", items: [] }), runs[0]!)).items.push(e)
  }

  fs.mkdirSync(outDir, { recursive: true })
  const parts: Part[] = []
  let n = 0
  for (const run of runs) {
    if (!run.items.some((e) => textOf(e) || e.getElementsByTagNameNS("*", "blip").length)) continue
    const zip = await JSZip.loadAsync(original)
    const copy = parse(await zip.file("word/document.xml")!.async("string"))
    const b = copy.getElementsByTagNameNS(W, "body")[0]!
    for (const k of kids(b)) b.removeChild(k)
    for (const e of run.items) b.appendChild(copy.importNode(e, true))
    if (sectPr) b.appendChild(copy.importNode(sectPr, true))
    const xml = serialise(copy)
    zip.file("word/document.xml", xml)

    // pictures, links and embedded objects this part no longer points at go, so each file is only as large as it needs
    const relsName = "word/_rels/document.xml.rels"
    const rels = parse(await zip.file(relsName)!.async("string"))
    const ids = new Set(Array.from(xml.matchAll(/r:(?:id|embed|link|pict)="([^"]+)"/g), (m) => m[1]))
    for (const r of Array.from(rels.getElementsByTagNameNS(RELS_NS, "Relationship"))) {
      const type = r.getAttribute("Type") ?? ""
      if (/\/(image|hyperlink|oleObject|chart|package|video|audio)$/.test(type) && !ids.has(r.getAttribute("Id") ?? "")) r.parentNode!.removeChild(r)
    }
    zip.file(relsName, serialise(rels))
    const kept = new Set<string>()
    for (const name of Object.keys(zip.files).filter((x) => x.endsWith(".rels")))
      for (const r of Array.from(parse(await zip.file(name)!.async("string")).getElementsByTagNameNS(RELS_NS, "Relationship"))) {
        if (r.getAttribute("TargetMode") === "External") continue
        const target = r.getAttribute("Target") ?? ""
        const owner = path.posix.dirname(path.posix.dirname(name))
        kept.add(target.startsWith("/") ? target.slice(1) : path.posix.normalize(path.posix.join(owner, target)))
      }
    for (const name of Object.keys(zip.files)) if (/^word\/(media|embeddings|charts)\//.test(name) && !zip.files[name]!.dir && !kept.has(name)) zip.remove(name)

    const label = run.title === "front" ? "front" : safeName(run.title)
    const out = path.join(outDir, `${String(n).padStart(2, "0")} ${label}.docx`)
    fs.writeFileSync(out, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }))
    parts.push({ title: run.title, file: out, blocks: run.items.length })
    n++
  }
  return parts
}
