// Cutting a deck to a run of its slides (from the old app's app/core/projects/deck-edit.js), and dropping the
// media only the removed slides used, so the cut deck is small. Used to make the test-demo course's deck.
import fs from "node:fs"
import path from "node:path"
import { DOMParser, XMLSerializer, type Document as XmlDocument } from "@xmldom/xmldom"
import JSZip from "jszip"

const RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

const parse = (text: string) => new DOMParser().parseFromString(text, "application/xml")
const serialise = (doc: XmlDocument) => new XMLSerializer().serializeToString(doc)
const relsOf = (part: string) => path.posix.join(path.posix.dirname(part), "_rels", path.posix.basename(part) + ".rels")
const relations = (doc: XmlDocument) => Array.from(doc.getElementsByTagNameNS(RELS_NS, "Relationship"))

/** Removes a part, its relationships file and its content-type override. */
function dropPart(zip: JSZip, types: XmlDocument, part: string) {
  zip.remove(part)
  zip.remove(relsOf(part))
  for (const o of Array.from(types.getElementsByTagName("Override"))) if (o.getAttribute("PartName") === `/${part}`) o.parentNode!.removeChild(o)
}

/** Writes `out`: the deck at `file` with only slides first..last (counted from 1). */
export async function cutDeck(file: string, out: string, first: number, last: number) {
  const zip = await JSZip.loadAsync(await fs.promises.readFile(file))
  const presentation = parse(await zip.file("ppt/presentation.xml")!.async("string"))
  const ids = Array.from(presentation.getElementsByTagName("p:sldId"))
  if (first < 1 || last > ids.length || first > last) throw new Error(`the deck has ${ids.length} slides: choose a range within 1-${ids.length}`)
  const relsPart = "ppt/_rels/presentation.xml.rels"
  const rels = parse(await zip.file(relsPart)!.async("string"))
  const types = parse(await zip.file("[Content_Types].xml")!.async("string"))
  for (const [i, entry] of ids.entries()) {
    if (i + 1 >= first && i + 1 <= last) continue
    const rId = entry.getAttributeNS(R_NS, "id") || entry.getAttribute("r:id")
    const rel = relations(rels).find((r) => r.getAttribute("Id") === rId)
    if (rel) {
      const slidePart = path.posix.normalize(path.posix.join("ppt", rel.getAttribute("Target")!))
      const slideRels = zip.file(relsOf(slidePart))
      if (slideRels) {
        // the slide's notes go with it
        for (const r of relations(parse(await slideRels.async("string"))))
          if (/notesSlide$/.test(r.getAttribute("Type") ?? "")) dropPart(zip, types, path.posix.normalize(path.posix.join(path.posix.dirname(slidePart), r.getAttribute("Target")!)))
      }
      dropPart(zip, types, slidePart)
      rel.parentNode!.removeChild(rel)
    }
    entry.parentNode!.removeChild(entry)
  }
  zip.file("ppt/presentation.xml", serialise(presentation))
  zip.file(relsPart, serialise(rels))
  zip.file("[Content_Types].xml", serialise(types))

  // media no remaining part points at goes too (most of a big deck's size)
  const used = new Set<string>()
  for (const name of Object.keys(zip.files).filter((n) => n.endsWith(".rels"))) {
    const owner = path.posix.dirname(path.posix.dirname(name)) // ppt/slides/_rels/x.xml.rels -> ppt/slides
    for (const r of relations(parse(await zip.file(name)!.async("string")))) {
      if (r.getAttribute("TargetMode") === "External") continue
      const target = r.getAttribute("Target") ?? ""
      used.add(target.startsWith("/") ? target.slice(1) : path.posix.normalize(path.posix.join(owner, target)))
    }
  }
  for (const name of Object.keys(zip.files)) if (name.startsWith("ppt/media/") && !zip.files[name]!.dir && !used.has(name)) zip.remove(name)

  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }))
  return { slides: last - first + 1, bytes: fs.statSync(out).size }
}
