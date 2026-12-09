import { useState } from "preact/hooks"
import { Icon, Notice, post, useAction, useLive, type CourseRow } from "./kit.tsx"

interface Voice {
  id: string
  name: string
  gender?: "female" | "male"
  accent?: string
  language?: string
  about?: string
  preview?: { name: string; from: "made" | "provider" }
  fetchable?: boolean
}
interface Engine {
  id: string
  name: string
  where: "local" | "cloud"
  about: string
  needs?: string
  styled?: boolean
  ready: boolean
  warning?: string
  voices: Voice[]
}
interface Choice {
  engine: string
  voice: string
  speed: number
  style?: string
}

const teacher = "A calm, warm teacher explaining clearly"

const player = typeof Audio === "undefined" ? undefined : new Audio()

function PreviewButton({ engine, voice, canMake }: { engine: Engine; voice: Voice; canMake: boolean }) {
  const { busy, error, run } = useAction()
  const [made, setMade] = useState<Voice["preview"]>()
  const kept = voice.preview ?? made
  if (!kept && !canMake) return <span class="muted small">{engine.warning ? "no sample on this machine" : "no sample yet"}</span>
  const play = () =>
    run("…", async () => {
      const p = kept ?? (await post<NonNullable<Voice["preview"]>>("/api/voice/preview", { engine: engine.id, voice: voice.id }))
      setMade(p)
      if (!player) return
      player.src = `/api/voice/sample-file?name=${encodeURIComponent(p.name)}`
      await player.play()
    })
  const theirs = kept?.from === "provider"
  return (
    <>
      <button
        class="btn btn-small sample"
        disabled={!!busy}
        onClick={play}
        title={error ?? (theirs ? `${engine.name}'s own sample of this voice: its own words and manner` : kept ? "Hear this voice" : "Make this voice's sample (once; kept from then on)")}
      >
        {busy ? <span class="spinner" /> : <Icon name="play" size={12} />} {busy ? (kept ? "…" : "Making…") : kept ? "Play" : "Make sample"}
      </button>
      {theirs && <span class="fact">{engine.name}'s sample</span>}
      {error && <span class="error small">{error}</span>}
    </>
  )
}

interface Cost {
  usd: number
  plan?: string
}
interface EngineCost {
  perMinute?: number
  perThousandChars?: number
  free?: string
  basis: string
  source: string
  checked: string
  hour: Cost
  chapter?: Cost
  whole?: Cost
}
interface Costs {
  course: { chapters: number; written: number; chars: number; minutes: number; measured: boolean }
  engines: Record<string, EngineCost>
}

const usd = (n: number) => (n < 1 ? `$${n.toFixed(2)}` : n < 100 ? `$${n.toFixed(1)}` : `$${Math.round(n).toLocaleString("en-US")}`)
const hours = (m: number) => (m < 90 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`)

function CostCard({ k, engine }: { k: CourseRow; engine: Engine }) {
  const { data } = useLive<Costs>(`/api/voice/costs?course=${encodeURIComponent(k.id)}`, 300000)
  if (engine.where === "local") return <p class="muted small cost-line">{engine.name} costs nothing: it runs on this machine.</p>
  const c = data?.engines[engine.id]
  if (!data || !c) return null
  const { course } = data
  const chapterMinutes = course.minutes / Math.max(1, course.written)
  const rows: [string, Cost | undefined][] = [
    ["An hour of video", c.hour],
    [`An average chapter (${hours(chapterMinutes)})`, c.chapter],
    [`This whole course (${course.chapters} chapter${course.chapters === 1 ? "" : "s"}, about ${hours(chapterMinutes * course.chapters)})`, c.whole],
  ]
  return (
    <div class="cost">
      <div class="card-row">
        <h3 class="group">What {engine.name} would cost</h3>
        <span class="spacer" />
        <span class="mono small">{c.perMinute !== undefined ? `${usd(c.perMinute)} a minute of voice` : `${usd(c.perThousandChars ?? 0)} per 1,000 characters`}</span>
      </div>
      <table class="cost-table">
        {rows
          .filter(([, v]) => v)
          .map(([what, v]) => (
            <tr>
              <td>{what}</td>
              <td class="mono">{usd(v!.usd)}</td>
              <td class="muted small">{v!.plan ? `fits the ${v!.plan}` : ""}</td>
            </tr>
          ))}
      </table>
      <p class="muted small">
        {c.basis} {c.free ? `${c.free} ` : ""}A scene spoken again (its script changed, or a new voice) is paid again: a chapter usually needs some remakes, so allow more than this.
        {course.measured
          ? ` Measured from this course's own scripts (${course.written} of ${course.chapters} chapters written, ${Math.round(course.chars / 1000).toLocaleString("en-US")}k characters).`
          : " Reckoned at a teaching pace (about 780 characters a minute): this course has no scripts yet."}{" "}
        Prices checked {c.checked};{" "}
        <a href={c.source} target="_blank" rel="noreferrer">
          the provider's page
        </a>{" "}
        has today's.
      </p>
    </div>
  )
}

function SampleButton({ choice }: { choice: Choice }) {
  const { busy, error, run } = useAction()
  const play = () =>
    run("…", async () => {
      const r = await post<{ name: string }>("/api/voice/sample", choice)
      if (!player) return
      player.src = `/api/voice/sample-file?name=${encodeURIComponent(r.name)}`
      await player.play()
    })
  return (
    <>
      <button class="btn btn-small sample" disabled={!!busy} onClick={play} title={error ?? "Hear this voice as the course will sound: its pace, pauses and manner"}>
        {busy ? <span class="spinner" /> : <Icon name="play" size={12} />} {busy ? "Making…" : "Hear it"}
      </button>
      {error && <span class="error small">{error}</span>}
    </>
  )
}

