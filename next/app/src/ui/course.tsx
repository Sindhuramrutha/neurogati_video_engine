import { useState } from "preact/hooks"
import { agentLine, Band, clock, DeleteDialog, Icon, Notice, post, Seg, stageLabel, stopName, useAction, useLive, languageLabel, type ChapterRow, type CourseRow, type LanguageRow } from "./kit.tsx"
import { VoiceSetup } from "./voice.tsx"

interface Track {
  file: string
  title: string
  credit: string
}
interface View {
  identity: {
    voice: { engine: string; voice: string; speed: number; style?: string }
    look: { theme: string; tokens: Record<string, string> }
    logo?: string
    intro: { enabled: boolean; seconds: number }
    outro: { enabled: boolean; seconds: number }
    music: { enabled: boolean; track?: string; volume: number }
    corner: { enabled: boolean; position: Corner; size: number; opacity: number }
    finish: { grain: number; vignette: number; sounds: boolean }
  }
  themes: Record<string, Record<string, string>>
  tracks: Track[]
  instructions: string
  lines: { name: string; text: string }[]
}
type Corner = "top-right" | "top-left" | "bottom-right" | "bottom-left"
const fileOf = (k: CourseRow, rel: string) => `/api/identity/file?course=${encodeURIComponent(k.id)}&path=${encodeURIComponent(rel)}`

