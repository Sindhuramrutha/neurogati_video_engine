import { useState } from "preact/hooks"
import { MdEditor } from "./editor.tsx"
import { Band, DeleteDialog, Empty, fileUrl, Icon, languageLabel, md, Notice, post, Seg, useAction, useLive, withPictures, type Chapter, type CourseRow, type LanguageRow } from "./kit.tsx"
import { InputViewer } from "./viewer.tsx"

function ReadingOptions({ c }: { c: Chapter }) {
  const s = c.settings ?? {}
  const [slides, setSlides] = useState(s.slides ?? "dissolve")
  const [from, setFrom] = useState<string | number>(s.slideRange?.[0] ?? "")
  const [to, setTo] = useState<string | number>(s.slideRange?.[1] ?? "")
  const { busy, error, run } = useAction()
  return (
    <details class="more">
      <summary>Reading options</summary>
      <div class="form">
        <label>Slides</label>
        <select value={slides} onChange={(e) => setSlides((e.target as HTMLSelectElement).value as "dissolve" | "keep")}>
          <option value="dissolve">Read the deck as one flowing text</option>
          <option value="keep">Keep each slide separate</option>
        </select>
        <label>Only slides</label>
        <span class="range">
          <input type="number" min="1" value={from} placeholder="all" onInput={(e) => setFrom((e.target as HTMLInputElement).value)} />
          to
          <input type="number" min="1" value={to} placeholder="all" onInput={(e) => setTo((e.target as HTMLInputElement).value)} />
        </span>
      </div>
      <div class="actions">
        <button
          class="btn btn-accent"
          disabled={!!busy}
          onClick={() =>
            (!edited(c) || confirm("Reading the files again replaces your edits to the text with the text as read. Go on?")) &&
            run("Reading the files again…", () => post("/api/settings", { id: c.id, slides, slideRange: from && to ? [Number(from), Number(to)] : null }))
          }
        >
          Read the files again
        </button>
        {busy && <span class="busy">{busy}</span>}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </details>
  )
}

const edited = (c: Chapter) => !!c.source.original && !!c.source.content && c.source.original.trim() !== c.source.content.trim()

