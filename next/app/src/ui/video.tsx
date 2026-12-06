// The Video step: the whole film, your notes beside it (pause, write, the Director carries it out), and one
// Download for the video and what goes with it.
import { useRef, useState } from "preact/hooks"
import { ago, clock, when, Empty, fileUrl, Icon, Notice, post, useAction, useLive, type Chapter } from "./kit.tsx"

const extras: Record<string, string> = {
  "subtitles.srt": "Subtitles (.srt)",
  "subtitles.vtt": "Subtitles for the web (.vtt)",
  "chapters.txt": "Chapter marks",
  "transcript.md": "Transcript",
  "credits.md": "Credits",
}

interface RenderStatus {
  running: boolean
  done: number
  of: number
  left: number
  paused: boolean
  drawing: { name: string; scene?: number; seconds: number; browsers: number; pct?: number }[]
  perScene?: number
  leftMinutes?: number
  size?: SizeId
  step?: "sound" | "joining"
  joined?: number
  joinOf?: number
  soundPct?: number
  /** the steps after the drawing, each with its state and minutes left (measured, or from the last films) */
  after?: { sound: AfterStep; joining: AfterStep; filmMinutes: number }
  limits: { browsers: number; freeGb: number }
  machine: { cpu: number; freeGb: number; totalGb: number; renderGb?: number }
}
interface AfterStep {
  state: "next" | "now" | "done"
  pct?: number
  leftMinutes?: number
}
const hm = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`)

/** The whole render as three steps, each with its own progress and time left (6 Dec, the owner: "why after all the scenes
 *  are processed it takes a lot of time and ... it shows it is completed ... transparency, a real one"): the drawing was
 *  the only bar, so it stood full for the hour the sound and the joining took. */
function Steps({ s }: { s: RenderStatus }) {
  const drawingDone = !!s.step || (s.of > 0 && s.done >= s.of)
  const drawPct = s.of ? Math.round((100 * s.done) / s.of) : 0
  const a = s.after
  const size = SIZES.find((x) => x.id === s.size)?.label
  const rows: { name: string; state: "next" | "now" | "done"; pct: number; line: string }[] = [
    {
      name: "1 · Drawing the scenes",
      state: drawingDone ? "done" : "now",
      pct: drawingDone ? 100 : drawPct,
      line: drawingDone ? `all ${s.of} drawn` : `${s.done} of ${s.of}${s.leftMinutes !== undefined && !s.paused ? ` · about ${hm(s.leftMinutes)} left` : ""}`,
    },
    {
      name: "2 · The sound track",
      state: a?.sound.state ?? "next",
      pct: a?.sound.state === "done" ? 100 : (a?.sound.pct ?? 0),
      line:
        a?.sound.state === "done"
          ? "laid"
          : a?.sound.state === "now"
            ? `${a.sound.pct ?? 0}%${a.sound.leftMinutes ? ` · about ${hm(a.sound.leftMinutes)} left` : ""} · the voice, music and sounds of the whole film`
            : a?.sound.leftMinutes
              ? `next · about ${hm(a.sound.leftMinutes)} (as the last films took)`
              : "next · the voice, music and sounds of the whole film",
    },
    {
      name: `3 · Joining${size ? ` at the ${size} size` : ""}`,
      state: a?.joining.state ?? "next",
      pct: a?.joining.pct ?? 0,
      line:
        a?.joining.state === "now"
          ? `${clock(s.joined ?? 0)} of ${clock(s.joinOf ?? 0)} · ${a.joining.pct ?? 0}%${a.joining.leftMinutes ? ` · about ${hm(a.joining.leftMinutes)} left` : ""}`
          : a?.joining.leftMinutes
            ? `next · about ${hm(a.joining.leftMinutes)} (as the last films took)`
            : "next · the whole film made into one file",
    },
  ]
  const total = [!drawingDone && !s.paused ? s.leftMinutes : 0, a?.sound.state !== "done" ? a?.sound.leftMinutes : 0, a?.joining.leftMinutes].reduce<number | undefined>(
    (t, m) => (t === undefined || m === undefined ? undefined : t + m),
    0,
  )
  return (
    <div class="render-steps">
      {rows.map((r) => (
        <div class={`render-step ${r.state}`}>
          <div class="card-row">
            <b class="small">{r.name}</b>
            <span class="muted small">{r.state === "done" ? "✓ " : ""}{r.line}</span>
          </div>
          <div class="render-bar">
            <i style={{ width: `${r.pct}%`, opacity: r.state === "next" ? 0.25 : 1 }} />
          </div>
        </div>
      ))}
      <p class="small">
        <b>Not finished until step 3 is done</b>
        {total !== undefined && total > 0 ? ` · about ${hm(total)} left in all` : ""}. The video shows below when it is whole.
      </p>
    </div>
  )
}

/** The film's sizes (as on the server, video.ts SIZES): measured GB per hour of video. */
const SIZES = [
  { id: "standard", label: "Standard", about: "1080p · looks the same when watched", gbPerHour: 0.65 },
  { id: "high", label: "High", about: "1080p · sharper, for YouTube or a course site", gbPerHour: 1.3 },
  { id: "small", label: "Small", about: "720p · to send, or watch on a phone", gbPerHour: 0.33 },
  { id: "master", label: "Master", about: "as drawn · for editing or archiving", gbPerHour: 7.8 },
] as const
type SizeId = (typeof SIZES)[number]["id"]
const sizeText = (gb: number) => (gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.max(10, Math.round((gb * 1024) / 10) * 10)} MB`)
const savedSize = (): SizeId => {
  try {
    const v = localStorage.getItem("render-size")
    return SIZES.some((s) => s.id === v) ? (v as SizeId) : "standard"
  } catch {
    return "standard"
  }
}

