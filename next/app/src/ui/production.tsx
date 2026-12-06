// The Production step: the chapter, section by section. Each section is a card with its live player (its scenes as they are
// now, nothing rendered) and its scenes; a scene opens to its own player and its tabs (its source, plan, script, images, code
// and checks, in the order it is made). Approvals for a section sit on its card.
import type { RefObject } from "preact"
import { useEffect, useRef, useState } from "preact/hooks"
import { CodeEditor, MdEditor } from "./editor.tsx"
import { LivePlayer, Watched } from "./live.tsx"
import { agentLine, ago, clock, Empty, fileUrl, Icon, md, Notice, post, Seg, stopName, type Chapter, type ChapterRow, type Scene, type Section, thumbnailName, useAction, useLive, when, withPictures } from "./kit.tsx"

const pad = (n: number) => String(n).padStart(2, "0")
const spoken = (text?: string) => (text ?? "").replace(/\{[a-z0-9-]+\}/gi, "")
const isBuilt = (s: Scene) => (s.stage === "built" || s.stage === "reviewed") && !!s.seconds

/** A file the owner may edit by hand: shown as read; Edit opens it as text. */
function Editable({ c, path, text, reading }: { c: Chapter; path: string; text?: string; reading?: (t: string) => string }) {
  const [draft, setDraft] = useState<string>()
  // the text as it was when editing began: the save is refused if the Director changed it meanwhile
  const [base, setBase] = useState<string>("")
  const { busy, error, run } = useAction()
  if (draft !== undefined)
    return (
      <div class="editing">
        <MdEditor value={draft} onChange={setDraft} rows={18} />
        <div class="actions">
          <button class="btn btn-accent" disabled={!!busy} onClick={() => run("Saving…", async () => (await post("/api/write", { id: c.id, path, text: draft, base }), setDraft(undefined)))}>
            Save
          </button>
          <button class="btn" onClick={() => setDraft(undefined)}>
            Cancel
          </button>
          <span class="muted small">Words in {"{braces}"} mark where the picture changes; they are not spoken.</span>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    )
  return (
    <div class="editable">
      {text ? <div class="prose" dangerouslySetInnerHTML={md(reading ? reading(text) : text)} /> : <p class="muted">Not written yet.</p>}
      {text !== undefined && (
        <button class="link edit" onClick={() => (setBase(text), setDraft(text))}>
          <Icon name="edit" size={12} /> Edit
        </button>
      )}
    </div>
  )
}

/** How a drawing stands, in a few words. */
const progress = (p: Chapter["previews"][string]) =>
  p.started ? `${p.of ? `${p.done ?? 0} of ${p.of} scene${p.of === 1 ? "" : "s"} drawn` : "being drawn"}, started ${ago(p.started)}` : p.ahead ? `waits its turn: ${p.ahead} before it` : "waits its turn"

/** The section as a video file, in the player's bar: there already, it is saved at once; else it is drawn first (only what
 *  changed), and saved by itself when it is done. */
