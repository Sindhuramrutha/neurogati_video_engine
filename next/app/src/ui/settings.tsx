// Settings, under the gear: what belongs to the app, not to a course: your keys, and how to connect your own agent
// as a chapter's Director.
import { useState } from "preact/hooks"
import { MdEditor } from "./editor.tsx"
import { Band, Icon, Notice, post, Seg, useAction, useLive } from "./kit.tsx"

interface Key {
  id: string
  name: string
  about: string
  kinds: string[]
  needsKey: boolean
  set: string | null
  /** the fallback keys, masked, in the order they are tried */
  fallbacks?: string[]
  help?: { url?: string; steps?: string[]; join?: string; check?: string; fields?: { label: string; placeholder?: string; pattern?: string; wrong?: string }[] }
}
interface Director {
  folder: string
  phrase: string
  tools: { command: string; args: string[] }
  antigravity: string
}

interface Agent {
  id: string
  name: string
  found: boolean
  version?: string
  install?: string
  login: { state: "signed-in" | "none" | "blocked" | "unknown"; how?: string }
  signIn: string
  keyEnv?: string
  key: string | null
}

/** The kinds of work a key is for, in the order the Keys page shows them. */
const groups: { kind: string; title: string; about: string }[] = [
  { kind: "voices", title: "Voice", about: "The narration. Kokoro, Chatterbox and Indic Parler run on this computer with no key; these speak in the cloud." },
  { kind: "images", title: "Images", about: "Pictures made for ideas that have no real picture. Pollinations is free; these are paid per image." },
  { kind: "pictures", title: "Picture archives", about: "Real pictures from archives, museums and photo libraries. Most need no key; these take a free one." },
]

/** One service's key: set (masked), replaced or removed; how to get it (30 Nov); a key made of parts typed part by part,
 *  each checked before it is saved. */
