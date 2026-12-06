// The app: the course chosen at the top; in the rail, the course (its chapters, voice, design, brand, music), the
// chapter chosen from that course's chapters, and its four steps (Files, Director, Production, Video); the app's
// own settings (keys, agents) under the gear. Each page has
// a slim header: what it is, where it stands, in one line. The Director is the heart of it (plan item 27): the
// owner's own agent, which makes the chapter and asks for the owner's approval along the way.
import { render } from "preact"
import { useEffect, useRef, useState } from "preact/hooks"
import { CoursePage } from "./course.tsx"
import { DirectorPage } from "./director.tsx"
import { FilesPage, NewChapter, NewCourse } from "./files.tsx"
import { agentLine, Band, Icon, Notice, stopName, useLive, type Chapter, type ChapterRow, type CourseRow, type IconName, DeleteDialog, post } from "./kit.tsx"
import { ProductionPage } from "./production.tsx"
import { SettingsPage } from "./settings.tsx"
import { VideoPage } from "./video.tsx"

type Step = "files" | "director" | "production" | "video"
const steps: { key: Step; title: string; icon: IconName }[] = [
  { key: "files", title: "Files", icon: "source" },
  { key: "director", title: "Director", icon: "director" },
  { key: "production", title: "Production", icon: "film" },
  { key: "video", title: "Video", icon: "video" },
]

type Mark = "done" | "busy" | "you" | "none"
/** Where a step stands: one line, and a mark for the rail. */
function standing(step: Step, c: Chapter): { line: string; mark: Mark } {
  const built = c.scenes.filter((s) => s.stage === "built" || s.stage === "reviewed").length
  if (step === "files") {
    const files = c.settings?.inputs?.length ?? 0
    if (!c.source.content) return { line: "Nothing read yet.", mark: "none" }
    return { line: `${files || "The"} file${files === 1 ? "" : "s"} read${c.source.pictures.length ? ` · ${c.source.pictures.filter((p) => p.use).length} pictures` : ""}.`, mark: "done" }
  }
  if (step === "director") {
    if (c.agent?.asking) return { line: `${agentLine(c.agent)}.`, mark: "you" }
    if (c.agent?.limit) return { line: `${agentLine(c.agent)}.`, mark: "you" }
    if (c.agent?.working) return { line: `${agentLine(c.agent)}.`, mark: "busy" }
    const first = (["plan", "scripts", "look"] as const).find((k) => c.stops[k]?.state === "waiting")
    if (first) return { line: `${stopName(first)} ${first === "scripts" ? "are" : "is"} ready for you: answer in the chat.`, mark: "you" }
    if (!c.agent?.name && c.scenes.length && !c.videos.length) return { line: "No agent is open.", mark: "none" }
    if (c.activity[0] && Date.now() - Date.parse(c.activity[0].time) < 120_000) return { line: "Working…", mark: "busy" }
    if (!c.activity.length && !c.scenes.length) return { line: "Not started.", mark: "none" }
    return { line: "Ready for your next message.", mark: c.videos.length ? "done" : "none" }
  }
  if (step === "production") {
    if (!c.scenes.length) return { line: "Nothing planned yet.", mark: "none" }
    const ready = c.sections.filter((s) => c.stops[`section-${s.n}`]?.state === "waiting").length
    const approved = c.sections.filter((s) => c.stops[`section-${s.n}`]?.state === "approved").length
    const parts = [c.sections.length ? `${c.sections.length} sections` : "", `${c.scenes.length} scenes`, built ? `${built} built` : ""].filter(Boolean)
    const making = c.voicing?.running || Object.values(c.previews).some((p) => p.state === "making")
    if (ready) return { line: `${parts.join(" · ")} · ${ready} section${ready === 1 ? "" : "s"} ready for you.`, mark: "you" }
    return { line: parts.join(" · ") + ".", mark: c.sections.length && approved === c.sections.length ? "done" : making ? "busy" : "none" }
  }
  if (c.render?.running) return { line: "Being made…", mark: "busy" }
  if (c.videos.length) return { line: `Ready${c.notes.some((n) => n.state === "open") ? ` · ${c.notes.filter((n) => n.state === "open").length} notes open` : ""}.`, mark: "done" }
  return { line: "Not made yet.", mark: "none" }
}

