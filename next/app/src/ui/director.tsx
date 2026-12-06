// The Director step: a plain terminal in the chapter's folder (21 Nov, the owner's choice: "just put a simple terminal
// here"), with a button for each agent on this machine that opens it there, and Esc. The agent's screen streams in,
// the owner's keys stream out.
import { FitAddon } from "@xterm/addon-fit"
import { Terminal } from "@xterm/xterm"
import { useEffect, useRef, useState } from "preact/hooks"
import { agentLine, Icon, Notice, post, Seg, useAction, useLive, type Chapter } from "./kit.tsx"

interface Agent {
  id: string
  name: string
  found: boolean
}

/** The agents on this machine, each opened in the terminal with one click; and Esc, to stop what one is doing. */
function AgentBar({ c, more }: { c: Chapter; more: () => void }) {
  const id = c.id
  const { data: agents } = useLive<Agent[]>("/api/agents", 60000)
  const { busy, error, run } = useAction()
  // continue the agent's last conversation in this chapter, or start a new one (the owner, 21 Nov: "where is the
  // button for a fresh start")
  const [how, setHow] = useState<"continue" | "fresh">("continue")
  const menu = useRef<HTMLDetailsElement>(null)
  // with a fresh start, the chapter's past work may go too: a clean board for the new Director
  const [clear, setClear] = useState(false)
  const open = (a: Agent) =>
    run("…", async () => {
      if (how === "continue" && c.agent.name) {
        if (!confirm(`${c.agent.name} is open here. Close it and open ${a.name}?`)) return
        await post("/api/terminal/close", { id })
      }
      if (how === "fresh") {
        const ask = clear
          ? `Start ${a.name} on a clean board?\n\nThis clears everything made for this chapter: the plan and its approvals, every scene's script and build, the voices, pictures, previews and your notes.\nKept: your files and their text (with your edits), and the finished films. This cannot be undone.\n\nAn agent running here is closed first.`
          : `Start a new conversation with ${a.name}? An agent running here is closed first; its last conversation stays in its own history. The chapter's work is kept.`
        if (!confirm(ask)) return
      }
      await post("/api/terminal/agent", { id, agent: a.id, fresh: how === "fresh", clear: how === "fresh" && clear, intention: starting ? intention : "" })
      setHow("continue")
      setClear(false)
      setIntention("")
    })
  // the owner's first words, given with the start (27 Nov): where this chapter is going, in their own words
  const starting = how === "fresh" || c.stage === "new" || c.stage === "source"
  const [intention, setIntention] = useState("")
  return (
    <>
    {starting && (
      <div class="intention">
        <label class="small" for="intention">
          <b>Your intention</b> (optional): a few plain words the Director gets when it starts, e.g. "a college lecture for first-year students, close to the text, with a proper intro from the cover".
        </label>
        <textarea id="intention" rows={2} value={intention} placeholder="What should this chapter become? Then press an agent's button." onInput={(e) => setIntention((e.target as HTMLTextAreaElement).value)} />
      </div>
    )}
    <div class="term-bar">
      <Seg
        items={[
          ["continue", "Continue"],
          ["fresh", "Start fresh"],
        ]}
        on={how}
        pick={setHow}
      />
      {how === "fresh" && (
        <label class="term-clear small">
          <input type="checkbox" checked={clear} onChange={(e) => setClear((e.target as HTMLInputElement).checked)} /> and clear the past work (cannot be undone)
        </label>
      )}
      {/* the agents in one dropdown (30 Nov, the owner: "pls have a dropdown for them") */}
      <details class="menu" ref={menu}>
        <summary class={`btn btn-small ${how === "continue" ? "" : "btn-accent"}`}>
          <Icon name="play" size={11} /> {how === "fresh" ? "Start an agent" : "Open an agent"} ▾
        </summary>
        <div class="menu-list">
          {(agents ?? [])
            .filter((a) => a.found)
            .map((a) => (
              <button
                class="menu-item"
                disabled={!!busy}
                title={how === "fresh" ? `Opens ${a.name} here in a new conversation, told to be the Director` : `Opens ${a.name} here, continuing its last conversation in this chapter`}
                onClick={() => {
                  if (menu.current) menu.current.open = false
                  open(a)
                }}
              >
                <Icon name="play" size={11} /> {a.name}
              </button>
            ))}
          {(agents ?? []).some((a) => !a.found) && (
            <button class="menu-item menu-more" title={`Not on this computer yet: ${(agents ?? []).filter((a) => !a.found).map((a) => a.name).join(", ")}`} onClick={() => { if (menu.current) menu.current.open = false; more() }}>
              More agents…
            </button>
          )}
        </div>
      </details>
      <span class="spacer" />
      <span class={`fact ${c.agent.asking || c.agent.limit || c.agent.quiet ? "bad" : c.agent.working ? "ok" : c.agent.name ? "working" : ""}`} title={c.agent.waiting ? `${c.agent.waiting} message(s) wait for an agent` : undefined}>
        {agentLine(c.agent)}
        {c.agent.waiting ? ` · ${c.agent.waiting} message${c.agent.waiting === 1 ? "" : "s"} waiting` : ""}
      </span>
      {(c.deepseek > 0 || c.spent > 0) && (
        <span class="fact" title="What this chapter has cost so far: DeepSeek's charges, and paid pictures">
          {[c.deepseek ? `DeepSeek $${c.deepseek.toFixed(2)}` : "", c.spent ? `pictures $${c.spent.toFixed(2)}` : ""].filter(Boolean).join(" · ")}
        </span>
      )}
      {c.agent.name && (
        <button
          class="btn btn-small"
          disabled={!!busy}
          title={`Closes ${c.agent.name}; its conversation is kept, and Continue opens it again`}
          onClick={() => confirm(`Close ${c.agent.name}? What it is doing now stops; its conversation is kept, and Continue opens it again.`) && run("…", () => post("/api/terminal/close", { id }))}
        >
          Close agent
        </button>
      )}
      <button class="btn btn-small" title="Esc: stops what the agent is doing now; its conversation goes on" onClick={() => run("…", () => post("/api/terminal/escape", { id }))}>
        <Icon name="stop" size={11} /> Stop (Esc)
      </button>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
    </>
  )
}

