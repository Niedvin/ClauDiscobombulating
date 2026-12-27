import { Plugin } from "@opencode/plugin/tui"
import type { Renderable } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, createSignal, For, Index, onCleanup, onMount, Show } from "solid-js"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

type Ctx = Plugin.Context
type Window = { percent: number; limited?: boolean; resetsAt?: string | number }
type Kind = "rolling" | "weekly" | "monthly"
type Usage = Partial<Record<Kind, Window>>
type AgQuota = { label: string; percentUsed: number; resetsAt?: number }

const ID = "claudiscobombulating"
const NAME = "ClauDiscobombulating"
const RESUME_TEXT = "continue"
const USAGE_EVERY_MS = 60000
const KINDS: Kind[] = ["rolling", "weekly", "monthly"]
// antigravity's proxy serves only these three; the anthropic package defaults to five — 2026-11-09
const AG_EFFORTS = ["low", "medium", "high"]
// bar heights are picked by variant position, so a 3-variant model still grows evenly — 2026-11-09
const EFFORT_BLOCKS = " ▁▂▃▄▅▆▇█"
const INVERSE_FG = "#101014"
const TIMER_ROWS = 7
// big digits: 17 cols of time + ≤16-col pill; 36 not 38 ∵ opencode sidebar content is 37 wide — 2026-11-03
const BIG_TIMER_COLS = 36
const DIGIT_HOVER = "#9ad0f0"
const GEAR_LIT = "#b678e0"
const DANCE_FRAME_MS = 80
const STAGE_MIN_ROWS = 15
const RED = "#ef5b5b"
const YELLOW = "#f0b429"
const GREEN = "#3fbf8f"
const BLUE = "#4f9cf0"
const PURPLE = "#b678e0"
const CYAN = "#56b6c2"
const WHEEL_GAP_MS = 80
const TREE_ROWS = 12
const FOLDER = "#c9a36b"
const DONE_MS = 2000
const DONE_FRAME_MS = 80
const DONE_TYPE_MS = 480
const DONE_FADE_MS = 700
const DONE_HUE = [0x3f, 0xbf, 0x8f]
const DONE_DIM = [0x4a, 0x4a, 0x55]
// opencode's own session sidebar: 42 wide, shown above 120 columns — 2026-10-11
const SIDEBAR_W = 42
const SIDEBAR_FROM = 120
// a missing panel on a narrow terminal asks the terminal to grow: CSI 8 h;w t — 2026-10-12
const WIDEN_STEP = 20
const WIDEN_MAX = 200
const WIDEN_TRIES = 5
const WIDEN_EVERY_MS = 3000
const SEEN_FRESH_MS = 4000
// same title and timings as the Claude Code side — 2026-12-11
const ALERT_TITLE = "ClauDiscobombulating Notification"
const RING_GAP_MS = 2000
const VOLUME_STEP = 10
const SMART_GAP_MS = 15 * 60000
const SMART_STEP = 50000
const KIND_TIMEOUT_MS = 12000
const ASK_DELAY_MS = 1000
const INTRO = "3.5"
const INTRO_WAIT_MS = 3000

const UK = {
  defaultText: "продовжуй",
  hour: "г",
  min: "хв",
  day: "д",
  month: "міс",
  via: "через",
  armed: (t: string) => `Повідомлення піде о ${t}`,
  updateAvail: "нова",
  updateDone: (v: string) => `Оновлено до v${v}`,
  updateFailed: "Оновлення не вдалося",
  textTitle: "Текст повідомлення",
  sendBtn: "✓ відправити",
  cancelBtn: "✕ скасувати",
  sendFailed: "Не вдалося відправити",
  timer: "Таймер",
  model: "Модель",
  effortHint: "змінити",
  subagents: "Субагенти",
  folder: "Папка",
  folderHome: "тут стартує сесія таймера",
  here: "сюди",
  subStart: "стартує…",
  subThink: "думає…",
  done: "Готово",
  subWrite: "пише…",
  noLastSession: "Немає попередньої сесії",
  upToDate: (v: string) => `v${v} — остання версія`,
  checkFailed: "Не вдалося перевірити версію",
  settings: "Налаштування",
  setSmart: "Smart autocompact",
  setSmartFrom: "Smart: від",
  grpAlerts: "Сповіщення",
  setDone: "Готово",
  setQuestion: "Питання",
  setError: "Помилка",
  setLimit: "Ліміт",
  setAllVol: "Гучність усіх",
  grpUpdate: "Оновлення",
  setUpdateNotify: "Сповіщення про версії",
  setSilentUpdate: "Тихе оновлення",
  smartCompact: "Задача закінчена: smart compact",
  smartNotYet: "Smart: задача ще не закінчена, без compact",
  ringDone: "Готово",
  ringQuestion: "Є питання",
  ringError: "Помилка",
  ringLimit: "Ліміт закінчився",
  introYes: "Увімкнути",
  introNo: "Ні",
  introSmart:
    "Коли контекст сесії більший за 400k токенів, після фінальної відповіді (не частіше ніж раз на 15 хв) модель сесії перечитує всю сесію і вирішує, чи задача справді закінчена. Якщо так — сама робить compact. Якщо щось недороблено або деталі ще потрібні — нічого не чіпає. Вибір завжди можна змінити в налаштуваннях (⚙). Увімкнути Smart autocompact?",
  introBell:
    "Сповіщення зі звуком, коли агент закінчив роботу, чекає твоєї відповіді, впав з помилкою або вперся в ліміт. Поки він чекає субагентів чи фонові задачі — тиша. Види сповіщень і гучність (зараз 40%) завжди можна змінити в налаштуваннях (⚙). Увімкнути сповіщення?",
  back: "← назад",
  on: "увімк",
  off: "вимк",
  boom: "БАХ!",
}
const EN: typeof UK = {
  defaultText: "continue",
  hour: "h",
  min: "m",
  day: "d",
  month: "mo",
  via: "in",
  armed: t => `Message will be sent at ${t}`,
  updateAvail: "new",
  updateDone: v => `Updated to v${v}`,
  updateFailed: "Update failed",
  textTitle: "Message text",
  sendBtn: "✓ send",
  cancelBtn: "✕ cancel",
  sendFailed: "Could not send",
  timer: "Timer",
  model: "Model",
  effortHint: "to change",
  subagents: "Subagents",
  folder: "Folder",
  folderHome: "timer session starts here",
  here: "here",
  subStart: "starting…",
  subThink: "thinking…",
  done: "Done",
  subWrite: "writing…",
  noLastSession: "No previous session",
  upToDate: v => `v${v} is the latest`,
  checkFailed: "Could not check the version",
  settings: "Settings",
  setSmart: "Smart autocompact",
  setSmartFrom: "Smart from",
  grpAlerts: "Notifications",
  setDone: "Done",
  setQuestion: "Question",
  setError: "Error",
  setLimit: "Limit",
  setAllVol: "All volumes",
  grpUpdate: "Updates",
  setUpdateNotify: "Version notifications",
  setSilentUpdate: "Silent update",
  smartCompact: "Task finished: smart compact",
  smartNotYet: "Smart: the task is not finished, no compact",
  ringDone: "Done",
  ringQuestion: "Question",
  ringError: "Error",
  ringLimit: "Limit reached",
  introYes: "Turn on",
  introNo: "No",
  introSmart:
    "Once the session context is over 400k tokens, after a final answer (at most once in 15 min) the session's model reads the whole session and decides whether the task is really finished. If yes, it compacts on its own. If something is unfinished or the details are still needed, it touches nothing. You can always change this in the settings (⚙). Turn on Smart autocompact?",
  introBell:
    "Notifications with sound when the agent has finished, waits for your answer, failed with an error or hit the limit. While it waits for subagents or background tasks it stays silent. The kinds and the volume (40% now) can always be changed in the settings (⚙). Turn on notifications?",
  back: "← back",
  on: "on",
  off: "off",
  boom: "BOOM!",
}

const EFFORT_HUES = [BLUE, GREEN, GREEN, GREEN, RED]
const effortStep = (v: string | undefined) => (!v ? -1 : /^(none|minimal|low)$/.test(v) ? 0 : v === "medium" ? 1 : v === "xhigh" ? 3 : v === "max" ? 4 : 2)
const effortHue = (v: string | undefined) => (!v ? undefined : /^(none|minimal|low)$/.test(v) ? BLUE : /^(xhigh|max)$/.test(v) ? RED : GREEN)
// bar height from its place in the list: 1/8 at the bottom, 8/8 at the top — 2026-11-09
const effortBar = (i: number, n: number) => EFFORT_BLOCKS[Math.max(1, Math.round(((i + 1) / n) * 8))]
const AG_VARIANT = /-(?:low|medium|high|xhigh|max)$/i
const agLabel = (name: string) => {
  const s = name.replace(/\s*\([^)]*\)\s*$/, "").replace(/^gemini[-\s]+/i, "").replace(AG_VARIANT, "")
  return s.length > 9 ? `${s.slice(0, 8)}…` : s
}
const two = (n: number) => String(n).padStart(2, "0")
const isRootDir = (p: string) => /^[A-Za-z]:[\\/]*$/.test(p) || /^[\\/]+$/.test(p)

// cells as the engine lays them out: ☰ counts 2 — 2026-11-03
function cells(s: string) {
  let n = 0
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0
    if (c === 0xfe0f || c === 0x200d) continue
    const isWide =
      (c >= 0x1100 && c <= 0x115f) ||
      (c >= 0x2630 && c <= 0x2637) ||
      (c >= 0x23e9 && c <= 0x23f3) ||
      (c >= 0x2e80 && c <= 0xa4cf) ||
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) ||
      (c >= 0xfe30 && c <= 0xfe4f) ||
      (c >= 0xff00 && c <= 0xff60) ||
      (c >= 0xffe0 && c <= 0xffe6) ||
      (c >= 0x1f300 && c <= 0x1faff)
    n += isWide ? 2 : 1
  }
  return n
}
const fit = (s: string, w: number) => s + " ".repeat(Math.max(0, w - cells(s)))