/** The course in use, chosen from every course. */
function CoursePicker({ courses, current, pick, gone }: { courses: CourseRow[]; current: string; pick: (id: string) => void; gone: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [remove, setRemove] = useState<CourseRow>()
  const chosen = courses.find((k) => k.id === current)
  return (
    <div class="picker">
      <button class="btn picker-button" onClick={() => setOpen(!open)}>
        <span class="picker-name">
          <small>Course</small>
          {chosen?.title ?? "Choose a course"}
        </span>
        <Icon name="down" size={14} stroke={2.6} />
      </button>
      {open && (
        <>
          <div class="scrim" onClick={() => setOpen(false)} />
          <div class="picker-menu">
            {courses.map((k) => (
              <div class="picker-line">
                <button class={`chapter ${k.id === current ? "on" : ""}`} onClick={() => (pick(k.id), setOpen(false))}>
                  <span class="name">{k.title}</span>
                  <span class="mono muted">
                    {k.chapters} chapter{k.chapters === 1 ? "" : "s"}
                  </span>
                </button>
                <button class="trash" title={`Delete ${k.title}`} onClick={() => (setRemove(k), setOpen(false))}>
                  <Icon name="trash" size={15} />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {remove && (
        <DeleteDialog
          title={`Delete the course "${remove.title}"?`}
          what={remove.chapters ? `Its ${remove.chapters} chapter${remove.chapters === 1 ? "" : "s"} go with it: their files, scripts, scenes, voices and videos.` : "It has no chapters."}
          act={async () => (await post("/api/course/delete", { course: remove.id, all: true }), gone(remove.id))}
          close={() => setRemove(undefined)}
        />
      )}
    </div>
  )
}

const titles: Record<Step, string> = { files: "Files", director: "Director", production: "Production", video: "Video" }

/** Where the app is, in the address: #k=<course>&c=<chapter>&l=<step, course, settings, new, new-course>. */
const readPlace = () => {
  const q = new URLSearchParams(location.hash.slice(1))
  return { k: q.get("k") || "", c: q.get("c") || "", l: q.get("l") || "director" }
}

/** Tells the owner, outside the app too, when something new waits for them. */
function useTold(chapters?: ChapterRow[]) {
  const known = useRef<Set<string>>()
  useEffect(() => {
    if (!chapters) return
    const now = new Set<string>()
    for (const r of chapters) {
      for (const s of r.waiting) now.add(`${r.id}|${r.name}: ${stopName(s).toLowerCase()} ${s === "scripts" ? "are" : "is"} ready for you`)
      if (r.agent.asking) now.add(`${r.id}|${r.name}: ${r.agent.name} asks you something`)
      // stopped with nothing running (27 Nov: chapter 9 waited five hours for a conversation that never came)
      if (r.agent.quiet && !r.agent.asking && !r.agent.limit && !r.waiting.length) now.add(`${r.id}|${r.name}: ${r.agent.name} has stopped, and nothing is running`)
      if (r.agent.limit) now.add(`${r.id}|${r.name}: ${r.agent.name} stopped at its usage limit (until ${r.agent.limit})`)
      if (r.reopened) now.add(`${r.id}|${r.name}: the app opened ${r.reopened.agent} again after it restarted, and it goes on working`)
    }
    if (known.current && typeof Notification !== "undefined")
      for (const n of now) if (!known.current.has(n)) new Notification("Explainer", { body: n.split("|")[1]! })
    known.current = now
  }, [chapters])
}

function App() {
  const [place, setPlace] = useState(readPlace)
  const move = (to: Partial<typeof place>) => {
    const next = { ...place, ...to }
    location.hash = new URLSearchParams(next).toString()
    setPlace(next)
  }
  const { data: courses } = useLive<CourseRow[]>("/api/courses", 15000)
  const { data: chapters } = useLive<ChapterRow[]>("/api/chapters", 15000)
  useTold(chapters)
  const course = courses?.find((k) => k.id === place.k)
  const mine = (chapters ?? []).filter((r) => r.courseId === place.k)
  const chapterId = mine.some((r) => r.id === place.c) ? place.c : ""
  // nothing chosen yet: the first course, and its first chapter
  useEffect(() => {
    if (!courses?.length || !chapters) return
    const k = courses.some((x) => x.id === place.k) ? place.k : courses[0]!.id
    const first = chapters.find((r) => r.courseId === k)
    const c = chapters.some((r) => r.id === place.c && r.courseId === k) ? place.c : (first?.id ?? "")
    if (k !== place.k || c !== place.c) move({ k, c, ...(c ? {} : { l: "course" }) })
  }, [courses, chapters, place.k, place.c])
  const special = ["course", "settings", "new", "new-course"].includes(place.l)
  const step = special ? undefined : ((steps.find((s) => s.key === place.l)?.key ?? "director") as Step)
  const { data: c, error } = useLive<Chapter>(chapterId && step ? `/api/chapter?id=${encodeURIComponent(chapterId)}` : undefined)
  return (
    <>
      <header class="topbar">
        <CoursePicker courses={courses ?? []} current={place.k} pick={(k) => move({ k, c: "", l: "director" })} gone={(k) => k === place.k && move({ k: "", c: "", l: "course" })} />
        <button class={`btn ${place.l === "new-course" ? "on" : ""}`} onClick={() => move({ l: "new-course" })}>
          <Icon name="plus" size={14} /> New course
        </button>
        <span class="spacer" />
        <button class={`btn ${place.l === "settings" ? "on" : ""}`} onClick={() => move({ l: "settings" })} title="Your keys, and connecting your own agent">
          <Icon name="gear" size={15} /> Settings
        </button>
      </header>
      <div class="shell">
        <nav class="rail">
          <button class={`nav-item course-item ${place.l === "course" ? "active" : ""}`} onClick={() => move({ l: "course" })}>
            <span class="nav-num">
              <Icon name="course" size={13} stroke={2.2} />
            </span>
            <span class="nav-label">
              <small>Course</small>
              {course?.title ?? ""}
            </span>
            <span class="nav-count mono">{mine.length}</span>
          </button>
          <div class="chapter-pick">
            <small>Chapter</small>
            <span class="select">
            <select
              value={place.l === "new" ? "+new" : chapterId}
              onChange={(e) => {
                const v = (e.target as HTMLSelectElement).value
                if (v === "+new") move({ l: "new" })
                else move({ c: v, l: step ?? "director" })
              }}
            >
              {!mine.length && <option value="">{chapters ? "No chapters yet" : "Loading…"}</option>}
              {mine.map((r) => (
                <option value={r.id}>
                  {r.waiting.length || r.agent.asking || r.agent.limit ? "❗ " : r.agent.working || r.making || r.voicing ? "● " : ""}
                  {r.name}
                </option>
              ))}
              <option value="+new">+ New chapter…</option>
            </select>
            </span>
          </div>
          {steps.map((s, i) => {
            const st = c ? standing(s.key, c) : undefined
            return (
              <button class={`nav-item step-${s.key} ${s.key === step ? "active" : ""}`} disabled={!chapterId} onClick={() => move({ l: s.key })}>
                <span class="nav-num">{i + 1}</span>
                {/* the step's name only (the owner, 21 Nov: no status lines under them); its mark says where it stands */}
                <span class="nav-label">{s.title}</span>
                {st?.mark === "you" ? <span class="mark you">!</span> : st?.mark === "busy" ? <span class="spinner" /> : st?.mark === "done" ? <span class="mark done" /> : null}
              </button>
            )
          })}
        </nav>
        <main class={`main step-${step ?? place.l}`}>
          {place.l === "new-course" ? (
            <NewCourse done={(k) => move({ k, c: "", l: "course" })} />
          ) : !course || !chapters ? (
            <p class="muted">Loading…</p>
          ) : place.l === "new" ? (
            <NewChapter course={course} done={(id) => move({ c: id, l: "files" })} />
          ) : place.l === "course" ? (
            <CoursePage course={course} chapters={mine} open={(id) => move({ c: id, l: "director" })} add={() => move({ l: "new" })} gone={() => move({ k: "", c: "", l: "course" })} />
          ) : place.l === "settings" ? (
            <SettingsPage chapter={chapterId} />
          ) : !chapterId ? (
            <CoursePage course={course} chapters={mine} open={(id) => move({ c: id, l: "director" })} add={() => move({ l: "new" })} gone={() => move({ k: "", c: "", l: "course" })} />
          ) : error && !c ? (
            <Notice tone="bad">{error}</Notice>
          ) : !c || !step ? (
            <p class="muted">Loading…</p>
          ) : (
            <div class={`page ${step === "director" ? "page-chat" : ""}`}>
              {/* a moment's lost connection (the app restarting) never takes the page away */}
              {error && <Notice tone="warn">The app does not answer just now; the page goes on as soon as it does.</Notice>}
              {/* the Director's terminal takes the whole page (the owner, 21 Nov: "make it big screen"); the rail says where it stands */}
              {step !== "director" && <Band icon={steps.find((s) => s.key === step)!.icon} eyebrow={`${c.names.course} · ${c.names.chapter}`} title={titles[step]} line={standing(step, c).line} />}
              {step === "files" ? (
                <FilesPage c={c} gone={() => move({ c: "", l: "course" })} />
              ) : step === "director" ? (
                <DirectorPage c={c} more={() => move({ l: "settings" })} />
              ) : step === "production" ? (
                <ProductionPage c={c} />
              ) : (
                <VideoPage c={c} go={() => move({ l: "production" })} />
              )}
            </div>
          )}
        </main>
      </div>
    </>
  )
}

render(<App />, document.getElementById("app")!)
