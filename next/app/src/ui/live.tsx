// The live player (25 Nov, the owner): a section, or one scene, played as it is now with its voice, by HyperFrames' own player.
// Nothing is rendered. A section is its scenes one after another under one time bar; only the scene being watched is loaded, and
// the next one shortly before its turn. One player at a time in the whole app: starting one puts the others away.
import { createElement, type ComponentChildren, type RefObject } from "preact"
import { useEffect, useRef, useState } from "preact/hooks"
import { clock, Icon, useLive, type Chapter, type Scene } from "./kit.tsx"

/** HyperFrames' player element, as far as it is used here. */
interface Player extends HTMLElement {
  currentTime: number
  readonly duration: number
  readonly ready: boolean
  readonly paused: boolean
  volume: number
  play(): void
  pause(): void
  seek(t: number, o?: { keepPlaying?: boolean }): void
}

/** What the pages around a player use of it, as they used a video: its moment, and to go to one. */
export class Watched extends EventTarget {
  at = 0
  paused = true
  go: (t: number, play?: boolean) => void = () => undefined
  hold: () => void = () => undefined
  box: HTMLElement | null = null
  get currentTime() {
    return this.at
  }
  set currentTime(t: number) {
    this.go(t)
  }
  tell(at: number, paused: boolean) {
    this.at = at
    this.paused = paused
    this.dispatchEvent(new Event("timeupdate"))
  }
}

let script: Promise<void> | undefined
const loadPlayer = () =>
  (script ??= new Promise((resolve, reject) => {
    const s = document.createElement("script")
    s.src = "/live-player.js"
    s.onload = () => resolve()
    s.onerror = () => ((script = undefined), reject(new Error("the player could not be loaded")))
    document.head.append(s)
  }))

/** Only one player works at a time: what is watched now. */
let watching: (() => void) | undefined

interface Part {
  n: number
  title: string
  start: number
  length: number
  mark: number
}

const address = (c: Chapter, p: Part) => `/live/${c.id.split("/").slice(1).map(encodeURIComponent).join("/")}/live-${p.n}.html?m=${p.mark}`
const VOLUME = "explainer.live.volume"