export function VoiceSetup({ k, current }: { k: CourseRow; current: Choice }) {
  const { data: engines, error: failed } = useLive<Engine[]>("/api/voices", 60000)
  const [choice, setChoice] = useState<Choice>({ style: teacher, ...current })
  const [gender, setGender] = useState<"" | "female" | "male">("")
  const { busy, error, run } = useAction()
  if (failed) return <Notice tone="bad">{failed}</Notice>
  if (!engines) return <p class="muted">Loading the voices…</p>
  const engine = engines.find((e) => e.id === choice.engine) ?? engines[0]!
  const changed = JSON.stringify(choice) !== JSON.stringify({ style: teacher, ...current })
  const pick = (e: Engine) => setChoice({ ...choice, engine: e.id, voice: e.id === current.engine ? current.voice : (e.voices[0]?.id ?? "") })
  const shown = engine.voices.filter((v) => !gender || v.gender === gender)
  const chosen = engines.find((e) => e.id === current.engine)?.voices.find((v) => v.id === current.voice)
  return (
    <div class="voice-setup">
      <div class="card now-voice">
        <div>
          <small class="muted">The course speaks with</small>
          <b>
            {chosen?.name ?? current.voice} · {engines.find((e) => e.id === current.engine)?.name ?? current.engine}
          </b>
        </div>
        <SampleButton choice={{ style: teacher, ...current }} />
      </div>

      <div class="card">
        <h2>Where the voice is made</h2>
        {(["local", "cloud"] as const).map((where) => (
          <>
            <h3 class="group">{where === "local" ? "On this machine · free and private" : "In the cloud · on your key"}</h3>
            <div class="engines">
              {engines
                .filter((e) => e.where === where)
                .map((e) => (
                  <button class={`engine ${e.id === engine.id ? "on" : ""}`} onClick={() => pick(e)}>
                    <b>{e.name}</b>
                    <small>{e.about}</small>
                    {e.warning ? <span class="fact bad">too big here</span> : e.ready ? <span class="fact ok">ready</span> : <span class="fact working">needs your key</span>}
                  </button>
                ))}
            </div>
          </>
        ))}
      </div>

      <div class="card">
        <div class="card-row">
          <h2>{engine.name}'s voices</h2>
          <span class="spacer" />
          <div class="seg small-seg">
            {(["", "female", "male"] as const).map((g) => (
              <button class={gender === g ? "on" : ""} onClick={() => setGender(g)}>
                {g || "All"}
              </button>
            ))}
          </div>
        </div>
        {engine.warning && <Notice tone="bad">{engine.warning}</Notice>}
        <CostCard k={k} engine={engine} />
        {!engine.ready ? (
          <p class="muted">Add your {engine.name} key in Settings → Keys to use these voices.{engine.voices.some((v) => v.preview) ? ` Until then, play ${engine.name}'s own samples.` : ""}</p>
        ) : !engine.voices.length ? (
          <p class="muted">No voices found in your {engine.name} account.</p>
        ) : null}
        <div class="voice-grid">
          {shown.map((v) => {
            const on = choice.engine === engine.id && choice.voice === v.id
            return (
              <div class={`voice-card ${on ? "on" : ""}`}>
                <div class="voice-name">
                  <b>{v.name}</b>
                  {on && <Icon name="check" size={14} stroke={2.6} />}
                </div>
                <div class="voice-tags">
                  {[v.gender, v.accent, v.language].filter(Boolean).map((t) => (
                    <span class="fact">{t}</span>
                  ))}
                </div>
                {v.about && <small class="muted">{v.about}</small>}
                <div class="voice-actions">
                  <PreviewButton engine={engine} voice={v} canMake={(engine.ready && !engine.warning) || !!v.fetchable} />
                  <button class={`btn btn-small ${on ? "btn-ink" : ""}`} disabled={!engine.ready} onClick={() => setChoice({ ...choice, engine: engine.id, voice: v.id })}>
                    {on ? "Chosen" : "Choose"}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div class="card">
        <h2>How it speaks</h2>
        <div class="form">
          <label>Pace</label>
          <span class="range">
            <small class="muted">slower</small>
            <input type="range" min="0.8" max="1.2" step="0.05" value={choice.speed} onInput={(e) => setChoice({ ...choice, speed: Number((e.target as HTMLInputElement).value) })} />
            <small class="muted">faster</small>
            <span class="mono">{choice.speed === 1 ? "teaching pace" : `${Math.round(choice.speed * 100)}%`}</span>
          </span>
          {engine.styled && (
            <>
              <label>Manner</label>
              <input value={choice.style ?? ""} placeholder={teacher} onInput={(e) => setChoice({ ...choice, style: (e.target as HTMLInputElement).value })} />
            </>
          )}
        </div>
        {!engine.styled && <p class="muted small">{engine.name} speaks in its own manner; OpenAI and Gemini voices can be told how to speak.</p>}
      </div>

      {changed && (
        <div class="save-bar">
          <span>
            New voice: <b>{engine.voices.find((v) => v.id === choice.voice)?.name ?? choice.voice}</b> · {engine.name}
          </span>
          <SampleButton choice={choice} />
          <span class="spacer" />
          <button class="btn" onClick={() => setChoice({ style: teacher, ...current })}>
            Cancel
          </button>
          <button class="btn btn-ink" disabled={!!busy || !choice.voice} onClick={() => run("Saving…", () => post("/api/identity", { course: k.id, voice: choice }))}>
            Use this voice
          </button>
        </div>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      <p class="muted small">A video has one voice. After you change it, each chapter's Production page offers <b>Remake in the new voice</b>: its scenes are spoken again, moved to the new voice by themselves, and their videos made again.</p>
    </div>
  )
}