function KeyRow({ k, also }: { k: Key; also: string[] }) {
  const fields = k.help?.fields ?? []
  const [typed, setTyped] = useState("")
  const [parts, setParts] = useState<string[]>(fields.map(() => ""))
  const { busy, error, run } = useAction()
  // typing a fallback key (30 Nov, the owner: "an option to add more ... as a fallback, for all the others also")
  const [adding, setAdding] = useState(false)
  const fallbacks = k.fallbacks ?? []
  // what is wrong with a part, said as it is typed (the server checks again on save)
  const wrong = fields.map((f, i) => (parts[i]?.trim() && f.pattern && !new RegExp(f.pattern).test(parts[i]!.trim()) ? (f.wrong ?? `the ${f.label} does not look right`) : ""))
  const value = fields.length ? parts.map((p) => p.trim()).join(k.help?.join ?? ":") : typed.trim()
  const ready = fields.length ? parts.every((p) => p.trim()) && wrong.every((w) => !w) : !!typed.trim()
  // a whole key that does not look like this service's (a warning: services change their formats)
  const odd = !fields.length && typed.trim() && k.help?.check && !new RegExp(k.help.check).test(typed.trim())
  const save = () => run("Saving…", async () => (await post("/api/keys", { service: k.id, key: value, slot: adding ? "new" : 0 }), setTyped(""), setParts(fields.map(() => "")), setAdding(false)))
  return (
    <div class="key-row">
      <div class="key-name">
        <b>{k.name}</b>
        <small class="muted">{k.about}</small>
        {also.length > 0 && <small class="key-also">Also used for {also.join(" and ").toLowerCase()}.</small>}
        {k.help?.steps && (
          <details class="key-how">
            <summary>How to get {fields.length ? "it (two parts)" : "the key"}</summary>
            <ol>
              {k.help.steps.map((s) => (
                <li>{s}</li>
              ))}
            </ol>
            {k.help.url && (
              <a href={k.help.url} target="_blank" rel="noreferrer">
                Open {new URL(k.help.url).hostname}
              </a>
            )}
          </details>
        )}
      </div>
      <div class="key-input">
        {k.set && <span class="fact ok">set</span>}
        {fields.length ? (
          <div class="key-parts">
            {fields.map((f, i) => (
              <label class="key-part">
                <small>{f.label}</small>
                <input type="password" placeholder={f.placeholder ?? f.label} value={parts[i]} onInput={(e) => setParts(parts.map((p, j) => (j === i ? (e.target as HTMLInputElement).value : p)))} />
                {wrong[i] && <small class="bad">{wrong[i]}</small>}
              </label>
            ))}
          </div>
        ) : (
          <input type="password" placeholder={adding ? "Paste the fallback key" : k.set ? "Replace the key" : "Paste the key"} value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} />
        )}
        <button class="btn btn-small btn-accent" disabled={!ready || !!busy} onClick={save}>
          Save
        </button>
        {k.set && !adding && (
          <button class="link" disabled={!!busy} onClick={() => run("Removing…", () => post("/api/keys", { service: k.id, key: "", slot: 0 }))}>
            Remove
          </button>
        )}
        {adding && (
          <button class="link" onClick={() => (setAdding(false), setTyped(""), setParts(fields.map(() => "")))}>
            Cancel
          </button>
        )}
      </div>
      {k.set && (
        <div class="key-fallbacks">
          {fallbacks.map((m, i) => (
            <span class="key-fallback">
              <small class="muted">Fallback {i + 1}</small> <span class="mono">{m}</span>{" "}
              <button class="link small" disabled={!!busy} onClick={() => confirm(`Remove ${k.name} fallback key ${i + 1}?`) && run("Removing…", () => post("/api/keys", { service: k.id, key: "", slot: i + 1 }))}>
                Remove
              </button>
            </span>
          ))}
          {!adding && (
            <button class="link small" onClick={() => setAdding(true)} title="Tried in turn when a key is refused, out of credit or over its limit">
              + Add a fallback key
            </button>
          )}
          {adding && <small class="muted">Typed above: tried after {fallbacks.length ? `fallback ${fallbacks.length}` : "the first key"} when a key is refused, out of credit or over its limit.</small>}
        </div>
      )}
      {odd && <Notice tone="warn">This does not look like a {k.name} key (it usually starts "{k.help!.check!.replace(/^\^/, "")}"). Check you copied the whole key; save anyway if you are sure.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

/** Your keys, by what they are for; each service's key is set once, where it is first used. */
function Keys() {
  const { data, error: failed } = useLive<Key[]>("/api/keys", 30000)
  if (failed) return <Notice tone="bad">{failed}</Notice>
  if (!data) return <p class="muted">Loading…</p>
  const title = (kind: string) => groups.find((g) => g.kind === kind)?.title ?? kind
  const shown = new Set<string>()
  return (
    <div class="keys">
      <p class="muted small">The keys the Director's tools use while it works (voice, images, picture archives). Stored on this computer only, outside the project, and never shown again in full. The agents' own sign-in is under Agents.</p>
      {groups.map((g) => {
        const here = data.filter((k) => k.needsKey && k.kinds.includes(g.kind))
        if (!here.length) return null
        return (
          <section class="card key-group">
            <h2>{g.title}</h2>
            <p class="muted small">{g.about}</p>
            <div class="rows">
              {here.map((k) => {
                // a service used for several kinds of work has one key, set where it is first shown
                if (shown.has(k.id))
                  return (
                    <div class="key-row key-elsewhere">
                      <div class="key-name">
                        <b>{k.name}</b>
                        <small class="muted">Uses the key set under {title(k.kinds[0]!)}.</small>
                      </div>
                      {k.set ? <span class="fact ok">set</span> : <span class="fact">not set</span>}
                    </div>
                  )
                shown.add(k.id)
                return <KeyRow k={k} also={k.kinds.slice(1).map(title)} />
              })}
            </div>
          </section>
        )
      })}
      <p class="muted small">Free without a key: {data.filter((k) => !k.needsKey).map((k) => k.name).join(", ")}.</p>
    </div>
  )
}

interface Skill {
  id: string
  name: string
  icon: string
  description: string
  when: string
  text: string
  file: string
}


/** The app's skills: the craft the Director reads before each kind of work, the same for every course. */
function Skills() {
  const { data, error: failed } = useLive<Skill[]>("/api/skills", 60000)
  const [open, setOpen] = useState<string>()
  const [draft, setDraft] = useState<string>()
  const { busy, error, run } = useAction()
  if (failed) return <Notice tone="bad">{failed}</Notice>
  if (!data) return <p class="muted">Loading…</p>
  const skill = data.find((k) => k.id === open) ?? data[0]
  if (!skill) return <p class="muted">No skills yet.</p>
  const save = () => run("Saving…", async () => (await post("/api/skills", { id: skill.id, text: draft }), setDraft(undefined)))
  return (
    <div class="skills">
      <p class="muted small">
        The Director reads each skill before that kind of work, for every course. A course's own look stays in its Graphics tab, which comes first.
      </p>
      <div class="skills-grid">
        <div class="skill-list">
          {data.map((k) => (
            <button class={`skill-item ${k.id === skill.id ? "on" : ""}`} onClick={() => (setOpen(k.id), setDraft(undefined))}>
              <span class="skill-icon">{k.icon || "📘"}</span>
              <span class="skill-name">
                <b>{k.name.replace(/-/g, " ")}</b>
                <small>Read {k.when.split(":")[0]}</small>
              </span>
            </button>
          ))}
        </div>
        <div class="card skill-view">
          {/* the skill's file as it is: its raw Markdown, and an Edit button (the owner, 21 Nov: "just the real md") */}
          {draft === undefined ? (
            <>
              <div class="skill-head">
                <span class="muted small mono">skills/{skill.id}/SKILL.md</span>
                <span class="spacer" />
                <button class="btn btn-small" onClick={() => setDraft(skill.text)}>
                  <Icon name="edit" size={12} /> Edit
                </button>
              </div>
              <pre class="skill-raw">{skill.text}</pre>
            </>
          ) : (
            <div class="editing">
              <MdEditor key={skill.id} value={draft} onChange={setDraft} rows={32} />
              <div class="actions">
                <button class="btn btn-ink" disabled={!!busy || !draft.trim()} onClick={save}>
                  Save the skill
                </button>
                <button class="btn" onClick={() => setDraft(undefined)}>
                  Cancel
                </button>
                <span class="muted small">Keep the lines between the --- marks at the top: they name the skill.</span>
              </div>
            </div>
          )}
          {error && <Notice tone="bad">{error}</Notice>}
        </div>
      </div>
    </div>
  )
}

/** One agent: on this machine or not, signed in or not, how to sign in, and an API key where it takes one. */
function AgentCard({ a, again }: { a: Agent; again: () => void }) {
  const [typed, setTyped] = useState("")
  const { busy, error, run } = useAction()
  const npm = a.install?.startsWith("npm:")
  const signedIn = a.login.state === "signed-in" || !!a.key
  return (
    <div class="card agent-card">
      <div class="card-row">
        <h2>{a.name}</h2>
        <span class={`fact ${a.found ? "ok" : ""}`}>{a.found ? `installed${a.version ? ` · ${a.version}` : ""}` : "not installed"}</span>
        {a.found && (
          <span class={`fact ${signedIn ? "ok" : a.login.state === "blocked" ? "bad" : "working"}`}>
            {a.key ? "uses its API key" : signedIn ? `signed in · ${a.login.how}` : a.login.state === "blocked" ? "sign-in refused" : a.login.state === "unknown" ? "signs in when it opens" : "not signed in"}
          </span>
        )}
        <span class="spacer" />
        {!a.found && npm && (
          <button class="btn btn-small btn-accent" disabled={!!busy} onClick={() => run(`Installing ${a.name}…`, async () => (await post("/api/agents/install", { agent: a.id }), again()))}>
            {busy ? "Installing…" : `Install ${a.name}`}
          </button>
        )}
      </div>
      {!a.found && !npm && <p class="muted small">{a.install}</p>}
      {a.found && !a.key && a.login.state === "blocked" && <Notice tone="bad">{a.login.how}</Notice>}
      {a.found && <p class="small agent-how">{a.signIn}</p>}
      {a.found && a.keyEnv && (
        <div class="key-input agent-key">
          <small class="muted">
            API key instead of the login{a.key ? ` (${a.key})` : ""}: given to it as {a.keyEnv} in a chapter's terminal.
          </small>
          <input type="password" placeholder={a.key ? "Replace the key" : "Paste a key (optional)"} value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} />
          <button class="btn btn-small btn-accent" disabled={!typed.trim() || !!busy} onClick={() => run("Saving…", async () => (await post("/api/agents/key", { agent: a.id, key: typed }), setTyped(""), again()))}>
            Save
          </button>
          {a.key && (
            <button class="link" disabled={!!busy} onClick={() => run("Removing…", async () => (await post("/api/agents/key", { agent: a.id, key: "" }), again()))}>
              Remove
            </button>
          )}
        </div>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

/** The agents that can be a Director: which this machine has, which are signed in, and how to set each up. */
function Agents({ chapter, d }: { chapter: string; d?: Director }) {
  const [round, setRound] = useState(0)
  const { data, error } = useLive<Agent[]>(`/api/agents?round=${round}`, 30000)
  if (error) return <Notice tone="bad">{error}</Notice>
  if (!data) return <p class="muted">Checking the agents on this computer…</p>
  return (
    <div class="agents">
      <div class="card-row">
        <p class="muted small">
          A chapter's Director is one of these, opened in its terminal (the Director page). Installed and signed-in state is read from each agent's own
          files on this computer.
        </p>
        <span class="spacer" />
        <button class="btn btn-small" onClick={() => setRound(round + 1)}>
          Check again
        </button>
      </div>
      {data.map((a) => (
        <AgentCard a={a} again={() => setRound(round + 1)} />
      ))}
      <details class="more card">
        <summary>Use an agent outside the app</summary>
        {!chapter || !d ? (
          <p class="muted small">Choose a chapter to see how.</p>
        ) : (
          <>
            <p class="small">
              Open this chapter's folder in any agent and say <b>"{d.phrase}"</b>: its folder holds the brief and every agent's connection to the app's tools.
            </p>
            <pre class="code">{d.folder}</pre>
            <p class="muted small">Antigravity keeps its tools in its own settings: paste this into its MCP settings once for this chapter.</p>
            <pre class="code">{d.antigravity}</pre>
          </>
        )}
      </details>
    </div>
  )
}

type Tab = "skills" | "keys" | "agents" | "problems"

/** What the Directors reported wrong with the app itself (30 Nov: kept in a file nobody saw). Newest first; each is taken
 *  off once it is mended. */
function Problems() {
  const { data } = useLive<{ id: string; at: string; chapter: string; text: string }[]>("/api/problems", 15000)
  const { busy, error, run } = useAction()
  const list = data ?? []
  if (!list.length) return <p class="muted">No problems reported. When a Director finds something wrong with the app itself (a tool that fails or misleads), it reports it here.</p>
  return (
    <div class="problems">
      <p class="muted small">Reported by the Directors while they worked: the app's faults, not the chapters'. Take one off once it is mended.</p>
      {list.map((p) => (
        <div class="card problem" key={p.id}>
          <div class="card-row">
            <b>{p.chapter}</b>
            <span class="muted small">{new Date(p.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            <span class="spacer" />
            <button class="link small" disabled={!!busy} onClick={() => run("…", () => post("/api/problems/clear", { id: p.id }))}>
              Mended, take it off
            </button>
          </div>
          <p class="problem-text">{p.text}</p>
        </div>
      ))}
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  )
}

/** Which version this is, and the Update button when a newer release is out (30 Nov). */
function VersionLine() {
  const { data: v } = useLive<{ version: string; branch: string; commit: string; latest?: string; newer: boolean }>("/api/version", 3600000)
  const { busy, error, run } = useAction()
  if (!v) return null
  const update = () =>
    confirm(`Update to ${v.latest}?\n\nThe app closes, updates (a few minutes), and opens again by itself. A render or a voice in progress goes on afterwards; an agent working now is closed and opened again.`) &&
    run("Updating: the app closes now and opens again when it is done…", () => post("/api/update", {}))
  return (
    <div class="version-line">
      <span class="muted small">
        Version <b>{v.version || "not a release"}</b>
        {v.branch === "main" ? " · main (work in progress, ahead of the releases)" : v.branch ? ` · ${v.branch}` : ""} · {v.commit}
      </span>
      {v.newer && v.latest ? (
        <>
          <span class="fact working">{v.latest} is out</span>
          <button class="btn btn-small btn-accent" disabled={!!busy} onClick={update}>
            Update
          </button>
        </>
      ) : v.branch === "stable" ? (
        <span class="fact ok">up to date</span>
      ) : null}
      {busy && <span class="busy">{busy}</span>}
      {error && <span class="bad small">{error}</span>}
    </div>
  )
}

/** The app's own settings: your keys, and how to connect your own agent as a Director. */
export function SettingsPage({ chapter }: { chapter: string }) {
  const [tab, setTab] = useState<Tab>("skills")
  const { data: d } = useLive<Director>(chapter ? `/api/connect?id=${encodeURIComponent(chapter)}` : undefined, 60000)
  return (
    <div class="page narrow step-settings">
      <Band icon="gear" eyebrow="The app" title="Settings" line="What belongs to the app, not to a course: its skills, the keys its tools use, and the agents that direct." />
      <VersionLine />
      <Seg
        items={[
          ["skills", "Skills"],
          ["keys", "Keys"],
          ["agents", "Agents"],
          ["problems", "Reported problems"],
        ]}
        on={tab}
        pick={setTab}
      />
      <div class="settings-body">{tab === "skills" ? <Skills /> : tab === "keys" ? <Keys /> : tab === "problems" ? <Problems /> : <Agents chapter={chapter} {...(d ? { d } : {})} />}</div>
    </div>
  )
}