// 3×5 pixel digits shifted down half a row: 0.5…3.0, centred on the send pill — 2026-11-03
const DIGIT_PX = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001", "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111"]
const halfRows = (px: string, c: number) => ["0", ...[0, 1, 2, 3, 4].map(r => px[r * 3 + c] ?? "0")]
const bigDigits = (s: string) =>
  [0, 1, 2].map(r =>
    [...s]
      .map(ch => {
        const px = DIGIT_PX[Number(ch)] ?? DIGIT_PX[0]!
        return [0, 1, 2].map(c => " ▀▄█"[Number(halfRows(px, c)[2 * r]) + 2 * Number(halfRows(px, c)[2 * r + 1])]).join("")
      })
      .join(" "),
  )

// typed in, held, then faded to grey before the row goes — 2026-10-30
function doneLook(t: number, word: string) {
  const n = Math.min(word.length, Math.ceil((t / DONE_TYPE_MS) * word.length))
  const k = Math.min(1, Math.max(0, (t - (DONE_MS - DONE_FADE_MS)) / DONE_FADE_MS))
  const color = `#${DONE_HUE.map((v, i) => Math.round(v + (DONE_DIM[i]! - v) * k).toString(16).padStart(2, "0")).join("")}`
  return { text: `✓ ${word.slice(0, n)}`, color }
}
function hsl(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0")
  }
  return `#${f(0)}${f(8)}${f(4)}`
}
// purple → pink → orange across the name, as on the Claude Code side — 2026-10-11
const hues = Array.from({ length: NAME.length }, (_, k) => hsl((280 + (k * 120) / (NAME.length - 1)) % 360, 0.75, 0.65))
const wrap = (i: number, n: number) => ((i % n) + n) % n
const tone = (p: number) => (p >= 90 ? RED : p >= 70 ? YELLOW : GREEN)
const UK_TAG = /^uk(?![a-z])/i
const firstTag = (out: string) => /[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)?/.exec(out)?.[0] ?? ""

// live-step hint for the subagent box: the argument that says most about the call — 2026-10-15
const HINT_KEYS = ["filePath", "path", "command", "pattern", "query", "url", "description", "prompt"]
const HINT_MAX = 26
function toolHint(input: unknown) {
  if (!input || typeof input !== "object") return ""
  const rec = input as Record<string, unknown>
  for (const k of HINT_KEYS) {
    const v = rec[k]
    if (typeof v !== "string" || !v.trim()) continue
    const s = k === "filePath" || k === "path" ? path.basename(v.trim()) : v.trim().split("\n")[0]
    return s.length > HINT_MAX ? `${s.slice(0, HINT_MAX - 1)}…` : s
  }
  return ""
}

function run(argv: string[], timeoutMs: number) {
  return new Promise<string>(resolve => {
    try {
      const p = spawn(argv[0], argv.slice(1), { windowsHide: true })
      let out = ""
      const timer = setTimeout(() => p.kill(), timeoutMs)
      p.stdout.on("data", d => (out += String(d)))
      p.on("error", () => resolve(""))
      p.on("close", () => {
        clearTimeout(timer)
        resolve(out)
      })
    } catch {
      resolve("")
    }
  })
}

// same order as the Claude Code side: forced, POSIX locale, then the OS display language — 2026-10-11
async function detectUk() {
  const forced = process.env.CLAUDISCOBOMBULATING_LANG
  if (forced) return UK_TAG.test(forced)
  const isWin = process.platform === "win32"
  if (!isWin) {
    const e = process.env
    const set = [e.LC_ALL, e.LC_MESSAGES, e.LANGUAGE, e.LANG].find(v => v && v !== "C" && v !== "POSIX")
    if (set) return UK_TAG.test(set)
  }
  const argv = isWin ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "(Get-UICulture).Name"] : ["defaults", "read", "-g", "AppleLanguages"]
  return UK_TAG.test(firstTag(await run(argv, 5000)))
}

function newerThan(a: string, b: string) {
  const x = a.split(".").map(Number)
  const y = b.split(".").map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  }
  return false
}

function nextAt(h: number, m: number, now: number) {
  const d = new Date(now)
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= now) d.setDate(d.getDate() + 1)
  return d.getTime()
}