function Finish({ k, v }: { k: CourseRow; v: View }) {
  const f = v.identity.finish
  const { busy, error, run } = useAction()
  const set = (change: Partial<View["identity"]["finish"]>) => run("Saving…", () => post("/api/identity", { course: k.id, finish: { ...f, ...change } }))
  const levels: [number, string][] = [
    [0, "off"],
    [0.2, "light"],
    [0.35, "medium"],
    [0.6, "strong"],
  ]
  const nearest = (x: number) => levels.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a))[0]
  return (
    <div class="card">
      <div class="form">
        <label>Film grain</label>
        <span class="range">
          <select value={String(nearest(f.grain))} disabled={!!busy} onChange={(e) => set({ grain: Number((e.target as HTMLSelectElement).value) })}>
            {levels.map(([n, l]) => (
              <option value={String(n)}>{l}</option>
            ))}
          </select>
          <span class="muted small">a fine moving texture: the frames look filmed, not flat</span>
        </span>
        <label>Vignette</label>
        <span class="range">
          <select value={String(nearest(f.vignette))} disabled={!!busy} onChange={(e) => set({ vignette: Number((e.target as HTMLSelectElement).value) })}>
            {levels.map(([n, l]) => (
              <option value={String(n)}>{l}</option>
            ))}
          </select>
          <span class="muted small">softly darker edges that draw the eye in</span>
        </span>
        <label>Sound effects</label>
        <span class="range">
          <label class="check">
            <input type="checkbox" checked={f.sounds} disabled={!!busy} onChange={(e) => set({ sounds: (e.target as HTMLInputElement).checked })} /> placed by the Director
          </label>
          <span class="muted small">soft whooshes and hits on the moments that matter, under the voice</span>
        </span>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

const fonts: [string, string][] = [
  ["Georgia, \"Times New Roman\", serif", "Georgia (classic serif)"],
  ["\"Palatino Linotype\", Palatino, Georgia, serif", "Palatino (book serif)"],
  ["\"Segoe UI\", system-ui, sans-serif", "Segoe UI (clean sans)"],
  ["\"Trebuchet MS\", system-ui, sans-serif", "Trebuchet (friendly sans)"],
  ["Verdana, system-ui, sans-serif", "Verdana (wide, very legible)"],
  ["\"Courier New\", monospace", "Courier (typewriter)"],
]
const brandColours: [string, string][] = [
  ["--brand", "Main"],
  ["--accent", "Accent"],
  ["--bg", "Background"],
  ["--fg", "Text"],
]

function Brand({ k, v, sample }: { k: CourseRow; v: View; sample: string }) {
  const i = v.identity
  const [tokens, setTokens] = useState(i.look.tokens)
  const { busy, error, run } = useAction()
  const t = (k: string) => tokens[k] ?? ""
  const changed = JSON.stringify(tokens) !== JSON.stringify(i.look.tokens)
  const set = (part: "intro" | "outro", change: Partial<{ enabled: boolean; seconds: number }>) => run("Saving…", () => post("/api/identity", { course: k.id, [part]: { ...i[part], ...change } }))
  const setCorner = (change: Partial<View["identity"]["corner"]>) => run("Saving…", () => post("/api/identity", { course: k.id, corner: { ...i.corner, ...change } }))
  return (
    <>
      <div class="card">
        <div class="brand-preview" style={{ background: t("--bg"), color: t("--fg") }}>
          {i.logo && <img src={fileOf(k, i.logo)} />}
          <small style={{ color: t("--accent") }}>{k.title}</small>
          <h3 style={{ fontFamily: t("--font-display") }}>{sample}</h3>
          <span style={{ background: t("--brand") }} />
        </div>
        <div class="form">
          <label>Logo</label>
          <span class="range">
            <label class="btn btn-small">
              {i.logo ? "Replace" : "Add a logo"}
              <input
                type="file"
                hidden
                accept=".png,.jpg,.jpeg,.svg,.webp"
                onChange={(e) => {
                  const f = (e.target as HTMLInputElement).files?.[0]
                  if (f) run("Uploading…", () => post(`/api/identity/file?course=${encodeURIComponent(k.id)}&kind=logo&name=${encodeURIComponent(f.name)}`, f))
                }}
              />
            </label>
            {i.logo && (
              <button class="link" disabled={!!busy} onClick={() => run("Removing…", () => post("/api/identity", { course: k.id, logo: "" }))}>
                Remove
              </button>
            )}
          </span>
          <label>In the corner</label>
          <span class="range">
            <label class="check">
              <input type="checkbox" checked={i.corner.enabled} disabled={!i.logo || !!busy} onChange={(e) => setCorner({ enabled: (e.target as HTMLInputElement).checked })} /> on every scene
            </label>
            <select value={i.corner.position} disabled={!i.logo || !i.corner.enabled || !!busy} onChange={(e) => setCorner({ position: (e.target as HTMLSelectElement).value as Corner })}>
              <option value="top-right">top right</option>
              <option value="top-left">top left</option>
              <option value="bottom-right">bottom right</option>
              <option value="bottom-left">bottom left</option>
            </select>
            <select value={String(i.corner.size)} disabled={!i.logo || !i.corner.enabled || !!busy} onChange={(e) => setCorner({ size: Number((e.target as HTMLSelectElement).value) })}>
              <option value="48">small</option>
              <option value="64">medium</option>
              <option value="88">large</option>
            </select>
            {!i.logo && <small class="muted">add a logo first</small>}
          </span>
          {brandColours.map(([k, label]) => (
            <>
              <label>{label}</label>
              <span class="range">
                <input type="color" value={/^#[0-9a-f]{6}$/i.test(t(k)) ? t(k) : "#000000"} onInput={(e) => setTokens({ ...tokens, [k]: (e.target as HTMLInputElement).value })} />
                <span class="mono">{t(k)}</span>
              </span>
            </>
          ))}
          <label>Title font</label>
          <select value={t("--font-display")} onChange={(e) => setTokens({ ...tokens, "--font-display": (e.target as HTMLSelectElement).value })}>
            {fonts.map(([value, label]) => (
              <option value={value}>{label}</option>
            ))}
            {!fonts.some(([value]) => value === t("--font-display")) && <option value={t("--font-display")}>{t("--font-display")}</option>}
          </select>
        </div>
        {changed && (
          <div class="actions">
            <button class="btn btn-ink" disabled={!!busy} onClick={() => run("Saving…", () => post("/api/identity", { course: k.id, look: { tokens } }))}>
              Save the brand
            </button>
            <button class="btn" onClick={() => setTokens(i.look.tokens)}>
              Cancel
            </button>
          </div>
        )}
      </div>
      <div class="card">
        <h2>Intro and outro</h2>
        <div class="form">
          {(["intro", "outro"] as const).map((part) => (
            <>
              <label>{part === "intro" ? "Intro" : "Outro"}</label>
              <span class="range">
                <label class="check">
                  <input type="checkbox" checked={i[part].enabled} onChange={(e) => set(part, { enabled: (e.target as HTMLInputElement).checked })} />
                  {part === "intro" ? "the course and chapter names, with the logo" : "the chapter's name and a thank-you, with the logo"}
                </label>
                <input type="number" min="2" max="12" value={i[part].seconds} onChange={(e) => set(part, { seconds: Number((e.target as HTMLInputElement).value) })} /> s
              </span>
            </>
          ))}
        </div>
      </div>
      {busy && <p class="busy">{busy}</p>}
      {error && <Notice tone="bad">{error}</Notice>}
    </>
  )
}

interface Found {
  id: string
  title: string
  creator: string
  licence: string
  page: string
  url: string
  seconds: number
  source: string
}

function Music({ k, v }: { k: CourseRow; v: View }) {
  const [query, setQuery] = useState("calm piano")
  const [found, setFound] = useState<Found[]>([])
  const { busy, error, run } = useAction()
  const m = v.identity.music
  const set = (change: Partial<typeof m>) => run("Saving…", () => post("/api/identity", { course: k.id, music: { ...m, ...change } }))
  return (
    <div class="card">
      <label class="check">
        <input type="checkbox" checked={m.enabled} onChange={(e) => set({ enabled: (e.target as HTMLInputElement).checked })} /> Quiet music under the voice
      </label>
      {!m.enabled && <p class="muted small music-off">Off: the video has only the voice. Turn it on to choose a quiet track from the app's own, search free music, or upload your own.</p>}
      {m.enabled && (
        <>
          <div class="rows tracks">
            {v.tracks.map((t) => (
              <div class={`track ${m.track === t.file ? "on" : ""}`}>
                <span class="row-title">
                  {t.title} <small class="muted">{t.credit}</small>
                </span>
                <audio controls preload="none" src={fileOf(k, t.file)} />
                <button class="btn btn-small" disabled={m.track === t.file} onClick={() => set({ track: t.file })}>
                  {m.track === t.file ? "Chosen" : "Use"}
                </button>
              </div>
            ))}
          </div>
          <div class="search-row">
            <input value={query} placeholder="Search free music" onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
            <button class="btn" disabled={!!busy} onClick={() => run("Searching…", async () => setFound(await post<Found[]>("/api/music/search", { query })))}>
              Search
            </button>
            <label class="btn">
              Upload your own
              <input
                type="file"
                hidden
                accept=".mp3,.wav,.m4a,.ogg"
                onChange={(e) => {
                  const f = (e.target as HTMLInputElement).files?.[0]
                  if (f) run("Uploading…", () => post(`/api/identity/file?course=${encodeURIComponent(k.id)}&kind=music&name=${encodeURIComponent(f.name)}`, f))
                }}
              />
            </label>
          </div>
          {found.map((f) => (
            <div class="track">
              <span class="row-title">
                {f.title} <small class="muted">{f.creator} · {f.licence}</small>
              </span>
              <audio controls preload="none" src={f.url} />
              <button class="btn btn-small" disabled={!!busy} onClick={() => run("Keeping…", () => post("/api/music/keep", { course: k.id, found: f }))}>
                Keep
              </button>
            </div>
          ))}
          <label class="range">
            Volume <input type="range" min="0.02" max="0.4" step="0.01" value={m.volume} onChange={(e) => set({ volume: Number((e.target as HTMLInputElement).value) })} />
          </label>
        </>
      )}
      {busy && <p class="busy">{busy}</p>}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

function Chapters({ chapters, open, add, story }: { chapters: ChapterRow[]; open: (id: string) => void; add: () => void; story?: boolean }) {
  const [remove, setRemove] = useState<ChapterRow>()
  return (
    <div class="chapter-list">
      {chapters.map((r, i) => (
        <div class="row-line">
        <button class="chapter-row" onClick={() => open(r.id)}>
          <span class="num">{i + 1}</span>
          <span class="row-title">
            {r.name}
            <small class="row-sub">
              {r.scenes ? `${r.scenes} scene${r.scenes === 1 ? "" : "s"}` : "not planned yet"}
              {r.minutes ? ` · ${clock(r.minutes * 60)}` : ""}
              {r.agent.name ? ` · ${agentLine(r.agent)}` : ""}
              {r.voicing ? " · being spoken" : ""}
              {r.making ? ` · ${r.making} video${r.making === 1 ? "" : "s"} being made` : ""}
            </small>
          </span>
          {r.waiting.length > 0 && (
            <span class="fact working" title={r.waiting.map(stopName).join(", ")}>
              {r.waiting.length === 1 ? `${stopName(r.waiting[0]!)} for you` : `${r.waiting.length} for you`}
            </span>
          )}
          {(r.agent.asking || r.agent.limit) && <span class="fact bad">{r.agent.asking ? "asks you" : `limit until ${r.agent.limit}`}</span>}
          {r.built && r.built < r.scenes ? (
            <span class="fact built">{r.built} of {r.scenes} built</span>
          ) : (
            <span class={`fact ${r.stage}`}>{stageLabel[r.stage] ?? r.stage}</span>
          )}
          <Icon name="next" size={16} />
        </button>
        <button class="trash" title={`Delete ${r.name}`} onClick={() => setRemove(r)}>
          <Icon name="trash" size={17} />
        </button>
        </div>
      ))}
      {remove && (
        <DeleteDialog
          title={`Delete "${remove.name}"?`}
          what="Its files, plan, scripts, scenes, voices and videos."
          act={() => post("/api/chapter/delete", { id: remove.id })}
          close={() => setRemove(undefined)}
        />
      )}
      <button class="chapter-row add" onClick={add}>
        <span class="num">
          <Icon name="plus" size={13} stroke={2.6} />
        </span>
        <span class="row-title">
          {story ? "New story" : "New chapter"}
          <small class="row-sub">
            {story
              ? "a short story: from a recording, a script, pictures or links, or from a chapter, or only your idea"
              : "from its files: a deck, a document, a PDF, Markdown, text, recordings, videos or links"}
          </small>
        </span>
      </button>
    </div>
  )
}

function Promo({ course, promo, open, any }: { course: CourseRow; promo?: ChapterRow; open: (id: string) => void; any: boolean }) {
  const { busy, error, run } = useAction()
  if (promo)
    return (
      <div class="chapter-list">
        <button class="chapter-row" onClick={() => open(promo.id)}>
          <span class="num">
            <Icon name="video" size={13} />
          </span>
          <span class="row-title">
            The course's promo
            <small class="row-sub">
              {promo.scenes ? `${promo.scenes} scene${promo.scenes === 1 ? "" : "s"}` : "not planned yet"}
              {promo.minutes ? ` · ${clock(promo.minutes * 60)}` : ""}
              {promo.agent.name ? ` · ${agentLine(promo.agent)}` : " · its Director made from every chapter"}
            </small>
          </span>
          {promo.waiting.length > 0 && <span class="fact working">{promo.waiting.length === 1 ? `${stopName(promo.waiting[0]!)} for you` : `${promo.waiting.length} for you`}</span>}
          {(promo.agent.asking || promo.agent.limit) && <span class="fact bad">{promo.agent.asking ? "asks you" : `limit until ${promo.agent.limit}`}</span>}
          <Icon name="next" size={16} />
        </button>
      </div>
    )
  return (
    <div class="chapter-list">
      <button
        class="chapter-row add"
        disabled={!any || !!busy}
        onClick={() => run("Making…", async () => open((await post<{ id: string }>("/api/course/promo", { course: course.id })).id))}
      >
        <span class="num">
          <Icon name="plus" size={13} stroke={2.6} />
        </span>
        <span class="row-title">
          {busy ?? "A promo video for the course"}
          <small class="row-sub">{any ? "made by a course Director from every chapter; it asks you what kind of promo first" : "once the course has chapters"}</small>
        </span>
      </button>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

function ThisCourse({ course, empty, gone }: { course: CourseRow; empty: boolean; gone: () => void }) {
  const [title, setTitle] = useState(course.title)
  const [remove, setRemove] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <details class="more card">
      <summary>This course: its name, or delete it</summary>
      <div class="form">
        <label>Name</label>
        <span class="range">
          <input value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          <button class="btn btn-small btn-accent" disabled={!!busy || !title.trim() || title.trim() === course.title} onClick={() => run("Saving…", () => post("/api/course/rename", { course: course.id, title }))}>
            Save
          </button>
        </span>
      </div>
      <div class="actions">
        <button class="btn btn-small btn-danger" disabled={!!busy} onClick={() => setRemove(true)}>
          <Icon name="trash" size={12} /> Delete the course
        </button>
      </div>
      {remove && (
        <DeleteDialog
          title={`Delete the course "${course.title}"?`}
          what={empty ? "It has no chapters." : "All its chapters go with it: their files, scripts, scenes, voices and videos."}
          act={async () => (await post("/api/course/delete", { course: course.id, all: true }), gone())}
          close={() => setRemove(false)}
        />
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </details>
  )
}

function Instructions({ k, v }: { k: CourseRow; v: View }) {
  const [text, setText] = useState(v.instructions)
  const [saved, setSaved] = useState(v.instructions)
  const { busy, error, run } = useAction()
  return (
    <div class="card instructions">
      <p class="muted">What every chapter of this course should follow. The Director reads this in each new conversation. Click a line to paste it, then change it as you like.</p>
      <div class="paste-lines">
        {v.lines.map((l) => {
          const there = text.includes(l.text)
          return (
            <button class="btn btn-small" key={l.name} title={l.text} disabled={there} onClick={() => setText((t) => `${t.trimEnd()}${t.trim() ? "\n" : ""}- ${l.text}\n`)}>
              {there ? <Icon name="check" size={12} /> : <Icon name="plus" size={12} stroke={2.6} />} {l.name}
            </button>
          )
        })}
      </div>
      <textarea rows={14} value={text} placeholder="Your own words, or the lines above" onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <div class="actions">
        <button class="btn btn-small btn-accent" disabled={!!busy || text.trim() === saved.trim()} onClick={() => run("Saving…", async () => (await post("/api/course/instructions", { course: k.id, text }), setSaved(text)))}>
          {busy ?? (text.trim() === saved.trim() && saved.trim() ? "Saved" : "Save")}
        </button>
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

type Tab = "chapters" | "languages" | "instructions" | "voice" | "style" | "music"

function Languages({ course, every, all, see }: { course: CourseRow; every: ChapterRow[]; all?: LanguageRow[]; see: (code: string) => void }) {
  const [adding, setAdding] = useState("")
  const { busy, error, run } = useAction()
  const save = (languages: string[]) => run("Saving…", () => post("/api/course/languages", { course: course.id, languages }))
  const count = (code: string) => every.filter((r) => r.kind !== "promo" && (r.language ?? course.languages[0]) === code).length
  const free = (all ?? []).filter((l) => !course.languages.includes(l.code))
  return (
    <div class="card">
      <p class="muted">
        A course can be made in one language or in several. Each chapter and story is made in one of them: choose the language at the top to see and
        add the chapters in it. A chapter in one language need not exist in the others.
      </p>
      <div class="lang-list">
        {course.languages.map((code, i) => (
          <div class="lang-line">
            <button class="link" onClick={() => see(code)} title="See the course in this language">
              <b>{languageLabel(code, all)}</b>
            </button>
            {i === 0 ? <span class="pill">main</span> : <button class="link small" disabled={!!busy} onClick={() => save([code, ...course.languages.filter((c) => c !== code)])}>Make it the main language</button>}
            <span class="muted small">
              {count(code)} chapter{count(code) === 1 ? "" : "s"} and stories
            </span>
            {course.languages.length > 1 && !count(code) && (
              <button class="trash" title={`Take ${languageLabel(code, all)} out of the course`} disabled={!!busy} onClick={() => save(course.languages.filter((c) => c !== code))}>
                <Icon name="trash" size={15} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div class="actions">
        <span class="select">
          <select value={adding} onChange={(e) => setAdding((e.target as HTMLSelectElement).value)}>
            <option value="">Add a language…</option>
            {["India", "World"].map((g) => (
              <optgroup label={g}>
                {free.filter((l) => l.group === g).map((l) => (
                  <option value={l.code}>{languageLabel(l.code, all)}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </span>
        <button class="btn btn-small" disabled={!adding || !!busy} onClick={() => (save([...course.languages, adding]), setAdding(""))}>
          <Icon name="plus" size={12} /> Add
        </button>
        {busy && <span class="busy">{busy}</span>}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

export function CoursePage({ course, chapters: rows, every = rows, view, languages, see, first, open, add, addStory, gone }: { course: CourseRow; chapters: ChapterRow[]; every?: ChapterRow[]; view: string; languages?: LanguageRow[]; see: (code: string) => void; first?: Tab; open: (id: string) => void; add: () => void; addStory: () => void; gone: () => void }) {
  const [tab, setTab] = useState<Tab>(first ?? "chapters")
  const elsewhere = course.languages.filter((c) => c !== view).map((c) => ({ c, n: every.filter((r) => r.kind !== "promo" && (r.language ?? course.languages[0]) === c).length })).filter((x) => x.n)
  const chapters = rows.filter((r) => !r.kind)
  const stories = rows.filter((r) => r.kind === "story")
  const promo = rows.find((r) => r.kind === "promo")
  const { data: v, error } = useLive<View>(`/api/identity?course=${encodeURIComponent(course.id)}`, 15000)
  return (
    <div class="page narrow step-course">
      <Band
        icon="course"
        eyebrow="Course"
        title={course.title}
        line={`${chapters.length} chapter${chapters.length === 1 ? "" : "s"}${chapters.some((r) => r.minutes) ? ` · ${clock(chapters.reduce((t, r) => t + r.minutes * 60, 0))} of video` : ""} · its voice, style and music are shared by every chapter.`}
      />
      <Seg
        items={[
          ["chapters", "Chapters"],
          ["languages", "Languages"],
          ["instructions", "Instructions"],
          ["voice", "Voice"],
          ["style", "Graphics"],
          ["music", "Music"],
        ]}
        on={tab}
        pick={setTab}
      />
      <div class="settings-body">
        {tab === "languages" ? (
          <Languages course={course} every={every} all={languages} see={see} />
        ) : tab === "chapters" ? (
          <>
            {(course.languages.length > 1 || elsewhere.length > 0) && (
              <p class="muted small lang-note">
                {`In ${languageLabel(view, languages)}.`}
                {elsewhere.map((x) => (
                  <>
                    {" "}
                    <button class="link small" onClick={() => see(x.c)}>
                      {x.n} in {languageLabel(x.c, languages)}
                    </button>
                  </>
                ))}
              </p>
            )}
            <Chapters chapters={chapters} open={open} add={add} />
            <h2 class="tab-section">
              Promo <small class="muted">one video for the whole course</small>
            </h2>
            <Promo course={course} promo={promo} open={open} any={chapters.length > 0} />
            <h2 class="tab-section">
              Stories <small class="muted">short films beside the chapters: for children, the public or a reel</small>
            </h2>
            <Chapters chapters={stories} open={open} add={addStory} story />
            <ThisCourse key={course.id} course={course} empty={!chapters.length} gone={gone} />
          </>
        ) : error ? (
          <Notice tone="bad">{error}</Notice>
        ) : !v ? (
          <p class="muted">Loading…</p>
        ) : tab === "instructions" ? (
          <Instructions key={course.id} k={course} v={v} />
        ) : tab === "voice" ? (
          <VoiceSetup key={JSON.stringify(v.identity.voice)} k={course} current={v.identity.voice} />
        ) : tab === "style" ? (
          <>
            <h2 class="tab-section">
              Brand <small class="muted">for the course's frame only: intro, outro, titles, section cards</small>
            </h2>
            <Brand key={JSON.stringify(v.identity.look)} k={course} v={v} sample={chapters[0]?.name ?? "Chapter 1"} />
            <h2 class="tab-section">
              Finish <small class="muted">added by the app over every scene</small>
            </h2>
            <Finish k={course} v={v} />
          </>
        ) : (
          <Music k={course} v={v} />
        )}
      </div>
    </div>
  )
}
