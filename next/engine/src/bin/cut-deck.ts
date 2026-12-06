// Cuts a deck to a run of its slides (dropping the media only the rest used).
//   .\next\tools\engine.ps1 cut-deck <deck.pptx> <out.pptx> <first> <last>
import { cutDeck } from "../deck.ts"

const [file, out, first, last] = process.argv.slice(2)
if (!file || !out || !Number(first) || !Number(last)) {
  console.error("usage: cut-deck <deck.pptx> <out.pptx> <first> <last>")
  process.exit(2)
}
const r = await cutDeck(file, out, Number(first), Number(last))
console.log(`${r.slides} slides, ${(r.bytes / 2 ** 20).toFixed(1)} MB -> ${out}`)
