import fs from "node:fs"
import path from "node:path"

export function saveText(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const beside = `${file}.${process.pid}.new`
  try {
    const f = fs.openSync(beside, "w")
    try {
      fs.writeSync(f, text)
      fs.fsyncSync(f)
    } finally {
      fs.closeSync(f)
    }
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
    fs.rmSync(beside, { force: true })
    fs.writeFileSync(file, text)
  }
}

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

export function readJson<T>(file: string): T {
  const text = fs.readFileSync(file, "utf8")
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`${file} is damaged (it was cut short, perhaps by a crash): it cannot be read. Put back an earlier copy of it, or delete it to start that part again.`)
  }
}