/** The size the next video is made at, each with about how big it will be for this chapter's length (30 Nov, the owner:
 *  "options to choose the quality and estimated sizes"). */
function SizePicker({ minutes, size, set }: { minutes: number; size: SizeId; set: (s: SizeId) => void }) {
  return (
    <div class="size-pick">
      <b class="small">Size of the video</b>
      <div class="size-list">
        {SIZES.map((s) => (
          <button
            class={`size-opt ${size === s.id ? "on" : ""}`}
            onClick={() => {
              set(s.id)
              try {
                localStorage.setItem("render-size", s.id)
              } catch {}
            }}
          >
            <b>
              {s.label} <span class="muted">≈ {minutes ? sizeText((s.gbPerHour * minutes) / 60) : "?"}</span>
            </b>
            <small class="muted">{s.about}</small>
          </button>
        ))}
      </div>
      <p class="muted small">
        The scenes are drawn the same for every size; the size is made when they are joined{minutes && size !== "master" ? `, which adds about ${Math.max(1, Math.round(minutes / 2.5))} min at the end` : ""}. Sizes are about: a scene with much movement takes more.
      </p>
    </div>
  )
}

const mins = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

/** The render as it happens (30 Nov): what is drawn now, what is left and how long, what it takes of the machine, and the
 *  owner's hands on it: how many browsers, how much memory must stay free, pause and continue. */
