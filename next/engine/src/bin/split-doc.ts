// Splits a Word document into one .docx per top-level part (a course's modules), the original untouched.
//   .\next\tools\engine.ps1 split-doc <document.docx> <out folder>
import { splitDocument } from "../document.ts"

const [file, out] = process.argv.slice(2)
if (!file || !out) {
  console.error("usage: split-doc <document.docx> <out folder>")
  process.exit(2)
}
for (const p of await splitDocument(file, out)) console.log(`${p.blocks} blocks  ${p.file}`)