/** Said when the app, not the owner, opened this Director: it was working when the app closed, and goes on (30 Nov). */
function Reopened({ c }: { c: Chapter }) {
  const { busy, error, run } = useAction()
  const r = c.reopened!
  const when = new Date(r.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  return (
    <Notice tone="warn">
      <button class="notice-x" title="Hide this notice (the Director stays open)" disabled={!!busy} onClick={() => run("…", () => post("/api/terminal/reopened-seen", { id: c.id }))}>
        ✕
      </button>
      <b>The app opened {r.agent} again by itself</b> ({when}): it was working when the app closed, so it was told to go on from where it was.{" "}
      <button class="btn btn-small" disabled={!!busy} onClick={() => run("…", () => post("/api/terminal/reopened-seen", { id: c.id }))}>
        Fine, keep it
      </button>{" "}
      <button class="btn btn-small btn-danger" disabled={!!busy} onClick={() => run("Closing it…", () => post("/api/terminal/close", { id: c.id }))}>
        Close it
      </button>
      {error && <span class="bad"> {error}</span>}
    </Notice>
  )
}

export function DirectorPage({ c, more }: { c: Chapter; more: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const term = new Terminal({
      fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, monospace',
      fontSize: 13.5,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 8000,
      theme: { background: "#0C0C0C", foreground: "#CCCCCC", cursor: "#FFFFFF", selectionBackground: "#4D4D4D" },
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(box.current!)
    let ws: WebSocket | undefined
    let closed = false
    const sendSize = () => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "size", cols: term.cols, rows: term.rows }))
    const connect = () => {
      ws = new WebSocket(`ws://${location.host}/api/terminal?id=${encodeURIComponent(c.id)}`)
      ws.onopen = () => {
        term.reset()
        sendSize()
      }
      ws.onmessage = (m) => term.write(String(m.data))
      ws.onclose = () => !closed && setTimeout(connect, 1500) // the app restarted: open it again
    }
    connect()
    term.onData((data) => ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "keys", data })))
    // copy and paste as in any Windows window (23 Nov: Ctrl+V went to the agent as a control key, so nothing could be
    // pasted): Ctrl+V pastes; Ctrl+C copies what is selected, and with nothing selected still goes to the agent; a
    // right click does the one or the other
    const copy = () => {
      void navigator.clipboard.writeText(term.getSelection())
      term.clearSelection()
    }
    term.attachCustomKeyEventHandler((e) => {
      const key = e.key.toLowerCase()
      if ((e.ctrlKey && !e.altKey && key === "v") || (e.shiftKey && key === "insert")) return false // the page's own paste
      if (e.ctrlKey && !e.altKey && key === "c" && term.hasSelection()) {
        if (e.type === "keydown") {
          e.preventDefault()
          copy()
        }
        return false
      }
      return true
    })
    const rightClick = (e: MouseEvent) => {
      e.preventDefault()
      if (term.hasSelection()) copy()
      else void navigator.clipboard.readText().then((text) => text && term.paste(text))
      term.focus()
    }
    const screen = box.current!
    screen.addEventListener("contextmenu", rightClick, true)
    const resize = () => {
      try {
        fit.fit()
        sendSize()
      } catch {
        /* not laid out yet */
      }
    }
    const watch = new ResizeObserver(resize)
    watch.observe(box.current!)
    resize()
    // measured again once its typeface has come: a cell's size changes with it
    void document.fonts.ready.then(resize)
    term.focus()
    return () => {
      closed = true
      screen.removeEventListener("contextmenu", rightClick, true)
      watch.disconnect()
      ws?.close()
      term.dispose()
    }
  }, [c.id])
  return (
    <div class="term-page">
      <AgentBar c={c} more={more} />
      {c.reopened && <Reopened c={c} />}
      {/* the terminal sits in a box of its own, without padding: measured on the framed box (padding counted in its height),
          it took a row or two more than there was room for, and its last lines were cut off (26 Nov) */}
      <div class="term">
        <div class="term-screen" ref={box} />
      </div>
    </div>
  )
}