function Download({ c, n, ready }: { c: Chapter; n: number; ready: boolean }) {
  const p = c.previews[`section-${n}`]
  const { busy, error, run } = useAction()
  const [wanted, setWanted] = useState(false)
  const fresh = !!p?.at && p.state === "ready" && !p.changed?.length
  const save = () => {
    const a = document.createElement("a")
    a.href = `${fileUrl(c.id, `previews/section-${n}.mp4`)}&v=${encodeURIComponent(p?.at ?? "")}`
    a.download = `${c.names.chapter} - section ${n}.mp4`.replace(/[\\/:*?"<>|]/g, "")
    a.click()
  }
  useEffect(() => {
    if (wanted && fresh) {
      setWanted(false)
      save()
    }
    if (wanted && p?.state === "failed") setWanted(false)
  }, [wanted, fresh, p?.state])
  if (!ready) return null
  if (p?.state === "making")
    return (
      <span class="live-get" title={`The file is being drawn: ${progress(p)}. It is saved by itself when it is done; go on meanwhile.`}>
        <span class="spinner" /> {p.of ? `${p.done ?? 0}/${p.of}` : "…"}
      </span>
    )
  return (
    <button
      class="live-icon"
      disabled={!!busy}
      title={error ?? (p?.state === "failed" ? `It did not work: ${p.error}` : fresh ? "Download this section" : "Download this section: it is drawn first (a few minutes), then saved by itself")}
      onClick={() => (fresh ? save() : run("…", async () => (setWanted(true), await post("/api/preview", { id: c.id, section: n }))))}
    >
      {error || p?.state === "failed" ? "⚠" : "⭳"}
    </button>
  )
}

const sceneState = (s: Scene) =>
  s.stage === "reviewed" || s.stage === "built" ? ["Built", "ok"] : s.stage === "voice" ? ["Spoken", "voice"] : s.stage === "script" ? ["Written", "script"] : ["Planned", "muted"]

/** A scene's plan: the Director's direction and what the scene is for. */
function ScenePlan({ s }: { s: Scene }) {
  if (!s.direction && !s.concept) return <p class="muted">Not planned yet.</p>
  return (
    <>
      {s.direction && (
        <>
          <h3>The Director's direction</h3>
          <div class="prose" dangerouslySetInnerHTML={md(s.direction)} />
        </>
      )}
      {s.concept && (
        <>
          <h3>What it is for</h3>
          <div class="prose" dangerouslySetInnerHTML={md(s.concept)} />
        </>
      )}
    </>
  )
}

const kindOf = (p: string) =>
  /\.(png|jpe?g|webp|gif|svg)$/i.test(p) ? "image" : /\.(wav|mp3|ogg|m4a)$/i.test(p) ? "audio" : /\.(mp4|webm)$/i.test(p) ? "video" : /\.(html?|css|m?js|json|md|txt)$/i.test(p) ? "text" : "other"
const size = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`)

const isImage = (f: { path: string }) => kindOf(f.path) === "image"

/** The scene's pictures: every image in its folder (the source's own, archive pictures, generated ones, diagrams). */
function SceneImages({ c, s }: { c: Chapter; s: Scene }) {
  const all = (s.files ?? []).filter(isImage)
  const [tries, setTries] = useState(false)
  // once the scene is built, its pictures are those it uses; the rest are tries
  const unused = all.filter((f) => f.unused)
  const images = tries ? all : all.filter((f) => !f.unused)
  return (
    <div class="scene-images">
      {unused.length > 0 && (
        <button class="link small scene-tries" onClick={() => setTries(!tries)}>
          {tries ? "Show only the pictures in the film" : `${unused.length} more tried and not used`}
        </button>
      )}
      {images.map((f) => {
        const url = fileUrl(c.id, `compositions/scene-${pad(s.n)}/${f.path}`)
        return (
          <a class="scene-image" href={url} target="_blank" title="Open it full size">
            <img src={url} alt={f.path} loading="lazy" />
            <span class="mono">{f.path.replace(/^assets\//, "")}</span>
            <small class="muted">{size(f.bytes)}</small>
          </a>
        )
      })}
    </div>
  )
}

/** The scene's build: its composition, look, motion and timings (and any other file besides its pictures), each one
 *  opened. */
function SceneCode({ c, s }: { c: Chapter; s: Scene }) {
  const files = (s.files ?? []).filter((f) => !isImage(f))
  const [open, setOpen] = useState(files[0]?.path)
  const [text, setText] = useState<string>()
  // the text being edited, and the text as it was loaded (a save is refused if the Director changed it meanwhile)
  const [draft, setDraft] = useState<string>()
  // the editor opens afresh only on load, discard or save, never while typing
  const [version, setVersion] = useState(0)
  const { busy, error, run } = useAction()
  const file = files.find((f) => f.path === open)
  const rel = file ? `compositions/scene-${pad(s.n)}/${file.path}` : ""
  const url = file ? fileUrl(c.id, rel) : ""
  // the scene's own code, its backgrounds and its sounds are editable; cues.json (the voice's) and backdrop.html
  // (made from backgrounds.json) are the app's
  const editable = !!file && /^(scene\.(html|css|js)|backgrounds\.json|sounds\.json)$/.test(file.path)
  const load = () => {
    setText(undefined)
    setDraft(undefined)
    if (file && kindOf(file.path) === "text")
      void fetch(url, { cache: "no-store" })
        .then((r) => r.text())
        .then((t) => setText(t))
  }
  useEffect(load, [url])
  const dirty = draft !== undefined && draft !== text
  const save = () =>
    run("Saving…", async () => {
      await post("/api/write", { id: c.id, path: rel, text: draft, base: text })
      setText(draft)
      setDraft(undefined)
      setVersion((v) => v + 1)
    })
  if (!files.length) return <p class="muted">Nothing built yet: the Director builds the scene after its voice is made.</p>
  return (
    <div class="scene-code">
      <ul class="code-files">
        {files.map((f) => (
          <li>
            <button class={f.path === open ? "on" : ""} onClick={() => setOpen(f.path)}>
              <span class="mono">{f.path}</span>
              <small class="muted">{size(f.bytes)}</small>
            </button>
          </li>
        ))}
      </ul>
      <div class="code-view">
        {file && kindOf(file.path) === "text" && (
          <>
            <div class="code-bar">
              <span class="mono small">{file.path}</span>
              <span class="muted small">{editable ? (dirty ? "edited" : "edit it here") : "made by the app: read only"}</span>
              <span class="spacer" />
              {dirty && (
                <>
                  <button class="btn btn-small" disabled={!!busy} onClick={() => (setDraft(undefined), setVersion((v) => v + 1))} title="Back to the saved file">
                    Discard
                  </button>
                  <button class="btn btn-small btn-accent" disabled={!!busy} onClick={save}>
                    {busy ? "Saving…" : "Save"}
                  </button>
                </>
              )}
            </div>
            {text === undefined ? (
              <p class="muted small">…</p>
            ) : (
              <CodeEditor key={`${rel}:${version}`} file={file.path} value={draft ?? text} onChange={setDraft} readOnly={!editable} />
            )}
            {error && <Notice tone="bad">{error}</Notice>}
          </>
        )}
        {file && kindOf(file.path) === "image" && <img src={url} alt={file.path} />}
        {file && kindOf(file.path) === "audio" && <audio controls src={url} />}
        {file && kindOf(file.path) === "video" && <video controls src={url} />}
        {file && kindOf(file.path) === "other" && (
          <p class="muted">
            Not shown here.{" "}
            <a class="link" href={url} target="_blank">
              Open it
            </a>
          </p>
        )}
      </div>
    </div>
  )
}

type SceneTab = "source" | "plan" | "script" | "images" | "code" | "checks"

/** One scene: its row, opening to its own player and its tabs. */
function SceneRow({ c, s }: { c: Chapter; s: Scene }) {
  const [open, setOpen] = useState(false)
  const [state, tone] = sceneState(s)
  // in the order the scene is made: its source, its plan, its script, its pictures, its build, its checks
  const all: [SceneTab, string, boolean][] = [
    ["source", "Source", !!s.content],
    ["plan", "Plan", true],
    ["script", "Script", !!s.script],
    ["images", "Images", (s.files ?? []).some(isImage)],
    ["code", "Code", (s.files ?? []).some((f) => !isImage(f))],
    ["checks", "Checks", !!s.review],
  ]
  const tabs = all.filter(([, , has]) => has).map(([k, label]) => [k, label] as [SceneTab, string])
  const [picked, pick] = useState<SceneTab>()
  // it opens on its script once there is one, on its plan before
  const tab = picked && tabs.some(([k]) => k === picked) ? picked : s.script ? "script" : "plan"
  return (
    <div class={`scene-line ${open ? "open" : ""}`}>
      <button class="scene-head" onClick={() => setOpen(!open)}>
        <span class="num">{s.n}</span>
        <span class="row-title">
          {s.title ?? `Scene ${s.n}`}
          {s.direction && <small class="row-sub">{s.direction}</small>}
        </span>
        {s.seconds ? <span class="mono muted">{clock(s.seconds)}</span> : null}
        <span class={`fact ${tone}`}>{state}</span>
        <Icon name={open ? "down" : "next"} size={16} />
      </button>
      {open && (
        <div class="scene-body">
          {isBuilt(s) && (
            <div class="scene-live">
              <LivePlayer c={c} scenes={[s]} />
            </div>
          )}
          <div class="scene-tabs">
            <Seg items={tabs} on={tab} pick={pick} />
          </div>
          {tab === "script" && (
            <div class="scene-words">
              <Editable c={c} path={`compositions/scene-${pad(s.n)}/script.md`} text={s.script} reading={spoken} />
            </div>
          )}
          {tab === "plan" && (
            <div class="scene-words">
              <ScenePlan s={s} />
            </div>
          )}
          {tab === "source" && <div class="prose source-text scene-source" dangerouslySetInnerHTML={md(withPictures(c.id, s.content ?? ""))} />}
          {tab === "images" && <SceneImages c={c} s={s} />}
          {tab === "code" && <SceneCode c={c} s={s} />}
          {tab === "checks" && <div class="prose" dangerouslySetInnerHTML={md(s.review ?? "")} />}
        </div>
      )}
    </div>
  )
}

function sectionState(c: Chapter, sec: Section, scenes: Scene[]): [string, string] {
  const stop = c.stops[`section-${sec.n}`]
  if (stop?.state === "approved") return ["Approved", "ok"]
  if (stop?.state === "waiting") return ["Ready for you", "working"]
  if (stop?.state === "changes") return ["Changes asked", "working"]
  const built = scenes.filter((s) => s.stage === "built" || s.stage === "reviewed").length
  if (built) return [built === scenes.length ? "Built" : `Building ${built}/${scenes.length}`, "built"]
  if (scenes.some((s) => s.stage === "voice")) return ["Spoken", "voice"]
  if (scenes.every((s) => s.script)) return ["Written", "script"]
  if (scenes.some((s) => s.script)) return ["Writing", "script"]
  return ["Planned", "muted"]
}

/** Waiting for the owner, approved, or changes asked: the Director's words, and the owner's buttons. */
export function Decide({ c, stop }: { c: Chapter; stop: string }) {
  const s = c.stops[stop]
  const { busy, error, run } = useAction()
  const [words, setWords] = useState("")
  if (!s) return null
  const name = stopName(stop)
  const decide = (approved: boolean) => run(approved ? "Approving…" : "Sending…", async () => (await post("/api/decide", { id: c.id, stop, approved, words }), setWords("")))
  if (s.state === "approved")
    return (
      <div class="decide ok">
        <span>
          <Icon name="check" size={14} stroke={3} /> <b>Approved</b> {ago(s.decided)}
          {s.words && s.words !== "approve" ? <small class="muted"> "{s.words}"</small> : null}
        </span>
        <button class="link" disabled={!!busy} title="It waits for you again" onClick={() => run("…", () => post("/api/decide/back", { id: c.id, stop }))}>
          Take it back
        </button>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    )
  return (
    <div class="decide">
      {s.state === "changes" && (
        <p class="small">
          <b>You asked for changes</b> {ago(s.decided)}
          {s.words ? <> : "{s.words}"</> : null}
        </p>
      )}
      {s.before && s.state === "waiting" && <p class="small muted">You approved it {ago(s.before.decided)}; the Director changed it and asks again.</p>}
      {s.note && (
        <details class="more">
          <summary>What the Director says about it</summary>
          <div class="prose small" dangerouslySetInnerHTML={md(s.note)} />
        </details>
      )}
      <div class="actions">
        <button class="btn btn-ok" disabled={!!busy} onClick={() => decide(true)}>
          <Icon name="check" size={14} stroke={3} /> {busy ?? (stop.startsWith("section-") ? `Approve section ${stop.slice(8)}` : `Approve ${name.toLowerCase()}`)}
        </button>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

/** A note to the Director, at a moment of the section: the moment fills itself in, the whole message is shown,
 *  and it goes to the agent open in the Director (or waits for one). */
function TellDirector({ c, sec, watched }: { c: Chapter; sec: Section; watched: RefObject<Watched> }) {
  const [text, setText] = useState("")
  const [timed, setTimed] = useState(true)
  const [at, setAt] = useState(0)
  const [m, setM] = useState<{ before: string; after: string; where: { at?: number; scene?: number; sceneTitle?: string; sceneAt?: number; cue?: string; words?: string } }>()
  const [sent, setSent] = useState<string>()
  const { busy, error, run } = useAction()
  // the moment follows the player: where it is paused, or as it plays (once a second)
  useEffect(() => {
    const w = watched.current
    if (!w) return
    let last = -9
    const follow = () => {
      if (w.paused || Math.abs(w.currentTime - last) >= 1) setAt((last = w.currentTime))
    }
    w.addEventListener("timeupdate", follow)
    return () => w.removeEventListener("timeupdate", follow)
  }, [])
  const moment = timed ? Math.round(at * 10) / 10 : undefined
  useEffect(() => {
    let alive = true
    void post<NonNullable<typeof m>>("/api/where", { id: c.id, section: sec.n, ...(moment !== undefined ? { at: moment } : {}) })
      .then((r) => alive && setM(r))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [moment, sec.n, c.id])
  const w = m?.where
  const send = () =>
    run("Sending…", async () => {
      const r = await post<{ told: "now" | "later" }>("/api/note", { id: c.id, section: sec.n, text, ...(moment !== undefined ? { at: moment } : {}) })
      setText("")
      setSent(r.told === "now" ? `Sent to ${c.agent.name ?? "the Director"}.` : "Kept: it is given to the Director as soon as an agent is open there (or free to read it).")
      setTimeout(() => setSent(undefined), 12_000)
    })
  const notes = c.notes.filter((n) => n.section === sec.n)
  return (
    <div class="tell">
      <div class="tell-head">
        <Icon name="note" size={14} /> <b>Tell the Director</b>
        <span class="spacer" />
        <span class={`fact ${c.agent.asking || c.agent.limit ? "bad" : c.agent.name ? "ok" : ""}`}>{agentLine(c.agent)}</span>
      </div>
      <textarea rows={2} value={text} placeholder="Pause where something should change, and say what" onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <div class="tell-where">
        {(
          <button class={`chip mono ${timed ? "on" : ""}`} title={timed ? "The note is at this moment. Click to write about the whole section." : "The note is about the whole section. Click to put it at the moment."} onClick={() => setTimed(!timed)}>
            {timed ? `at ${clock(at) || "0:00"}` : "whole section"}
          </button>
        )}
        {timed && w?.scene ? (
          <span class="small">
            scene {w.scene}
            {w.sceneTitle ? `, ${w.sceneTitle}` : ""} · {clock(w.sceneAt) || "0:00"} in{w.cue ? ` · after {${w.cue}}` : ""}
          </span>
        ) : (
          <span class="small">
            section {sec.n}, {sec.title}
          </span>
        )}
      </div>
      {m && (
        <details class="more tell-message" open>
          <summary>What is sent</summary>
          <p class="mono">
            {m.before} <b>"{text.trim() || "…"}"</b> {m.after}
          </p>
        </details>
      )}
      <div class="actions">
        <button class="btn btn-accent" disabled={!!busy || !text.trim()} onClick={send}>
          {busy ?? "Send to the Director"}
        </button>
        {sent && <span class="small">{sent}</span>}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      {notes.length > 0 && (
        <ul class="tell-notes">
          {[...notes].reverse().map((n) => (
            <li class={n.state}>
              <button
                class="chip mono"
                disabled={n.at === undefined}
                onClick={() => {
                  if (n.at === undefined) return
                  watched.current?.go(n.at)
                  watched.current?.box?.scrollIntoView({ block: "center", behavior: "smooth" })
                }}
              >
                {n.at !== undefined ? clock(n.at) || "0:00" : "all"}
              </button>
              <span>
                {n.text}
                <small class="muted">{n.reply ? `Done: ${n.reply}` : `open · ${ago(n.created)}`}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function SectionCard({ c, sec, open: first }: { c: Chapter; sec: Section; open: boolean }) {
  const scenes = c.scenes.filter((s) => sec.scenes.includes(s.n))
  const [open, setOpen] = useState(first)
  const [state, tone] = sectionState(c, sec, scenes)
  const built = scenes.length > 0 && scenes.every(isBuilt)
  const length = scenes.reduce((t, s) => t + (s.seconds ?? 0), 0)
  const watched = useRef<Watched>(new Watched())
  const live = scenes.filter(isBuilt)
  return (
    <section class={`section-card ${open ? "open" : ""}`}>
      <button class="section-head" onClick={() => setOpen(!open)}>
        <span class="num big">{sec.n}</span>
        <span class="section-title">
          <b>{sec.title}</b>
          <small class="muted">
            {scenes.length} {scenes.length === 1 ? "scene" : "scenes"}
            {length ? ` · ${clock(length)}` : ""}
          </small>
        </span>
        <span class={`fact ${tone}`}>{state}</span>
        <Icon name={open ? "down" : "next"} size={18} />
      </button>
      {open && (
        <div class="section-body">
          <div class="section-top">
            <div class="section-watch">
              <LivePlayer c={c} scenes={live} watched={watched} bar={<Download c={c} n={sec.n} ready={built} />} />
            </div>
            <div class="section-side">
              <h3 class="label">What it is for</h3>
              <p class="purpose">{sec.purpose}</p>
              <dl class="facts">
                <dt>Scenes</dt>
                <dd>
                  {scenes.filter(isBuilt).length} of {scenes.length} built
                </dd>
                <dt>Length</dt>
                <dd>{length ? clock(length) : "after the voice"}</dd>
                <dt>Your approval</dt>
                <dd>{({ approved: "approved", waiting: "waiting for you", changes: "changes asked" } as Record<string, string>)[c.stops[`section-${sec.n}`]?.state ?? ""] ?? "not asked yet"}</dd>
              </dl>
              <Decide c={c} stop={`section-${sec.n}`} />
              {live.length > 0 && <TellDirector c={c} sec={sec} watched={watched} />}
            </div>
          </div>
          <div class="scene-list">
            {scenes.map((s) => (
              <SceneRow c={c} s={s} />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** The chapter's thumbnail (6 Dec, the owner: "made by the chapter director for every chapter ... a place for it in the
 *  production tab, at the end of all the sections"): made by the Director when every section is with the owner, seen
 *  full size, as small as in a list beside its name, and beside the course's other thumbnails, then approved here. */
function ThumbnailCard({ c }: { c: Chapter }) {
  const t = c.thumbnail
  const stop = c.stops.thumbnail
  const { data: rows } = useLive<ChapterRow[]>("/api/chapters", 30000)
  const others = (rows ?? []).filter((r) => r.courseId === c.id.split("/")[1] && r.id !== c.id && r.thumbnail && r.kind !== "promo")
  const [open, setOpen] = useState(!!t && stop?.state !== "approved")
  const [words, setWords] = useState("")
  const { busy, error, run } = useAction()
  const put = c.sections.filter((s) => ["waiting", "approved"].includes(c.stops[`section-${s.n}`]?.state ?? "")).length
  const state: [string, string] = stop?.state === "approved" ? ["Approved", "ok"] : stop?.state === "waiting" ? ["Ready for you", "working"] : stop?.state === "changes" ? ["Changes asked", "working"] : t ? ["Being made", "built"] : ["Not made yet", "muted"]
  const saveAs = t ? thumbnailName(c.names.chapter, t.file) : ""
  const src = t ? `${fileUrl(c.id, t.file, saveAs)}&v=${encodeURIComponent(t.at)}` : ""
  return (
    <section class={`section-card thumbnail-card ${t ? "made" : ""} ${open ? "open" : ""}`}>
      <button class="section-head" onClick={() => setOpen(!open)}>
        <span class="num big">
          <Icon name="film" size={16} />
        </span>
        <span class="section-title">
          <b>Thumbnail</b>
          <small class="muted">the chapter's face on YouTube and the course page · 1280 × 720</small>
        </span>
        <span class={`fact ${state[1]}`}>{state[0]}</span>
        <Icon name={open ? "down" : "next"} size={18} />
      </button>
      {open && (
        <div class="section-body">
          {!t ? (
            <p class="muted">
              The Director makes it when every section is with you ({put} of {c.sections.length} so far), from what it knows best: what this chapter teaches and the picture that carried it.
            </p>
          ) : (
            <div class="section-top">
              <div class="section-watch">
                <img src={src} alt="The chapter's thumbnail" style={{ width: "100%", aspectRatio: "16 / 9", display: "block", borderRadius: "6px" }} />
              </div>
              <div class="section-side">
                <h3 class="label">As it is seen in a list</h3>
                <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                  <img src={src} alt="" style={{ width: "168px", aspectRatio: "16 / 9", display: "block", borderRadius: "4px", flex: "none" }} />
                  <span class="small">
                    <b>{c.names.chapter}</b>
                    <br />
                    <span class="muted">{c.names.course}</span>
                  </span>
                </div>
                {stop?.state !== "approved" && stop && <Decide c={c} stop="thumbnail" />}
                {stop?.state === "approved" && <Decide c={c} stop="thumbnail" />}
                {stop && stop.state !== "approved" && (
                  <div class="actions" style={{ flexDirection: "column", alignItems: "stretch" }}>
                    <textarea rows={2} value={words} placeholder="Or say what to change, and it goes to the Director" onInput={(e) => setWords((e.target as HTMLTextAreaElement).value)} />
                    <button class="btn btn-small" disabled={!words.trim() || !!busy} onClick={() => run("Sending…", async () => (await post("/api/decide", { id: c.id, stop: "thumbnail", approved: false, words }), setWords("")))}>
                      Ask for changes
                    </button>
                  </div>
                )}
                <div class="actions">
                  <a class="btn btn-small" href={fileUrl(c.id, t.file, saveAs)} download={saveAs}>
                    <Icon name="right" size={13} /> Download
                  </a>
                </div>
                {error && <Notice tone="bad">{error}</Notice>}
              </div>
            </div>
          )}
          {others.length > 0 && (
            <>
              <h3 class="label">The course's other thumbnails, side by side</h3>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                {others.map((r) => (
                  <img title={r.name} src={`${fileUrl(r.id, r.thumbnail!.file, thumbnailName(r.name, r.thumbnail!.file))}&v=${encodeURIComponent(r.thumbnail!.at)}`} style={{ width: "200px", aspectRatio: "16 / 9", borderRadius: "4px" }} />
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}

/** The voices, while they are made and when some did not work: how far, and the failed ones spoken again. */
function VoiceBar({ c }: { c: Chapter }) {
  const v = c.voicing
  const { busy, error, run } = useAction()
  // scenes spoken before in another voice (the course's voice changed since), with their scripts approved; and those
  // whose script changed since they were spoken
  const rewritten = c.rewritten ?? []
  const stale = (c.respeak ?? []).filter((n) => !rewritten.includes(n))
  if (!v?.running && rewritten.length && !v?.failed.length)
    return (
      <div class="voice-bar card">
        <Icon name="alert" size={15} />
        <span>
          <b>The script</b> of scene{rewritten.length === 1 ? "" : "s"} {rewritten.join(", ")} changed since {rewritten.length === 1 ? "it was" : "they were"} spoken.
          <small class="muted"> Speaking {rewritten.length === 1 ? "it" : "them"} again makes the voice say the new words; the Director then times what was built to them.</small>
        </span>
        <button class="btn btn-accent btn-small" disabled={!!busy} onClick={() => run("Starting…", () => post("/api/voice/again", { id: c.id }))}>
          Speak {rewritten.length === 1 ? "it" : "them"} again
        </button>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    )
  if (!v?.running && stale.length && !v?.failed.length)
    return (
      <div class="voice-bar card">
        <Icon name="alert" size={15} />
        <span>
          <b>The voice</b> changed: scene{stale.length === 1 ? "" : "s"} {stale.join(", ")} still speak{stale.length === 1 ? "s" : ""} in the old one.
          <small class="muted"> Remaking speaks {stale.length === 1 ? "it" : "them"} again; each built scene is then moved to the new voice by itself.</small>
        </span>
        <button class="btn btn-accent btn-small" disabled={!!busy} onClick={() => run("Starting…", () => post("/api/voice/again", { id: c.id }))}>
          Remake in the new voice
        </button>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    )
  if (!v || (!v.running && !v.failed.length)) return null
  // counted over the chapter, not over this run (which starts from 0 each time the app opens)
  const total = c.scenes.filter((s) => s.script).length
  const spokenNow = c.scenes.filter((s) => s.seconds && !(c.respeak ?? []).includes(s.n) && !rewritten.includes(s.n)).length
  return (
    <div class={`voice-bar card ${v.failed.length && !v.running ? "bad" : ""}`}>
      {v.running ? <span class="spinner" /> : <Icon name="alert" size={15} />}
      <span>
        <b>The voice</b>{" "}
        {v.running ? `speaking the scenes: ${spokenNow} of ${total} done${v.speaking?.length ? `, scene ${v.speaking.join(", ")} now (one chapter at a time)` : ""}` : `${spokenNow} of ${total} scenes spoken`}
        {v.failed.length ? ` · ${v.failed.length} didn't work (scene ${v.failed.map((f) => f.scene).join(", ")})` : ""}
      </span>
      {!v.running && v.failed.length > 0 && (
        <button class="btn btn-accent btn-small" disabled={!!busy} onClick={() => run("Starting…", () => post("/api/voice/again", { id: c.id }))}>
          Speak them again
        </button>
      )}
      {v.failed[0] && <small class="voice-why" title={v.failed[0].error}>{v.failed[0].error.slice(0, 140)}</small>}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

/** A clean board (the owner, 21 Nov): the chapter's past work cleared; its files,
 *  their text and its finished films kept. */
function StartOver({ c }: { c: Chapter }) {
  const { busy, error, run } = useAction()
  const go = () =>
    confirm(
      "Start this chapter over?\n\nThis clears everything made for it: the plan and its approvals, every scene's script and build, the voices, pictures, previews and your notes.\nKept: your files and their text (with your edits), and the finished films. This cannot be undone.\n\nThe agent in the Director's terminal is closed first. Then, on the Director page, choose Start fresh and an agent.",
    ) && run("Clearing…", () => post("/api/chapter/clear", { id: c.id }))
  return (
    <div class="start-over">
      <button class="btn btn-small btn-danger" disabled={!!busy} onClick={go}>
        <Icon name="trash" size={12} /> {busy ? "Clearing…" : "Start over"}
      </button>
      <span class="muted small">Clears this chapter's plan, scenes and voices; keeps its files and its finished films.</span>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

export function ProductionPage({ c }: { c: Chapter }) {
  if (!c.scenes.length || !c.sections.length) return <Empty icon="film" title="Nothing planned yet">The Director plans the sections and scenes; they appear here as they are made.</Empty>
  const sections = c.sections
  const firstOpen = sections.find((s) => c.stops[`section-${s.n}`]?.state !== "approved")?.n ?? sections[0]!.n
  return (
    <div class="board">
      <VoiceBar c={c} />
      {sections.map((sec) => (
        <SectionCard key={sec.n} c={c} sec={sec} open={sec.n === firstOpen} />
      ))}
      <ThumbnailCard c={c} />
      <StartOver c={c} />
    </div>
  )
}
