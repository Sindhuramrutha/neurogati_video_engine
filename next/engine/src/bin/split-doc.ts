import { splitDocument } from "../document.ts"

const [file, out] = process.argv.slice(2)
if (!file || !out) {
  console.error("usage: split-doc <document.docx> <out folder>")
  process.exit(2)
}
for (const p of await splitDocument(file, out)) console.log(`${p.blocks} blocks  ${p.file}`)