function SourceText({ c }: { c: Chapter }) {
  const [tab, setTab] = useState<"final" | "original">("final")
  const [draft, setDraft] = useState<string>()
  const [unfolded, setUnfolded] = useState(false)
  const [base, setBase] = useState<string>()
  const { busy, error, run } = useAction()
  const changed = edited(c)
  const save = (text: string, from?: string) =>
    run("Saving…", async () => (await post("/api/write", { id: c.id, path: "source/content.md", text, ...(from !== undefined ? { base: from } : {}) }), setDraft(undefined)))
  const shown = tab === "final" ? c.source.content ?? "" : c.source.original ?? c.source.content ?? ""
  return (
    <div class="card source-card">
      <div class="card-row">
        <button class="fold" aria-expanded={unfolded} onClick={() => draft === undefined && setUnfolded(!unfolded)}>
          <Icon name={unfolded ? "down" : "next"} size={16} stroke={2.4} />
          <h2>Input text</h2>
        </button>
        {changed && <span class="fact working">edited</span>}
        <span class="spacer" />
        {unfolded && draft === undefined && (
          <Seg
            items={[
              ["final", "Final"],
              ["original", "Original"],
            ]}
            on={tab}
            pick={setTab}
          />
        )}
      </div>
      {unfolded && (
      <>
      <p class="muted small">
        {tab === "final"
          ? "What the Director teaches: the text as read, with your edits. Edit it to correct a reading mistake, cut what should not be taught, or add a word of context."
          : "The text exactly as read from the files, kept apart so your edits can always go back to it."}
      </p>
      {draft !== undefined ? (
        <div class="editing">
          <MdEditor value={draft} onChange={setDraft} picture={(file) => fileUrl(c.id, `source/${file}`)} />
          <div class="actions">
            <button class="btn btn-ink" disabled={!!busy || !draft.trim()} onClick={() => save(draft, base)}>
              Save the text
            </button>
            <button class="btn" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
            <span class="muted small">Picture marks ([picture: …]) place the source's pictures: keep them where they belong.</span>
          </div>
        </div>
      ) : (
        <>
          {tab === "final" && (
            <div class="actions source-actions">
              <button class="btn btn-small" onClick={() => (setBase(c.source.content ?? ""), setDraft(c.source.content ?? ""))}>
                <Icon name="edit" size={12} /> Edit
              </button>
              {changed && (
                <button class="link" disabled={!!busy} onClick={() => confirm("Go back to the text as read? Your edits are lost.") && save(c.source.original ?? "")}>
                  Back to the original
                </button>
              )}
            </div>
          )}
          <div class="prose source-text" dangerouslySetInnerHTML={md(withPictures(c.id, shown))} />
        </>
      )}
      </>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

function Viewer({ id, input }: { id: string; input: string }) {
  const [shown, setShown] = useState(false)
  return (
    <div class="card source-card">
      <button class="fold" aria-expanded={shown} onClick={() => setShown(!shown)}>
        <Icon name={shown ? "down" : "next"} size={16} stroke={2.4} />
        <h2>{input.split("/").pop()}</h2>
      </button>
      {shown && <InputViewer id={id} input={input} />}
    </div>
  )
}

function ThisChapter({ c, gone }: { c: Chapter; gone: () => void }) {
  const [title, setTitle] = useState(c.names.chapter)
  const { busy, error, run } = useAction()
  const name = c.names.chapter
  const [remove, setRemove] = useState(false)
  const [shown, setShown] = useState(false)
  return (
    <div class="card source-card">
      <button class="fold" aria-expanded={shown} onClick={() => setShown(!shown)}>
        <Icon name={shown ? "down" : "next"} size={16} stroke={2.4} />
        <h2>Rename or delete this chapter</h2>
      </button>
      {shown && (
      <>
      <div class="form">
        <label>Name</label>
        <span class="range">
          <input value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          <button class="btn btn-small btn-accent" disabled={!!busy || !title.trim() || title.trim() === name} onClick={() => run("Saving…", () => post("/api/chapter/rename", { id: c.id, title }))}>
            Save
          </button>
        </span>
      </div>
      <div class="actions">
        <button class="btn btn-small btn-danger" disabled={!!busy} onClick={() => setRemove(true)}>
          <Icon name="trash" size={12} /> Delete the chapter
        </button>
        {busy && <span class="busy">{busy}</span>}
      </div>
      {remove && (
        <DeleteDialog
          title={`Delete "${name}"?`}
          what="Its files, plan, scripts, scenes, voices and videos."
          act={async () => (await post("/api/chapter/delete", { id: c.id }), gone())}
          close={() => setRemove(false)}
        />
      )}
      {error && <Notice tone="bad">{error}</Notice>}
      </>
      )}
    </div>
  )
}

function FinalMark({ c, busy, run }: { c: Chapter; busy: boolean; run: (label: string, f: () => Promise<unknown>) => unknown }) {
  const f = c.source.final
  const mark = (final: boolean) => run(final ? "Marking the input final…" : "Opening the input again…", () => post("/api/input/final", { id: c.id, final }))
  const when = f && new Date(f.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })
  if (f?.current)
    return (
      <span class="final-mark">
        <span class="fact ok">
          <Icon name="check" size={12} stroke={3} /> Input final · {when}
        </span>
        <button class="link small" disabled={busy} title="Take the mark off: the input is being worked on again" onClick={() => mark(false)}>
          Not final
        </button>
      </span>
    )
  return (
    <span class="final-mark">
      {f && <span class="fact working" title="The text changed after you marked it final">changed since marked final</span>}
      <button class="btn btn-small btn-accent" disabled={busy} title="Mark the input as final: you are done with it, edited or not" onClick={() => mark(true)}>
        <Icon name="check" size={12} stroke={3} /> {f ? "Mark final again" : "Input is final"}
      </button>
    </span>
  )
}

export function FilesPage({ c, gone }: { c: Chapter; gone: () => void }) {
  const inputs = c.settings?.inputs ?? []
  const [picked, setOpen] = useState(inputs[0])
  const open = picked && inputs.includes(picked) ? picked : inputs[0]
  const { busy, error, run } = useAction()
  const ask = () => !edited(c) || confirm("The files are read again, which replaces your edits to the text with the text as read. Go on?")
  const add = (files: File[]) =>
    files.length &&
    ask() &&
    run("Uploading, then reading the files…", async () => {
      const up: string[] = []
      for (const f of files) up.push((await post<{ upload: string }>(`/api/upload?name=${encodeURIComponent(f.name)}`, f)).upload)
      await post("/api/chapter/files", { id: c.id, add: up })
    })
  const remove = (f: string) => confirm(`Take ${f.split("/").pop()} out of this chapter? The file is deleted, and the rest is read again.`) && ask() && run("Reading the files…", () => post("/api/chapter/files", { id: c.id, remove: f }))
  return (
    <div class="files-page">
      <div class="card">
        <div class="files">
          {inputs.length ? (
            inputs.map((f) => {
              const name = f.split("/").pop() ?? f
              const ext = name.split(".").pop()?.toLowerCase() ?? ""
              return (
                <button class={`file ${ext} ${f === open ? "on" : ""}`} onClick={() => setOpen(f)}>
                  <span class="file-badge">{ext.toUpperCase()}</span>
                  {name}
                </button>
              )
            })
          ) : (
            <p class="muted">No files.</p>
          )}
          <label class="btn btn-small" title="Another file: a deck, document, PDF, Markdown or text, a recording, a video, a picture or a web link">
            <Icon name="plus" size={12} /> Add a file
            <input
              type="file"
              multiple
              hidden
              accept={inputAccept}
              onChange={(e) => {
                const input = e.target as HTMLInputElement
                void add([...(input.files ?? [])])
                input.value = ""
              }}
            />
          </label>
          {inputs.length > 0 && (
            <button
              class="btn btn-small"
              title="Read the chapter's files again into the text the Director teaches, with the reader as it is now"
              disabled={!!busy}
              onClick={() => ask() && run("Extracting the text again…", () => post("/api/settings", { id: c.id }))}
            >
              <Icon name="refresh" size={12} /> Extract again
            </button>
          )}
          {c.source.content && <FinalMark c={c} busy={!!busy} run={run} />}
          {open && inputs.length > 1 && (
            <button class="link small" disabled={!!busy} onClick={() => remove(open)}>
              Take {open.split("/").pop()} out
            </button>
          )}
          {busy && <span class="busy">{busy}</span>}
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {c.settings && inputs.some((f) => /\.pptx$/i.test(f)) && <ReadingOptions key={JSON.stringify(c.settings)} c={c} />}
      </div>
      {open && (
        <Viewer key={open} id={c.id} input={open} />
      )}
      {c.source.content ? (
        <SourceText c={c} />
      ) : (
        <Empty icon="source" title="Nothing read yet">The chapter's files are read when it is made; choose Read the files again above if they changed.</Empty>
      )}
      <ThisChapter key={c.id} c={c} gone={gone} />
    </div>
  )
}

export const inputAccept =
  ".pptx,.docx,.pdf,.md,.markdown,.txt,.png,.jpg,.jpeg,.gif,.webp,.svg,.mp3,.wav,.m4a,.ogg,.flac,.mp4,.mov,.webm,.mkv,.url,.webloc"

export function NewChapter({ course, done, story, language: start, languages }: { course: CourseRow; done: (id: string) => void; story?: boolean; language?: string; languages?: LanguageRow[] }) {
  const [name, setName] = useState("")
  const [language, setLanguage] = useState(start && course.languages.includes(start) ? start : course.languages[0]!)
  const [files, setFiles] = useState<File[]>([])
  const { busy, error, run } = useAction()
  const create = () =>
    run("Uploading…", async () => {
      const uploads: string[] = []
      for (const f of files) uploads.push((await post<{ upload: string }>(`/api/upload?name=${encodeURIComponent(f.name)}`, f)).upload)
      const made = story
        ? await post<{ id: string }>("/api/course/story", { course: course.id, name, uploads, language })
        : await post<{ id: string }>("/api/new", { course: course.id, name, uploads, keep: false, language })
      done(made.id)
    })
  return (
    <div class="page narrow step-files">
      <Band
        icon="plus"
        eyebrow={course.title}
        title={story ? "New story" : "New chapter"}
        line={
          story
            ? "Give it a name, and its files if it has any: a recording of it read aloud, its script, pictures. Its Director asks you the rest."
            : "Give it a name and its files; the app reads them, and the Director takes it from there."
        }
      />
      <div class="card">
        <div class="form">
          <label>{story ? "Story" : "Chapter"}</label>
          <input value={name} placeholder={story ? "The clever crow" : "Chapter 2: The brain through the ages"} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          <label>Language</label>
          <span class="select">
            <select value={language} onChange={(e) => setLanguage((e.target as HTMLSelectElement).value)} title="The language its voice and words on screen are in: one of the course's (add others on the course's Languages tab)">
              {course.languages.map((code) => (
                <option value={code}>{languageLabel(code, languages)}</option>
              ))}
            </select>
          </span>
          <label>Files</label>
          <label class={`drop ${files.length ? "has" : ""}`}>
            <input type="file" multiple hidden accept={inputAccept} onChange={(e) => setFiles([...((e.target as HTMLInputElement).files ?? [])])} />
            <Icon name="upload" size={20} />
            {files.length ? (
              <span>
                <b>{files.map((f) => f.name).join(", ")}</b>
                <small class="muted">Click to choose other files</small>
              </span>
            ) : (
              <span>
                <b>{story ? "Choose the story's files (or none)" : "Choose the chapter's files"}</b>
                <small class="muted">PowerPoint, Word, PDF, Markdown or text; pictures; recordings (.mp3, .wav, .m4a); videos; links (.url)</small>
              </span>
            )}
          </label>
        </div>
        <div class="actions">
          <button class="btn btn-ink" disabled={!!busy || !name.trim() || (!story && !files.length)} onClick={create}>
            <Icon name="plus" size={14} /> {story ? "Create the story" : "Create the chapter"}
          </button>
          {busy && <span class="busy">{busy} then reading them</span>}
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    </div>
  )
}

export function NewCourse({ done }: { done: (id: string) => void }) {
  const [title, setTitle] = useState("")
  const [main, setMain] = useState("en")
  const { data: languages } = useLive<LanguageRow[]>("/api/languages", 3_600_000)
  const { busy, error, run } = useAction()
  return (
    <div class="page narrow step-course">
      <Band icon="course" eyebrow="Courses" title="New course" line="A course holds its chapters, and the voice, style and music they share." />
      <div class="card">
        <div class="form">
          <label>Course</label>
          <input value={title} placeholder="Demystifying the Brain" onInput={(e) => setTitle((e.target as HTMLInputElement).value)} />
          <label>Main language</label>
          <span class="select">
            <select value={main} onChange={(e) => setMain((e.target as HTMLSelectElement).value)} title="Other languages can be added on the course's Languages tab">
              {["World", "India"].map((g) => (
                <optgroup label={g}>
                  {(languages ?? [{ code: "en", name: "English", native: "English", group: "World" }]).filter((l) => l.group === g).map((l) => (
                    <option value={l.code}>{languageLabel(l.code, languages)}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </span>
        </div>
        <div class="actions">
          <button
            class="btn btn-ink"
            disabled={!!busy || !title.trim()}
            onClick={() => run("Creating…", async () => done((await post<{ course: string }>("/api/course/new", { title, languages: [main] })).course))}
          >
            <Icon name="plus" size={14} /> Create the course
          </button>
          <span class="muted small">Then add its chapters, other languages if it has them, and its voice, style and music.</span>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    </div>
  )
}