type RingKind = "done" | "question" | "error" | "limit"
type TurnKind = "final" | "question" | "waiting"
// plugin/hooks/alerts.ts copied beside this file: one copy of the prompts for both sides — 2026-12-11
type Alerts = {
  JUDGE_PROMPT: string
  kindPrompt(answer: string, pending: readonly string[]): string
  parseKind(text: string): TurnKind | undefined
  guessKind(answer: string, pending: number): TurnKind
  isTrue(text: string): boolean
  isLimit(failure: string, answer: string): boolean
  ALERT_PS: string
  ALERT_SH: string
  xml(s: string): string
}
// limit: null follows error, as on the Claude Code side — 2026-12-11
const PREF_DEFAULTS = {
  updateNotify: true,
  silentUpdate: false,
  smart: false,
  smartFrom: 400000,
  done: false,
  doneVol: 40,
  question: false,
  questionVol: 40,
  error: false,
  errorVol: 40,
  limit: null as boolean | null,
  limitVol: 40,
  intro: "",
}
type Prefs = typeof PREF_DEFAULTS
type VolumeKey = "doneVol" | "questionVol" | "errorVol" | "limitVol"
const VOLUMES: VolumeKey[] = ["doneVol", "questionVol", "errorVol", "limitVol"]
// plugin/assets beside this file: opencode's own attention sound is off unless its config turns it on — 2026-12-11
const ASSETS = ["cache-alert.mp3", "done.mp3", "question.mp3", "error.mp3", "limit.mp3", "icon.png", "focus.cs"]
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const kTok = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1000)}k`)
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
function withTimeout<T>(p: Promise<T>, ms: number) {
  return Promise.race([p, sleep(ms).then(() => undefined)])
}
const contextTokens = (t: { input: number; output: number; cache: { read: number; write: number } } | undefined) =>
  t ? t.input + t.output + t.cache.read + t.cache.write : 0

function setup(context: Ctx) {
  const { theme, ui, data, client, keymap } = context
  const here = path.dirname(fileURLToPath(import.meta.url))

  const [tr, setTr] = createSignal(EN)
  const [now, setNow] = createSignal(Date.now())
  const [usage, setUsage] = createSignal<Usage>()
  const [agQuota, setAgQuota] = createSignal<AgQuota[]>([])
  const [mem, setMem] = context.storage.memory("state", {
    initial: { timer: { at: 0, text: "", sessionID: "" }, draft: { h: 0, m: 0, isSet: false }, latest: "", dir: "" },
  })
  const [prefs, setPrefs] = context.storage.store("prefs", { initial: PREF_DEFAULTS })
  // a store written by an older version lacks the newer keys — 2026-12-11
  const pref = <K extends keyof Prefs>(k: K): Prefs[K] => (prefs[k] ?? PREF_DEFAULTS[k]) as Prefs[K]
  const ringOn = (kind: RingKind) => (kind === "limit" ? (prefs.limit ?? pref("error")) : pref(kind))
  const [showSettings, setShowSettings] = createSignal(false)
  const hasUpdate = () => !!mem.latest && newerThan(mem.latest, version) && pref("updateNotify") && !pref("silentUpdate")

  let version = "?"
  let repo = "Niedvin/ClauDiscobombulating"
  try {
    const m = JSON.parse(readFileSync(path.join(here, "plugin.json"), "utf8")) as { version?: unknown; repository?: unknown }
    if (typeof m.version === "string") version = m.version
    if (typeof m.repository === "string") repo = m.repository.replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "")
  } catch {}
  // raw.githubusercontent.com serves a 5 min old copy after a push; the contents API is fresh — 2026-10-11
  const fromMain = (file: string) =>
    fetch(`https://api.github.com/repos/${repo}/contents/${file}?ref=main`, { headers: { Accept: "application/vnd.github.raw", "User-Agent": "opencode" } })

  void detectUk().then(isUk => setTr(isUk ? UK : EN))

  function usageLocation() {
    try {
      return context.location ?? data.location.default()
    } catch {
      return { directory: process.cwd() } as unknown as ReturnType<typeof data.location.default>
    }
  }

  // the client resolves the console OAuth token and org id; auth.json no longer holds either — 2026-11-09
  async function pollUsage() {
    const location = usageLocation()
    const go = (async () => {
      try {
        const r = await client.experimental.usage.limits({ location })
        setUsage(r.data?.go)
      } catch {}
    })()
    await Promise.all([go, pollAntigravity(location)])
  }

  // antigravity's own proxy keeps the quota it will enforce; /health is unauthenticated on authed proxies — 2026-11-09
  async function pollAntigravity(location: ReturnType<typeof data.location.default>) {
    const provider = (data.location.provider.list(location) ?? []).find(p => p.id === "antigravity")
    const base = provider?.settings?.baseURL
    if (typeof base !== "string") return setAgQuota([])
    let origin = ""
    try {
      origin = new URL(base).origin
    } catch {
      return setAgQuota([])
    }
    try {
      const r = await fetch(`${origin}/health`, { headers: { "User-Agent": "opencode" } })
      if (!r.ok) return
      const v = (await r.json()) as { accounts?: { models?: Record<string, { remainingFraction?: number; resetTime?: string }> }[] }
      const models = (data.location.model.list(location) ?? []).filter(m => m.providerID === "antigravity")
      const seen = new Set<string>()
      const rows: AgQuota[] = []
      for (const m of models) {
        const quota = v.accounts?.find(a => a.models?.[m.id])?.models?.[m.id]
        if (!quota || typeof quota.remainingFraction !== "number") continue
        const key = `${quota.remainingFraction}|${quota.resetTime ?? ""}`
        if (seen.has(key)) continue
        seen.add(key)
        const reset = quota.resetTime ? Date.parse(quota.resetTime) : undefined
        rows.push({
          label: agLabel(m.name ?? m.id),
          percentUsed: Math.max(0, Math.min(100, (1 - quota.remainingFraction) * 100)),
          resetsAt: reset !== undefined && !Number.isNaN(reset) ? reset : undefined,
        })
      }
      setAgQuota(rows)
    } catch {}
  }

  // the server reports a new window only on the next poll, so a passed reset reads 0 — 2026-10-11
  const limits = createMemo(() => {
    const t = now()
    const u = usage()
    if (!u) return []
    return KINDS.flatMap(kind => {
      const w = u[kind]
      if (!w || typeof w.percent !== "number") return []
      const reset = typeof w.resetsAt === "number" ? w.resetsAt : w.resetsAt ? Date.parse(w.resetsAt) : undefined
      return [{ kind, percentUsed: reset !== undefined && reset <= t ? 0 : w.percent, resetsAt: reset }]
    })
  })

  const antigravity = createMemo(() => {
    const t = now()
    return agQuota().map(r => ({ ...r, percentUsed: r.resetsAt !== undefined && r.resetsAt <= t ? 0 : r.percentUsed }))
  })

  function resetIn(at: string | number | undefined, t: number, short = false) {
    if (at === undefined) return ""
    const ms = typeof at === "number" ? at : Date.parse(at)
    if (Number.isNaN(ms)) return ""
    const m = Math.max(0, Math.round((ms - t) / 60000))
    const s = tr()
    if (m >= 1440) return `${Math.floor(m / 1440)}${s.day}${short ? "" : ` ${Math.floor((m % 1440) / 60)}${s.hour}`}`
    return m >= 60 ? `${Math.floor(m / 60)}${s.hour}${short ? "" : ` ${m % 60}${s.min}`}` : `${m}${s.min}`
  }
  const shortName = (kind: Kind) => ({ rolling: `5${tr().hour}`, weekly: `7${tr().day}`, monthly: tr().month })[kind]

  function shownDraft() {
    const d = mem.draft
    if (d.isSet) return d
    const reset = usage()?.rolling?.resetsAt
    const at = reset === undefined ? undefined : typeof reset === "number" ? reset : Date.parse(reset)
    const base = at !== undefined && !Number.isNaN(at) ? at + 60000 : now() + 3600000
    const t = new Date(Math.ceil(base / 300000) * 300000)
    return { h: t.getHours(), m: t.getMinutes(), isSet: false }
  }

  function nudge(part: "h" | "m", dir: number) {
    const d = shownDraft()
    const next = part === "h" ? { ...d, h: wrap(d.h + dir, 24) } : { ...d, m: wrap(d.m + dir * 5, 60) }
    setMem(s => {
      s.draft = { ...next, isSet: true }
    })
  }

  function arm(sessionID: string) {
    const d = shownDraft()
    const at = nextAt(d.h, d.m, Date.now())
    setMem(s => {
      s.timer = { ...s.timer, at, sessionID }
    })
    ui.toast.show({ message: tr().armed(`${two(d.h)}:${two(d.m)}`), variant: "info" })
  }

  async function editText() {
    const v = await ui.dialog.prompt({ title: tr().textTitle, value: mem.timer.text || tr().defaultText })
    if (v === undefined) return
    setMem(s => {
      s.timer = { ...s.timer, text: v }
    })
  }

  async function send(sessionID: string, text: string) {
    try {
      // the server prompts with the session's stored model, not the one picked in the TUI — 2026-10-11
      const cur = ui.model.current()
      const had = data.session.get(sessionID)?.model
      if (cur && (had?.id !== cur.modelID || had?.providerID !== cur.providerID || had?.variant !== cur.variant)) {
        await client.session.switchModel({ sessionID, model: { id: cur.modelID, providerID: cur.providerID, variant: cur.variant } })
      }
      await client.session.prompt({ sessionID, text })
    } catch {
      ui.toast.show({ message: tr().sendFailed, variant: "error" })
    }
  }

  // home dir pick is plugin-local: no client call moves the launch directory — 2026-11-03
  function homeDir() {
    try {
      return mem.dir || data.location.default().directory
    } catch {
      return mem.dir || context.location?.directory || process.cwd()
    }
  }

  async function fire(sessionID: string, text: string) {
    if (sessionID) return send(sessionID, text)
    try {
      const cur = ui.model.current()
      const info = await client.session.create({
        location: { directory: homeDir() },
        model: cur && { id: cur.modelID, providerID: cur.providerID, variant: cur.variant },
      })
      await send(info.id, text)
      ui.router.navigate({ type: "session", sessionID: info.id })
    } catch {
      ui.toast.show({ message: tr().sendFailed, variant: "error" })
    }
  }

  function cycleVariant(dir: number) {
    const cur = ui.model.current()
    const list = cur?.providerID === "antigravity" ? AG_EFFORTS : ui.model.variant.list()
    const options: (string | undefined)[] = [undefined, ...list]
    const i = options.indexOf(cur?.variant)
    ui.model.variant.set(options[wrap(i + dir, options.length)])
  }

  function modelLabel(id: string, providerID: string) {
    const m = data.location.model.list()?.find(x => x.providerID === providerID && (x.id === id || x.modelID === id))
    return m?.name ?? id
  }

  function modelName() {
    const cur = ui.model.current()
    return cur ? modelLabel(cur.modelID, cur.providerID) : "…"
  }

  async function selfUpdate(quiet = false) {
    const v = mem.latest
    try {
      const [code, manifest, scene, prompts, ...media] = await Promise.all([
        fromMain("opencode/tui.tsx"),
        fromMain("plugin/.claude-plugin/plugin.json"),
        fromMain("plugin/hooks/dance.ts"),
        fromMain("plugin/hooks/alerts.ts"),
        ...ASSETS.map(name => fromMain(`plugin/assets/${name}`)),
      ])
      if (!code.ok || !manifest.ok) throw new Error(`HTTP ${code.status}/${manifest.status}`)
      const src = await code.text()
      const json = await manifest.text()
      const dance = scene.ok ? await scene.text() : ""
      const alerts = prompts.ok ? await prompts.text() : ""
      if (src.length < 1000 || !src.includes("Plugin.define") || JSON.parse(json).version !== v) throw new Error("bad download")
      // tui.tsx last: its write is what hot-reloads, and the reload must read the new plugin.json — 2026-11-05
      const files: [string, string | Uint8Array][] = [["plugin.json", json], ["tui.tsx", src]]
      if (dance.includes("danceCells")) files.unshift(["dance.ts", dance])
      if (alerts.includes("JUDGE_PROMPT")) files.unshift(["alerts.ts", alerts])
      // a sound not on main yet answers 404 and is simply skipped — 2026-12-11
      for (const [i, r] of media.entries()) if (r.ok) files.unshift([path.join("assets", ASSETS[i]!), new Uint8Array(await r.arrayBuffer())])
      mkdirSync(path.join(here, "assets"), { recursive: true })
      for (const [name, body] of files) {
        const target = path.join(here, name)
        writeFileSync(`${target}.tmp`, body)
        renameSync(`${target}.tmp`, target)
      }
      setMem(s => {
        s.latest = ""
      })
      if (!quiet) ui.toast.show({ message: tr().updateDone(v), variant: "success" })
    } catch {
      if (!quiet) ui.toast.show({ message: tr().updateFailed, variant: "error" })
    }
  }

  let silentFor = ""
  async function checkVersion() {
    const r = await fromMain("plugin/.claude-plugin/plugin.json")
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const v = ((await r.json()) as { version?: unknown }).version
    if (typeof v !== "string" || !newerThan(v, version)) return ""
    setMem(s => void (s.latest = v))
    // silent update wins over the notice, once per found version — 2026-11-05
    if (pref("silentUpdate") && silentFor !== v) {
      silentFor = v
      void selfUpdate(true)
    }
    return v
  }
  void checkVersion().catch(() => undefined)

  async function recheckVersion() {
    try {
      const v = await checkVersion()
      ui.toast.show({ message: v ? `✦ ${tr().updateAvail} v${v}` : tr().upToDate(version), variant: v ? "info" : "success" })
    } catch {
      ui.toast.show({ message: tr().checkFailed, variant: "error" })
    }
  }

  // ↶: the newest other top-level session in the same folder — 2026-11-05
  async function lastSession(current?: string) {
    try {
      const directory = (current && data.session.get(current)?.location.directory) || homeDir()
      const r = await client.session.list({ parentID: null, archived: false, directory, order: "desc", limit: 20 })
      const prev = r.data
        .filter(s => s.id !== current && !s.parentID && !s.time.archived)
        .toSorted((a, b) => b.time.updated - a.time.updated)[0]
      if (!prev) return ui.toast.show({ message: tr().noLastSession, variant: "info" })
      ui.router.navigate({ type: "session", sessionID: prev.id })
    } catch {
      ui.toast.show({ message: tr().noLastSession, variant: "error" })
    }
  }

  // the scene is plugin/hooks/dance.ts copied beside this file; an older install without it just never dances — 2026-11-05
  type Scene = { DANCE_MS: number; danceCells(w: number, rows: number, t: number, word?: string, head?: unknown): string }
  let scene: Scene | undefined
  // by absolute URL: opencode loads this file from a copy, so "./dance.ts" resolves elsewhere — 2026-11-05
  void import(pathToFileURL(path.join(here, "dance.ts")).href)
    .then(m => (scene = m as Scene))
    .catch(() => undefined)
  const [danceAt, setDanceAt] = createSignal(0)
  const [danceNow, setDanceNow] = createSignal(0)
  let danceTimer: ReturnType<typeof setInterval> | undefined
  function startDance() {
    if (!scene || danceAt()) return
    const at = Date.now()
    setDanceAt(at)
    setDanceNow(at)
    danceTimer = setInterval(() => {
      const t = Date.now()
      if (t - at >= (scene?.DANCE_MS ?? 0)) {
        clearInterval(danceTimer)
        danceTimer = undefined
        return setDanceAt(0)
      }
      setDanceNow(t)
    }, DANCE_FRAME_MS)
  }
  const DEF = 0x01000000
  const hex = (n: number) => (n >= DEF ? undefined : `#${n.toString(16).padStart(6, "0")}`)
  type Run = { text: string; fg?: string; bg?: string }
  function danceRows(w: number, rows: number) {
    if (!scene) return [] as Run[][]
    const toRgb = (h: string) => parseInt(h.slice(1), 16)
    const head = {
      name: NAME,
      colors: hues.map(toRgb),
      tail: `  v${version}`,
      update: hasUpdate() ? `✦ ${tr().updateAvail} v${mem.latest}`.slice(0, Math.max(1, w - 2)) : "",
      border: toRgb(hues[0]!),
    }
    const buf = Buffer.from(scene.danceCells(w, rows, (danceNow() - danceAt()) / 1000, tr().boom, head), "base64")
    const out: Run[][] = []
    for (let r = 0; r < rows; r++) {
      const line: Run[] = []
      for (let c = 0; c < w; c++) {
        const i = (r * w + c) * 12
        const cp = buf.readUInt32LE(i)
        const fg = hex(buf.readUInt32LE(i + 4))
        const bg = hex(buf.readUInt32LE(i + 8))
        const ch = String.fromCodePoint(cp || 0x20)
        const last = line[line.length - 1]
        if (last && last.fg === fg && last.bg === bg) last.text += ch
        else line.push({ text: ch, fg, bg })
      }
      out.push(line)
    }
    return out
  }

  // the mtime in the URL: a reloaded tui.tsx must not get the module cached before an update — 2026-12-11
  let alerts: Alerts | undefined
  // a 3.5.1 self-update brought only tui.tsx: the helper files it lacks come from main once — 2026-12-11
  async function fetchMissing() {
    const want: [string, string][] = [
      ["alerts.ts", "plugin/hooks/alerts.ts"],
      ...ASSETS.filter(n => !/^(?:done|question|error|limit)\.mp3$/.test(n)).map((n): [string, string] => [path.join("assets", n), `plugin/assets/${n}`]),
    ]
    for (const [name, from] of want) {
      const target = path.join(here, name)
      if (existsSync(target)) continue
      const r = await fromMain(from)
      if (!r.ok) continue
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(`${target}.tmp`, new Uint8Array(await r.arrayBuffer()))
      renameSync(`${target}.tmp`, target)
    }
  }
  void fetchMissing()
    .catch(() => undefined)
    .then(() => {
      const file = path.join(here, "alerts.ts")
      return import(`${pathToFileURL(file).href}?t=${statSync(file).mtimeMs}`)
    })
    .then(m => (alerts = m as Alerts))
    .catch(() => undefined)

  let rungAt = 0
  let previewTimer: ReturnType<typeof setTimeout> | undefined
  const assets = path.join(here, "assets")
  // a kind without its own file yet borrows the cache alert's sound, as on the Claude Code side — 2026-12-11
  function soundFile(kind: RingKind) {
    const own = path.join(assets, `${kind}.mp3`)
    const shared = path.join(assets, "cache-alert.mp3")
    return existsSync(own) ? own : existsSync(shared) ? shared : ""
  }
  // an empty message = the sound alone — 2026-12-11
  function chime(kind: RingKind, volume: number, message: string) {
    const a = alerts
    const file = volume > 0 ? soundFile(kind) : ""
    if (!a || (!file && !message)) {
      if (message) ui.toast.show({ message, variant: kind === "done" ? "success" : kind === "question" ? "info" : "error" })
      return
    }
    const title = message ? ALERT_TITLE : ""
    const icon = path.join(assets, "icon.png")
    const isWin = process.platform === "win32"
    const argv = isWin
      ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", a.ALERT_PS]
      : ["sh", "-c", a.ALERT_SH, "sh", file, String(volume), String(volume / 100), title, message, icon, ""]
    // the toast's click: focus.exe finds this process's console tab, the same as for claude — 2026-12-11
    const env = isWin
      ? {
          ...process.env,
          PB_SOUND: file ? encodeURI(`file:///${file.replace(/\\/g, "/")}`) : "",
          PB_VOLUME: String(volume / 100),
          PB_TITLE: title,
          PB_BODY: a.xml(message),
          PB_ICON: icon,
          PB_FOCUS: path.join(assets, "focus.cs"),
          PB_EXE: path.join(assets, "ClauDiscobombulating-focus.exe"),
          PB_LINK: "",
        }
      : process.env
    try {
      const p = spawn(argv[0]!, argv.slice(1), { env, windowsHide: true, stdio: "ignore" })
      const kill = setTimeout(() => p.kill(), 20000)
      p.on("error", () => clearTimeout(kill))
      p.on("close", () => clearTimeout(kill))
    } catch {}
  }
  function ring(kind: RingKind) {
    if (!ringOn(kind)) return
    const t = Date.now()
    if (t - rungAt < RING_GAP_MS) return
    rungAt = t
    const text = { done: tr().ringDone, question: tr().ringQuestion, error: tr().ringError, limit: tr().ringLimit }[kind]
    chime(kind, pref(`${kind}Vol`), text)
  }
  function nudgeVolume(keys: VolumeKey[], kind: RingKind, dir: number) {
    const volume = clamp(Math.max(...keys.map(k => pref(k))) + dir * VOLUME_STEP, 0, 100)
    void setPrefs(d => {
      for (const k of keys) d[k] = volume
    })
    if (previewTimer) clearTimeout(previewTimer)
    previewTimer = setTimeout(() => chime(kind, volume, ""), 400)
  }
  function nudgeSmartFrom(dir: number) {
    const v = clamp((Math.round(pref("smartFrom") / SMART_STEP) + dir) * SMART_STEP, SMART_STEP, 950000)
    void setPrefs(d => void (d.smartFrom = v))
  }

  // sessions this TUI shows: the open one and its tabs; another TUI on the same server rings for its own — 2026-12-11
  function isMine(sessionID: string) {
    const root = data.session.root(sessionID)
    const r = ui.router.current()
    if (r.type === "session" && data.session.root(r.sessionID) === root) return true
    try {
      return ui.tabs.enabled() && ui.tabs.list().some(x => x.sessionID === root)
    } catch {
      return false
    }
  }

  const turnSeq = new Map<string, number>()
  // a compaction is an execution too: its end is no answer, and smart compact would ring done twice — 2026-12-11
  const compacting = new Set<string>()
  const smartAt = new Map<string, number>()
  const bump = (sessionID: string) => turnSeq.set(sessionID, (turnSeq.get(sessionID) ?? 0) + 1).get(sessionID)!

  async function lastAnswer(sessionID: string) {
    const find = () => data.session.message.list(sessionID).findLast(m => m.type === "assistant")
    let m = find()
    if (!m) {
      await data.session.message.sync(sessionID).catch(() => undefined)
      m = find()
    }
    return m?.type === "assistant" ? m : undefined
  }

  async function turnKind(sessionID: string, answer: string, model?: { id: string; providerID: string; variant?: string }): Promise<TurnKind> {
    if (!answer.trim()) return "waiting"
    const kids = data.session.list().filter(s => s.id !== sessionID && data.session.root(s.id) === sessionID && data.session.status(s.id) === "running")
    const jobs = data.job.list(sessionID)
    if (kids.length || jobs.some(j => j.kind !== "shell")) return "waiting"
    const running = jobs.map(j => (j.kind === "shell" ? j.command : (j.title ?? j.kind)))
    if (!alerts) return /\?["»)\s]*$/.test(answer.trim()) ? "question" : "final"
    const prompt = alerts.kindPrompt(answer, running)
    // no model = opencode's small model; a setup with none answers "no supported model", so the session's own — 2026-12-11
    const r =
      (await withTimeout(client.experimental.generate.text({ prompt }), KIND_TIMEOUT_MS).catch(() => undefined)) ??
      (model ? await withTimeout(client.experimental.generate.text({ prompt, model }), KIND_TIMEOUT_MS).catch(() => undefined) : undefined)
    return (r ? alerts.parseKind(r.text) : undefined) ?? alerts.guessKind(answer, running.length)
  }

  async function smartCompact(sessionID: string, seq: number) {
    const judge = alerts
    if (!judge) return
    smartAt.set(sessionID, Date.now())
    const ask = () => client.session.generate({ sessionID, prompt: judge.JUDGE_PROMPT }).then(r => r.text, () => undefined)
    let said = await ask()
    if (said !== undefined && !said.trim()) said = await ask()
    // an empty or failed check does not cost the 15 minutes — 2026-12-11
    if (!said?.trim()) return void smartAt.set(sessionID, 0)
    const isSame = () => turnSeq.get(sessionID) === seq && data.session.status(sessionID) !== "running"
    if (!judge.isTrue(said)) {
      if (isSame()) ui.toast.show({ message: tr().smartNotYet, variant: "info" })
      return
    }
    if (!isSame() || !pref("smart")) return
    ui.toast.show({ message: tr().smartCompact, variant: "info" })
    await client.session.compact({ sessionID }).catch(() => undefined)
  }

  async function afterTurn(sessionID: string) {
    if (compacting.has(sessionID) || data.session.root(sessionID) !== sessionID || !isMine(sessionID)) return
    const seq = turnSeq.get(sessionID) ?? 0
    const m = await lastAnswer(sessionID)
    const isSmart =
      pref("smart") && !!alerts && contextTokens(m?.tokens) >= pref("smartFrom") && Date.now() - (smartAt.get(sessionID) ?? 0) >= SMART_GAP_MS
    if (!isSmart && !ringOn("done") && !ringOn("question")) return
    const answer = m?.content.flatMap(c => (c.type === "text" ? [c.text] : [])).join("\n") ?? ""
    const kind = await turnKind(sessionID, answer, m?.model)
    await sleep(300)
    if (turnSeq.get(sessionID) !== seq || data.session.status(sessionID) === "running" || kind === "waiting") return
    if (kind === "question") return ring("question")
    ring("done")
    if (isSmart) await smartCompact(sessionID, seq)
  }

  function afterFail(sessionID: string, error: { type: string; message: string; status?: number }) {
    if (data.session.root(sessionID) !== sessionID || !isMine(sessionID)) return
    const isLimit = error.status === 429 || /rate.?limit|quota|billing|credit/i.test(error.type) || (alerts?.isLimit("", error.message) ?? false)
    ring(isLimit ? "limit" : "error")
  }

  // a question the person answers at once (or a rule approves) rings nothing — 2026-12-11
  function askLater(sessionID: string, isOpen: () => boolean | undefined) {
    if (!isMine(sessionID)) return
    setTimeout(() => {
      if (isOpen() !== false) ring("question")
    }, ASK_DELAY_MS)
  }

  const unsubscribe = [
    data.on("session.execution.started", e => {
      compacting.delete(e.data.sessionID)
      bump(e.data.sessionID)
    }),
    data.on("session.compaction.started", e => void compacting.add(e.data.sessionID)),
    data.on("session.execution.succeeded", e => void afterTurn(e.data.sessionID).catch(() => undefined)),
    data.on("session.execution.failed", e => afterFail(e.data.sessionID, e.data.error)),
    data.on("permission.asked", e =>
      askLater(e.data.sessionID, () => data.session.permission.list(e.data.sessionID)?.some(x => x.id === e.data.id)),
    ),
    data.on("form.created", e => askLater(e.data.form.sessionID, () => data.session.form.list(e.data.form.sessionID)?.some(x => x.id === e.data.form.id))),
  ]

  // once per install: two questions, as on the Claude Code side — 2026-12-11
  let introAfter = Date.now() + INTRO_WAIT_MS
  let isAsking = false
  async function maybeIntro(t: number) {
    if (isAsking || t < introAfter || pref("intro") === INTRO) return
    const r = ui.router.current()
    if (r.type !== "session" && r.type !== "home") return
    if (r.type === "session" && data.session.status(r.sessionID) === "running") return
    isAsking = true
    // claimed first: a second TUI open on the same store must not ask too — 2026-12-11
    await setPrefs(d => void (d.intro = INTRO))
    try {
      const label = { confirm: tr().introYes, cancel: tr().introNo }
      const smart = await ui.dialog.confirm({ title: "Smart autocompact", message: tr().introSmart, label })
      await setPrefs(d => void (d.smart = smart === true))
      const bell = await ui.dialog.confirm({ title: tr().grpAlerts, message: tr().introBell, label })
      const on = bell === true
      await setPrefs(d => {
        d.done = on
        d.question = on
        d.error = on
        d.limit = on
      })
    } finally {
      isAsking = false
    }
  }

  let polled = 0
  let seenAt = Date.now()
  let triedAt = 0
  let triedCols = -1
  let tries = 0
  // opentui's own view of the terminal beats process.stdout, which bun may leave undefined — 2026-10-12
  let termCols = process.stdout.columns ?? 0
  let termRows = process.stdout.rows ?? 30
  function tick() {
    const t = Date.now()
    setNow(t)
    if (t - polled >= USAGE_EVERY_MS) {
      polled = t
      void pollUsage()
    }
    void maybeIntro(t).catch(() => undefined)
    const timer = mem.timer
    if (timer.at && t >= timer.at) {
      setMem(s => {
        s.timer = { ...s.timer, at: 0 }
        s.draft = { ...s.draft, isSet: false }
      })
      void fire(timer.sessionID, timer.text || tr().defaultText)
    }
    const cols = termCols
    // a terminal takes a resize only from the app's own stdout, and only the panel proves it landed — 2026-10-12
    if (cols !== triedCols) {
      triedCols = cols
      tries = 0
    }
    try {
      const route = ui.router.current()?.type
      const wantsPanel = route === "home" || route === "session"
      if (wantsPanel && cols > 0 && cols < WIDEN_MAX && t - seenAt > SEEN_FRESH_MS && tries < WIDEN_TRIES && t - triedAt >= WIDEN_EVERY_MS) {
        tries++
        triedAt = t
        const target = Math.min(WIDEN_MAX, Math.max(cols + WIDEN_STEP, SIDEBAR_FROM + 2))
        process.stdout.write(`\x1b[8;${termRows};${target}t`)
      }
    } catch {}
  }
  tick()
  const every = setInterval(tick, 1000)

  let lastWheel = 0
  function wheel(e: { scroll?: { direction: string }; stopPropagation(): void }, step: (dir: number) => void) {
    if (!e.scroll) return
    e.stopPropagation()
    const t = Date.now()
    // a notch can arrive as a burst of events — 2026-10-11
    if (t - lastWheel < WHEEL_GAP_MS) return
    lastWheel = t
    step(e.scroll.direction === "up" ? 1 : -1)
  }

  const Click = (p: { label: string; fg?: unknown; bold?: boolean; onClick: () => void; onScroll?: (dir: number) => void }) => {
    const [hot, setHot] = createSignal(false)
    const color = (p.fg ?? theme.text.base) as never
    return (
      <text
        fg={hot() ? INVERSE_FG : color}
        bg={hot() ? color : undefined}
        onMouseUp={() => p.onClick()}
        onMouseOver={() => setHot(true)}
        onMouseOut={() => setHot(false)}
        onMouseScroll={e => p.onScroll && wheel(e, p.onScroll)}
      >
        {p.bold ? <b>{p.label}</b> : p.label}
      </text>
    )
  }

  const Card = (p: { label: string; fg: string; width?: number; basis?: number; onClick: () => void }) => {
    const [hot, setHot] = createSignal(false)
    return (
      <box
        border
        borderStyle="rounded"
        borderColor={p.fg}
        width={p.width}
        flexGrow={p.width ? 0 : 1}
        flexBasis={p.width ?? p.basis ?? 0}
        alignItems="center"
        backgroundColor={hot() ? p.fg : undefined}
        onMouseUp={() => p.onClick()}
        onMouseOver={() => setHot(true)}
        onMouseOut={() => setHot(false)}
      >
        <text fg={hot() ? INVERSE_FG : p.fg}>{p.label}</text>
      </box>
    )
  }

  function Section(p: { sessionID?: string }) {
    const sid = () => p.sessionID ?? ""
    // the panel is up while this runs: a heartbeat the widen reads as its silence — 2026-10-12
    onMount(() => {
      seenAt = Date.now()
      const beat = setInterval(() => (seenAt = Date.now()), 1000)
      onCleanup(() => clearInterval(beat))
    })
    const variants = createMemo(() => {
      const list = ui.model.variant.list()
      return ui.model.current()?.providerID === "antigravity" ? list.filter(v => AG_EFFORTS.includes(v)) : list
    })
    const variant = createMemo(() => ui.model.current()?.variant)
    const hue = createMemo(() => effortHue(variant()) ?? theme.border.base)
    const chord = createMemo(() => keymap.shortcuts("variant.cycle")[0])
    // a variant picked for another model is not valid here; keep the nearest of the three — 2026-11-09
    createEffect(() => {
      const cur = ui.model.current()
      if (cur?.providerID !== "antigravity" || !cur.variant || AG_EFFORTS.includes(cur.variant)) return
      ui.model.variant.set(/^(none|minimal)$/.test(cur.variant) ? "low" : "high")
    })
    const draft = createMemo(() => shownDraft())
    const armed = () => mem.timer.at > 0
    const fireAt = () => (armed() ? mem.timer.at : nextAt(draft().h, draft().m, now()))
    const [width, setWidth] = createSignal(0)
    const [fill, setFill] = createSignal(0)
    const [agentCount, setAgentCount] = createSignal(0)
    const [hoverH, setHoverH] = createSignal(false)
    const [hoverM, setHoverM] = createSignal(false)
    const [hoverPill, setHoverPill] = createSignal(false)
    const [hoverGear, setHoverGear] = createSignal(false)
    const [hoverModel, setHoverModel] = createSignal(false)
    const [hoverField, setHoverField] = createSignal(false)
    const [hoverSend, setHoverSend] = createSignal(false)
    const [hoverPrev, setHoverPrev] = createSignal(false)
    const [hoverNext, setHoverNext] = createSignal(false)
    // the scene keeps the height the panel had when the name was pressed — 2026-11-05
    let stageRows = STAGE_MIN_ROWS
    createEffect(() => {
      if (danceAt() && rootEl) stageRows = Math.max(stageRows, rootEl.height)
    })
    const dims = useTerminalDimensions()
    let rootEl: Renderable | undefined
    let spacerEl: Renderable | undefined
    const timerW = () => (width() > 0 ? width() : 37)
    const isBig = () => timerW() >= BIG_TIMER_COLS
    const hh = () => (armed() ? new Date(mem.timer.at).getHours() : draft().h)
    const mm = () => (armed() ? new Date(mem.timer.at).getMinutes() : draft().m)
    const digitColor = () => (armed() ? YELLOW : theme.text.base)
    const pillText = () => (armed() ? tr().cancelBtn : tr().sendBtn)
    const pillColor = () => (armed() ? theme.text.muted : GREEN)
    const pillBg = () => (armed() ? "#2a2a34" : "#173d30")
    const pillHoverBg = () => (armed() ? "#3a3a48" : "#22543f")
    const pillPress = () => (armed() ? setMem(s => void (s.timer = { ...s.timer, at: 0 })) : arm(sid()))
    const countdown = () => `${tr().via} ${resetIn(new Date(fireAt()).toISOString(), now())}`
    const fieldW = () => Math.max(1, timerW() - 4)
    // left leaves room for "✎ " and the field's border+padding, right for "  ⏎" — 2026-11-03
    const text = () => {
      const max = Math.max(4, fieldW() - 10)
      const s = (mem.timer.text || tr().defaultText).split("\n")[0]!
      return cells(s) > max ? `${s.slice(0, max - 1)}…` : s
    }
    // 2 cols each side, less only when the pane is too narrow for them — 2026-11-03
    const pillW = () => Math.max(1, Math.min(Math.max(cells(pillText()), cells(countdown())) + 4, timerW() - 4 - 17 - 2))
    const centre = (s: string, w: number) => fit(" ".repeat(Math.max(0, Math.floor((w - cells(s)) / 2))) + s, w)
    // the sidebar slot is scrollbox content: the root needs a height before a flex spacer can grow — 2026-11-03
    function measure() {
      const el = rootEl
      if (!el) return
      setWidth(el.width)
      if (agentCount() === 0) return setFill(0)
      let parent: Renderable | null = el.parent
      while (parent && !("scrollHeight" in parent)) parent = parent.parent
      if (!parent) return setFill(0)
      const pane = parent as Renderable & { screenY: number; height: number; scrollTop?: number }
      const natural = el.height - (spacerEl?.height ?? 0)
      // scroll offset cancels out: pin to the content bottom, not the visibly scrolled one — 2026-11-03
      const top = el.screenY - pane.screenY + (pane.scrollTop ?? 0)
      setFill(Math.max(0, pane.height - top - natural))
    }
    createEffect(() => {
      agentCount()
      dims().height
      measure()
    })
    return (
      <box ref={r => (rootEl = r)} onSizeChange={measure} minHeight={fill() || undefined} gap={1}>
        <Show when={!danceAt()} fallback={<Stage width={timerW()} height={Math.max(STAGE_MIN_ROWS, Math.min(60, stageRows))} />}>
          <box border borderStyle="rounded" borderColor={hues[0]} alignItems="center">
            <box flexDirection="row" paddingRight={4}>
              <text onMouseUp={startDance}>
                <b>
                  <For each={[...NAME]}>{(ch, k) => <span style={{ fg: hues[k()] }}>{ch}</span>}</For>
                </b>
              </text>
              <text fg={theme.text.muted}>{"  "}</text>
              <text fg={theme.text.muted} onMouseUp={() => void recheckVersion()}>{`v${version}`}</text>
            </box>
            <Show when={hasUpdate()}>
              <Click label={`✦ ${tr().updateAvail} v${mem.latest}`} fg={YELLOW} onClick={() => void selfUpdate()} />
            </Show>
            {/* gear ink overflows right of its engine cell: 2-cell bg + right half cap centres it — 2026-11-07 */}
            <box
              position="absolute"
              top={0}
              right={0}
              onMouseUp={() => setShowSettings(v => !v)}
              onMouseOver={() => setHoverGear(true)}
              onMouseOut={() => setHoverGear(false)}
            >
              <text>
                <span>{" "}</span>
                <span style={{ fg: "#9a9aab", bg: hoverGear() ? GEAR_LIT : undefined }}>{"⚙ "}</span>
                <span style={{ fg: GEAR_LIT }}>{hoverGear() ? "▌" : " "}</span>
              </text>
            </box>
          </box>

          <Show when={!showSettings()} fallback={<Settings />}>
            <box
              border
              borderStyle="rounded"
              borderColor={armed() ? YELLOW : theme.border.base}
              title={` ${tr().timer} `}
              titleColor={theme.text.muted}
              paddingX={1}
              height={isBig() ? TIMER_ROWS + 2 : TIMER_ROWS}
            >
              <box flexDirection="row" justifyContent="space-between">
                <box flexDirection="row">
                  <Show when={!isBig()}>
                    <text fg={digitColor()}>{"⏰ "}</text>
                  </Show>
                  <box
                    flexDirection="column"
                    onMouseUp={() => !armed() && nudge("h", 1)}
                    onMouseScroll={e => wheel(e, d => nudge("h", d))}
                    onMouseOver={() => setHoverH(true)}
                    onMouseOut={() => setHoverH(false)}
                  >
                    <For each={isBig() ? bigDigits(two(hh())) : [two(hh())]}>
                      {line => (
                        <text fg={!armed() && hoverH() ? DIGIT_HOVER : digitColor()}>
                          <b>{line}</b>
                        </text>
                      )}
                    </For>
                  </box>
                  <Show
                    when={isBig()}
                    fallback={
                      <text fg="#6c6c7c">{":"}</text>
                    }
                  >
                    <box flexDirection="column">
                      <text fg="#6c6c7c">{"   "}</text>
                      <text fg="#6c6c7c">{" ▀ "}</text>
                      <text fg="#6c6c7c">{" ▀ "}</text>
                    </box>
                  </Show>
                  <box
                    flexDirection="column"
                    onMouseUp={() => !armed() && nudge("m", 1)}
                    onMouseScroll={e => wheel(e, d => nudge("m", d))}
                    onMouseOver={() => setHoverM(true)}
                    onMouseOut={() => setHoverM(false)}
                  >
                    <For each={isBig() ? bigDigits(two(mm())) : [two(mm())]}>
                      {line => (
                        <text fg={!armed() && hoverM() ? DIGIT_HOVER : digitColor()}>
                          <b>{line}</b>
                        </text>
                      )}
                    </For>
                  </box>
                </box>
                <Show
                  when={isBig()}
                  fallback={
                    <box
                      backgroundColor={hoverPill() ? pillHoverBg() : pillBg()}
                      paddingX={1}
                      onMouseUp={pillPress}
                      onMouseOver={() => setHoverPill(true)}
                      onMouseOut={() => setHoverPill(false)}
                    >
                      <text fg={pillColor()}>
                        <b>{pillText()}</b>
                      </text>
                    </box>
                  }
                >
                  <box
                    flexDirection="column"
                    width={pillW()}
                    onMouseUp={pillPress}
                    onMouseOver={() => setHoverPill(true)}
                    onMouseOut={() => setHoverPill(false)}
                  >
                    <text fg={hoverPill() ? pillColor() : pillBg()}>{"▁".repeat(pillW())}</text>
                    <text fg={pillColor()} bg={hoverPill() ? pillHoverBg() : pillBg()}>{centre(pillText(), pillW())}</text>
                    <text fg={pillColor()} bg={hoverPill() ? pillHoverBg() : pillBg()}>{centre(countdown(), pillW())}</text>
                    <text fg={hoverPill() ? pillColor() : pillBg()}>{"▔".repeat(pillW())}</text>
                  </box>
                </Show>
              </box>
              <Show when={!isBig()}>
                {/* 3 cols = "⏰ ": countdown starts under the digits — 2026-10-30 */}
                <box paddingLeft={3}>
                  <text fg={theme.text.muted}>{countdown()}</text>
                </box>
              </Show>
              <Show
                when={armed()}
                fallback={
                  <box
                    border
                    borderStyle="rounded"
                    borderColor={hoverField() ? GREEN : theme.text.muted}
                    backgroundColor={hoverField() ? "#22222c" : "#1c1c24"}
                    width={fieldW()}
                    paddingX={1}
                    flexDirection="row"
                    justifyContent="space-between"
                    onMouseUp={() => void editText()}
                    onMouseOver={() => setHoverField(true)}
                    onMouseOut={() => setHoverField(false)}
                  >
                    <text fg={theme.text.base}>{`✎ ${text()}`}</text>
                    <box
                      paddingLeft={2}
                      backgroundColor={hoverSend() ? GREEN : undefined}
                      onMouseUp={e => (e.stopPropagation(), arm(sid()))}
                      onMouseOver={() => setHoverSend(true)}
                      onMouseOut={() => setHoverSend(false)}
                    >
                      <text fg={hoverSend() ? INVERSE_FG : GREEN} bg={hoverSend() ? GREEN : undefined}>{"⏎"}</text>
                    </box>
                  </box>
                }
              >
                <box
                  border
                  borderStyle="rounded"
                  borderColor={theme.border.base}
                  backgroundColor="#1c1c24"
                  width={fieldW()}
                  paddingX={1}
                >
                  <text fg={theme.text.muted}>{`✎ ${text()}`}</text>
                </box>
              </Show>
            </box>

            {/* 13 + 3 + 11 + 10 = 37 with no gaps, as the Claude pane packs them; ↶ touches Sessions — 2026-11-05 */}
            <box flexDirection="row">
              <Card label="☰ Sessions" fg={PURPLE} width={p.sessionID ? 13 : undefined} onClick={() => keymap.dispatch("session.list")} />
              <Card label="↶" fg={PURPLE} width={p.sessionID ? 3 : 5} onClick={() => void lastSession(p.sessionID)} />
              <Show when={p.sessionID}>
                <Card label="⇊ Compact" fg={BLUE} basis={11} onClick={() => keymap.dispatch("session.compact")} />
                <Card label="⟲ Resume" fg={GREEN} basis={10} onClick={() => void send(sid(), RESUME_TEXT)} />
              </Show>
            </box>

            <box>
              <box
                border
                borderStyle="rounded"
                borderColor={CYAN}
                title={` ${tr().model} `}
                titleColor={theme.text.muted}
                onMouseUp={() => keymap.dispatch("model.list")}
                onMouseOver={() => setHoverModel(true)}
                onMouseOut={() => setHoverModel(false)}
              >
                <box flexDirection="row" justifyContent="space-between" paddingX={1} flexGrow={1} backgroundColor={hoverModel() ? CYAN : undefined}>
                  <text fg={hoverModel() ? INVERSE_FG : theme.text.base}>
                    <b>{modelName()}</b>
                  </text>
                  <text fg={hoverModel() ? INVERSE_FG : CYAN}>▾</text>
                </box>
              </box>
              <Show when={variants().length > 0}>
                <box
                  border
                  borderStyle="rounded"
                  borderColor={hue()}
                  title=" Effort "
                  titleColor={theme.text.muted}
                  bottomTitle={chord() ? ` ${chord()} ${tr().effortHint} ` : undefined}
                  bottomTitleAlignment="right"
                  paddingRight={1}
                  flexDirection="row"
                  justifyContent="space-between"
                  onMouseScroll={e => wheel(e, cycleVariant)}
                >
                  <box flexDirection="row">
                    <box
                      paddingX={1}
                      backgroundColor={hoverPrev() ? theme.text.muted : undefined}
                      onMouseUp={() => cycleVariant(-1)}
                      onMouseOver={() => setHoverPrev(true)}
                      onMouseOut={() => setHoverPrev(false)}
                    >
                      <text fg={hoverPrev() ? INVERSE_FG : theme.text.muted}>◀</text>
                    </box>
                    <box paddingX={1}>
                      <text fg={hue()}>
                        <b>{variant() ?? "default"}</b>
                      </text>
                    </box>
                    <box
                      paddingX={1}
                      backgroundColor={hoverNext() ? theme.text.muted : undefined}
                      onMouseUp={() => cycleVariant(1)}
                      onMouseOver={() => setHoverNext(true)}
                      onMouseOut={() => setHoverNext(false)}
                    >
                      <text fg={hoverNext() ? INVERSE_FG : theme.text.muted}>▶</text>
                    </box>
                  </box>
                  <text>
                    <For each={variants()}>
                      {(v, k) => {
                        const step = effortStep(v)
                        return (
                          <span style={{ fg: k() <= variants().indexOf(variant() ?? "") ? EFFORT_HUES[step] : theme.border.base }}>
                            {effortBar(k(), variants().length)}
                          </span>
                        )
                      }}
                    </For>
                  </text>
                </box>
              </Show>
            </box>

            <Folder sessionID={p.sessionID} />

            <Show when={agentCount() > 0}>
              <box flexGrow={1} ref={r => (spacerEl = r)} />
            </Show>

            <Show when={p.sessionID}>{sid => <Subagents sessionID={sid()} onCount={setAgentCount} />}</Show>
          </Show>
        </Show>
      </box>
    )
  }

  // the dance takes the panel's own size: the banner is drawn into the scene so the blast covers it — 2026-11-05
  function Stage(p: { width: number; height: number }) {
    const rows = createMemo(() => danceRows(p.width, p.height))
    return (
      <box backgroundColor="#000000" height={p.height}>
        <Index each={rows()}>
          {line => (
            <text>
              <Index each={line()}>{run => <span style={{ fg: run().fg, bg: run().bg }}>{run().text}</span>}</Index>
            </text>
          )}
        </Index>
      </box>
    )
  }

  // groups as on the Claude Code pane, minus what opencode has no use for (99% compact, cache miss) — 2026-12-11
  function Settings() {
    type Row = { id: string; label: () => string; on?: () => boolean; flip?: () => void; value?: () => string; nudge?: (dir: number) => void }
    const flip = (id: "smart" | "updateNotify" | "silentUpdate", label: () => string): Row => ({
      id,
      label,
      on: () => pref(id),
      flip: () => void setPrefs(d => void (d[id] = !pref(id))),
    })
    const bell = (kind: RingKind, label: () => string): Row => ({
      id: kind,
      label,
      on: () => ringOn(kind),
      flip: () => void setPrefs(d => void (d[kind] = !ringOn(kind))),
      value: () => `${pref(`${kind}Vol`)}%`,
      nudge: dir => nudgeVolume([`${kind}Vol`], kind, dir),
    })
    const groups: { id: string; title: () => string; rows: Row[] }[] = [
      {
        id: "compact",
        title: () => "Compact",
        rows: [flip("smart", () => tr().setSmart), { id: "smartFrom", label: () => tr().setSmartFrom, value: () => kTok(pref("smartFrom")), nudge: nudgeSmartFrom }],
      },
      {
        id: "alerts",
        title: () => tr().grpAlerts,
        rows: [
          bell("done", () => tr().setDone),
          bell("question", () => tr().setQuestion),
          bell("error", () => tr().setError),
          bell("limit", () => tr().setLimit),
          {
            id: "allVol",
            label: () => tr().setAllVol,
            value: () => (VOLUMES.every(k => pref(k) === pref("doneVol")) ? `${pref("doneVol")}%` : "≠"),
            nudge: dir => nudgeVolume(VOLUMES, "done", dir),
          },
        ],
      },
      { id: "update", title: () => tr().grpUpdate, rows: [flip("updateNotify", () => tr().setUpdateNotify), flip("silentUpdate", () => tr().setSilentUpdate)] },
    ]
    // label + state are one bar that flips; ◀ ▶ and the wheel move the number — 2026-12-11
    const SettingRow = (p: { row: Row }) => {
      const [lit, setLit] = createSignal(false)
      const hue = () => (p.row.on?.() ? GREEN : theme.text.muted)
      return (
        <box flexDirection="row" onMouseScroll={e => p.row.nudge && wheel(e, p.row.nudge)}>
          <box
            flexDirection="row"
            flexGrow={1}
            justifyContent="space-between"
            paddingLeft={1}
            paddingRight={p.row.nudge ? 0 : 1}
            backgroundColor={lit() && p.row.flip ? hue() : undefined}
            onMouseUp={() => p.row.flip?.()}
            onMouseOver={() => setLit(true)}
            onMouseOut={() => setLit(false)}
          >
            <text fg={lit() && p.row.flip ? INVERSE_FG : p.row.flip ? hue() : theme.text.base}>{p.row.label()}</text>
            <Show when={p.row.on}>
              <text fg={lit() ? INVERSE_FG : hue()}>{p.row.on?.() ? `● ${tr().on}` : `○ ${tr().off}`}</text>
            </Show>
          </box>
          <Show when={p.row.nudge}>
            <box flexDirection="row" paddingLeft={1} paddingRight={1}>
              <Click label="◀" fg={theme.text.muted} onClick={() => p.row.nudge?.(-1)} />
              <text fg={theme.text.base}>{p.row.value?.().padStart(5, " ") ?? ""}</text>
              <text>{" "}</text>
              <Click label="▶" fg={theme.text.muted} onClick={() => p.row.nudge?.(1)} />
            </box>
          </Show>
        </box>
      )
    }
    const [backLit, setBackLit] = createSignal(false)
    return (
      <box gap={1}>
        <For each={groups}>
          {g => (
            <box border borderStyle="rounded" borderColor={theme.border.base} title={` ${g.title()} `} titleColor={theme.text.muted}>
              <For each={g.rows}>{row => <SettingRow row={row} />}</For>
            </box>
          )}
        </For>
        <box
          paddingX={1}
          backgroundColor={backLit() ? theme.text.muted : undefined}
          onMouseUp={() => setShowSettings(false)}
          onMouseOver={() => setBackLit(true)}
          onMouseOut={() => setBackLit(false)}
        >
          <text fg={backLit() ? INVERSE_FG : theme.text.muted}>{tr().back}</text>
        </box>
      </box>
    )
  }

  // session.move re-roots the session; the store follows its session.moved event — 2026-10-30
  function Folder(p: { sessionID?: string }) {
    const [open, setOpen] = createSignal(false)
    const [dir, setDir] = createSignal("")
    const [top, setTop] = createSignal(0)
    const [hot, setHot] = createSignal("")
    const where = () => (p.sessionID ? data.session.get(p.sessionID)?.location.directory ?? "" : homeDir())
    const entries = createMemo(() => {
      const d = dir()
      if (!d) return [] as { name: string; path: string }[]
      let dirs: string[] = []
      try {
        dirs = readdirSync(d, { withFileTypes: true })
          .filter(e => e.isDirectory() && !e.name.startsWith("."))
          .map(e => e.name)
          .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
      } catch {}
      const drives =
        process.platform === "win32" && isRootDir(d)
          ? [..."CDEFGHIJKLMNOPQRSTUVWXYZ"].filter(l => `${l}:` !== d.slice(0, 2).toUpperCase() && existsSync(`${l}:/`)).map(l => `${l}:`)
          : []
      return [...dirs.map(n => ({ name: n, path: path.join(d, n) })), ...drives.map(v => ({ name: v, path: `${v}/` }))]
    })
    const shown = createMemo(() => entries().slice(top(), top() + TREE_ROWS))
    const enter = (d: string) => (setDir(d), setTop(0))
    const toggle = () => {
      if (!open()) enter(where())
      setOpen(!open())
    }
    const pick = (d: string) => {
      setOpen(false)
      if (!p.sessionID) {
        setMem(s => void (s.dir = d))
        return
      }
      void client.session.move({ sessionID: p.sessionID, directory: d }).catch(err => ui.toast.show({ message: String(err).slice(0, 160), variant: "error" }))
    }
    const name = () => {
      const at = where()
      const b = path.basename(at) || at
      return b.length > 22 ? `${b.slice(0, 21)}…` : b
    }
    return (
      <box>
        <box
          flexDirection="row"
          justifyContent="space-between"
          paddingX={1}
          backgroundColor={hot() === "head" ? FOLDER : undefined}
          onMouseUp={toggle}
          onMouseOver={() => setHot("head")}
          onMouseOut={() => setHot("")}
        >
          <text fg={hot() === "head" ? INVERSE_FG : FOLDER}>{`📁 ${tr().folder}  ${name()}`}</text>
          <text fg={hot() === "head" ? INVERSE_FG : theme.text.muted}>{open() ? "▴" : "▾"}</text>
        </box>
        <Show when={open()}>
          <box paddingX={1} onMouseScroll={e => setTop(t => Math.max(0, Math.min(Math.max(0, entries().length - TREE_ROWS), t + (e.scroll?.direction === "up" ? -1 : 1))))}>
            {/* row halves are boxes: a press anywhere on one counts, not on its text only — 2026-10-30 */}
            <box flexDirection="row">
              <box
                flexGrow={1}
                backgroundColor={hot() === "up" ? PURPLE : undefined}
                onMouseUp={() => !isRootDir(dir()) && enter(path.dirname(dir()))}
                onMouseOver={() => setHot("up")}
                onMouseOut={() => setHot("")}
              >
                <text fg={hot() === "up" ? INVERSE_FG : PURPLE}>{isRootDir(dir()) ? " " : "‹ .."}</text>
              </box>
              <box
                paddingLeft={2}
                backgroundColor={hot() === "pick" ? GREEN : undefined}
                onMouseUp={() => pick(dir())}
                onMouseOver={() => setHot("pick")}
                onMouseOut={() => setHot("")}
              >
                <text fg={hot() === "pick" ? INVERSE_FG : GREEN}>{`✓ ${tr().here}`}</text>
              </box>
            </box>
            <For each={shown()}>
              {en => {
                const enterKey = `enter:${en.path}`
                const pickKey = `pick:${en.path}`
                return (
                  <box flexDirection="row">
                    <box
                      flexGrow={1}
                      backgroundColor={hot() === enterKey ? "#9ad0f0" : undefined}
                      onMouseUp={() => enter(en.path)}
                      onMouseOver={() => setHot(enterKey)}
                      onMouseOut={() => setHot("")}
                    >
                      <text fg={hot() === enterKey ? INVERSE_FG : "#9ad0f0"}>{`▸ ${en.name.length > 28 ? `${en.name.slice(0, 27)}…` : en.name}`}</text>
                    </box>
                    <box
                      paddingLeft={2}
                      backgroundColor={hot() === pickKey ? GREEN : undefined}
                      onMouseUp={() => pick(en.path)}
                      onMouseOver={() => setHot(pickKey)}
                      onMouseOut={() => setHot("")}
                    >
                      <text fg={hot() === pickKey ? INVERSE_FG : GREEN}>{"→"}</text>
                    </box>
                  </box>
                )
              }}
            </For>
          </box>
        </Show>
        <Show when={!p.sessionID}>
          <box paddingX={1}>
            <text fg={theme.text.muted}>{`⏱ ${tr().folderHome}`}</text>
          </box>
        </Show>
      </box>
    )
  }

  // box under Effort: live subagents of this session tree — model, effort, current step — 2026-10-15
  function Subagents(p: { sessionID: string; onCount: (n: number) => void }) {
    const tried = new Map<string, number>()
    const running = createMemo(() =>
      data.session
        .list()
        .filter(s => s.parentID && s.id !== p.sessionID && data.session.root(s.id) === data.session.root(p.sessionID) && data.session.status(s.id) === "running")
        .toSorted((a, b) => a.time.created - b.time.created),
    )
    // a reload misses earlier deltas: pull the transcript once per id while it runs — 2026-10-15
    createEffect(() => {
      const t = now()
      const ids = new Set(running().map(s => s.id))
      for (const id of [...tried.keys()]) if (!ids.has(id)) tried.delete(id)
      for (const id of ids) {
        if (data.session.message.list(id).length > 0 || t - (tried.get(id) ?? 0) < 4000) continue
        tried.set(id, t)
        void data.session.message.sync(id).catch(() => undefined)
      }
    })
    type Row = { s: ReturnType<typeof running>[number]; at: number }
    const [finished, setFinished] = createSignal<Row[]>([])
    const [frameAt, setFrameAt] = createSignal(Date.now())
    let seen = new Map<string, Row["s"]>()
    createEffect(() => {
      const list = running()
      const ids = new Set(list.map(s => s.id))
      const gone = [...seen.values()].filter(s => !ids.has(s.id))
      const at = Date.now()
      if (gone.length) setFinished(f => [...f.filter(x => !ids.has(x.s.id)), ...gone.map(s => ({ s, at }))])
      seen = new Map(list.map(s => [s.id, s]))
    })
    const ticker = setInterval(() => {
      if (!finished().length) return
      const t = Date.now()
      setFrameAt(t)
      if (finished().some(x => t - x.at >= DONE_MS)) setFinished(f => f.filter(x => t - x.at < DONE_MS))
    }, DONE_FRAME_MS)
    onCleanup(() => clearInterval(ticker))
    const rows = createMemo(() => [...running().map(s => ({ s, at: 0 })), ...finished()].toSorted((a, b) => a.s.time.created - b.s.time.created))
    createEffect(() => p.onCount(rows().length))
    onCleanup(() => p.onCount(0))
    const modelOf = (id: string) => {
      const last = data.session.message.list(id).findLast(m => m.type === "assistant")
      const ref = (last?.type === "assistant" ? last.model : undefined) ?? data.session.get(id)?.model
      if (!ref) return { name: "…", effort: undefined as string | undefined }
      const name = modelLabel(ref.id, ref.providerID)
      return { name: name.length > 24 ? `${name.slice(0, 23)}…` : name, effort: ref.variant }
    }
    const activityOf = (id: string) => {
      const last = data.session.message.list(id).findLast(m => m.type === "assistant")
      const part = last?.type === "assistant" ? last.content[last.content.length - 1] : undefined
      if (!part) return { glyph: "✧", text: tr().subStart }
      if (part.type === "tool") {
        if (part.state.status === "streaming") return { glyph: "⚙", text: `${part.name} …` }
        if (part.state.status === "running") {
          const hint = toolHint(part.state.input)
          return { glyph: "⚙", text: hint ? `${part.name} ${hint}` : part.name }
        }
        return { glyph: "⚙", text: `${part.name} ${part.state.status === "error" ? "✕" : "✓"}` }
      }
      if (part.type === "text") {
        const line = part.text.split("\n").find(l => l.trim())?.trim()
        return { glyph: "✎", text: !line ? tr().subWrite : line.length > 28 ? `${line.slice(0, 27)}…` : line }
      }
      return { glyph: "✧", text: tr().subThink }
    }
    return (
      <Show when={rows().length > 0}>
        <box border borderStyle="rounded" borderColor={PURPLE} title={` ${tr().subagents} `} titleColor={theme.text.muted} paddingX={1}>
          <For each={rows()}>
            {({ s, at }, i) => {
              const m = createMemo(() => modelOf(s.id))
              const a = createMemo(() => activityOf(s.id))
              const done = createMemo(() => (at ? doneLook(frameAt() - at, tr().done) : undefined))
              return (
                <box>
                  <Show when={i() > 0}>
                    <box height={1} />
                  </Show>
                  <box flexDirection="row" justifyContent="space-between">
                    <text fg={theme.text.base}>
                      <b>{m().name}</b>
                    </text>
                    <text fg={effortHue(m().effort) ?? theme.text.muted}>{m().effort ?? "default"}</text>
                  </box>
                  <Show when={done()} fallback={<text fg={theme.text.muted}>{`${a().glyph} ${a().text}`}</text>}>
                    <text fg={done()?.color}>
                      <b>{done()?.text}</b>
                    </text>
                  </Show>
                </box>
              )
            }}
          </For>
        </box>
      </Show>
    )
  }

  function Limits() {
    // one box, the selected model's provider: the sidebar footer is at the very bottom — 2026-11-09
    const isAg = createMemo(() => ui.model.current()?.providerID === "antigravity")
    type Row = { label: string; width: number; percent: number; resetsAt?: number; short: boolean }
    const rows = createMemo<Row[]>(() =>
      isAg()
        ? antigravity().map(l => ({ label: l.label, width: 9, percent: l.percentUsed, resetsAt: l.resetsAt, short: true }))
        : limits().map(l => ({ label: shortName(l.kind), width: 3, percent: l.percentUsed, resetsAt: l.resetsAt, short: false })),
    )
    const title = () => (isAg() ? "Antigravity" : "OpenCode Go")
    const parts = (r: Row) => {
      const n = Math.max(0, Math.min(10, Math.round(Math.min(r.percent, 100) / 10)))
      return (
        <>
          <span style={{ fg: theme.text.muted }}>{`${fit(r.label, r.width)} `}</span>
          <span style={{ fg: tone(r.percent) }}>{"━".repeat(n)}</span>
          <span style={{ fg: theme.border.base }}>{"─".repeat(10 - n)}</span>
          <span style={{ fg: tone(r.percent) }}>{` ${String(Math.round(r.percent)).padStart(3)}%`}</span>
          <Show when={r.resetsAt}>
            <span style={{ fg: theme.text.muted }}>{` ↻ ${resetIn(r.resetsAt, now(), r.short)}`}</span>
          </Show>
        </>
      )
    }
    return (
      <Show when={rows().length > 0}>
        <box border borderStyle="rounded" borderColor={theme.border.base} title={` ${title()} `} titleColor={theme.text.muted} paddingX={1}>
          <For each={rows()}>{r => <text>{parts(r)}</text>}</For>
        </box>
      </Show>
    )
  }

  // home has no sidebar slot: draw one beside the routes by turning the app column into a row — 2026-10-11
  function Beside() {
    let el: Renderable | undefined
    let host: Renderable | null = null
    onMount(() => {
      host = el?.parent ?? null
      if (host) host.flexDirection = "row"
    })
    onCleanup(() => {
      if (host) host.flexDirection = "column"
    })
    return (
      <box
        ref={r => (el = r)}
        width={SIDEBAR_W}
        height="100%"
        flexShrink={0}
        backgroundColor={theme.background.raised.base}
        paddingTop={1}
        paddingBottom={1}
        paddingLeft={2}
        paddingRight={3}
      >
        <Section />
        <box flexGrow={1} />
        <Limits />
      </box>
    )
  }

  function Home() {
    const dims = useTerminalDimensions()
    createEffect(() => {
      termCols = dims().width
      termRows = dims().height
    })
    return (
      <Show when={ui.router.current().type === "home" && dims().width > SIDEBAR_FROM}>
        <Beside />
      </Show>
    )
  }

  const releases = [
    ui.slot({ append: "sidebar.content", render: input => <Section sessionID={input.sessionID} /> }),
    // the footer has no scrollbar gutter: 1 col in keeps the right edge in line — 2026-10-11
    ui.slot({ prepend: "sidebar.footer", render: () => <box paddingRight={1}><Limits /></box> }),
    ui.slot({ append: "app", render: () => <Home /> }),
  ]
  return () => {
    clearInterval(every)
    if (previewTimer) clearTimeout(previewTimer)
    for (const off of unsubscribe) off()
    if (danceTimer) clearInterval(danceTimer)
    for (const release of releases) release()
  }
}

export default Plugin.define({ id: ID, setup })