function RenderPanel({ c }: { c: Chapter }) {
  const { data: s } = useLive<RenderStatus>(`/api/render/status?id=${encodeURIComponent(c.id)}`, 3000)
  const { busy, error, run } = useAction()
  if (!s?.running) return null
  // after the scenes, the film is joined and made its size: that has its own progress, and nothing to pause
  const joining = s.step === "joining"
  const sounding = s.step === "sound"
  const pause = () => {
    const now = s.drawing.map((d) => `scene ${d.scene ?? d.name} (${mins(d.seconds)} drawn)`)
    const lost = s.drawing.reduce((t, d) => t + d.seconds, 0)
    const msg = now.length
      ? `Pause now?\n\nThe ${now.length} scene${now.length === 1 ? "" : "s"} being drawn stop at once: ${now.join(", ")}.\nThat drawing (about ${Math.max(1, Math.round(lost / 60))} min of work) is lost; ${now.length === 1 ? "it is" : "they are"} drawn again from the start when you continue.\n\nThe ${s.done} scenes already finished are kept. Nothing new starts until you press Continue, and the memory and processor are freed now.`
      : `Pause now? Nothing new starts until you press Continue. The ${s.done} scenes already finished are kept.`
    if (confirm(msg)) run("Pausing…", () => post("/api/render/pause", { id: c.id }))
  }
  const limit = (change: { browsers?: number; freeGb?: number }) => run("…", () => post("/api/render/limits", change))
  return (
    <div class="card render-panel">
      <div class="card-row">
        <h3>{s.paused ? "Paused" : joining ? "Joining the film" : sounding ? "Making the sound track" : "Rendering"}</h3>
        <span class="muted small">{s.size && s.of ? `${s.of} scenes · ${SIZES.find((x) => x.id === s.size)?.label} size` : ""}{s.perScene ? ` · a scene takes about ${mins(s.perScene)}` : ""}</span>
        <span class="spacer" />
        {joining || sounding ? null : s.paused ? (
          <>
            <button class="btn btn-small btn-accent" disabled={!!busy} onClick={() => run("Continuing…", () => post("/api/render/continue", { id: c.id }))}>
              Continue
            </button>
            {/* 30 Nov, the owner: "after pause there should be a delete the rendering process button" */}
            <button
              class="btn btn-small btn-danger"
              disabled={!!busy}
              onClick={() =>
                confirm(`Delete this render?

It ends now and makes no video. The ${s.done} scenes already drawn are kept, so the next render starts from them. Your earlier videos stay.`) &&
                run("Deleting…", () => post("/api/render/cancel", { id: c.id }))
              }
            >
              Delete this render
            </button>
          </>
        ) : (
          <button class="btn btn-small" disabled={!!busy} onClick={pause}>
            Pause
          </button>
        )}
      </div>
      <Steps s={s} />
      <div class="render-grid">
        <div>
          <b class="small">Drawing now</b>
          <div class="render-now">
            {s.paused ? (
              <span class="muted small">nothing: paused</span>
            ) : s.drawing.length ? (
              s.drawing.map((d) => (
                <span class="fact working">
                  scene {d.scene ?? d.name} · {d.pct !== undefined ? `${d.pct}% · ` : ""}{mins(d.seconds)}
                </span>
              ))
            ) : (
              <span class="muted small">{sounding ? `the sound track${s.soundPct !== undefined ? ` · ${s.soundPct}%` : ""}` : joining ? "the film, being joined" : "starting the next scene"}</span>
            )}
          </div>
        </div>
        <div>
          <b class="small">This computer</b>
          <div class="muted small">
            processor {s.machine.cpu}% · memory free {s.machine.freeGb} of {s.machine.totalGb} GB
            {s.machine.renderGb !== undefined ? ` · the drawing uses ${s.machine.renderGb} GB` : ""}
          </div>
        </div>
        <div>
          <b class="small">Scenes drawn at once (most)</b>
          <div class="render-seg">
            {[1, 2, 3, 4].map((n) => (
              <button class={`btn btn-small ${s.limits.browsers === n ? "btn-accent" : ""}`} disabled={!!busy} onClick={() => limit({ browsers: n })}>
                {n}
              </button>
            ))}
          </div>
        </div>
        <div>
          <b class="small">Keep at least this much memory free</b>
          <div class="render-seg">
            {[2, 3, 4, 5, 6].map((g) => (
              <button class={`btn btn-small ${s.limits.freeGb === g ? "btn-accent" : ""}`} disabled={!!busy} onClick={() => limit({ freeGb: g })}>
                {g} GB
              </button>
            ))}
          </div>
        </div>
      </div>
      <p class="muted small">
        A second, third or fourth scene starts only while this much memory is free, so your own work keeps room; a heavy scene can grow its browser to about 2.5 GB. A change applies to the next scene that starts.
      </p>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

/** Every full video of the chapter, kept until the owner deletes it (30 Nov): watch, download or delete any of them. */
function RenderHistory({ c, watching, watch }: { c: Chapter; watching?: string; watch: (file: string) => void }) {
  const { busy, error, run } = useAction()
  const list = c.renders ?? []
  if (!list.length) return null
  const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`)
  return (
    <div class="card render-history">
      <h3>All renders</h3>
      <p class="muted small">Every full video of this chapter, newest first. Each is kept until you delete it.</p>
      {list.map((v, i) => (
        <div class={`render-row ${v.file === watching ? "on" : ""}`} key={v.file}>
          <span>
            <b>{when(v.at)}</b> {i === 0 && <span class="fact ok">newest</span>} {v.quality === "draft" ? <span class="fact working">draft</span> : <span class="fact">{SIZES.find((x) => x.id === v.size)?.label ?? "Master"}</span>}
          </span>
          <span class="muted small">
            {v.seconds ? clock(v.seconds) : "?"} · {size(v.sizeMb)}
            {v.scenes ? ` · ${v.scenes} scenes` : ""}
          </span>
          <span class="spacer" />
          {v.file === watching ? (
            <span class="muted small">watching</span>
          ) : (
            <button class="link small" onClick={() => watch(v.file)}>
              Watch
            </button>
          )}
          <a class="link small" href={fileUrl(c.id, `renders/${v.file}`)} download={v.file}>
            Download
          </a>
          <button
            class="link small bad"
            disabled={!!busy}
            onClick={() => confirm(`Delete the video made ${when(v.at)} (${size(v.sizeMb)}) for good?\n\nThis cannot be undone.`) && run("Deleting…", () => post("/api/render/delete", { id: c.id, file: v.file }))}
          >
            Delete
          </button>
        </div>
      ))}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

export function VideoPage({ c, go }: { c: Chapter; go: () => void }) {
  const [picked, setPicked] = useState<string>()
  const [note, setNote] = useState("")
  const [size, setSize] = useState<SizeId>(savedSize)
  const player = useRef<HTMLVideoElement>(null)
  const { busy, error, run } = useAction()
  const video = picked && c.videos.includes(picked) ? picked : c.videos[0]
  const pick = video ? c.videos.indexOf(video) : 0
  const rendering = c.render?.running
  if (!video) {
    const approved = c.sections.filter((s) => c.stops[`section-${s.n}`]?.state === "approved").length
    const all = c.sections.length > 0 && approved === c.sections.length
    const make = (quality: "draft" | "delivery") => run("Starting…", () => post("/api/render", { id: c.id, quality, size }))
    return (
      <>
      <RenderPanel c={c} />
      <Empty icon="video" title={rendering ? "The video is being made…" : "No video yet"}>
        {c.render?.error && !rendering && <Notice tone="bad">The last time, it didn't work: {c.render.error}</Notice>}
        {rendering ? (
          <p>
            Started {ago(c.render?.started)}
            {c.render?.step
              ? `: all ${c.render.of ?? ""} scenes are drawn, and it is now ${c.render.step === "sound" ? "making the sound track (step 2 of 3)" : "joining the film (step 3 of 3)"}. It is not finished yet: the steps above say what is left`
              : c.render?.of
                ? `: ${c.render.done ?? 0} of ${c.render.of} scenes drawn (step 1 of 3)`
                : ""}
            . It shows here when it is ready. A cut-off goes on from the scenes it has.
          </p>
        ) : (
          <>
            <p>
              {all
                ? "You have approved every section. Make the whole video now; what was drawn at night is already there."
                : `It is made once, when you have approved every section (${approved} of ${c.sections.length} so far): watch them live in Production. Approved sections are drawn at night, while the computer is plugged in and free.`}
            </p>
            {all && c.scenes.some((s) => s.stage === "built" || s.stage === "reviewed") && <SizePicker minutes={c.minutes} size={size} set={setSize} />}
            {c.scenes.some((s) => s.stage === "built" || s.stage === "reviewed") && (
              <div class="actions">
                {all ? (
                  <button class="btn btn-ink" disabled={!!busy} onClick={() => make("delivery")}>
                    <Icon name="video" size={14} /> Make the video
                  </button>
                ) : (
                  <button class="btn btn-ink" onClick={go}>
                    Watch the sections
                  </button>
                )}
              </div>
            )}
            {error && <Notice tone="bad">{error}</Notice>}
            {c.sections.length > 0 && (
              <ul class="checklist">
                {c.sections.map((s) => {
                  const st = c.stops[`section-${s.n}`]?.state
                  return (
                    <li class={st ?? "open"}>
                      <span class="check-dot">{st === "approved" ? <Icon name="check" size={12} stroke={3} /> : s.n}</span>
                      <span>{s.title}</span>
                      <small class="muted">{st === "approved" ? "approved" : st === "waiting" ? "waiting for you" : st === "changes" ? "changes asked" : "not asked yet"}</small>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </Empty>
      </>
    )
  }
  return (
    <div class="watch">
      <div class="watch-main">
        <RenderPanel c={c} />
        {(rendering || pick > 0 || !!c.whole?.changed.length) && (
          <div class="older">
            {(pick > 0 || !!c.whole?.changed.length) && <b class="older-big">OLDER VERSION</b>}
            <span>
              {pick > 0 ? "A newer video is in the list below." : `This video was made ${when(c.whole?.at)}.${c.whole?.changed.length ? ` Changed since: ${c.whole.changed.join("; ")}.` : ""}`}
            </span>
            {rendering && (
              <span class="older-next busy">
                <span class="spinner" /> The new version is being made (started {ago(c.render?.started)})…
              </span>
            )}
          </div>
        )}
        <video ref={player} key={video} controls src={fileUrl(c.id, `renders/${video}`)} />
        <div class="note-bar">
          <input value={note} placeholder="Pause where something should change, and say what: it goes to the Director with the moment" onInput={(e) => setNote((e.target as HTMLInputElement).value)} />
          <button class="btn btn-accent" disabled={!note.trim() || !!busy} onClick={() => run("Sending…", async () => (await post("/api/note", { id: c.id, at: player.current?.currentTime ?? 0, text: note, whole: true }), setNote("")))}>
            Send to the Director
          </button>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {c.render?.error && !rendering && <Notice tone="bad">The last time it was made, it didn't work: {c.render.error}</Notice>}
        <div class="watch-actions">
          <details class="menu">
            <summary class="btn btn-ink">
              <Icon name="right" size={13} /> Download
            </summary>
            <div class="menu-list">
              <a href={fileUrl(c.id, `renders/${video}`)} download={video}>
                The video
              </a>
              {c.handover.map((f) => (
                <a href={fileUrl(c.id, `handover/${f}`)} download={f}>
                  {extras[f] ?? f}
                </a>
              ))}
            </div>
          </details>
          <span class="spacer" />
        </div>
        {!rendering && (
          <div class="card make-again">
            <SizePicker minutes={c.minutes} size={size} set={setSize} />
            <div class="actions">
              <button class="btn btn-ink" disabled={!!busy} onClick={() => run("Starting…", () => post("/api/render", { id: c.id, quality: "delivery", size }))}>
                <Icon name="video" size={14} /> Make it again at this size
              </button>
            </div>
          </div>
        )}
        <RenderHistory c={c} watching={video} watch={setPicked} />
      </div>
      <aside class="notes">
        <h3>Your notes</h3>
        {c.notes.length ? (
          [...c.notes].reverse().map((n) => (
            <button class={`note-item ${n.state}`} onClick={() => player.current && n.at !== undefined && n.section === undefined && ((player.current.currentTime = n.at), void player.current.play())}>
              <span class="chip mono">{n.section !== undefined ? `section ${n.section}` : clock(n.at) || "0:00"}</span>
              <span class="note-text">
                {n.text}
                {n.reply ? <small>Done: {n.reply}</small> : <small class="muted">{c.agent.name ? "Sent to the Director" : "Waits for the Director (open an agent)"}</small>}
              </span>
            </button>
          ))
        ) : (
          <p class="muted">Pause the video and add a note where something should change.</p>
        )}
      </aside>
    </div>
  )
}