export function LivePlayer({ c, scenes, watched, bar }: { c: Chapter; scenes: Scene[]; watched?: RefObject<Watched>; bar?: ComponentChildren }) {
  const [on, setOn] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const { data } = useLive<{ scene: number; length: number; mark: number }[]>(`/api/live?id=${encodeURIComponent(c.id)}`, on ? 4000 : 20000)
  let total = 0
  const parts: Part[] = scenes.flatMap((s) => {
    const d = data?.find((x) => x.scene === s.n)
    if (!d) return []
    const part = { n: s.n, title: s.title ?? "", start: total, length: d.length, mark: d.mark }
    total += d.length
    return [part]
  })
  const [k, setK] = useState(0)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string>()
  const [volume, setVolume] = useState(() => Number(localStorage.getItem(VOLUME) ?? 1))
  // the marks the loaded scenes were loaded with: a scene changed since is loaded anew (at once when it is not being played)
  const loaded = useRef(new Map<number, number>())
  const player = useRef<Player | null>(null)
  const want = useRef<{ t: number; play: boolean }>()
  const now = useRef({ k: 0, parts, total, playing: false })
  now.current = { k, parts, total, playing }
  const part = parts[Math.min(k, parts.length - 1)]
  const next = parts[k + 1]

  const off = () => {
    setOn(false)
    setPlaying(false)
    player.current = null
    loaded.current.clear()
  }
  /** To a moment of the whole, playing on or not. */
  const go = (t: number, play = now.current.playing) => {
    const { parts: all, total: end } = now.current
    const to = Math.max(0, Math.min(end - 0.05, t))
    const i = Math.max(0, all.findIndex((p) => to < p.start + p.length))
    const p = all[i]
    if (!p) return
    setAt(to)
    watched?.current?.tell(to, !play)
    if (!on || i !== now.current.k || !player.current?.ready) {
      want.current = { t: to - p.start, play }
      if (i !== now.current.k) {
        setReady(false)
        setK(i)
      }
      if (!on) start()
      else if (player.current?.ready && i === now.current.k) arrive()
    } else {
      player.current.seek(to - p.start)
      if (play) player.current.play()
      else settle(player.current)
      setPlaying(play)
    }
  }
  const start = () => {
    if (watching !== off) watching?.()
    watching = off
    setError(undefined)
    loadPlayer().then(() => setOn(true), (e: Error) => setError(e.message))
  }
  const toggle = () => {
    if (!on) {
      want.current = { t: at - (part?.start ?? 0), play: true }
      return start()
    }
    const p = player.current
    if (!p?.ready) return
    if (playing) p.pause()
    else p.play()
    setPlaying(!playing)
  }
  /** The scene shown is ready: it goes where it was asked to. */
  const arrive = () => {
    const p = player.current
    if (!p) return
    setReady(true)
    p.volume = volume
    const w = want.current
    want.current = undefined
    if (w && w.t > 0.02) p.seek(w.t)
    if (w ? w.play : now.current.playing) {
      p.play()
      setPlaying(true)
    } else settle(p)
  }
  /** A still moment is drawn again once its pictures are in: these scenes draw only when time moves. */
  const settle = (p: Player) => {
    for (const ms of [300, 1200, 3000])
      setTimeout(() => {
        if (player.current !== p || now.current.playing || !p.ready) return
        const t = p.currentTime
        p.seek(t + 0.04)
        p.seek(t)
      }, ms)
  }
  // the pages around it
  useEffect(() => {
    const w = watched?.current
    if (!w) return
    w.go = go
    w.hold = () => (player.current?.pause(), setPlaying(false))
    w.box = box.current
  })
  useEffect(() => () => void (watching === off && (watching = undefined)), [])
  // changed while it is shown and not playing: loaded anew, at the same moment
  const stale = !!part && loaded.current.has(part.n) && loaded.current.get(part.n) !== part.mark
  useEffect(() => {
    if (stale && !playing && part) renew()
  }, [stale, playing])
  const renew = () => {
    if (!part) return
    want.current = { t: Math.max(0, at - part.start), play: playing }
    loaded.current.delete(part.n)
    setReady(false)
    setAt(at + 0.0001)
  }

  if (!parts.length) return <div class="live empty-live muted">It plays here once its scenes are built and spoken.</div>
  const frame = (p: Part, shown: boolean) => {
    if (!loaded.current.has(p.n)) loaded.current.set(p.n, p.mark)
    return createElement("hyperframes-player", {
      key: `${p.n}-${loaded.current.get(p.n)}`,
      class: shown ? "shown" : "",
      src: address(c, { ...p, mark: loaded.current.get(p.n)! }),
      "no-load-timeout": true,
      "low-power-idle": true,
      "disable-click-to-play": true,
      ref: (el: unknown) => {
        const e = el as (Player & { heard?: boolean }) | null
        if (!e) return
        if (shown) player.current = e
        if (shown && e.ready && !ready) setTimeout(arrive)
        if (e.heard) return
        e.heard = true
        e.addEventListener("ready", () => player.current === e && arrive())
        e.addEventListener("assetsready", () => player.current === e && !now.current.playing && settle(e))
        e.addEventListener("timeupdate", () => {
          if (player.current !== e || want.current) return
          const s = now.current
          const t = (s.parts[s.k]?.start ?? 0) + e.currentTime
          setAt(t)
          watched?.current?.tell(t, e.paused)
        })
        e.addEventListener("ended", () => {
          if (player.current !== e) return
          const s = now.current
          if (s.k + 1 < s.parts.length) {
            want.current = { t: 0, play: true }
            setReady(false)
            setK(s.k + 1)
          } else setPlaying(false)
        })
        e.addEventListener("error", (ev) => setError(String((ev as unknown as CustomEvent<{ message?: string }>).detail?.message ?? "the scene could not be played")))
      },
    } as Record<string, unknown>)
  }
  // the next scene is loaded shortly before its turn, then shown at once
  const near = on && next && part && at > part.start + part.length - 20
  const keep = part ? [part, ...(near ? [next] : [])] : []
  for (const n of [...loaded.current.keys()]) if (!keep.some((p) => p.n === n)) loaded.current.delete(n)
  return (
    <div class="live" ref={box} tabIndex={0} onKeyDown={(e) => (e.key === " " ? (e.preventDefault(), toggle()) : e.key === "ArrowRight" ? go(at + 5) : e.key === "ArrowLeft" ? go(at - 5) : undefined)}>
      <div class="live-screen" onClick={toggle}>
        {on && keep.map((p) => frame(p, p === part))}
        {(!on || (!playing && ready)) && (
          <span class="live-big">
            <Icon name="play" size={30} />
          </span>
        )}
        {on && !ready && !error && (
          <span class="live-wait">
            <span class="spinner" /> scene {part?.n}
          </span>
        )}
        {error && <span class="live-wait bad">{error}</span>}
        {stale && playing && (
          <button class="btn btn-small btn-accent live-new" onClick={(e) => (e.stopPropagation(), renew())}>
            This scene changed: show the new one
          </button>
        )}
      </div>
      <div class="live-bar">
        <button class="live-icon" title={playing ? "Pause" : "Play"} onClick={toggle}>
          {playing ? "❚❚" : "▶"}
        </button>
        <div class="live-time">
          <input type="range" min={0} max={total} step={0.1} value={at} style={`--at:${total ? (100 * at) / total : 0}%`} onInput={(e) => go(Number((e.target as HTMLInputElement).value))} />
          {parts.slice(1).map((p) => (
            <i key={p.n} style={`left:${(100 * p.start) / total}%`} />
          ))}
        </div>
        <span class="mono">
          {clock(at) || "0:00"} / {clock(total)}
        </span>
        <input
          class="live-volume"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          title="Volume"
          onInput={(e) => {
            const v = Number((e.target as HTMLInputElement).value)
            setVolume(v)
            localStorage.setItem(VOLUME, String(v))
            if (player.current) player.current.volume = v
          }}
        />
        {bar}
        <button class="live-icon" title="Full screen" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void box.current?.requestFullscreen())}>
          ⛶
        </button>
      </div>
      {parts.length > 1 && (
        <div class="live-scenes">
          {parts.map((p, i) => (
            <button key={p.n} class={i === k ? "on" : ""} title={p.title} onClick={() => go(p.start, true)}>
              {p.n}
            </button>
          ))}
          <span>{part?.title}</span>
        </div>
      )}
    </div>
  )
}
