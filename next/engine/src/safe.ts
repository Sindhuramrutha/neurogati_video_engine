// Files that hold the work's state (plans, approvals, keys, choices) are never left half written (27 Nov: they were
// written in place, and this machine has stopped dead in the middle of work more than once; a half file was then read
// as an error, or as nothing at all). The new text goes to a file beside it first, then takes the old one's place in
// one step: after a crash there is the old file or the new one, whole.
import fs from "node:fs"
import path from "node:path"

/** Writes `text` to `file` whole or not at all. */
export function saveText(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const beside = `${file}.${process.pid}.new`
  try {
    const f = fs.openSync(beside, "w")
    try {
      fs.writeSync(f, text)
      fs.fsyncSync(f) // on the disk before it takes the old one's place
    } finally {
      fs.closeSync(f)
    }
    // Windows refuses for a moment while another program (a virus scanner, a page being served) holds the old file
    for (let tries = 0; ; tries++) {
      try {
        fs.renameSync(beside, file)
        return
      } catch (e) {
        if (tries >= 20 || !["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
      }
    }
  } catch {
    // it cannot be done the safe way here (a folder that allows no second file, a file held open for good): written as before
    fs.rmSync(beside, { force: true })
    fs.writeFileSync(file, text)
  }
}

/** Puts the finished file `from` in the place of `to`. Windows refuses the rename while another program has the old one
 *  open (a scene playing in the app): tried again for a moment, then copied over it (2 Dec: chapter 2's scenes 75, 76, 78). */
export function replaceFile(from: string, to: string) {
  for (let tries = 0; ; tries++) {
    try {
      fs.renameSync(from, to)
      return
    } catch (e) {
      if (!["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e
      if (tries >= 20) break
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
    }
  }
  fs.copyFileSync(from, to)
  fs.rmSync(from, { force: true })
}

/** A state file that cannot be read (cut short by a crash): the error says which file, so it is found and put right,
 *  and never taken for "nothing there". */
export function readJson<T>(file: string): T {
  const text = fs.readFileSync(file, "utf8")
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`${file} is damaged (it was cut short, perhaps by a crash): it cannot be read. Put back an earlier copy of it, or delete it to start that part again.`)
  }
}
