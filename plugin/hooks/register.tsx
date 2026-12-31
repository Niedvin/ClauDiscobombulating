import { atom, read, update } from 'claude-code'
import type { AskOptions, Elements, EngineInterface, Hook, Register, RenderElement, Timer, TurnStepChunk } from 'claude-code'

import type { AgentLive, Context, Counted, Draft, Limit, Live, Pending, Prefs, Timer as Alarm, Tree } from '../types'
import { ALERT_PS, ALERT_SH, DROP_PS, endsAsking, guessVerdict, isCompactNow, isInterim, isLimit, judgePrompt, kindPrompt, parseVerdict, wakeOf, xml, type Wake } from './alerts'
import type { Kind, Verdict } from './alerts'
import { DANCE_MS, REVEAL_MS, danceCells } from './dance'
import type { Head } from './dance'
import { isShell, newWindow, relaunchArgv, relaunchScript, relaunchWin, shq, sizeStep, splitWin } from './restart'

// aliases: the engine resolves each to the newest model of the family — 2026-10-02
const MODELS = [
  { family: 'haiku', id: 'haiku', hue: '#3fbf8f' },
  { family: 'sonnet', id: 'sonnet', hue: '#4f9cf0' },
  { family: 'opus', id: 'opus', hue: '#d97757' },
]
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const EFFORT_COLORS = ['#4f9cf0', '#3fbf8f', '#3fbf8f', '#3fbf8f', '#ef5b5b']
const APPLY_MS = 700
const UNREAD = '?'
const PANE = 'ClauDiscobombulating'
const PANE_COLS = 38
const TIMER_ROWS = 7
// big digits fit only from this width: 17 cols of time + a ≤16-col pill holding the countdown — 2026-10-31
const BIG_TIMER_COLS = 38
// border, padding, `⏰ ` (wide glyph), `HH`: colon at col 7 counts as hours — 2026-10-30
const TIMER_COLON_COL = 8
// border, padding, 7-col big `HH`, colon centred at col 10 — 2026-10-31
const BIG_COLON_COL = 11
const DIGIT_HOVER = '#9ad0f0'
const GEAR_LIT = '#b678e0'
const RESUME_TERMINAL = '--resume'
const RESUME_OTHER = 'continue'
const WHEEL_GAP_MS = 150
const CACHE_TTL_MS = 3600000
const CACHE_SHOW_BELOW = 55
const ALERT_MIN = 10
const AUTO_COMPACT_AT = 99
// a window this close to its reset frees itself; a compact would only cost — 2026-10-11
const NO_COMPACT_BEFORE_RESET_MS = 59 * 60000
const COMPACT_GRACE_MS = 600000
const COMPACT_QUIET_MSGS = 5
const COUNT_FRAME_MS = 50
const GUESS_EVERY_MS = 30000
const DANCE_FRAME_MS = 40
const STAGE_MIN_ROWS = 12
// 5 frames at 40 ms is the ≈200 ms the folder tree unfolds (and folds) in — 2026-10-29
const TREE_FRAMES = 5
const TREE_FRAME_MS = 40
// a new subagent row grows in one line per frame: its 3 lines over ≈250 ms — 2026-10-29
const GROW_MS = 250
const GROW_FRAME_MS = 40
const TREE_MIN_ROWS = 3
const ALERT_TITLE = 'ClauDiscobombulating Notification'
const PREFS_PANE = 'ClauDiscobombulating-settings'
// user: a dialogue of short replies must not be checked over and over, only long work of the model — 2026-12-24
const SMART_WORK_MS = 5 * 60000
const SMART_MILESTONE_TOKENS = 10000
const SMART_BLIND_TOKENS = 40000
// user: the 99% compact never touches a context under 250k — 2026-12-24
const LIMIT_COMPACT_FROM = 250000
// the engine's minimum is 100000, and it compacts ≈33k below; the odd 1 marks the value as ours — 2026-12-24
const FORCED_WINDOW = '100001'
const FORCED_FROM = 80000
const JUDGE_MS = 60000
const ASK_SETTLE_MS = 3000
const TOKEN_STEPS = { smartFrom: 50000, missFrom: 25000 }
const VOLUME_STEP = 10
const RING_GAP_MS = 2000
// the store key moves only when a release has something new to ask: each install is asked once — 2026-12-09
const INTRO = '3.5'
const INTRO_WAIT_MS = 3000
const INTRO_CLAIM_MS = 600000
// a refusal faster than a person can press Esc means the dialog was never drawn — 2026-12-09
const INTRO_UNSEEN_MS = 1500

// WT takes CSI 8 t written to the console, but not after SetConsoleWindowInfo already resized its buffer; classic consoles take the latter — 2026-10-14
const WIDEN_CS = `using System;
using System.Runtime.InteropServices;
public class W {
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool FreeConsole();
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool GetConsoleMode(IntPtr h, out uint mode);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetConsoleMode(IntPtr h, uint mode);
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] public static extern IntPtr CreateFileW(string name, uint access, uint share, IntPtr sa, uint disp, uint flags, IntPtr templ);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool GetConsoleScreenBufferInfo(IntPtr h, out CSI info);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetConsoleScreenBufferSize(IntPtr h, COORD size);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetConsoleWindowInfo(IntPtr h, bool absolute, ref RECT rect);
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] public static extern bool WriteConsoleW(IntPtr h, string text, uint n, out uint written, IntPtr reserved);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool CloseHandle(IntPtr h);
  [StructLayout(LayoutKind.Sequential)] public struct COORD { public short X; public short Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public short Left; public short Top; public short Right; public short Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct CSI { public COORD Size; public COORD Cursor; public ushort Attrs; public RECT Window; public COORD Max; }
}`

// hex literals parse as negative ints in PowerShell and the uint parameters refuse them; single quotes only, the argv keeps them — 2026-10-12
const WIDEN_PS =
  `$ErrorActionPreference='SilentlyContinue';Add-Type -TypeDefinition $env:CDB_CS;` +
  `[W]::FreeConsole()|Out-Null;[W]::AttachConsole([uint32]::MaxValue)|Out-Null;` +
  `$h=[W]::CreateFileW('CONOUT$',[uint32]3221225472,[uint32]3,[IntPtr]::Zero,[uint32]3,[uint32]0,[IntPtr]::Zero);` +
  `$hv=0;try{$hv=$h.ToInt64()}catch{};` +
  `if($hv -gt 0){$i=New-Object 'W+CSI';` +
  `if([W]::GetConsoleScreenBufferInfo($h,[ref]$i)){` +
  `$rows=$i.Window.Bottom-$i.Window.Top+1;$cols=$i.Window.Right-$i.Window.Left+1;$t=[int]$env:CDB_WIDEN;$u=[int]$env:CDB_ROWS;` +
  `if($t -lt $cols){$t=$cols};if($u -lt $rows){$u=$rows};Write-Output ([string]$cols+'x'+$rows);` +
  `if($t -gt $cols -or $u -gt $rows){` +
  `$m=[uint32]0;[W]::GetConsoleMode($h,[ref]$m)|Out-Null;[W]::SetConsoleMode($h,[uint32]($m -bor 5))|Out-Null;` +
  `$s=[string][char]27+'[8;'+$u+';'+$t+'t';$n=[uint32]0;[W]::WriteConsoleW($h,$s,[uint32]$s.Length,[ref]$n,[IntPtr]::Zero)|Out-Null;[W]::SetConsoleMode($h,$m)|Out-Null;` +
  `Start-Sleep -Milliseconds 400;[W]::GetConsoleScreenBufferInfo($h,[ref]$i)|Out-Null;` +
  `if($i.Window.Right-$i.Window.Left+1 -lt $t -or $i.Window.Bottom-$i.Window.Top+1 -lt $u){` +
  `$b=New-Object 'W+COORD';$b.X=[int16]$t;$b.Y=[int16][Math]::Max([int]$i.Size.Y,$u);` +
  `[W]::SetConsoleScreenBufferSize($h,$b)|Out-Null;` +
  `$r=New-Object 'W+RECT';$r.Left=0;$r.Top=0;$r.Right=[int16]($t-1);$r.Bottom=[int16]($u-1);` +
  `[W]::SetConsoleWindowInfo($h,$true,[ref]$r)|Out-Null}}}};` +
  `[W]::CloseHandle($h)|Out-Null`

// the dock places a pane the mod opens on its own from 144 cols; 40 rows show the whole pane unscrolled — 2026-10-14
const FIT_COLS = 144
const FIT_ROWS = 40
const WIDEN_WAIT_MS = 1200
const GROW_GAP_MS = 10000
const GROW_MAX = 3

const UK = {
  defaultText: 'продовжуй',
  yes: 'Продовжити',
  no: 'Скасувати',
  hour: 'г',
  min: 'хв',
  day: 'д',
  cache: 'кеш',
  at: 'о',
  via: 'через',
  alertBody: 'Кеш: лишилось 10 хв',
  armed: (t: string) => `Повідомлення піде о ${t}`,
  compactOnHaiku: 'Compact на Haiku high',
  compactFailed: 'Compact не вдався',
  autoCompact: (p: number) => `Ліміт 5г ${p}%: стоп і compact`,
  resumeFailed: 'Не вдалося відкрити /resume',
  lastSession: '↶',
  noLastSession: 'Немає попередньої сесії',
  resumeAsk: 'Cache miss: контекст кешується заново і це коштує. Все одно продовжити?',
  toPane: 'колесо ⇥',
  paneOpen: 'Панель відкрита.',
  paneWaits: 'Панель чекає на ширший термінал.',
  updateAvail: 'нова',
  updateDone: (v: string) => `Оновлено до v${v}. Перезапусти сесію.`,
  updateHint: (v: string) => `✦ v${v} — натисніть, щоб оновити`,
  updating: (v: string) => `Оновлюю до v${v}…`,
  updateStale: (v: string) => `Джерело ще на v${v} — оновлення скасовано`,
  restarting: 'Оновлено. Перезапускаю сесію…',
  updateFailed: 'Оновлення не вдалося',
  upToDate: (v: string) => `v${v} — остання версія`,
  checkFailed: 'Не вдалося перевірити оновлення',
  placeholder: 'текст повідомлення',
  cancelBtn: '✕  скасувати',
  sendBtn: '✓  відправити',
  chordHint: 'змінити',
  timer: 'Таймер',
  model: 'Модель',
  folder: 'Папка',
  here: 'сюди',
  subagents: 'Субагенти',
  subStart: 'стартує…',
  subThink: 'думає…',
  subWrite: 'пише…',
  done: 'Готово',
  sep: ' ',
  boom: 'БАХ!',
  settings: 'Налаштування',
  setAutoCompact: 'Авто compact 99%',
  setSmart: 'Smart autocompact',
  setSmartFrom: 'Smart: від',
  grpMiss: 'Cache miss',
  setMissWarn: 'Попередження',
  setMissFrom: 'Попереджати від',
  grpAlerts: 'Сповіщення',
  setDone: 'Готово',
  setQuestion: 'Питання',
  setUnsure: 'Зверни увагу',
  setError: 'Помилка',
  setLimit: 'Ліміт',
  setCacheVol: 'Cache miss',
  setAllVol: 'Гучність усіх',
  setSounds: 'Набір звуків',
  packs: { cats: 'Коти', light: 'Легкі' },
  grpUpdate: 'Оновлення',
  setUpdateNotify: 'Сповіщення про версії',
  setSilentUpdate: 'Тихе оновлення',
  grpWindow: 'Вікно',
  setFreeSize: 'Довільний розмір вікна',
  smartCompact: 'Задача закінчена: smart compact',
  smartStep: 'Крок закінчено: smart compact, робота йде далі',
  ringDone: 'Готово',
  ringQuestion: 'Є питання',
  ringUnsure: 'Зверни увагу',
  ringError: 'Помилка',
  ringLimit: 'Ліміт закінчився',
  introYes: 'Увімкнути',
  introNo: 'Ні',
  introSmart: 'Smart autocompact. Модель, з якою ти працюєш, сама вибирає момент для compact: коли задача чи крок закінчені, а не посеред роботи. Перевірка починається від 400k токенів і лише коли модель працювала понад 5 хвилин після попередньої. Одна перевірка коштує приблизно як один крок роботи. Вибір завжди можна змінити в налаштуваннях (⚙). Увімкнути Smart autocompact?',
  introBell: 'Сповіщення зі звуком, коли Claude закінчив роботу, чекає твоєї відповіді, впав з помилкою або вперся в ліміт. Поки він чекає субагентів чи фонові задачі — тиша. Види сповіщень і гучність (зараз 40%) завжди можна змінити в налаштуваннях (⚙). Увімкнути сповіщення?',
  back: '← назад',
  on: 'увімк',
  off: 'вимк',
}
const EN: typeof UK = {
  defaultText: 'continue',
  yes: 'Continue',
  no: 'Cancel',
  hour: 'h',
  min: 'm',
  day: 'd',
  cache: 'cache',
  at: 'at',
  via: 'in',
  alertBody: 'Cache: 10 min left',
  armed: t => `Message will be sent at ${t}`,
  compactOnHaiku: 'Compacting on Haiku high',
  compactFailed: 'Compact failed',
  autoCompact: p => `5h limit ${p}%: stopping to compact`,
  resumeFailed: 'Could not open /resume',
  lastSession: '↶',
  noLastSession: 'No previous session',
  resumeAsk: 'Cache miss: the context is cached again, which costs tokens. Continue anyway?',
  toPane: 'wheel ⇥',
  paneOpen: 'Pane opened.',
  paneWaits: 'Pane waits for a wider terminal.',
  updateAvail: 'new',
  updateDone: (v: string) => `Updated to v${v}. Restart the session.`,
  updateHint: (v: string) => `✦ v${v} — click to update`,
  updating: (v: string) => `Updating to v${v}…`,
  updateStale: (v: string) => `Source is still v${v} — update cancelled`,
  restarting: 'Updated. Restarting the session…',
  updateFailed: 'Update failed',
  upToDate: (v: string) => `v${v} is the latest`,
  checkFailed: 'Could not check for updates',
  placeholder: 'message text',
  cancelBtn: '✕  cancel',
  sendBtn: '✓  send',
  chordHint: 'to change',
  timer: 'Timer',
  model: 'Model',
  folder: 'Folder',
  here: 'here',
  subagents: 'Subagents',
  subStart: 'starting…',
  subThink: 'thinking…',
  subWrite: 'writing…',
  done: 'Done',
  sep: ',',
  boom: 'BOOM!',
  settings: 'Settings',
  setAutoCompact: 'Auto compact 99%',
  setSmart: 'Smart autocompact',
  setSmartFrom: 'Smart from',
  grpMiss: 'Cache miss',
  setMissWarn: 'Warning',
  setMissFrom: 'Warn from',
  grpAlerts: 'Notifications',
  setDone: 'Done',
  setQuestion: 'Question',
  setUnsure: 'Take a look',
  setError: 'Error',
  setLimit: 'Limit',
  setCacheVol: 'Cache miss',
  setAllVol: 'All volumes',
  setSounds: 'Sound pack',
  packs: { cats: 'Cats', light: 'Light' },
  grpUpdate: 'Updates',
  setUpdateNotify: 'Version notifications',
  setSilentUpdate: 'Silent update',
  grpWindow: 'Window',
  setFreeSize: 'Allow any window size',
  smartCompact: 'Task finished: smart compact',
  smartStep: 'Step finished: smart compact, the work goes on',
  ringDone: 'Done',
  ringQuestion: 'Question',
  ringUnsure: 'Take a look',
  ringError: 'Error',
  ringLimit: 'Limit reached',
  introYes: 'Turn on',
  introNo: 'No',
  introSmart: 'Smart autocompact. The model you work with picks the moment to compact: when a task or a step is finished, not in the middle of it. It starts checking at 400k tokens, and only after the model has worked over 5 minutes since the last check. One check costs about as much as one step of work. You can always change this in the settings (⚙). Turn on Smart autocompact?',
  introBell: 'Notifications with sound when Claude has finished, waits for your answer, failed with an error or hit the limit. While it waits for subagents or background tasks it stays silent. The kinds and the volume (40% now) can always be changed in the settings (⚙). Turn on notifications?',
  back: '← back',
  on: 'on',
  off: 'off',
}
let tr = EN

const limits = atom({ plugin: 'ClauDiscobombulating', key: 'limits' } as const, [] as Limit[])
const live = atom({ plugin: 'ClauDiscobombulating', key: 'live' } as const, { model: '', effort: '' } as Live)
const pending = atom({ plugin: 'ClauDiscobombulating', key: 'pending' } as const, { model: '', effort: '' } as Pending)
const agents = atom({ plugin: 'ClauDiscobombulating', key: 'agents' } as const, {} as Record<string, AgentLive>)
const flag = atom({ plugin: 'ClauDiscobombulating', key: 'flag' } as const, UNREAD)
const paneUp = atom({ plugin: 'ClauDiscobombulating', key: 'paneUp' } as const, false)
const timer = atom({ plugin: 'ClauDiscobombulating', key: 'timer' } as const, { at: 0, text: UK.defaultText } as Alarm)
const draft = atom({ plugin: 'ClauDiscobombulating', key: 'draft' } as const, { h: 0, m: 0, isSet: false } as Draft)
const showResetAt = atom({ plugin: 'ClauDiscobombulating', key: 'showResetAt' } as const, false)
const cacheLeft = atom({ plugin: 'ClauDiscobombulating', key: 'cacheLeft' } as const, -1)
const activeAt = atom({ plugin: 'ClauDiscobombulating', key: 'activeAt' } as const, 0)
const alerted = atom({ plugin: 'ClauDiscobombulating', key: 'alerted' } as const, 0)
// persisted per 5h window so a reload at 99% does not compact twice — 2026-10-06
const compactedFor = atom({ plugin: 'ClauDiscobombulating', key: 'compactedFor' } as const, '')
const compactedAt = atom({ plugin: 'ClauDiscobombulating', key: 'compactedAt' } as const, 0)
const sinceCompact = atom({ plugin: 'ClauDiscobombulating', key: 'sinceCompact' } as const, COMPACT_QUIET_MSGS)
const context = atom({ plugin: 'ClauDiscobombulating', key: 'context' } as const, { tokens: 0, window: 0, percent: -1 } as Context)
const log = atom({ plugin: 'ClauDiscobombulating', key: 'log' } as const, [] as string[])
const latest = atom({ plugin: 'ClauDiscobombulating', key: 'latest' } as const, '')
// the band reads this, not isFull: a draw that read no atom is never redrawn — 2026-10-11
const full = atom({ plugin: 'ClauDiscobombulating', key: 'full' } as const, false)
const minute = atom({ plugin: 'ClauDiscobombulating', key: 'minute' } as const, 0)
const countMode = atom({ plugin: 'ClauDiscobombulating', key: 'countMode' } as const, false)
const settings = atom({ plugin: 'ClauDiscobombulating', key: 'settings' } as const, false)
const PREF_DEFAULTS: Prefs = {
  autoCompact: true,
  updateNotify: true,
  silentUpdate: false,
  smart: false,
  smartFrom: 400000,
  missWarn: true,
  missFrom: 250000,
  done: false,
  doneVol: 40,
  question: false,
  questionVol: 40,
  unsure: false,
  unsureVol: 40,
  error: false,
  errorVol: 40,
  limit: false,
  limitVol: 40,
  cacheVol: 40,
  sounds: 'light',
  freeSize: false,
}
const prefs = atom({ plugin: 'ClauDiscobombulating', key: 'prefs' } as const, PREF_DEFAULTS)
const intro = atom({ plugin: 'ClauDiscobombulating', key: 'intro' } as const, 0)
// the store outlives the /resume and /clear atom reset: this cache is the truth the draws mirror — 2026-11-03
let prefsCache: Prefs = { ...PREF_DEFAULTS }
let silentFor = ''
const counted = atom({ plugin: 'ClauDiscobombulating', key: 'counted' } as const, { n: 0, prev: 0 } as Counted)
const dance = atom({ plugin: 'ClauDiscobombulating', key: 'dance' } as const, 0)
const reveal = atom({ plugin: 'ClauDiscobombulating', key: 'reveal' } as const, 1)
const tree = atom({ plugin: 'ClauDiscobombulating', key: 'tree' } as const, { dir: '', dirs: [], drives: [], step: 0, mode: 'closed', top: 0 } as Tree)
const cwd = atom({ plugin: 'ClauDiscobombulating', key: 'cwd' } as const, '')
const agentsTop = atom({ plugin: 'ClauDiscobombulating', key: 'agentsTop' } as const, 0)
const grow = atom({ plugin: 'ClauDiscobombulating', key: 'grow' } as const, 0)

const modelIndex = (id: string) => MODELS.findIndex(m => id.toLowerCase().includes(m.family))
const labels: Record<string, string> = {}
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1)
function versionLabel(id: string) {
  const m = /claude-([a-z]+)-(\d+)-(\d+)(?:-\d{8})?/.exec(id.toLowerCase())
  return m ? `${cap(m[1])} ${m[2]}.${m[3]}` : undefined
}
function modelLabel(id: string) {
  const fam = MODELS[modelIndex(id)]?.family
  return versionLabel(id) ?? (fam ? labels[fam] ?? cap(fam) : id || '…')
}
const isLevel = (v: unknown): v is string => typeof v === 'string' && EFFORTS.includes(v)
const effortTone = (l: string) => EFFORT_COLORS[EFFORTS.indexOf(l)] ?? 'gray'
const HINT_KEYS = ['file_path', 'notebook_path', 'path', 'command', 'pattern', 'query', 'url', 'skill', 'description', 'prompt']
const HINT_FILE = new Set(['file_path', 'notebook_path', 'path'])
const HINT_MAX = 26
function toolHint(e: Record<string, unknown>) {
  for (const k of HINT_KEYS) {
    const v = e[k]
    if (typeof v !== 'string' || !v.trim()) continue
    const first = v.trim().split('\n')[0] ?? v.trim()
    const s = HINT_FILE.has(k) ? first.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? first : first
    return s.length > HINT_MAX ? `${s.slice(0, HINT_MAX - 1)}…` : s
  }
  return ''
}
const REFUSED = /Not applied|Failed|Unknown|Usage:/
const within = (row: number, [a, b]: number[]) => row >= a && row <= b
const wrap = (i: number, n: number) => ((i % n) + n) % n
const tone = (p: number) => (p >= 90 ? '#ef5b5b' : p >= 70 ? '#f0b429' : '#3fbf8f')
const shortName = (kind: string) => ({ five_hour: `5${tr.hour}`, seven_day: `7${tr.day}`, spend_limit: '$' })[kind as 'five_hour'] ?? kind
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

function resetIn(iso?: string, now = Date.now()) {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const m = Math.max(0, Math.round((t - now) / 60000))
  if (m >= 1440) return `${Math.floor(m / 1440)}${tr.day} ${Math.floor((m % 1440) / 60)}${tr.hour}`
  return m >= 60 ? `${Math.floor(m / 60)}${tr.hour} ${m % 60}${tr.min}` : `${m}${tr.min}`
}

const homeDir = async ($: EngineInterface) => (await $.env.get('USERPROFILE')) || (await $.env.get('HOME'))

async function note($: EngineInterface, line: string) {
  const t = new Date().toISOString().slice(11, 19)
  await update($, log, l => [...l.slice(-29), `${t} ${line}`])
  try {
    const home = await homeDir($)
    if (home) await $.fs.write(`${await configDir($)}/mods/ClauDiscobombulating-debug.log`, (await read($, log)).join(String.fromCharCode(10)))
  } catch {}
}

async function countSinceCompact($: EngineInterface) {
  const seen = await read($, sinceCompact)
  if (seen < COMPACT_QUIET_MSGS) await update($, sinceCompact, () => seen + 1)
}

// a loop id the list does not name is an engine fork (compaction, memory), not a subagent — 2026-10-15
async function adoptAgent($: EngineInterface, id: string) {
  if ((await read($, agents))[id]) return true
  const known = await $.agent.list().then(list => list.some(a => a.id === id)).catch(() => false)
  if (known) {
    const born = await $.clock.now()
    await update($, agents, a => ({ ...a, [id]: { model: '', effort: '', line: `✧ ${tr.subThink}`, born } }))
    kickGrow($)
  }
  return known
}

async function patchAgent($: EngineInterface, id: string, patch: Partial<AgentLive>) {
  await update($, agents, a => (a[id] && !a[id].done ? { ...a, [id]: { ...a[id], ...patch } } : a))
}

// a stopped shell sends no task-notification, so its row goes on the stop itself — 2026-11-02
async function dropAgent($: EngineInterface, id: string) {
  await update($, agents, a => {
    if (!a[id]) return a
    const rest = { ...a }
    delete rest[id]
    return rest
  })
}

const isRootDir = (p: string) => /^[A-Za-z]:[\\/]*$/.test(p) || /^[\\/]+$/.test(p)
const joinDir = (dir: string, name: string) => (/[\\/]$/.test(dir) ? `${dir}${name}` : `${dir}/${name}`)

function parentDir(dir: string) {
  if (isRootDir(dir)) return dir
  const cut = dir.replace(/[\\/]+$/, '')
  const i = Math.max(cut.lastIndexOf('/'), cut.lastIndexOf('\\'))
  const head = i > 0 ? cut.slice(0, i) : cut.slice(0, i + 1)
  return /^[A-Za-z]:$/.test(head) ? `${head}/` : head
}

function baseName(p: string) {
  const cut = p.replace(/[\\/]+$/, '')
  return cut.split(/[\\/]/).pop() || p
}

// 23 probes at most, at a drive root: other drives are one row each, once per open — 2026-10-29
async function otherDrives($: EngineInterface, dir: string) {
  const own = dir.slice(0, 2).toUpperCase()
  const found: string[] = []
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (`${letter}:` === own) continue
    if (await $.fs.exists(`${letter}:/`).catch(() => false)) found.push(`${letter}:`)
  }
  return found
}

async function listDirs($: EngineInterface, dir: string) {
  const entries = await $.fs.list(dir).catch(() => [])
  const dirs = entries
    .filter(e => e.kind === 'dir' && !e.name.startsWith('.'))
    .map(e => e.name)
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
  const isWin = (await $.env.get('OS').catch(() => undefined)) === 'Windows_NT'
  const drives = isWin && isRootDir(dir) ? await otherDrives($, dir) : []
  return { dirs, drives }
}

let treeEvery: Timer | undefined

function kickTree($: EngineInterface) {
  treeEvery ??= $.clock.every(TREE_FRAME_MS, () => void treeStep($))
}

async function treeStep($: EngineInterface) {
  const t = await read($, tree)
  const done = t.mode === 'closed' || (t.mode === 'open' ? t.step >= TREE_FRAMES : t.step <= 0)
  if (done) {
    if (t.mode === 'closing') await update($, tree, x => ({ ...x, mode: 'closed', step: 0 }) as Tree)
    treeEvery?.cancel()
    treeEvery = undefined
    return
  }
  await update($, tree, x => ({ ...x, step: x.mode === 'open' ? Math.min(TREE_FRAMES, x.step + 1) : Math.max(0, x.step - 1) }) as Tree)
}

async function openTree($: EngineInterface) {
  const dir = (await $.session.cwd().catch(() => '')) || (await read($, cwd))
  if (!dir) return
  const { dirs, drives } = await listDirs($, dir)
  await update($, cwd, () => dir)
  await update($, tree, () => ({ dir, dirs, drives, step: 0, mode: 'open', top: 0 }) as Tree)
  kickTree($)
}

async function closeTree($: EngineInterface) {
  const t = await read($, tree)
  if (t.mode !== 'open') return
  await update($, tree, x => ({ ...x, mode: 'closing' }) as Tree)
  kickTree($)
}

async function toggleFolder($: EngineInterface) {
  const t = await read($, tree)
  if (t.mode === 'closed') await openTree($)
  else if (t.mode === 'open') await closeTree($)
}

async function enterDir($: EngineInterface, dir: string) {
  const { dirs, drives } = await listDirs($, dir)
  await update($, tree, x => ({ ...x, dir, dirs, drives, top: 0 }) as Tree)
}

async function selectDir($: EngineInterface, dir: string) {
  await closeTree($)
  try {
    await runInjected($, 'cd', dir)
    const next = await $.session.cwd().catch(() => dir)
    await update($, cwd, () => next)
  } catch (err) {
    $.ui.toast(String(err).slice(0, 160))
  }
}

let growEvery: Timer | undefined

function kickGrow($: EngineInterface) {
  growEvery ??= $.clock.every(GROW_FRAME_MS, () => void growStep($))
}

async function growStep($: EngineInterface) {
  const now = await $.clock.now()
  const rows = Object.values(await read($, agents))
  const isGrowing = rows.some(a => a.born !== undefined && now - a.born < GROW_MS)
  // the last frame is the one that shows the full row, so it lands before the timer stops — 2026-10-29
  await update($, grow, n => n + 1)
  if (!isGrowing) {
    growEvery?.cancel()
    growEvery = undefined
  }
}

// lines of a row still sliding in: 3 over GROW_MS, one per frame — 2026-10-29
const hiddenLines = (a: AgentLive, now: number) => (a.born === undefined ? 0 : clamp(3 - Math.floor((now - a.born) / (GROW_MS / 3)), 0, 3))

const DONE_MS = 2000
const DONE_FRAME_MS = 80
const DONE_TYPE_MS = 480
const DONE_FADE_MS = 700
const DONE_HUE = [0x3f, 0xbf, 0x8f]
const DONE_DIM = [0x4a, 0x4a, 0x55]
let doneEvery: Timer | undefined

async function finishAgent($: EngineInterface, id: string) {
  const at = await $.clock.now()
  await update($, agents, a => (a[id] && !a[id].done ? { ...a, [id]: { ...a[id], done: at, frame: 0 } } : a))
  doneEvery ??= $.clock.every(DONE_FRAME_MS, () => void stepDone($).catch(() => undefined))
}

async function stepDone($: EngineInterface) {
  const now = await $.clock.now()
  if (!Object.values(await read($, agents)).some(a => a.done)) {
    doneEvery?.cancel()
    doneEvery = undefined
    return
  }
  await update($, agents, a => {
    const next = { ...a }
    for (const [id, x] of Object.entries(a)) {
      if (!x.done) continue
      if (now - x.done >= DONE_MS) delete next[id]
      else next[id] = { ...x, frame: Math.floor((now - x.done) / DONE_FRAME_MS) }
    }
    return next
  })
}

// typed in, held, then faded to the box's grey before the row goes — 2026-10-29
function doneLook(frame: number) {
  const t = frame * DONE_FRAME_MS
  const word = tr.done
  const n = Math.min(word.length, Math.ceil((t / DONE_TYPE_MS) * word.length))
  const k = Math.min(1, Math.max(0, (t - (DONE_MS - DONE_FADE_MS)) / DONE_FADE_MS))
  const color = `#${DONE_HUE.map((v, i) => Math.round(v + (DONE_DIM[i]! - v) * k).toString(16).padStart(2, '0')).join('')}`
  return { text: `✓ ${word.slice(0, n)}`, color, bold: k < 0.5 }
}

// agent CLIs run as background shells (opencode run, claude -p, …): the person counts them as subagents — 2026-10-29
// agy = Antigravity CLI (Gemini), `agy -p … --model gemini-…` — 2026-11-02
// list from a scan of this PC's harnesses + known headless CLIs — 2026-11-02
const CLI_NAMES = 'opencode|claude|codex|gemini|agy|antigravity|qwen|crush|goose|pi|aider|cursor-agent|amp|kimi|droid|copilot|kiro-cli|auggie|kilocode|cline|cn|openhands|ollama|lms|command-code|commandcode|cmdc|caveman|mods|aichat|llm'
// `-cli`/`-ai`/`-code` tail = npx package names: `npx @google/gemini-cli -p`, `npx opencode-ai run` — 2026-11-02
const CLI_EXT = '(?:-(?:ai|cli|code|agent))?(?:\\.exe|\\.cmd|\\.bat|\\.ps1|\\.js|\\.mjs)?'
// short names (pi, amp, cn…) are also folder and file names: only at a command's start, not as an argument — 2026-11-05
const SHORT_NAMES = 'pi|cn|amp|agy|llm|lms|mods|cmdc'
const LONG_NAMES = CLI_NAMES.split('|').filter(n => !SHORT_NAMES.split('|').includes(n)).join('|')
// a box without the CLI on PATH calls it by full path: `~/.opencode/bin/opencode run` — 2026-10-29
const CMD_START = '(?:^\\s*|[;&|(]\\s*|(?:^|\\s)(?:npx|bunx|pnpx|exec|nohup|time|env|timeout\\s+\\S+|\\w+=\\S*)\\s+)'
const AGENT_CLI = new RegExp(`(?:(?:^|[\\s;&|(])(?:\\S*[\\\\/])?(${LONG_NAMES})|${CMD_START}(?:\\S*[\\\\/])?(${SHORT_NAMES}))${CLI_EXT}(?:\\s+(?:run|exec|e|chat|ask|task)\\b|[^;&|\\n]*?\\s(?:-p|--print|--prompt|-x|--execute|-t|--text|--task|-e|--message|--message-file|-m|--model)\\b)`, 'i')
const CLI_PROG = new RegExp(`^(?:.*[\\\\/])?(${CLI_NAMES})${CLI_EXT}$`, 'i')
const CLI_MODEL = /\s(?:-m|--model)[\s=]+(\S+)|\s-c\s+model=(\S+)|\b(?:ollama\s+run|lms\s+chat)\s+(?!-)(\S+)/
const CLI_EFFORT = /\s--(?:effort|thinking|think|variant|reasoning-effort|reasoning)[\s=]+(\w+)|model_reasoning_effort=["']?(\w+)/
// pi takes effort as a model suffix: `--model provider/id:high` — 2026-11-02
const MODEL_EFFORT = /:(off|minimal|low|medium|high|xhigh|max)$/
const ID_EFFORT = /-(low|medium|high|xhigh|max)$/
// `powershell -c "…"`, `cmd /c "…"`, `bash -lc '…'`: the quoted text is the command, not a prompt — 2026-11-02
const SHELL_RUN = /(?:\s-(?:c|lc|Command|EncodedCommand)|\s\/[ck])\s*$/i
const OUT_FILE = /(?:\|\s*(?:tee|Tee-Object|Out-File)\s+(?:-(?:a|Append|FilePath)\s+)*|(?:^|[^\d&>])>>?\s*)([^\s;&|)<>]+)/
const HEREDOC = /<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\s*\1\b/g
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g
const QUOTED = /"(?:\\.|[^"\\])*"|'[^']*'/g
const SHELL_HUE = '#4fd1c5'
const TAIL_MS = 3000
// `cmd > log 2>&1 &` in a foreground call: no task id, no notification, so the log going quiet ends it — 2026-10-31
const DETACH = /(?<![>&|])&(?![&>\d])|\bStart-Process\b|\bstart\s+\/b\b/i
const DETACHED_IDLE_MS = 10 * 60_000

const PROMPT_FILE = /(?:\bcat|<)\s*(?:"([^"]+)"|'([^']+)'|([^\s"'|;&()<>]+))/g
const PROMPT_FILE_MAX = 200_000
const letters = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '')

async function trackShell($: EngineInterface, id: string, command: string, detached = false) {
  const quoted: string[] = []
  // quoted text and heredocs are prompts: a `>` or a CLI name inside them is prose — 2026-10-29
  const strip = (text: string): string =>
    text.replace(QUOTED, (q, at: number, all: string) => {
      const inner = q.slice(1, -1)
      // `;` around it: the quoted text starts a command of its own — 2026-11-05
      if (SHELL_RUN.test(all.slice(0, at))) return ` ; ${strip(inner.replace(/\\(["\\])/g, '$1'))} `
      // but a quoted program path is the command itself: `& "C:\…\opencode.exe" run` — 2026-10-29
      return CLI_PROG.test(inner) ? inner : `\u0000${quoted.push(inner) - 1}\u0000`
    })
  const bare = strip(command.replace(HEREDOC, ''))
  const hit = AGENT_CLI.exec(bare)
  const cli = (hit?.[1] ?? hit?.[2])?.toLowerCase()
  if (!cli || (detached && !DETACH.test(bare))) return
  const unq = (s: string) => s.replace(/\u0000(\d+)\u0000/g, (_, k) => quoted[Number(k)] ?? '')
  const vars: Record<string, string> = {}
  // `S=dir; cmd > $S/log`: the value ends at the `;` too, or the log path is `dir;/log` — 2026-11-02
  for (const m of bare.matchAll(/(?:^|[\s;&(])(\w+)=([^\s;&|)]*)/g)) vars[m[1]!] = unq(m[2]!)
  // flags before the CLI are not its own: `curl -m 5 … ; opencode run -m …` showed model `5` — 2026-11-25
  const own = bare.slice(hit!.index)
  const mm = CLI_MODEL.exec(own)
  const em = CLI_EFFORT.exec(own)
  let [path, variant] = unq(mm?.[1] ?? mm?.[2] ?? mm?.[3] ?? '').replace(/^["']|["']$/g, '').split('#')
  const tail = MODEL_EFFORT.exec(path ?? '')
  if (tail) path = path!.slice(0, tail.index)
  let effort = variant || tail?.[1] || unq(em?.[1] ?? em?.[2] ?? '')
  // only the redirect after the CLI is its log: `git status > pre.txt && opencode … > run.log` — 2026-11-02
  let log = unq(OUT_FILE.exec(bare.slice(hit!.index))?.[1] ?? '')
  const home = (await homeDir($).catch(() => undefined)) || '~'
  const env: Record<string, string | undefined> = {
    TEMP: await $.env.get('TEMP').catch(() => undefined),
    TMP: await $.env.get('TMP').catch(() => undefined),
    LOCALAPPDATA: await $.env.get('LOCALAPPDATA').catch(() => undefined),
    APPDATA: await $.env.get('APPDATA').catch(() => undefined),
    HOME: home,
    USERPROFILE: home,
  }
  const drive = (p: string) => p.replace(/^\/([a-zA-Z])\//, (_, d: string) => `${d.toUpperCase()}:/`)
  const expand = (p: string) => drive(p.replace(/\$(?:\{(\w+)\}|(\w+))/g, (_, a, b) => vars[a ?? b] ?? env[a ?? b] ?? '').replace(/^~(?=[\\/]|$)/, home))
  // the path ends at the `;` too: `cd "/e/Moto G72/…"; opencode …` kept it as `…obdass;/generated/…` — 2026-11-02
  const cd = expand(unq(/(?:^|[;&]\s*)cd\s+([^\s;&|)]+)/.exec(bare)?.[1] ?? ''))
  const full = (p: string) => (/^([a-zA-Z]:)?[\\/]/.test(p) || !cd ? p : `${cd}/${p}`)
  if (log) log = full(expand(log))
  if (detached && !log) return
  const born = await $.clock.now()
  let model = path ? (path.split('/').pop() ?? path) : ''
  let ask: string | undefined
  if (/^(?:agy|antigravity)$/.test(cli) && !/--output-format[\s=]+stream-json/.test(own)) {
    ask = command
    for (const m of command.matchAll(PROMPT_FILE)) {
      const file = m[1] ?? m[2] ?? m[3]!
      if (!file.startsWith('/dev/')) ask += (await $.fs.read(full(expand(file))).catch(() => '')).slice(0, PROMPT_FILE_MAX)
    }
    ask = letters(ask)
  }
  // the log's last line shows at once, not after the 3 s tail tick — 2026-11-06
  let line = `✧ ${tr.subStart}`
  if (log) {
    const text = await $.fs.read(log).catch(() => '')
    if (text) {
      const got = lastLine(text)
      if (got.line) line = got.line
      model ||= got.model
    }
    const stat = await $.fs.stat(log).catch(() => undefined)
    if (stat) tailSeen.set(id, `${born}|${log}|${stat.size}|${stat.mtimeMs}`)
  }
  // Antigravity ids carry the effort: `antigravity/gemini-4-hydrogen-high` — 2026-11-25
  const named = ID_EFFORT.exec(model)
  if (named) {
    model = model.slice(0, named.index)
    effort ||= named[1]!
  }
  await update($, agents, a => ({ ...a, [id]: { model, effort, line, cli, log, born, ...(ask ? { ask, dir: cd } : {}), ...(detached ? { detached } : {}) } }))
  kickGrow($)
}

async function shellCall($: EngineInterface, e: { agentId?: string; command?: unknown }, r: unknown) {
  try {
    const id = (r as { result?: { backgroundTaskId?: unknown } } | undefined)?.result?.backgroundTaskId
    if (e.agentId || typeof e.command !== 'string') return
    if (typeof id === 'string') {
      await trackShell($, id, e.command)
      return
    }
    // one line per launch: two detached agents in one call are two rows — 2026-10-31
    const lines = e.command.replace(HEREDOC, '').split(/\r?\n/)
    const at = await $.clock.now()
    for (const [k, line] of lines.entries()) await trackShell($, `detached:${at}:${k}`, line, true)
  } catch {}
}

// stream-json / --json logs (claude, gemini, agy, codex, opencode): one event per line, shapes differ — 2026-11-02
function jsonLine(s: string): { line: string; model: string } {
  let ev: unknown
  try {
    ev = JSON.parse(s)
  } catch {
    return { line: s, model: '' }
  }
  let model = ''
  let tool = ''
  let text = ''
  const walk = (v: unknown, depth: number, muted = false) => {
    if (depth > 6 || !v || typeof v !== 'object') return
    const o = v as Record<string, unknown>
    muted ||= /^(?:user|system)$/.test(String(o.role ?? '')) || /result$/i.test(String(o.type ?? ''))
    if (typeof o.model === 'string') model ||= o.model
    // agy stream-json names the kind `step_type` (`tool`, `agent_response`) — 2026-11-25
    const kind = [o.type, o.step_type].find(x => typeof x === 'string') as string | undefined ?? ''
    // single-token deltas (`"."`) would replace the line; the next full message event carries the text — 2026-11-02
    if (/delta/i.test(kind)) return
    if (/tool|command|function/i.test(kind)) {
      const name = [o.tool_name, o.toolName, o.tool, o.name, o.command].find(x => typeof x === 'string') as string | undefined
      if (name) tool ||= name
    }
    for (const key of ['text', 'content', 'delta', 'result', 'message', 'response']) {
      const x = o[key]
      if (typeof x === 'string' && x.trim() && !text && !muted) text = x
    }
    for (const x of Object.values(o)) walk(x, depth + 1, muted)
  }
  walk(ev, 0)
  const first = text.trim().split(/\r?\n/).find(l => l.trim()) ?? ''
  return { line: tool ? `⚙ ${tool.split(/\s/)[0]}` : first ? `✎ ${first.trim()}` : '', model }
}

// `agy -p` prints only its final answer; its steps go to ~/.gemini/antigravity-cli/brain/<conversation>/ — 2026-12-31
const AGY_CHAT = /[\\/]\.system_generated[\\/]logs[\\/]transcript\.jsonl$/
const AGY_EARLY_MS = 5000
const AGY_ALONE_MS = 15000
const AGY_NEAR_MS = 30000

// agy names its logs by local start time — 2026-12-31
function agyLogName(ms: number) {
  const d = new Date(ms)
  const [mo, da, h, mi, s] = [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0'))
  return `cli-${d.getFullYear()}${mo}${da}_${h}${mi}${s}.log`
}

async function agyChat($: EngineInterface, a: AgentLive, now: number, taken: Set<string>) {
  const root = `${await homeDir($)}/.gemini/antigravity-cli`
  const born = a.born ?? now
  const from = agyLogName(born - AGY_EARLY_MS)
  const near = agyLogName(born + AGY_NEAR_MS)
  const slash = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
  const dir = slash(a.dir || (await $.session.cwd().catch(() => '')))
  let best = { chat: '', size: 0 }
  const alone: string[] = []
  for (const f of await $.fs.list(`${root}/log`).catch(() => [])) {
    if (!/^cli-\d{8}_\d{6}\.log$/.test(f.name) || f.name < from) continue
    const head = await $.fs.read(`${root}/log/${f.name}`).catch(() => '')
    const cid = /Print mode: conversation=([\w-]+)/.exec(head)?.[1]
    const chat = `${root}/brain/${cid}/.system_generated/logs/transcript.jsonl`
    if (!cid || taken.has(chat)) continue
    const first = (await $.fs.read(chat).catch(() => '')).split('\n', 1)[0]!
    let said = ''
    try {
      said = String((JSON.parse(first) as { content?: unknown }).content ?? '')
    } catch {
      continue
    }
    const prompt = letters(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(said)?.[1] ?? said)
    if (prompt.length > best.size && a.ask!.includes(prompt)) best = { chat, size: prompt.length }
    if (f.name <= near && slash(/workspaceDirs=\[([^\]]*)\]/.exec(head)?.[1] ?? '') === dir) alone.push(chat)
  }
  // a prompt the command does not spell out (`-p "$(make-spec)"`): the only run started there, once its siblings are matched — 2026-12-31
  return best.chat || (now - born >= AGY_ALONE_MS && alone.length === 1 ? alone[0]! : '')
}

function agyLine(text: string) {
  type Step = { type?: string; model?: string; content?: string; thinking?: string; tool_calls?: { name?: string; args?: Record<string, unknown> }[] }
  const lines = text.split('\n')
  for (let k = lines.length - 1; k >= 0; k--) {
    if (!lines[k]!.includes('"PLANNER_RESPONSE"')) continue
    let o: Step
    try {
      o = JSON.parse(lines[k]!) as Step
    } catch {
      continue
    }
    if (o.type !== 'PLANNER_RESPONSE') continue
    const model = o.model ?? ''
    const first = (s?: string) => s?.split('\n').find(l => l.trim())?.trim()
    const call = o.tool_calls?.at(-1)
    if (call?.name) {
      // every argument is JSON inside a string: `"Path": "\"/a/b\""` — 2026-12-31
      const arg = (name: string) => {
        const v = call.args?.[name]
        try {
          return typeof v === 'string' ? JSON.parse(v) as unknown : v
        } catch {
          return v
        }
      }
      const hint = toolHint({
        path: arg('Path') ?? arg('AbsolutePath') ?? arg('TargetFile'),
        command: arg('toolSummary') ?? arg('CommandLine'),
        query: arg('query') ?? arg('ToolName') ?? arg('Action'),
      })
      return { line: `⚙ ${call.name} ${hint}`.trimEnd(), model }
    }
    const said = first(o.content)
    const thought = first(o.thinking)
    if (said || thought) return { line: said ? `✎ ${said}` : `✧ ${thought}`, model }
  }
  return { line: `✧ ${tr.subThink}`, model: '' }
}

function lastLine(text: string) {
  const lines = text.slice(-8192).replace(ANSI, '').split(/\r?\n|\r/)
  let model = ''
  let line = ''
  for (let k = lines.length - 1; k >= 0 && !(line && model); k--) {
    let s = (lines[k] ?? '').trim()
    if (s.startsWith('{')) {
      const got = jsonLine(s)
      model ||= got.model
      s = got.line
    }
    // opencode run heads each step with `> <agent> · <model>` — 2026-10-29
    const head = /^> \S+ · (\S+)$/.exec(s)
    if (head) model ||= head[1]!
    else if (s && !line) line = s.replace(/(?:[A-Za-z]:)?[\\/]?(?:[^\s\\/]+[\\/])+([^\s\\/]+)/g, '$1')
  }
  return { line, model }
}

// no redirect: the engine keeps the shell's output at <tmp>/claude*/<project>/<session>/tasks/<id>.output — 2026-10-30
async function taskOutput($: EngineInterface, id: string) {
  const sid = await $.session.id()
  const vars = [
    await $.env.get('TEMP').catch(() => undefined),
    await $.env.get('TMP').catch(() => undefined),
    await $.env.get('TMPDIR').catch(() => undefined),
    '/tmp',
  ]
  const tmps = new Set(vars.filter((v): v is string => !!v).map(v => v.replace(/[\\/]+$/, '')))
  for (const tmp of tmps) {
    for (const top of await $.fs.list(tmp).catch(() => [])) {
      if (top.kind !== 'dir' || !top.name.startsWith('claude')) continue
      for (const proj of await $.fs.list(`${tmp}/${top.name}`).catch(() => [])) {
        const file = `${tmp}/${top.name}/${proj.name}/${sid}/tasks/${id}.output`
        if (proj.kind === 'dir' && (await $.fs.exists(file).catch(() => false))) return file
      }
    }
  }
  return ''
}

let tailAt = 0
let tailing = false
// a log is read again only when its size or mtime moved; a missing task output is looked for every 15 s — 2026-11-05
const tailSeen = new Map<string, string>()
const outputTried = new Map<string, number>()
const OUTPUT_RETRY_MS = 15000
async function tailShells($: EngineInterface) {
  const now = await $.clock.now()
  if (tailing || now - tailAt < TAIL_MS) return
  tailAt = now
  tailing = true
  try {
    const all = await read($, agents)
    for (const id of [...tailSeen.keys(), ...outputTried.keys()]) {
      if (!all[id]) {
        tailSeen.delete(id)
        outputTried.delete(id)
      }
    }
    const taken = new Set(Object.values(all).map(a => a.log ?? ''))
    for (const [id, a] of Object.entries(all)) {
      if (!a.cli || a.done) continue
      let log = a.log
      if (a.ask && (now - (a.born ?? 0) < 60_000 || Math.floor(now / TAIL_MS) % 5 === 0)) {
        const chat = await agyChat($, a, now, taken).catch(() => '')
        if (chat) {
          taken.add(chat)
          log = chat
        }
      }
      if (!log && now - (outputTried.get(id) ?? 0) >= OUTPUT_RETRY_MS) {
        outputTried.set(id, now)
        log = await taskOutput($, id).catch(() => '')
      }
      if (!log) continue
      const stat = await $.fs.stat(log).catch(() => undefined)
      if (a.detached && stat && now - stat.mtimeMs >= DETACHED_IDLE_MS && now - (a.born ?? 0) >= DETACHED_IDLE_MS) {
        await finishAgent($, id)
        continue
      }
      const stamp = stat ? `${a.born ?? 0}|${log}|${stat.size}|${stat.mtimeMs}` : ''
      if (stamp && tailSeen.get(id) === stamp && log === a.log) continue
      if (stamp) tailSeen.set(id, stamp)
      const text = await $.fs.read(log).catch(() => '')
      const isChat = AGY_CHAT.test(log)
      const got = isChat ? agyLine(text) : lastLine(text)
      const line = got.line || a.line
      const model = a.model || got.model
      if (line !== a.line || model !== a.model || log !== a.log) await patchAgent($, id, { line, model, log, ...(isChat ? { ask: undefined } : {}) })
    }
  } finally {
    tailing = false
  }
}

type SavedSettings = { effortLevel?: unknown; modelSettings?: Record<string, { effortLevel?: unknown }> }

async function openPane($: EngineInterface, why: string) {
  const r = await $.ui.open({ id: PANE, title: 'ClauDiscobombulating', columns: PANE_COLS })
  await note($, `open pane (${why}) → ${JSON.stringify(r)}`)
  return r
}

let growTries = 0
let growAt = 0
let growFor = ''
let view = { columns: 0, rows: 0 }

async function widenConsole($: EngineInterface) {
  const rows = Math.max(view.rows, FIT_ROWS)
  if ((await $.env.get('OS').catch(() => undefined)) === 'Windows_NT') {
    const argv = ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIDEN_PS]
    const r = await $.process.run(argv, { env: { CDB_CS: WIDEN_CS, CDB_WIDEN: String(FIT_COLS), CDB_ROWS: String(rows) }, timeoutMs: 10000 }).catch(err => note($, `widen failed ${String(err)}`))
    if (r) await note($, `widen: console ${r.stdout.trim() || 'unseen'}`)
    return
  }
  const grow = 's=$(stty size </dev/tty) || exit 0; r=${s% *}; c=${s#* }; [ "$r" -lt "$CDB_ROWS" ] && r=$CDB_ROWS; [ "$c" -lt "$CDB_WIDEN" ] && c=$CDB_WIDEN; printf "\\033[8;%s;%st" "$r" "$c" > /dev/tty'
  const argv = ['sh', '-c', grow]
  await $.process.run(argv, { env: { CDB_WIDEN: String(FIT_COLS), CDB_ROWS: String(rows) }, timeoutMs: 5000 }).catch(err => note($, `widen failed ${String(err)}`))
}

// the viewport leaves out a docked pane, so only its rows tell the window is short; width is the unplaced pane's trigger — 2026-10-14
const isShort = () => view.rows > 0 && view.rows < FIT_ROWS

async function fitPane($: EngineInterface): Promise<boolean> {
  if (!isFull || prefsCache.freeSize) return false
  const size = `${view.columns}x${view.rows}`
  if (size !== growFor) {
    growFor = size
    growTries = 0
  }
  if (growTries >= GROW_MAX) return false
  const now = await $.clock.now()
  if (now - growAt < GROW_GAP_MS) return false
  growAt = now
  growTries++
  await widenConsole($)
  await new Promise<void>(r => $.clock.after(WIDEN_WAIT_MS, () => r()))
  const placed = (await $.ui.panes().catch(() => [])).some(x => x.id === PANE && x.isPlaced)
  await note($, placed ? `pane placed after widening from ${size}` : `widen from ${size}: pane waits`)
  return placed
}

async function savedEffort($: EngineInterface, model: string) {
  const st = (await $.settings.read()) as SavedSettings
  const own = st.modelSettings?.[model]?.effortLevel
  if (isLevel(own)) return own
  return isLevel(st.effortLevel) ? st.effortLevel : ''
}

// cells mirror the engine's widths, not an older terminal's table: U+2630–U+2637 count 2 here — 2026-11-03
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
const fit = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - cells(s)))
const centred = (s: string, w: number) => fit(' '.repeat(Math.max(0, Math.floor((w - cells(s)) / 2))) + s, w)
const two = (n: number) => String(n).padStart(2, '0')

// 3×5 pixel digits shifted down half a row: 0.5…3.0, centred on the send pill — 2026-10-31
const DIGIT_PX = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111']
const halfRows = (px: string, c: number) => ['0', ...[0, 1, 2, 3, 4].map(r => px[r * 3 + c] ?? '0')]
const bigDigits = (s: string) =>
  [0, 1, 2].map(r =>
    [...s]
      .map(ch => {
        const px = DIGIT_PX[Number(ch)] ?? DIGIT_PX[0]
        return [0, 1, 2].map(c => ' ▀▄█'[Number(halfRows(px, c)[2 * r]) + 2 * Number(halfRows(px, c)[2 * r + 1])]).join('')
      })
      .join(' '),
  )
function hsl(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}
const glow = (n: number) => Array.from({ length: n }, (_, k) => hsl((280 + (k * 120) / Math.max(1, n - 1)) % 360, 0.75, 0.65))

// a miss under the person's own threshold is a fact, not a warning: grey, no sign — 2026-12-09
const warnsMiss = (tokens: number) => prefsCache.missWarn && tokens >= prefsCache.missFrom
function cacheLook(min: number, tokens: number) {
  const isLoud = warnsMiss(tokens)
  const text = min > 0 ? `${tr.cache} ${min}${tr.min}` : `${isLoud ? '⚠ ' : ''}Cache Miss${tokens > 0 ? ` ${kTok(tokens)}` : ''}`
  const color = min > 15 ? '#3fbf8f' : !isLoud ? '#6c6c7c' : min <= 5 ? '#ef5b5b' : '#f0b429'
  return { text, color, isBold: isLoud && min <= 0 }
}
const kTok = (n: number) => (n >= 1000000 ? `${Math.round(n / 100000) / 10}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`)
const ctxLabel = (c: Context) => (c.window > 0 ? `${c.isGuess ? '≈' : ''}${kTok(c.tokens)}/${kTok(c.window)}` : '')
const grouped = (n: number) => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, tr.sep)

// pure yellow at 600k, pure red from 900k: the user's pick — 2026-10-11
function ctxColor(n: number, white = 0) {
  const ch = (v: number) => Math.round(v + (255 - v) * white).toString(16).padStart(2, '0')
  return `#${ch(255 * Math.min(1, n / 600000))}${ch(255 * (1 - Math.min(1, Math.max(0, n - 600000) / 300000)))}${ch(0)}`
}

function cacheMinutes(now: number) {
  if (!lastActive || isBusy) return -1
  return Math.max(0, Math.ceil((CACHE_TTL_MS - (now - lastActive)) / 60000))
}

async function isCostlyMiss($: EngineInterface) {
  return cacheMinutes(await $.clock.now()) === 0 && warnsMiss((await read($, context)).tokens)
}

const UK_TAG = /^uk(?![a-z])/i
const firstTag = (out: string) => /[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)?/.exec(out)?.[0] ?? ''

// LANG is set by Git Bash on Windows, so there the display language wins; unknown → English — 2026-10-06
async function detectUk($: EngineInterface) {
  const none = () => undefined
  const forced = await $.env.get('CLAUDISCOBOMBULATING_LANG').catch(none)
  if (forced) return UK_TAG.test(forced)
  const isWin = (await $.env.get('OS').catch(none)) === 'Windows_NT'
  if (!isWin) {
    const vars = [await $.env.get('LC_ALL').catch(none), await $.env.get('LC_MESSAGES').catch(none), await $.env.get('LANGUAGE').catch(none), await $.env.get('LANG').catch(none)]
    const set = vars.find(v => v && v !== 'C' && v !== 'POSIX')
    if (set) return UK_TAG.test(set)
  }
  const argv = isWin ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', '(Get-UICulture).Name'] : ['defaults', 'read', '-g', 'AppleLanguages']
  const r = await $.process.run(argv, { timeoutMs: 5000 }).catch(() => undefined)
  return UK_TAG.test(firstTag(r?.stdout ?? ''))
}

async function applyLang($: EngineInterface) {
  tr = (await detectUk($)) ? UK : EN
  const isDefault = (x: string) => x === UK.defaultText || x === EN.defaultText
  await update($, timer, t => (isDefault(t.text) && t.text !== tr.defaultText ? { ...t, text: tr.defaultText } : t))
}

const showsCache = (min: number, surface: string) => min >= 0 && (surface === 'desktop' || min <= CACHE_SHOW_BELOW)

const assetPath = ($: EngineInterface, name: string) => `${$.plugin.root.replace(/\\/g, '/')}/assets/${name}`

type Pack = keyof typeof UK.packs
const PACK_DIRS: Record<Pack, string> = { cats: '', light: 'light/' }
const PACKS = Object.keys(PACK_DIRS) as Pack[]
const packOf = (name: string): Pack => PACKS.find(x => x === name) ?? 'light'

// a kind without its own file yet borrows the cache alert's sound — 2026-12-09
async function soundFile($: EngineInterface, kind: Kind) {
  const own = assetPath($, `${kind === 'cache' ? '' : PACK_DIRS[packOf(prefsCache.sounds)]}${kind}.mp3`)
  return (await $.fs.exists(own).catch(() => false)) ? own : assetPath($, 'cache-alert.mp3')
}

const winPath = (path: string) => path.replace(/\//g, '\\')

// a console session the desktop app watches over Remote Control draws on both: its click belongs to the console — 2026-12-31
async function desktopSession($: EngineInterface) {
  const seen: readonly string[] = await $.session.surfaces().catch(() => [])
  return seen.includes('desktop') && !seen.includes('terminal') ? $.session.id() : ''
}

let isToastUp = false
// an empty body = the sound alone — 2026-12-10
async function sendAlert($: EngineInterface, kind: Kind, volume: number, body: string) {
  const file = volume > 0 ? await soundFile($, kind) : ''
  if (!file && !body) return
  const title = body ? ALERT_TITLE : ''
  const session = body ? await desktopSession($) : ''
  if (body) isToastUp = true
  const isWin = (await $.env.get('OS').catch(() => undefined)) === 'Windows_NT'
  const env: Record<string, string> = isWin
    ? {
        PB_SOUND: file ? encodeURI(`file:///${file}`) : '',
        PB_VOLUME: String(volume / 100),
        PB_TITLE: title,
        PB_BODY: xml(body),
        PB_ICON: winPath(assetPath($, 'icon.png')),
        PB_FOCUS: winPath(assetPath($, 'focus.cs')),
        PB_EXE: winPath(`${await configDir($)}/mods/ClauDiscobombulating-focus.exe`),
        PB_SESSION: session,
        PB_TAG: body ? await $.session.id() : '',
      }
    : {}
  const argv = isWin
    ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ALERT_PS]
    : ['sh', '-c', ALERT_SH, 'sh', file, String(volume), String(volume / 100), title, body, assetPath($, 'icon.png'), session ? `claude://resume?session=${session}` : '']
  const r = await $.process.run(argv, { env, timeoutMs: 20000 }).catch(err => note($, `alert failed ${String(err)}`))
  if (r?.exitCode) await note($, `alert exit ${r.exitCode} ${r.stderr.trim().slice(0, 200)}`)
}

async function alertCache($: EngineInterface) {
  $.ui.toast(tr.alertBody)
  await sendAlert($, 'cache', prefsCache.cacheVol, tr.alertBody)
}

// a `claude -p` run some agent started draws nowhere: nobody to notify — 2026-12-09
const isAttended = async ($: EngineInterface) => (await $.session.surfaces().catch(() => [])).length > 0

let rungAt = 0
let isAskToast = false
async function ring($: EngineInterface, kind: Exclude<Kind, 'cache'>) {
  if (!prefsCache[kind] || !(await isAttended($))) return
  const now = await $.clock.now()
  if (now - rungAt < RING_GAP_MS) return
  rungAt = now
  await note($, `ring ${kind}`)
  const seq = turnSeq
  await sendAlert($, kind, prefsCache[`${kind}Vol`], { done: tr.ringDone, question: tr.ringQuestion, unsure: tr.ringUnsure, error: tr.ringError, limit: tr.ringLimit }[kind])
  // answered while the toast was still on its way — 2026-12-31
  if (seq !== turnSeq && isBusy && wake === 'user') await dropToast($)
}

// a question the person has answered stays in the notification centre and opens a session that moved on — 2026-12-31
async function dropToast($: EngineInterface) {
  isToastUp = false
  isAskToast = false
  if ((await $.env.get('OS').catch(() => undefined)) !== 'Windows_NT') return
  await $.process.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', DROP_PS], { env: { PB_TAG: await $.session.id() }, timeoutMs: 10000 }).catch(() => undefined)
}

let turnSeq = 0
let stopTasks: { id: string; type: string; description: string; command?: string }[] = []
let hasCrons = false
let failure = ''
let lastRequest = ''
let wake: Wake = 'user'
let arrived: { text: string; wake: Wake }[] = []
// open until the person writes: a turn woken by a job in between does not close it — 2026-12-31
let isAsked = false
let dialogs = 0
let replies = 0

function onReply() {
  isAsked = false
  replies++
}

async function judgeTurn($: EngineInterface, answer: string): Promise<Verdict> {
  const sure = (kind: Verdict['kind']) => ({ kind, isSure: true })
  if (!answer.trim()) return sure('waiting')
  const rows = await read($, agents)
  if (stopTasks.some(t => !/^(?:shell|monitor)$/i.test(t.type) || !!rows[t.id] || AGENT_CLI.test(t.command ?? ''))) return sure('waiting')
  const running = [...stopTasks.map(t => t.command || t.description), ...(hasCrons ? ['a scheduled wake-up of this session'] : [])]
  const turn = { request: lastRequest, wake, answer, running }
  if (endsAsking(answer)) return sure('question')
  if (isInterim(turn)) return sure('waiting')
  const r = await $.model.complete({ model: 'haiku', effort: 'medium', maxTokens: 4096, timeoutMs: 20000, prompt: kindPrompt(turn) }).catch(() => undefined)
  return (r?.isAnswered ? parseVerdict(r.text) : undefined) ?? guessVerdict(turn)
}

type Room = { used: number; limit: number; canForce: boolean }
let judgedAt = 0
let isMilestone = false
let isJudging = false
let forced: { previous: string | undefined } | undefined
let workedMs = 0
let workSince = 0

const worked = (now: number) => workedMs + (workSince ? now - workSince : 0)

function restartWork(now: number) {
  workedMs = 0
  if (workSince) workSince = now
}

async function smartRoom($: EngineInterface): Promise<Room | undefined> {
  if (!prefsCache.smart || isCompacting || isCompactRun) return undefined
  const used = (await $.session.usage().catch(() => undefined))?.context.tokens ?? 0
  if (used < judgedAt) judgedAt = 0
  if (used < prefsCache.smartFrom || worked(await $.clock.now()) < SMART_WORK_MS || !(await isAttended($))) return undefined
  const context = (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.context
  const threshold = context?.breakdown?.isAutoCompactEnabled ? context.breakdown.autoCompactThreshold : undefined
  const limit = threshold || context?.window || 0
  if (!limit) return undefined
  return { used, limit, canForce: !!threshold }
}

async function judge($: EngineInterface, room: Room, isMidTurn: boolean) {
  isJudging = true
  isMilestone = false
  judgedAt = room.used
  restartWork(await $.clock.now())
  const stop = new AbortController()
  const timer = $.clock.after(JUDGE_MS, () => stop.abort())
  try {
    const r = await $.model.fork({ prompt: judgePrompt({ ...room, isMidTurn }), effort: 'low' }, { signal: stop.signal }).catch(err => String(err))
    const said = typeof r === 'string' ? r : r.isAnswered ? r.text : r.reason
    const cost = typeof r === 'string' || !('usage' in r) ? '' : ` [${r.usage.input_tokens + r.usage.cache_creation_input_tokens} new, ${r.usage.cache_read_input_tokens} cached, ${r.usage.output_tokens} out]`
    await note($, `smart ${isMidTurn ? 'mid-turn' : 'turn end'} at ${kTok(room.used)}/${kTok(room.limit)}: ${said.trim().slice(0, 120)}${cost}`)
    return typeof r !== 'string' && r.isAnswered && isCompactNow(r.text)
  } finally {
    timer.cancel()
    isJudging = false
  }
}

async function smartCompact($: EngineInterface, seq: number, isWaiting: boolean) {
  const room = await smartRoom($)
  if (!room || isJudging || (isWaiting && room.used - judgedAt < SMART_MILESTONE_TOKENS)) return
  if (!(await judge($, room, false))) return
  if (seq !== turnSeq || isBusy || isCompacting || isCompactRun || isAsked || !prefsCache.smart) return
  if ((await $.session.info().catch(() => undefined))?.state?.status === 'waiting') return
  // a draft in the prompt box is the next task on its way: it would wait out the compact — 2026-12-09
  const draftText = await $.prompt.read().then(b => b.text).catch(() => '')
  if (draftText.trim()) return
  $.ui.toast(tr.smartCompact)
  isCompacting = true
  try {
    await compact($)
  } finally {
    isCompacting = false
  }
}

async function smartMidTurn($: EngineInterface) {
  if (!prefsCache.smart || isJudging || forced || !isBusy || isAsked || dialogs) return
  // the fork sees calls up to the last request only: a step closed by this very call waits for the next one — 2026-12-24
  const isClosed = isMilestone
  const room = await smartRoom($)
  if (!room?.canForce || room.used < FORCED_FROM || isJudging) return
  if (room.used - judgedAt < (isClosed ? SMART_MILESTONE_TOKENS : SMART_BLIND_TOKENS)) return
  const seq = turnSeq
  if (!(await judge($, room, true)) || seq !== turnSeq || !isBusy || forced || isCompacting || isCompactRun || isAsked || dialogs) return
  // the window is the whole process's: a running subagent would be compacted with it — 2026-12-24
  if ((await $.agent.list().catch(() => [])).some(a => a.status === 'running')) return
  // $.session.compact refuses while a turn runs; a lowered window makes the engine compact before the next step — 2026-12-24
  forced = { previous: await $.env.get('CLAUDE_CODE_AUTO_COMPACT_WINDOW') }
  await $.env.set('CLAUDE_CODE_AUTO_COMPACT_WINDOW', FORCED_WINDOW)
  $.ui.toast(tr.smartStep)
}

async function releaseWindow($: EngineInterface) {
  if (!forced) return
  const { previous } = forced
  forced = undefined
  await $.env.set('CLAUDE_CODE_AUTO_COMPACT_WINDOW', previous)
}

const MILESTONE_TOOL = /^(?:TodoWrite|TaskUpdate|.*__update_plan)$/
const COMMIT = /\bgit\b[^\n;&|]*\bcommit\b/
const DIALOG_TOOL = /^(?:AskUserQuestion|ExitPlanMode)$/
// the desktop app shows this question in a box of its own, so the answer's text may hold none: 151 of 403 real calls — 2026-12-31
const isBoxQuestion = (tool: string, ask: unknown) => /__wrap_up$/.test(tool) && typeof ask === 'string' && !!ask.trim()
const isStepClosed = (tool: string, command: unknown) => MILESTONE_TOOL.test(tool) || (typeof command === 'string' && COMMIT.test(command))

async function afterTurn($: EngineInterface, seq: number, reason: string, answer: string) {
  if (reason === 'aborted') return
  if (reason !== 'answer') {
    // StopFailure may land after the turn's end — 2026-12-10
    await $.clock.sleep(300)
    if (seq === turnSeq) await ring($, isLimit(failure, answer) ? 'limit' : 'error')
    return
  }
  const seen = replies
  if (endsAsking(answer)) isAsked = true
  const isSmart = !!(await smartRoom($))
  if (!isSmart && ((!prefsCache.done && !prefsCache.question && !prefsCache.unsure) || !(await isAttended($)))) return
  const { kind, isSure } = await judgeTurn($, answer)
  if (kind === 'question' && seen === replies) isAsked = true
  // the session turns idle a moment after the turn's end; busy past that = a background agent — 2026-12-09
  await $.clock.sleep(300)
  const status = (await $.session.info().catch(() => undefined))?.state?.status
  await note($, `turn end: ${kind}${isSure ? '' : ' (unsure)'}, woken by ${wake}${status ? ` (${status})` : ''}`)
  if (seq !== turnSeq || isBusy || status === 'busy') return
  const sound = !isSure && prefsCache.unsure ? 'unsure' : kind === 'waiting' ? undefined : kind === 'question' ? 'question' : 'done'
  if (sound) void ring($, sound).catch(() => undefined)
  if (!isSmart) return
  if (isAsked) await note($, 'smart held: a question is open')
  else await smartCompact($, seq, kind === 'waiting' || !isSure)
}

// the states that wait on the person's word; `dialog open` is a menu they opened themselves — 2026-12-09
const ASKS = new Set(['permission prompt', 'input needed', 'goal proposal', 'sandbox request', 'worker request'])
let waitSeq = 0
let asking = 0

async function askPerson($: EngineInterface, question: string, options: AskOptions) {
  asking++
  try {
    return await $.ui.ask(question, options)
  } finally {
    asking--
  }
}

let introDone = false
let introBusy = false
let introAfter = 0
let introClaim = 0

async function finishIntro($: EngineInterface) {
  introDone = true
  await $.store.set('intro', INTRO).catch(() => undefined)
  await update($, intro, () => 0)
}

async function answerIntro($: EngineInterface, step: number, isYes: boolean) {
  if (step === 1) {
    await setPrefs($, { smart: isYes })
    await update($, intro, () => 2)
    return
  }
  await setPrefs($, { done: isYes, question: isYes, unsure: isYes, error: isYes, limit: isYes })
  await finishIntro($)
}

async function askIntro($: EngineInterface) {
  const options = [tr.introYes, tr.introNo]
  const from = await $.clock.now()
  const smart = await askPerson($, tr.introSmart, { options, header: 'Autocompact' }).catch(() => '')
  const now = await $.clock.now()
  if (!smart && now - from < INTRO_UNSEEN_MS) {
    introAfter = now + 60000
    return
  }
  await answerIntro($, 1, smart === tr.introYes)
  const bell = await askPerson($, tr.introBell, { options, header: tr.grpAlerts.slice(0, 12) }).catch(() => '')
  await answerIntro($, 2, bell === tr.introYes)
}

async function maybeIntro($: EngineInterface, now: number) {
  introAfter ||= now + INTRO_WAIT_MS
  if (introDone || introBusy || isBusy || isCompacting || isCompactRun || now < introAfter) return
  introBusy = true
  try {
    if ((await $.store.get('intro').catch(() => undefined)) === INTRO) {
      introDone = true
      if (await read($, intro)) await update($, intro, () => 0)
      return
    }
    const seen = await $.session.surfaces().catch(() => [])
    if (!isFull) {
      // the desktop band asks with its own buttons: a dialog outside a turn is untested there — 2026-12-09
      if (seen.some(x => x === 'desktop') && !(await read($, intro))) await update($, intro, () => 1)
      return
    }
    if (seen.length === 0) return
    const claim = await $.store.get('introClaim').catch(() => undefined)
    if (typeof claim === 'number' && claim !== introClaim && now - claim < INTRO_CLAIM_MS) return
    introClaim = now
    await $.store.set('introClaim', now).catch(() => undefined)
    await askIntro($)
  } finally {
    introBusy = false
  }
}

async function alertQuiet($: EngineInterface) {
  const five = (await read($, limits)).find(l => l.kind === 'five_hour')
  // the 99% suppression rides on the auto compact running; with it off the alert is due as usual — 2026-11-03
  return (prefsCache.autoCompact && (five?.percentUsed ?? 0) >= AUTO_COMPACT_AT) || (await read($, sinceCompact)) < COMPACT_QUIET_MSGS
}

function nextAt(h: number, m: number, now: number) {
  const d = new Date(now)
  d.setHours(h, m, 0, 0)
  if (d.getTime() <= now) d.setDate(d.getDate() + 1)
  return d.getTime()
}

function inFor(ms: number) {
  const m = Math.max(0, Math.round(ms / 60000))
  return m >= 60 ? `${Math.floor(m / 60)}${tr.hour} ${m % 60}${tr.min}` : `${m}${tr.min}`
}

async function shownDraft($: EngineInterface): Promise<Draft> {
  const d = await read($, draft)
  if (d.isSet) return d
  const reset = (await read($, limits)).find(l => l.kind === 'five_hour')?.resetsAt
  const base = reset ? Date.parse(reset) + 60000 : Date.now() + 3600000
  const t = new Date(Math.ceil(base / 300000) * 300000)
  return { h: t.getHours(), m: t.getMinutes(), isSet: false }
}

async function nudgeDraft($: EngineInterface, part: 'h' | 'm', dir: number) {
  const d = await shownDraft($)
  const next = part === 'h' ? { ...d, h: wrap(d.h + dir, 24) } : { ...d, m: wrap(d.m + dir * 5, 60) }
  await update($, draft, () => ({ ...next, isSet: true }))
}

async function armTimer($: EngineInterface) {
  const d = await shownDraft($)
  const at = nextAt(d.h, d.m, Date.now())
  await update($, timer, t => ({ ...t, at }))
  await note($, `timer armed for ${new Date(at).toString()}`)
  $.ui.toast(tr.armed(`${two(d.h)}:${two(d.m)}`))
}

// a Button press leaves the keys with the prompt: the pane takes them first, or the focus is refused — 2026-10-30
async function focusText($: EngineInterface) {
  await $.ui.open({ id: PANE, title: 'ClauDiscobombulating', columns: PANE_COLS, focus: true })
  await $.ui.focus({ requestId: PANE, key: 'timer-text' }).catch(() => undefined)
}

async function fireTimer($: EngineInterface) {
  const t = await read($, timer)
  if (!t.at || Date.now() < t.at) return
  await update($, timer, x => ({ ...x, at: 0 }))
  await update($, draft, x => ({ ...x, isSet: false }))
  await note($, `timer fired: ${t.text}`)
  await $.prompt.submit({ text: t.text || tr.defaultText, asUser: true })
}

async function compactEffort($: EngineInterface, effort: string) {
  const previous = await $.env.get('CLAUDE_CODE_EFFORT_LEVEL')
  // Claude Code compares env-resolved effort before its cache confirmation — 2026-10-16
  await $.env.set('CLAUDE_CODE_EFFORT_LEVEL', effort)
  try {
    return await runInjected($, 'effort', effort)
  } finally {
    await $.env.set('CLAUDE_CODE_EFFORT_LEVEL', previous)
  }
}

let isCompactRun = false
let compactFailedAt = 0
// a command may not run from inside a command's own hook: the typed /compact waits here for the next tick — 2026-12-10
let typedCompact: string | undefined
// a prompt typed during the compact runs when the queue frees up, maybe before the model is back: turn.step pins it here — 2026-12-09
let compactHome: Live | undefined

async function compact($: EngineInterface, instructions = ''): Promise<boolean> {
  if (isCompactRun) return false
  isCompactRun = true
  try {
    return await compactOnHaiku($, instructions)
  } finally {
    isCompactRun = false
  }
}

// a level given at launch (`--effort`, the desktop app) is in no settings source: only `/effort current` names it — 2026-12-26
async function engineEffort($: EngineInterface) {
  const r = await runInjected($, 'effort', 'current').catch(() => undefined)
  return parseEffort(r?.text ?? '') ?? ''
}

async function compactOnHaiku($: EngineInterface, instructions: string) {
  const model = await $.session.model()
  const flagged = ((await $.settings.read({ source: 'flag' })) as SavedSettings).effortLevel
  const effort = (await engineEffort($)) || (await read($, live)).effort || (isLevel(flagged) ? flagged : await savedEffort($, model))
  const fam = MODELS[modelIndex(model)]
  const isSwitch = fam?.family !== 'haiku'
  const isRaise = isSwitch || effort !== 'high'
  if (isSwitch) compactHome = { model, effort }
  try {
    if (isSwitch) {
      $.ui.toast(tr.compactOnHaiku)
      await runInjected($, 'model', 'haiku')
    }
    // effort goes after a model switch: the app re-sends its own at every switch — 2026-10-10
    if (isRaise) await compactEffort($, 'high')
    const r = await runInjected($, 'compact', instructions || undefined)
    await note($, `compact on haiku → ${(r.text ?? '').slice(0, 90)}`)
    const doneAt = await $.clock.now()
    await update($, compactedAt, () => doneAt)
    await update($, sinceCompact, () => 0)
    return true
  } catch (err) {
    $.ui.toast(tr.compactFailed)
    await note($, `compact failed ${String(err)}`)
    compactFailedAt = await $.clock.now()
    const failAt = compactFailedAt
    await update($, compactedAt, () => failAt)
    return false
  } finally {
    if (isSwitch) {
      await runInjected($, 'model', fam?.id ?? model).catch(() => undefined)
      // an older Claude Code reads `opus` as Opus 5.5: a session on 5.6 came back a version down — 2026-12-24
      const back = await settledModel($, model).catch(() => model)
      if (back !== model) await runInjected($, 'model', model).catch(() => undefined)
      await update($, live, l => ({ ...l, model }))
    }
    if (isRaise && (isSwitch || isLevel(effort))) {
      await compactEffort($, isLevel(effort) ? effort : 'auto').catch(() => undefined)
      await update($, live, l => ({ ...l, effort }))
    }
    compactHome = undefined
  }
}

const checkEveryMs = (p: number) => (p >= 95 ? 1000 : p >= 90 ? 30000 : p >= 75 ? 60000 : 300000)

type BoolPref = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs]
type TokenPref = 'smartFrom' | 'missFrom'
type VolumePref = 'doneVol' | 'questionVol' | 'unsureVol' | 'errorVol' | 'limitVol' | 'cacheVol'

const VOLUMES: VolumePref[] = ['doneVol', 'questionVol', 'unsureVol', 'errorVol', 'limitVol', 'cacheVol']
const PREFS_EVERY_MS = 30000
let prefsAt = 0
let prefsSeq = 0

async function loadPrefs($: EngineInterface) {
  const seq = prefsSeq
  const got: Record<string, unknown> = {}
  for (const [key, plain] of Object.entries(PREF_DEFAULTS)) {
    const v = await $.store.get(key).catch(() => undefined)
    const fallback = key === 'limit' ? got.error : key === 'unsure' ? got.done : key === 'unsureVol' ? got.doneVol : plain
    got[key] = typeof v === typeof fallback ? v : fallback
  }
  // a press that landed during the reads is newer than they are — 2026-12-09
  if (seq !== prefsSeq) return
  prefsCache = got as Prefs
  await mirrorPrefs($)
}

const samePrefs = (a: Prefs) => Object.entries(prefsCache).every(([key, v]) => a[key as keyof Prefs] === v)

async function mirrorPrefs($: EngineInterface) {
  if (!samePrefs(await read($, prefs))) await update($, prefs, () => prefsCache)
}

async function setPrefs($: EngineInterface, patch: Partial<Prefs>) {
  prefsSeq++
  prefsCache = { ...prefsCache, ...patch }
  await update($, prefs, () => prefsCache)
  for (const [key, v] of Object.entries(patch)) await $.store.set(key, v).catch(() => undefined)
}

const togglePref = ($: EngineInterface, key: BoolPref) => setPrefs($, { [key]: !prefsCache[key] })
function nudgeTokens($: EngineInterface, key: TokenPref, dir: number) {
  const step = TOKEN_STEPS[key]
  return setPrefs($, { [key]: clamp((Math.round(prefsCache[key] / step) + dir) * step, step, 950000) })
}

let previewTimer: Timer | undefined

async function nudgeVolume($: EngineInterface, keys: VolumePref[], kind: Kind, dir: number) {
  const top = Math.max(...keys.map(k => prefsCache[k]))
  const volume = clamp(top + dir * VOLUME_STEP, 0, 100)
  await setPrefs($, Object.fromEntries(keys.map(k => [k, volume])))
  preview($, kind, volume)
}

function preview($: EngineInterface, kind: Kind, volume: number) {
  previewTimer?.cancel()
  previewTimer = $.clock.after(400, () => void sendAlert($, kind, volume, ''))
}

async function nudgePack($: EngineInterface, dir: number) {
  const next = (PACKS.indexOf(packOf(prefsCache.sounds)) + dir + PACKS.length) % PACKS.length
  await setPrefs($, { sounds: PACKS[next]! })
  preview($, 'done', prefsCache.doneVol)
}

type SettingRow = { id: string; label: string; on?: boolean; press?: () => unknown; value?: string; isChoice?: boolean; nudge?: (dir: number) => unknown }
type SettingGroup = { id: string; title: string; rows: SettingRow[] }

function settingGroups($: EngineInterface, p: Prefs): SettingGroup[] {
  const flip = (id: BoolPref, label: string): SettingRow => ({ id, label, on: p[id], press: () => togglePref($, id) })
  const tokens = (id: TokenPref, label: string): SettingRow => ({ id, label, value: kTok(p[id]), nudge: dir => nudgeTokens($, id, dir) })
  const volume = (id: VolumePref, kind: Kind) => ({ value: `${p[id]}%`, nudge: (dir: number) => nudgeVolume($, [id], kind, dir) })
  const isEven = VOLUMES.every(k => p[k] === p[VOLUMES[0]!])
  return [
    { id: 'compact', title: 'Compact', rows: [flip('autoCompact', tr.setAutoCompact), flip('smart', tr.setSmart), tokens('smartFrom', tr.setSmartFrom)] },
    { id: 'miss', title: tr.grpMiss, rows: [flip('missWarn', tr.setMissWarn), tokens('missFrom', tr.setMissFrom)] },
    {
      id: 'alerts',
      title: tr.grpAlerts,
      rows: [
        { ...flip('done', tr.setDone), ...volume('doneVol', 'done') },
        { ...flip('question', tr.setQuestion), ...volume('questionVol', 'question') },
        { ...flip('unsure', tr.setUnsure), ...volume('unsureVol', 'unsure') },
        { ...flip('error', tr.setError), ...volume('errorVol', 'error') },
        { ...flip('limit', tr.setLimit), ...volume('limitVol', 'limit') },
        { id: 'cacheVol', label: tr.setCacheVol, ...volume('cacheVol', 'cache') },
        { id: 'allVol', label: tr.setAllVol, value: isEven ? `${p.doneVol}%` : '≠', nudge: dir => nudgeVolume($, VOLUMES, 'done', dir) },
        { id: 'sounds', label: tr.setSounds, value: tr.packs[packOf(p.sounds)], isChoice: true, nudge: dir => nudgePack($, dir) },
      ],
    },
    { id: 'update', title: tr.grpUpdate, rows: [flip('updateNotify', tr.setUpdateNotify), flip('silentUpdate', tr.setSilentUpdate)] },
    ...(isFull ? [{ id: 'window', title: tr.grpWindow, rows: [flip('freeSize', tr.setFreeSize)] }] : []),
  ]
}

const VALUE_COLS = 5

// surfaces other than the terminal draw native buttons: no padding, no hover scopes — 2026-12-09
function plainSettings($: EngineInterface, ui: Pick<Elements['desktop'], 'Box' | 'Button' | 'Text'>, p: Prefs, width: number, rowGap = 0): RenderElement {
  const { Box, Button, Text } = ui
  return (
    <Box key="settings-plain" flexDirection="column" gap={1}>
      {settingGroups($, p).map(g => (
        <Box key={g.id} flexDirection="column" gap={rowGap}>
          <Text bold>{g.title}</Text>
          {g.rows.map(row => (
            <Box key={row.id} flexDirection="row" alignItems="center" justifyContent="space-between" width={Math.min(width, 60)}>
              <Text>{row.label}</Text>
              <Box flexDirection="row" alignItems="center" gap={1}>
                {row.nudge ? <Button key={`${row.id}-down`} label={row.isChoice ? '◀' : '−'} onPress={() => void row.nudge?.(-1)} /> : null}
                {row.nudge ? <Text>{row.value ?? ''}</Text> : null}
                {row.nudge ? <Button key={`${row.id}-up`} label={row.isChoice ? '▶' : '+'} onPress={() => void row.nudge?.(1)} /> : null}
                {row.press ? <Button key={row.id} label={row.on ? `● ${tr.on}` : `○ ${tr.off}`} onPress={() => void row.press?.()} /> : null}
              </Box>
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  )
}

async function toggleSettingsPane($: EngineInterface) {
  const isOpen = (await $.ui.panes().catch(() => [])).some(x => x.id === PREFS_PANE)
  if (isOpen) {
    await $.ui.close({ id: PREFS_PANE })
    return
  }
  const r = await $.ui.open({ id: PREFS_PANE, title: tr.settings }).catch(() => undefined)
  if (r?.isPlaced) return
  // an app that seats no pane gets the settings in the band itself — 2026-12-09
  await $.ui.close({ id: PREFS_PANE }).catch(() => undefined)
  await update($, settings, v => !v)
}

async function autoCompact($: EngineInterface) {
  if (!prefsCache.autoCompact) return
  const five = (await read($, limits)).find(l => l.kind === 'five_hour')
  const now = await $.clock.now()
  if (five && now - lastCheck < checkEveryMs(lastPercent)) return
  lastCheck = now
  lastPercent = five?.percentUsed ?? 0
  if (!five || five.percentUsed < AUTO_COMPACT_AT || isCompacting) return
  if (five.resetsAt && Date.parse(five.resetsAt) - now < NO_COMPACT_BEFORE_RESET_MS) return
  isCompacting = true
  try {
    if (now - (await read($, compactedAt)) < COMPACT_GRACE_MS) return
    const used = (await $.session.usage().catch(() => undefined))?.context.tokens ?? (await guessTokens($))
    if (used < LIMIT_COMPACT_FROM) return
    const key = five.resetsAt ?? `t${Math.floor(now / 18000000)}`
    if ((await read($, compactedFor)) === key) return
    $.ui.toast(tr.autoCompact(Math.floor(five.percentUsed)))
    if (isBusy && turnId) {
      await $.turn.abort({ turnId }).catch(err => note($, `auto abort failed ${String(err)}`))
      isBusy = false
    }
    await note($, `auto compact at ${five.percentUsed}%`)
    if (await compact($)) {
      compactedKey = key
      await update($, compactedFor, () => key)
    }
  } finally {
    isCompacting = false
  }
}

async function sessions($: EngineInterface) {
  try {
    await $.command.run({ command: 'resume' })
  } catch (err) {
    $.ui.toast(tr.resumeFailed)
    await note($, `sessions failed ${String(err)}`)
  }
}

async function lastSession($: EngineInterface) {
  try {
    const here = (await $.session.cwd()) || '/'
    const dir = `${await configDir($)}/projects/${here.replace(/[^A-Za-z0-9]/g, '-')}`
    const current = `${await $.session.id()}.jsonl`
    const files = await $.fs.list(dir).catch(() => [])
    const newest = files
      .filter(f => f.kind === 'file' && f.name.endsWith('.jsonl') && f.name !== current && f.size >= 2048)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]
    if (!newest) {
      $.ui.toast(tr.noLastSession)
      return
    }
    await $.command.run({ command: 'resume', args: newest.name.slice(0, -'.jsonl'.length) })
  } catch (err) {
    $.ui.toast(tr.resumeFailed)
    await note($, `last session failed ${String(err)}`)
  }
}

async function resume($: EngineInterface, surface: string) {
  const text = surface === 'terminal' ? RESUME_TERMINAL : RESUME_OTHER
  if ((await isCostlyMiss($)) && !(await alertQuiet($))) {
    const answer = await askPerson($, tr.resumeAsk, { options: [tr.yes, tr.no] }).catch(() => '')
    if (answer !== tr.yes) return
  }
  await note($, `resume → ${text}`)
  await $.prompt.submit({ text, asUser: true })
}

let guessedAt = 0
let isCompacted = false
let compactedKey = ''
let latestSeen = ''
let guessed = 0
// no response yet after a compaction → usage() has no tokens; /context's local estimate fills in — 2026-10-14
async function guessTokens($: EngineInterface) {
  const now = Date.now()
  if (now - guessedAt < GUESS_EVERY_MS) return guessed
  guessedAt = now
  const b = (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.context.breakdown
  if (b) guessed = b.totalTokens
  return guessed
}

let polling = false
async function poll($: EngineInterface) {
  // a tick is skipped rather than overlapped: the reads below are not atomic together — 2026-10-11
  if (polling) return
  polling = true
  try {
    if (typedCompact !== undefined) {
      const args = typedCompact
      typedCompact = undefined
      void compact($, args)
    }
    if (isFull) await fireTimer($)
    const tick = await $.clock.now()
    if (!lastActive) lastActive = await read($, activeAt)
    if (isBusy) lastActive = tick
    const left = cacheMinutes(tick)
    if (left !== (await read($, cacheLeft))) await update($, cacheLeft, () => left)
    const quiet = await alertQuiet($)
    if (!quiet && left > 0 && left <= ALERT_MIN && warnsMiss((await read($, context)).tokens) && (await read($, alerted)) !== lastActive) {
      await update($, alerted, () => lastActive)
      void alertCache($).catch(() => undefined)
    }
    await adoptShared($).catch(() => undefined)
    await resync($).catch(() => undefined)
    if (tick - prefsAt >= PREFS_EVERY_MS) {
      prefsAt = tick
      await loadPrefs($).catch(() => undefined)
    }
    void maybeIntro($, tick).catch(err => note($, `intro failed ${String(err)}`))
    const u = await $.session.usage().catch(() => undefined)
    const c = u?.context
    if (c) {
      const has = typeof c.tokens === 'number'
      if (has) isCompacted = false
      const isGuess = !has && isCompacted && c.window > 0
      const tokens = isGuess ? await guessTokens($) : (c.tokens ?? 0)
      if (!isGuess) guessedAt = 0
      const fresh: Context = { tokens, window: has || isGuess ? c.window : 0, percent: typeof c.percent === 'number' ? Math.round(c.percent) : tokens && c.window ? Math.round((tokens / c.window) * 100) : -1, isGuess }
      const seen = await read($, context)
      if (seen.tokens !== fresh.tokens || seen.window !== fresh.window || seen.percent !== fresh.percent || !seen.isGuess !== !fresh.isGuess) await update($, context, () => fresh)
      measured(fresh.tokens)
      kickCount($)
    }
    const now = Date.now()
    const ls = await read($, limits)
    if (ls.some(l => l.resetsAt && Date.parse(l.resetsAt) <= now)) {
      // the API reports a new window only with the next response, so zero it locally — 2026-10-02
      await update($, limits, xs => xs.map(l => (l.resetsAt && Date.parse(l.resetsAt) <= now ? { kind: l.kind, percentUsed: 0 } : l)))
    }
    void autoCompact($).catch(err => note($, `auto compact failed ${String(err)}`))
    if (!isFull) return
    void tailShells($).catch(() => undefined)
    const m = Math.floor(tick / 60000)
    if (m !== (await read($, minute))) await update($, minute, () => m)
    const panes = await $.ui.panes().catch(() => [])
    const up = panes.some(x => x.id === PANE && x.isPlaced && x.isShown)
    if (up !== (await read($, paneUp))) await update($, paneUp, () => up)
    if ((!up && panes.some(x => x.id === PANE)) || isShort()) void fitPane($).catch(err => note($, `fit failed ${String(err)}`))
    const model = await $.session.model()
    const raw = ((await $.settings.read({ source: 'flag' })) as { effortLevel?: unknown }).effortLevel
    const flagEffort = typeof raw === 'string' ? raw : ''
    const seen = await read($, flag)
    const p = await read($, pending)
    const cur = await read($, live)
    let nextLive = cur
    const known = versionLabel(model)
    const fam = MODELS[modelIndex(model)]?.family
    if (known && fam && labels[fam] !== known) {
      labels[fam] = known
      await $.store.set(`label:${fam}`, known).catch(() => undefined)
    }
    if (!p.model && model && model !== cur.model) {
      nextLive = { ...nextLive, model }
      // app re-sends its own effort on every model switch — 2026-10-02
      if (cur.model) nextLive = { ...nextLive, effort: flagEffort || (await savedEffort($, model)) || cur.effort }
    }
    if (flagEffort !== seen) {
      await update($, flag, () => flagEffort)
      if (seen !== UNREAD || !cur.effort) {
        nextLive = { ...nextLive, effort: flagEffort }
        if (p.effort) await update($, pending, q => ({ ...q, effort: '' }))
        await note($, `app effort → ${flagEffort || 'unset'}`)
      }
    }
    if (!nextLive.effort) {
      const saved = await savedEffort($, model)
      if (saved) nextLive = { ...nextLive, effort: saved }
    }
    if (nextLive !== cur) await update($, live, () => nextLive)
  } catch (err) {
    // a lasting failure would rewrite the log every second: same text at most once a minute — 2026-11-05
    const msg = String(err)
    const at = Date.now()
    if (msg !== pollErr || at - pollErrAt >= 60000) {
      pollErr = msg
      pollErrAt = at
      await note($, `poll failed ${msg}`)
    }
  } finally {
    polling = false
  }
}

let isFull = false
let pollErr = ''
let pollErrAt = 0
let sharedAt = 0
let sharedStamp = ''
let sharedCache: Shared | undefined
let lastActive = 0
let isBusy = false
let isCompacting = false
let permMode = ''
let lastCheck = 0
let lastPercent = 0
let turnId = ''

type Shared = { at: number; limits: Limit[] }

// each session hears only its own API replies; the store carries the freshest to the rest — 2026-10-02
async function sharedPath($: EngineInterface) {
  // CLAUDE_CONFIG_DIR wins, as for keybindings and projects — 2026-11-05
  const home = await homeDir($)
  return home ? `${await configDir($)}/mods/ClauDiscobombulating-limits.json` : undefined
}

async function shareLimits($: EngineInterface, ls: Limit[]) {
  sharedAt = Date.now()
  const path = await sharedPath($)
  if (path) await $.fs.write(path, JSON.stringify({ at: sharedAt, limits: ls })).catch(() => undefined)
}

async function adoptShared($: EngineInterface) {
  const path = await sharedPath($)
  if (!path) return
  // parsed again only when the file's mtime moved: poll runs every second — 2026-11-05
  let v: Shared | undefined
  try {
    const stat = await $.fs.stat(path).catch(() => undefined)
    const stamp = stat ? `${path}|${stat.size}|${stat.mtimeMs}` : ''
    if (stamp && stamp === sharedStamp && sharedCache) v = sharedCache
    else {
      v = JSON.parse(await $.fs.read(path)) as Shared
      sharedStamp = stamp
      sharedCache = v
    }
  } catch {
    return
  }
  if (!v || !Array.isArray(v.limits) || (v.at <= sharedAt && (await read($, limits)).length > 0)) return
  sharedAt = v.at
  await update($, limits, () => v.limits)
}
let effortTimer: Timer | undefined
let modelTimer: Timer | undefined
let pollEvery: Timer | undefined
let injected = 0

// a command mid-turn waits in the queue as a visible prompt: model applies at the turn's end, effort per step — 2026-10-29
let stepEffort = ''
let modelAfterTurn = false

// headless, session.model() names the old model ≈25 ms after /model has answered — 2026-12-30
async function settledModel($: EngineInterface, wanted: string) {
  let model = await $.session.model()
  for (let i = 0; i < 10 && modelIndex(model) !== modelIndex(wanted); i++) {
    await $.clock.sleep(50)
    model = await $.session.model()
  }
  return model
}

async function applyModel($: EngineInterface) {
  const p = await read($, pending)
  if (!p.model) return
  if (isBusy) {
    modelAfterTurn = true
    return
  }
  const cur = await read($, live)
  if (p.model !== cur.model) {
    try {
      const r = await runInjected($, 'model', p.model)
      const text = r.text ?? ''
      // a terminal runs /model as a panel and returns no text: a refusal stands in the transcript already — 2026-12-30
      if (text && !/Set model to|Kept model as/.test(text)) $.ui.toast(text.slice(0, 160))
      await note($, `/model ${p.model} → ${text.slice(0, 90)}`)
    } catch (err) {
      $.ui.toast(`ClauDiscobombulating: /model ${p.model} failed`)
      await note($, `/model failed ${String(err)}`)
    }
    const model = await settledModel($, p.model)
    const flagged = ((await $.settings.read({ source: 'flag' })) as SavedSettings).effortLevel
    const effort = isLevel(flagged) ? flagged : await savedEffort($, model)
    await update($, live, l => ({ ...l, model, effort: effort || l.effort }))
  }
  await update($, pending, q => (q.model === p.model ? { ...q, model: '' } : q))
}

async function applyEffort($: EngineInterface) {
  const p = await read($, pending)
  if (!p.effort) return
  const cur = await read($, live)
  if (isBusy) {
    stepEffort = p.effort
    await update($, live, l => ({ ...l, effort: p.effort }))
    await update($, pending, q => (q.effort === p.effort ? { ...q, effort: '' } : q))
    return
  }
  if (p.effort !== cur.effort) {
    try {
      const r = await runInjected($, 'effort', p.effort)
      const text = r.text ?? ''
      const isRefused = REFUSED.test(text)
      const level = parseEffort(text) ?? (isRefused ? undefined : p.effort)
      if (level) await update($, live, l => ({ ...l, effort: level }))
      else $.ui.toast(text.slice(0, 160))
      await note($, `/effort ${p.effort} → ${text.slice(0, 90)}`)
    } catch (err) {
      $.ui.toast(`ClauDiscobombulating: /effort ${p.effort} failed`)
      await note($, `/effort failed ${String(err)}`)
    }
  }
  await update($, pending, q => (q.effort === p.effort ? { ...q, effort: '' } : q))
}

async function pick($: EngineInterface, zone: 'model' | 'effort', dir: number) {
  const cur = await read($, live)
  const p = await read($, pending)
  const model = p.model || cur.model
  if (zone === 'model') {
    const i = modelIndex(model)
    const target = MODELS[wrap(i < 0 ? (dir > 0 ? 0 : -1) : i + dir, MODELS.length)].id
    await update($, pending, q => ({ ...q, model: target }))
    modelTimer?.cancel()
    modelTimer = $.clock.after(APPLY_MS, () => void applyModel($))
    return
  }
  const i = EFFORTS.indexOf(p.effort || cur.effort)
  const target = EFFORTS[wrap(i < 0 ? 2 : i + dir, EFFORTS.length)]
  await update($, pending, q => ({ ...q, effort: target }))
  effortTimer?.cancel()
  effortTimer = $.clock.after(APPLY_MS, () => void applyEffort($))
}

function parseEffort(text: string) {
  const m = /set to '(\w+)' instead/.exec(text) ?? /(?:Set effort level to|Current effort level:|currently) (\w+)/.exec(text)
  const level = m?.[1]
  return isLevel(level) ? level : undefined
}

async function runInjected($: EngineInterface, command: string, args?: string) {
  injected += 1
  try {
    return await $.command.run({ command, args })
  } finally {
    injected -= 1
  }
}

const onCommand: Hook<'command.run'> = async ($, e, next) => {
  if (!isFull) return next(e)
  const r = await next(e)
  if (injected > 0) return r
  const text = r.text ?? ''
  if (e.command === 'effort') {
    const level = parseEffort(text) ?? (isLevel(e.args) && !REFUSED.test(text) ? e.args : undefined)
    if (level) await update($, live, l => ({ ...l, effort: level }))
  } else {
    const model = await $.session.model()
    await update($, live, l => ({ ...l, model }))
  }
  await note($, `typed /${e.command} ${e.args} → ${text.slice(0, 90)}`)
  return r
}

// the desktop app drives the CLI headless: session.start says surface null, the app shows up later as an attach — 2026-10-06
let pluginVersion = '?'
let pluginRepo = 'Niedvin/ClauDiscobombulating'
async function loadVersion($: EngineInterface) {
  for (const p of [`${$.plugin.root}/.claude-plugin/plugin.json`, `${$.plugin.root}/plugin.json`]) {
    try {
      const m = JSON.parse(await $.fs.read(p)) as { version?: unknown; repository?: unknown }
      if (typeof m.repository === 'string') pluginRepo = m.repository
      if (typeof m.version === 'string') {
        pluginVersion = m.version
        return
      }
    } catch {}
  }
}

function newerThan(a: string, b: string) {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  }
  return false
}

async function checkVersion($: EngineInterface) {
  const repo = pluginRepo.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '')
  if (!repo.includes('/')) return
  const r = await $.http.fetch(`https://raw.githubusercontent.com/${repo}/main/plugin/.claude-plugin/plugin.json`)
  if (!r.ok) return
  const m = JSON.parse(r.text) as { version?: unknown }
  if (typeof m.version !== 'string') return
  if (newerThan(m.version, pluginVersion)) {
    latestSeen = m.version
    await update($, latest, () => m.version)
    // silent update wins over both notifications, once per found version — 2026-11-03
    if (prefsCache.silentUpdate && silentFor !== m.version) {
      silentFor = m.version
      void doUpdate($, true)
    }
  } else if (latestSeen) {
    // a version pulled back from main must not stay offered — 2026-11-06
    latestSeen = ''
    await update($, latest, () => '')
  }
}

async function recheckVersion($: EngineInterface) {
  try {
    await checkVersion($)
    const v = await read($, latest)
    $.ui.toast(v && newerThan(v, pluginVersion) ? `✦ ${tr.updateAvail} v${v}` : tr.upToDate(pluginVersion))
  } catch {
    $.ui.toast(tr.checkFailed)
  }
}

type MarketEntry = { source?: { source?: string; path?: string; repo?: string }; installLocation?: string }

async function marketEntry($: EngineInterface) {
  try {
    const file = `${await configDir($)}/plugins/known_marketplaces.json`
    const all = JSON.parse(await $.fs.read(file)) as Record<string, MarketEntry>
    return all[PANE]
  } catch {
    return undefined
  }
}

async function sourceVersion($: EngineInterface, loc: string) {
  for (const p of [`${loc}/plugin/.claude-plugin/plugin.json`, `${loc}/.claude-plugin/plugin.json`]) {
    try {
      const m = JSON.parse(await $.fs.read(p)) as { version?: unknown }
      if (typeof m.version === 'string' && m.version) return m.version
    } catch {}
  }
  return ''
}

// claude is a .cmd shim on some Windows installs, which argv alone cannot start — 2026-11-06
async function claudeCli($: EngineInterface, args: string[]) {
  const os = await $.env.get('OS').catch(() => undefined)
  return await $.process.run(os === 'Windows_NT' ? ['cmd.exe', '/c', `claude ${args.join(' ')}`] : ['claude', ...args], { timeoutMs: 180000 })
}

async function doUpdate($: EngineInterface, quiet = false) {
  try {
    const v = await read($, latest)
    if (!quiet) $.ui.toast(tr.updating(v))
    const market = await marketEntry($)
    const loc = market?.installLocation
    // a directory marketplace is a working clone: `marketplace update` re-reads it, never pulls it — 2026-11-06
    if (market?.source?.source === 'directory' && loc) {
      const pull = await $.process.run(['git', '-C', loc, 'pull', '--ff-only'], { timeoutMs: 90000 }).catch(() => undefined)
      await note($, `git pull ${pull ? `→ ${pull.exitCode}` : 'failed'}`)
    }
    const refreshed = await claudeCli($, ['plugin', 'marketplace', 'update', PANE]).catch(() => undefined)
    if (!refreshed || refreshed.exitCode !== 0) {
      await note($, `marketplace update failed ${refreshed?.stderr.trim().slice(0, 160) ?? ''}`)
      if (!quiet) $.ui.toast(tr.updateFailed)
      return
    }
    const src = loc ? await sourceVersion($, loc) : ''
    // updating to the running version rewrites the plugin's own dir and unloads it mid-session — 2026-11-06
    if (src && !newerThan(src, pluginVersion)) {
      await note($, `update skipped: source v${src}, running v${pluginVersion}`)
      if (!quiet) $.ui.toast(tr.updateStale(src))
      return
    }
    const r = await claudeCli($, ['plugin', 'update', `${PANE}@${PANE}`, '--scope', 'user', '--json', '-y'])
    let got = ''
    try {
      const last = r.stdout.trim().split('\n').filter(Boolean).pop() ?? ''
      got = String((JSON.parse(last) as { newVersion?: unknown }).newVersion ?? '')
    } catch {}
    if (r.exitCode !== 0 || !got || !newerThan(got, pluginVersion)) {
      await note($, `plugin update failed ${r.exitCode} ${r.stderr.trim().slice(0, 160)}`)
      if (!quiet) $.ui.toast(tr.updateFailed)
      return
    }
    latestSeen = ''
    await update($, latest, () => '')
    if (quiet) return
    if (await relaunch($).catch(err => note($, `relaunch failed ${String(err)}`).then(() => false))) return
    $.ui.toast(tr.updateDone(got))
  } catch (err) {
    if (!quiet) $.ui.toast(tr.updateFailed)
    await note($, `update failed ${String(err)}`)
  }
}

const lines = (t: string) => t.split('\n').map(l => l.trim()).filter(Boolean)

// a running turn or a live subagent would die with the process — 2026-11-03
async function canRelaunch($: EngineInterface) {
  return !isBusy && !isCompacting && !isCompactRun && Object.keys(await read($, agents)).length === 0
}

// the old window dies with its process (VTE closes the pty), so the session reopens in a new one — 2026-11-03
async function relaunch($: EngineInterface): Promise<boolean> {
  if (!(await canRelaunch($))) return false
  const cwd = await $.session.root()
  const id = (await $.session.turns()) > 0 ? await $.session.id() : ''
  const helper = (await $.env.get('OS').catch(() => undefined)) === 'Windows_NT' ? await winHelper($, cwd, id) : await posixHelper($, cwd, id)
  if (!helper) return false
  await note($, `relaunch session=${id || 'none'} cwd=${cwd}`)
  $.ui.toast(tr.restarting)
  await helper()
  return true
}

async function posixHelper($: EngineInterface, cwd: string, id: string) {
  const sh = async (script: string) => (await $.process.run(['sh', '-c', script])).stdout
  const pid = Number((await sh('echo $PPID')).trim())
  if (!pid) return undefined
  const hasProc = (await sh(`[ -r /proc/${pid}/cmdline ] && echo y`)).trim() === 'y'
  let argv = hasProc ? lines(await sh(`tr '\\0' '\\n' < /proc/${pid}/cmdline`)) : (await sh(`ps -ww -o args= -p ${pid}`)).trim().split(/\s+/)
  if (!argv.some(a => /claude/i.test(a))) return undefined
  // a node/bun install runs as `node cli.js …`: the script is part of the command — 2026-11-03
  const isRuntime = /(^|\/)(node|bun|deno)(\.exe)?$/.test(argv[0]!)
  const head = isRuntime ? argv.slice(0, 2) : argv.slice(0, 1)
  const cmd = [...head.slice(0, -1), ...relaunchArgv([head.at(-1)!, ...argv.slice(head.length)], id, permMode)]
  const ppid = Number((await sh(`ps -o ppid= -p ${pid}`)).trim())
  const parent = lines(await sh(`ps -o args= -p ${ppid}`))[0]?.split(/\s+/)[0] ?? ''
  const isInShell = isShell(parent)
  const termPid = isInShell ? Number((await sh(`ps -o ppid= -p ${ppid}`)).trim()) : ppid
  const term = lines(await sh(`ps -o args= -p ${termPid}`))[0]?.split(/\s+/)[0] ?? ''
  const macTerm = (await $.env.get('TERM_PROGRAM').catch(() => undefined)) === 'Apple_Terminal'
  if (await $.env.get('TMUX').catch(() => undefined)) return undefined
  const run = cmd.map(shq).join(' ')
  const wid = (await $.env.get('WINDOWID').catch(() => undefined)) ?? ''
  const canPlace = !!wid && (await sh('command -v wmctrl >/dev/null && command -v xprop >/dev/null && command -v xwininfo >/dev/null && echo y')).trim() === 'y'
  const grid = canPlace ? '' : (await sh(`stty size </dev/$(ps -o tty= -p ${pid} | tr -d ' ') 2>/dev/null`)).trim()
  let open: string
  if (macTerm) {
    // shell-quoted first (a space in the path), then escaped for the AppleScript string — 2026-11-05
    const as = `tell application "Terminal" to do script "${`${sizeStep(grid)}cd ${shq(cwd)} && ${run}`.replace(/["\\]/g, '\\$&')}"`
    open = `osascript -e ${shq(as)} -e 'tell application "Terminal" to activate'`
  } else {
    const win = newWindow(term, cwd, cmd, isInShell, grid)
    if (!win) return undefined
    open = win.map(shq).join(' ')
  }
  const tmp = `${(await $.env.get('TMPDIR').catch(() => undefined)) || '/tmp'}/claudisco-env-${pid}`
  const script = relaunchScript(pid, hasProc, tmp, open, wid, canPlace)
  return async () => {
    // macOS has no setsid: nohup in a subshell outlives claude as well — 2026-11-03
    await $.process.run(['sh', '-c', 'if command -v setsid >/dev/null; then setsid -f sh -c "$1"; else (nohup sh -c "$1" >/dev/null 2>&1 &); fi', '_', script], { timeoutMs: 10000 })
  }
}

async function winHelper($: EngineInterface, cwd: string, id: string) {
  const ps = async (script: string) => (await $.process.run(['powershell.exe', '-NoProfile', '-Command', script])).stdout.trim()
  const pid = Number(await ps('(Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId'))
  if (!pid) return undefined
  const line = await ps(`(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`)
  const argv = splitWin(line)
  if (!argv.some(a => /claude/i.test(a))) return undefined
  const isRuntime = /(^|[\\/])(node|bun)(\.exe)?$/i.test(argv[0]!)
  const head = isRuntime ? argv.slice(0, 2) : argv.slice(0, 1)
  const cmd = [...head.slice(0, -1), ...relaunchArgv([head.at(-1)!, ...argv.slice(head.length)], id, permMode)]
  const q = (a: string) => `'${a.replace(/'/g, "''")}'`
  const wt = !!(await $.env.get('WT_SESSION').catch(() => undefined))
  const script = relaunchWin(pid, cwd, cmd, wt)
  const dir = (await $.env.get('TEMP').catch(() => undefined)) || cwd
  const file = `${dir}\\claudisco-relaunch-${pid}.ps1`
  await $.fs.write(file, script)
  return async () => {
    await ps(`Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',${q(`"${file}"`)}`)
  }
}

let countOn = false
let ctxKnown = 0
let ctxStepIn = -1
let ctxPolled = -1
let ctxStreamed = 0
let ctxPending = 0
let shownN = 0
let shownPrev = 0
let isFraming = false
let countTimer: Timer | undefined

const ctxTarget = () => ctxKnown + Math.round(ctxStreamed + ctxPending)

const countGoal = () => (isBusy ? Math.max(ctxTarget(), shownN) : ctxTarget())

function estTokens(s: string) {
  let n = 0
  for (let i = 0; i < s.length; i++) n += s.charCodeAt(i) < 128 ? 0.25 : 0.5
  return n
}

// `sent` = the pending rows this request carried: its usage counts them, later rows stay pending — 2026-10-11
function countChunk(c: TurnStepChunk, sent: number) {
  if (c.kind === 'text' || c.kind === 'thinking') ctxStreamed += estTokens(c.text)
  else if (c.kind === 'input') ctxStreamed += estTokens(c.json)
  else if (c.kind === 'stop' && c.usage) {
    ctxStepIn = c.usage.input_tokens + c.usage.cache_read_input_tokens + c.usage.cache_creation_input_tokens
    ctxKnown = ctxStepIn + c.usage.output_tokens
    ctxStreamed = 0
    ctxPending = Math.max(0, ctxPending - sent)
  }
}

// an image costs ≈1600 tokens at the API's usual downscale — 2026-10-11
function blockTokens(b: unknown): number {
  const x = (b ?? {}) as { type?: unknown; text?: unknown; content?: unknown }
  if (x.type === 'text' && typeof x.text === 'string') return estTokens(x.text)
  if (x.type === 'image') return 1600
  if (x.type !== 'tool_result') return 0
  if (typeof x.content === 'string') return estTokens(x.content)
  return Array.isArray(x.content) ? x.content.reduce((n: number, y) => n + blockTokens(y), 0) : 0
}

function measured(tokens: number) {
  if (tokens === ctxPolled) return
  ctxPolled = tokens
  // usage() counts input only: the stop chunk already gave this request with its output — 2026-10-11
  if (tokens === ctxStepIn) return
  ctxKnown = tokens
  ctxStreamed = 0
  ctxPending = 0
}

function kickCount($: EngineInterface) {
  if (countOn && !countTimer && (shownN !== countGoal() || shownPrev !== shownN)) countTimer = $.clock.every(COUNT_FRAME_MS, () => void countFrame($))
}

async function countFrame($: EngineInterface) {
  if (isFraming) return
  const to = countGoal()
  if (!countOn || (shownN === to && shownPrev === to)) {
    countTimer?.cancel()
    countTimer = undefined
    return
  }
  isFraming = true
  try {
    shownPrev = shownN
    // a sixth of the gap a frame: a 20k jump rolls ≈2.5 s instead of snapping — 2026-10-11
    if (shownN !== to) shownN += Math.sign(to - shownN) * Math.max(1, Math.ceil(Math.abs(to - shownN) / 6))
    const next = { n: shownN, prev: shownPrev }
    await update($, counted, () => next)
  } finally {
    isFraming = false
  }
}

async function toggleCount($: EngineInterface) {
  countOn = !(await read($, countMode))
  await update($, countMode, () => countOn)
  await $.store.set('countMode', countOn).catch(() => undefined)
  shownN = shownPrev = 0
  if (countOn) await update($, counted, () => ({ n: 0, prev: 0 }))
  kickCount($)
}

let danceTimer: Timer | undefined
let isBlitting = false
let stage: { columns: number; rows: number; head?: Head } = { columns: 0, rows: 0 }

async function startDance($: EngineInterface) {
  if ((await read($, dance)) > 0) return
  const at = await $.clock.now()
  await update($, reveal, () => 0)
  await update($, dance, () => at)
  runDance($, at)
}

function runDance($: EngineInterface, at: number) {
  danceTimer?.cancel()
  danceTimer = $.clock.every(DANCE_FRAME_MS, () => void danceFrame($, at))
}

async function danceFrame($: EngineInterface, at: number) {
  const t = (await $.clock.now()) - at
  if (t >= DANCE_MS + REVEAL_MS) {
    danceTimer?.cancel()
    danceTimer = undefined
    await update($, reveal, () => 1)
    await update($, dance, d => (d === at ? 0 : d))
    return
  }
  if (t >= DANCE_MS) {
    const k = Math.max(0.02, Math.round(((t - DANCE_MS) / REVEAL_MS) * 50) / 50)
    await update($, reveal, () => k)
    return
  }
  if (isBlitting || !stage.rows) return
  isBlitting = true
  try {
    await $.ui.blit({ requestId: PANE, key: 'dance', cells: danceCells(stage.columns, stage.rows, t / 1000, tr.boom, stage.head) })
  } catch {
  } finally {
    isBlitting = false
  }
}

const FG_RGB = 0xcccccc
const DIM_RGB = 0x767676
const NAMED_RGB: Record<string, number> = { black: 0x000000, gray: 0x808080, grey: 0x808080, white: 0xffffff }
const rgbOf = (c: unknown, fallback: number) => (typeof c === 'string' ? (/^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1), 16) : NAMED_RGB[c] ?? fallback) : fallback)
const scaled = (c: number, k: number) => `#${[16, 8, 0].map(s => Math.round(((c >> s) & 255) * k).toString(16).padStart(2, '0')).join('')}`

// fade-in after the dance: every colour scaled by k; Input takes no colour, so a Text stands in — 2026-10-11
function fadeTree(node: unknown, k: number, inherit: number, text: (s: string, color: string) => unknown): unknown {
  if (Array.isArray(node)) return node.map(n => fadeTree(n, k, inherit, text))
  if (!node || typeof node !== 'object') return node
  const el = node as { type: string; props?: Record<string, unknown>; children?: unknown }
  const props = { ...(el.props ?? {}) }
  let own = inherit
  if (el.type === 'Input') return text(String(props.value || props.placeholder || ''), scaled(FG_RGB, k))
  if (el.type === 'Box') {
    if (props.borderStyle) props.borderColor = scaled(rgbOf(props.borderColor, FG_RGB), k)
    if (props.backgroundColor) props.backgroundColor = scaled(rgbOf(props.backgroundColor, 0), k)
  } else if (el.type === 'Text') {
    own = rgbOf(props.color, inherit)
    if (props.dimColor) own = parseInt(scaled(own, 0.6).slice(1), 16)
    props.color = scaled(own, k)
    delete props.dimColor
  } else if (el.type === 'Button') {
    own = props.dimColor ? DIM_RGB : FG_RGB
    delete props.dimColor
    const isBare = el.children === undefined || (Array.isArray(el.children) && el.children.length === 0)
    if (isBare && typeof props.label === 'string') return { ...el, props, children: [text(props.label, scaled(own, k))] }
  }
  const out: Record<string, unknown> = { ...el, props }
  delete out.hover
  if (el.children !== undefined) out.children = fadeTree(el.children, k, own, text)
  return out
}

// pane:* runs in the engine only with 2+ panes; chat:*Effort is listed but has no engine handler — 2026-10-14
const MODEL_NEXT = 'pane:next'
const MODEL_PREV = 'pane:previous'
const EFFORT_UP = 'chat:increaseEffort'
const EFFORT_DOWN = 'chat:decreaseEffort'

// ctrl+letter reaches the engine as a control code on any layout; alt+letter matches only under a Latin one — 2026-10-14
const DEFAULT_BINDS: Record<string, string> = {
  'ctrl+q': MODEL_NEXT,
  'ctrl+e': EFFORT_UP,
  'alt+m': MODEL_NEXT,
  'alt+shift+m': MODEL_PREV,
  'alt+e': EFFORT_UP,
  'alt+shift+e': EFFORT_DOWN,
}

const configDir = async ($: EngineInterface) => (await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) || `${await homeDir($)}/.claude`

type Keybindings = { bindings?: { context?: string; bindings?: Record<string, unknown> }[] }

// once per install: a person who later removes or rebinds these keeps their choice — 2026-10-14
async function seedBindings($: EngineInterface) {
  if ((await $.store.get('bindsSeeded').catch(() => undefined)) === true) return
  const dir = await configDir($)
  const path = `${dir}/keybindings.json`
  const had = await $.fs.exists(path)
  const old = had ? await $.fs.read(path) : ''
  const kb = (had ? JSON.parse(old) : { $schema: 'https://www.schemastore.org/claude-code-keybindings.json', bindings: [] }) as Keybindings
  if (!Array.isArray(kb.bindings)) return
  const all = kb.bindings.flatMap(b => Object.entries(b.bindings ?? {}))
  const actions = new Set(all.map(([, a]) => a))
  const keys = new Set(all.map(([k]) => k.toLowerCase()))
  const add = Object.entries(DEFAULT_BINDS).filter(([k]) => !keys.has(k))
  if (add.length > 0 && !actions.has(MODEL_NEXT) && !actions.has(EFFORT_UP)) {
    if (had) {
      const backup = `${dir}/.backups/keybindings.json.${Date.now()}`
      await $.fs.write(backup, old)
      if ((await $.fs.read(backup)) !== old) return
    }
    let global = kb.bindings.find(b => b.context === 'Global')
    if (!global) {
      global = { context: 'Global', bindings: {} }
      kb.bindings.push(global)
    }
    global.bindings = { ...(global.bindings ?? {}), ...Object.fromEntries(add) }
    await $.fs.write(path, `${JSON.stringify(kb, null, 2)}
`)
    await note($, `keybindings: added ${add.map(([k]) => k).join(', ')}`)
  }
  await $.store.set('bindsSeeded', true)
}

let modelChord = ''
let effortChord = ''
async function loadChord($: EngineInterface) {
  const dir = await configDir($)
  const kb = JSON.parse(await $.fs.read(`${dir}/keybindings.json`)) as { bindings?: { bindings?: Record<string, unknown> }[] }
  const chordOf = (action: string) => {
    for (const block of kb.bindings ?? []) {
      const hit = Object.entries(block.bindings ?? {}).find(([, a]) => a === action)
      if (hit) return hit[0]
    }
    return ''
  }
  modelChord = chordOf(MODEL_NEXT)
  effortChord = chordOf(EFFORT_UP)
}

// /resume and /clear go on under a new session id with fresh atoms: the mod's own truth is written back each tick — 2026-10-14
async function resync($: EngineInterface) {
  if (isFull && !(await read($, full))) await update($, full, () => true)
  if (countOn !== (await read($, countMode))) await update($, countMode, () => countOn)
  if (latestSeen !== (await read($, latest))) await update($, latest, () => latestSeen)
  if (compactedKey && compactedKey !== (await read($, compactedFor))) await update($, compactedFor, () => compactedKey)
  await mirrorPrefs($)
}

async function enableFull($: EngineInterface, why: string) {
  if (isFull) return
  isFull = true
  await loadPrefs($).catch(err => note($, `prefs failed ${String(err)}`))
  await seedBindings($).catch(err => note($, `keybindings seed failed ${String(err)}`))
  await loadChord($).catch(() => undefined)
  await update($, full, () => true)
  await loadVersion($).catch(() => undefined)
  void checkVersion($).catch(() => undefined)
  await $.command.register({ name: 'ClauDiscobombulating', description: 'Open the model and effort pane' })
  const opened = await openPane($, why)
  growTries = 0
  if (!opened.isPlaced) void fitPane($)
  for (const m of MODELS) {
    const v = await $.store.get(`label:${m.family}`).catch(() => undefined)
    if (typeof v === 'string') labels[m.family] = v
  }
  await poll($)
  await $.tool.register({
    name: 'probe',
    description: 'ClauDiscobombulating diagnostics: model and effort as the engine and the app hold them, render metrics, recent events.',
    inputSchema: { type: 'object', properties: {} },
  })
}

export const register: Register = on => {
  let metrics: Record<string, unknown> = {}
  let isTimerBig = false
let paneRows = { timer: [-1, -1], model: [-1, -1], effort: [-1, -1], tree: [-1, -1], agents: [-1, -1] }
  let paneWidth = PANE_COLS
  let treeMax = 0
  let agentsMax = 0
  let lastWheel = 0
  let settingWheel = new Map<number, (dir: number) => unknown>()

  on('session.start', async ($, e, next) => {
    const r = await next(e)
    await applyLang($).catch(err => note($, `lang failed ${String(err)}`))
    await loadPrefs($).catch(err => note($, `prefs failed ${String(err)}`))
    // subagents die with the process: anything the store kept is a ghost — 2026-10-15
    await update($, agents, () => ({})).catch(() => undefined)
    // a reload between the forced window and its compaction loses `forced`, and the env would stay at 100k — 2026-12-24
    if ((await $.env.get('CLAUDE_CODE_AUTO_COMPACT_WINDOW').catch(() => undefined)) === FORCED_WINDOW) await $.env.set('CLAUDE_CODE_AUTO_COMPACT_WINDOW', undefined).catch(() => undefined)
    tailSeen.clear()
    outputTried.clear()
    tailAt = 0
    tailing = false
    polling = false
    pollEvery?.cancel()
    pollEvery = $.clock.every(1000, () => void poll($))
    try {
      const u = await $.session.usage()
      if (u.rateLimits.length > 0) await update($, limits, () => u.rateLimits.map(l => ({ ...l })))
      await poll($)
      const p = await read($, pending)
      // a reload inside the pick debounce leaves pending set: re-arm the apply — 2026-10-06
      if (p.model) modelTimer = $.clock.after(APPLY_MS, () => void applyModel($))
      if (p.effort) effortTimer = $.clock.after(APPLY_MS, () => void applyEffort($))
      countOn = (await $.store.get('countMode').catch(() => undefined)) === true
      await update($, countMode, () => countOn)
      await update($, tree, () => ({ dir: '', dirs: [], drives: [], step: 0, mode: 'closed', top: 0 }) as Tree)
      await update($, agentsTop, () => 0)
      const dir = await $.session.cwd().catch(() => '')
      if (dir) await update($, cwd, () => dir)
      const dancing = await read($, dance)
      if (dancing > 0) {
        if ((await $.clock.now()) - dancing < DANCE_MS + REVEAL_MS) runDance($, dancing)
        else {
          await update($, reveal, () => 1)
          await update($, dance, () => 0)
        }
      }
      const seen = e.surface ? [e.surface] : await $.session.surfaces().catch(() => [])
      const other = seen.find(x => x !== 'desktop')
      if (other) await enableFull($, `start surface=${other}`)
    } catch (err) {
      await note($, `start failed ${String(err)}`)
    }
    return r
  })

  on('session.attach', async ($, e, next) => {
    const r = await next(e)
    const seen: readonly string[] = await $.session.surfaces().catch(() => [])
    if (e.surface === 'desktop' && !seen.includes('terminal')) {
      isFull = false
      await update($, full, () => false)
    } else await enableFull($, `attach surface=${e.surface}`).catch(err => note($, `attach failed ${String(err)}`))
    return r
  })

  on('classic.UserPromptSubmit', async ($, e, next) => {
    if (e.permission_mode) permMode = e.permission_mode
    return next(e)
  })

  on('classic.SessionStart', async ($, e, next) => {
    if (e.permission_mode) permMode = e.permission_mode
    if (e.source !== 'compact') isCompacted = false
    const secs = e.seconds_since_last_response
    if (typeof secs === 'number') {
      try {
        lastActive = (await $.clock.now()) - secs * 1000
        await update($, activeAt, () => lastActive)
      } catch {}
    }
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const ls = e.rateLimits.map(l => ({ ...l }))
    if (ls.length > 0) {
      await update($, limits, () => ls)
      await shareLimits($, ls).catch(() => undefined)
    }
    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    const r = await next(e)
    // only a real main-transcript compaction counts: not precompute, not a subagent, not a skip — 2026-10-06
    if (e.trigger !== 'precompute' && !e.agentId && !r?.skip) {
      try {
        const doneAt = await $.clock.now()
        await update($, compactedAt, () => doneAt)
        await update($, sinceCompact, () => 0)
        isCompacted = true
        judgedAt = 0
        isMilestone = false
        restartWork(doneAt)
        await releaseWindow($)
        lastActive = doneAt
        await update($, activeAt, () => doneAt)
      } catch {}
    }
    return r
  })

  on('turn.start', async ($, e, next) => {
    // a subagent raises turn.complete (no turn.start): guard main-loop state — 2026-10-06
    if (e.agentId) return next(e)
    isBusy = true
    turnSeq++
    wake = arrived.findLast(x => x.text === e.text)?.wake ?? wake
    if (wake === 'user') onReply()
    if (isToastUp && wake === 'user') void dropToast($)
    failure = ''
    turnId = e.turnId
    lastActive = await $.clock.now()
    workSince = lastActive
    await update($, activeAt, () => lastActive)
    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const r = await next(e)
    if (r?.agentId) {
      try {
        const born = await $.clock.now()
        await update($, agents, a => ({ ...a, [r.agentId!]: { model: r.model, effort: '', line: `✧ ${tr.subStart}`, born } }))
        kickGrow($)
      } catch {}
    }
    return r
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      await finishAgent($, e.agentId)
      return next(e)
    }
    isBusy = false
    await releaseWindow($).catch(() => undefined)
    if (stepEffort) {
      const level = stepEffort
      stepEffort = ''
      void runInjected($, 'effort', level).catch(err => note($, `/effort failed ${String(err)}`))
    }
    if (modelAfterTurn) {
      modelAfterTurn = false
      void applyModel($)
    }
    kickCount($)
    lastActive = await $.clock.now()
    workedMs = worked(lastActive)
    workSince = 0
    await update($, activeAt, () => lastActive)
    await countSinceCompact($)
    const seq = ++turnSeq
    void afterTurn($, seq, e.reason, e.answer).catch(err => note($, `turn end failed ${String(err)}`))
    return next(e)
  })

  on('classic.Stop', async ($, e, next) => {
    stopTasks = e.background_tasks ?? []
    hasCrons = (e.session_crons ?? []).length > 0
    return next(e)
  })

  on('classic.StopFailure', async ($, e, next) => {
    if (!e.agent_id) failure = e.error
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    const seq = ++waitSeq
    const why = e.waitingFor ?? ''
    if (e.status === 'waiting' && !asking && ASKS.has(why)) {
      // a prompt a hook or the desktop app answers by itself is gone by then — 2026-12-24
      $.clock.after(ASK_SETTLE_MS, () => {
        if (seq !== waitSeq) return
        isAskToast = true
        void ring($, 'question')
          .then(() => (seq !== waitSeq && isBusy ? dropToast($) : undefined))
          .catch(() => undefined)
      })
    } else if (isAskToast && e.status !== 'waiting') void dropToast($)
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (stepEffort && !e.agentId) e = { ...e, effort: stepEffort as 'low' }
    if (compactHome && !e.agentId) e = { ...e, model: compactHome.model, ...(isLevel(compactHome.effort) ? { effort: compactHome.effort as 'low' } : {}) }
    if (isFull && !e.agentId && isLevel(e.effort)) {
      const p = await read($, pending)
      const cur = await read($, live)
      const effort = e.effort
      if (!p.effort && cur.effort !== effort) await update($, live, l => ({ ...l, effort }))
    }
    if (e.agentId) {
      const id = e.agentId
      if (!(await adoptAgent($, id))) return yield* next(e)
      const effort = isLevel(e.effort) ? e.effort : typeof e.effort === 'number' ? String(e.effort) : ''
      await patchAgent($, id, { model: e.model, effort, line: `✧ ${tr.subThink}` })
      const stream = next(e)
      let shown = ''
      for await (const c of stream) {
        try {
          const want = c.kind === 'text' ? `✎ ${tr.subWrite}` : c.kind === 'tool' ? `⚙ ${c.name} …` : ''
          if (want && want !== shown) {
            shown = want
            await patchAgent($, id, { line: want })
          }
        } catch {}
        yield c
      }
      return await stream.result
    }
    if (!isFull || !countOn) return yield* next(e)
    const stream = next(e)
    const sent = ctxPending
    for await (const c of stream) {
      // a hook that throws mid-stream is left where it stood, and the turn with it — 2026-10-11
      try {
        countChunk(c, sent)
        kickCount($)
      } catch {}
      yield c
    }
    return await stream.result
  })

  // rows enter the context the moment they are appended; the reply's own rows are counted from its stream — 2026-10-11
  on('session.append', async ($, e, next) => {
    const r = await next(e)
    if (isFull && countOn && !e.agentId && (e.message.role ?? e.message.type) === 'user' && e.door !== 'compaction') {
      try {
        ctxPending += e.message.content.reduce((n: number, b) => n + blockTokens(b), 0)
        kickCount($)
      } catch {}
    }
    return r
  })

  on('command.run', { command: 'effort' }, onCommand)
  on('command.run', { command: 'model' }, onCommand)

  // a warm cache makes /model ask "Switch model?", which nobody is there to answer in an automatic compact — 2026-12-10
  on('classic.PreModelSwitch', async (_$, e, next) => {
    const r = await next(e)
    return isCompactRun && !r.permissionDecision && !r.block ? { ...r, permissionDecision: 'allow' } : r
  })

  on('command.run', { command: 'compact' }, async ($, e, next) => {
    if (injected > 0 || e.origin.kind === 'plugin' || isCompactRun || !(await isAttended($))) return next(e)
    // after a failed pass on Haiku the next /compact is Claude Code's own, or nobody could compact at all — 2026-12-09
    if ((await $.clock.now()) - compactFailedAt < COMPACT_GRACE_MS) return next(e)
    typedCompact = e.args
    return { text: tr.compactOnHaiku }
  })

  on('tool.call', { tool: 'mcp__ClauDiscobombulating__probe' }, async $ => {
    try {
      const merged = (await $.settings.read()) as { effortLevel?: unknown; model?: unknown }
      const fromApp = (await $.settings.read({ source: 'flag' })) as { effortLevel?: unknown; model?: unknown }
      const commands = (await $.command.list()).map(c => c.name).filter(n => /^(model|effort)$/.test(n))
      const data = {
        version: 3,
        model: await $.session.model(),
        settings: { merged: { effortLevel: merged.effortLevel, model: merged.model }, flag: { effortLevel: fromApp.effortLevel } },
        live: await read($, live),
        pending: await read($, pending),
        flag: await read($, flag),
        surfaces: await $.session.surfaces(),
        commands,
        metrics,
        paneRows,
        agents: await read($, agents),
        log: await read($, log),
        limits: await read($, limits),
        context: await read($, context),
        cacheLeft: await read($, cacheLeft),
        usage: await $.session.usage().catch(err => String(err)),
        full: isFull,
      }
      return { result: JSON.stringify(data, null, 1) }
    } catch (err) {
      return { result: `probe failed: ${String(err)}` }
    }
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const r = await next(e)
    await shellCall($, e, r)
    return r
  })
  on('tool.call', { tool: 'PowerShell' }, async ($, e, next) => {
    const r = await next(e)
    await shellCall($, e, r)
    return r
  })
  on('tool.call', { tool: 'TaskStop' }, async ($, e, next) => {
    const r = await next(e)
    const id = (e as { task_id?: unknown }).task_id
    if (typeof id === 'string') await dropAgent($, id).catch(() => undefined)
    return r
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.text.trim()) {
      const from = wakeOf(e.origin?.kind)
      if (from === 'user') lastRequest = e.text
      if (from === 'user' && e.turnId) {
        wake = 'user'
        onReply()
      }
      arrived = [...arrived.slice(-9), { text: e.text, wake: from }]
    }
    if (e.origin?.kind === 'task-notification') {
      // an orphan summary lists several stopped ids, the notification's own first — 2026-11-02
      for (const m of e.text.matchAll(/<task-id>([^<]+)<\/task-id>/g)) await finishAgent($, m[1]!.trim()).catch(() => undefined)
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const id = e.agentId
    if (!id) {
      const isDialog = DIALOG_TOOL.test(e.tool)
      if (isBoxQuestion(e.tool, (e as { ask?: unknown }).ask)) isAsked = true
      if (isDialog) dialogs++
      if (isDialog || isAsked) await releaseWindow($).catch(() => undefined)
      void smartMidTurn($).catch(err => note($, `smart failed ${String(err)}`))
      try {
        const r = await next(e)
        if (isStepClosed(e.tool, (e as { command?: unknown }).command)) isMilestone = true
        return r
      } finally {
        if (isDialog) dialogs--
      }
    }
    if (!(await read($, agents))[id]) return next(e)
    const hint = toolHint(e as unknown as Record<string, unknown>)
    const line = `⚙ ${e.tool}${hint ? ` ${hint}` : ''}`
    await patchAgent($, id, { line }).catch(() => undefined)
    const r = await next(e)
    try {
      if ((await read($, agents))[id]?.line === line) await patchAgent($, id, { line: `✧ ${tr.subThink}` })
    } catch {}
    return r
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || e.props.view.agentId) return next(e)
    if (e.surface === 'desktop') {
      const ls = await read($, limits)
      const cache = await read($, cacheLeft)
      const ctxTokens = (await read($, context)).tokens
      const prefsNow = { ...PREF_DEFAULTS, ...(await read($, prefs)) }
      const step = await read($, intro)
      const isSetting = await read($, settings)
      if (ls.length === 0 && cache < 0 && !step && !isSetting) return next(e)
      // desktop footer slot is ≈220 px and clips, so everything sits in this band; Svg drew nothing in the footer — 2026-10-06
      const { Box, Button, Text } = $.ui.resolve(e)
      const now = Date.now()
      const fill = '#262626'
      const cells = (key: string, kids: unknown[]) => (
        <Box key={key} flexDirection="row" alignItems="center" gap={1}>
          {kids}
        </Box>
      )
      const bar = e.props.bodyColumns >= 120 ? 10 : e.props.bodyColumns >= 84 ? 6 : 0
      const look = cacheLook(cache, ctxTokens)
      // a band Button is drawn taller than its 1 row of layout: wrapped rows overlap without rowGap — 2026-12-10
      const band = (
        <Box key="band" flexDirection="row" flexWrap="wrap" alignItems="center" justifyContent="space-between" columnGap={3} rowGap={2} width={e.props.bodyColumns}>
          <Box key="status" flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={3}>
            {ls.slice(0, 2).map(l => {
              const c = tone(l.percentUsed)
              const n = Math.round((Math.min(l.percentUsed, 100) / 100) * bar)
              return cells(l.kind, [
                <Text key="n" dimColor>{shortName(l.kind)}</Text>,
                bar ? (
                  <Text key="b">
                    <Text color={c}>{'━'.repeat(n)}</Text>
                    <Text color="gray">{'─'.repeat(bar - n)}</Text>
                  </Text>
                ) : null,
                <Text key="p" bold color={c}>{Math.round(l.percentUsed)}%</Text>,
                l.resetsAt ? <Text key="r" dimColor>↻ {resetIn(l.resetsAt, now)}</Text> : null,
              ])
            })}
            {showsCache(cache, e.surface)
              ? cells('cache', [
                  <Text key="t" bold={look.isBold} color={look.color}>
                    {look.text}
                  </Text>,
                ])
              : null}
          </Box>
          <Box key="actions" flexDirection="row" alignItems="center" gap={1}>
            <Button key="compact" label="⇊ Compact" onPress={() => compact($)} />
            <Button key="resume" label="⟲ Resume" onPress={() => resume($, e.surface)} />
            <Button key="settings" label="⚙" onPress={() => toggleSettingsPane($)} />
          </Box>
        </Box>
      )
      if (!step && !isSetting) return band
      return (
        <Box flexDirection="column" gap={1} width={e.props.bodyColumns}>
          {isSetting ? plainSettings($, { Box, Button, Text }, prefsNow, e.props.bodyColumns, 2) : null}
          {step ? (
            <Box key="intro" flexDirection="column" gap={1} paddingX={1} paddingY={1} backgroundColor={fill}>
              <Text>{step === 1 ? tr.introSmart : tr.introBell}</Text>
              <Box flexDirection="row" gap={1}>
                <Button key={`intro-yes-${step}`} variant="primary" label={tr.introYes} onPress={() => answerIntro($, step, true)} />
                <Button key={`intro-no-${step}`} label={tr.introNo} onPress={() => answerIntro($, step, false)} />
              </Box>
            </Box>
          ) : null}
          {ls.length === 0 && cache < 0 ? null : band}
        </Box>
      )
    }
    if (!(await read($, full))) return next(e)
    metrics = { surface: e.surface, bodyColumns: e.props.bodyColumns, maxRows: e.props.maxRows, viewport: e.viewport ?? null }
    if (e.viewport) view = { columns: e.viewport.columns, rows: e.viewport.rows }
    const cur = await read($, live)
    const p = await read($, pending)
    const model = p.model || cur.model
    const effort = p.effort || cur.effort
    const ctx = await read($, context)
    const label = ctxLabel(ctx)
    const up = await read($, paneUp)
    if (up && !label) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const i = modelIndex(model)
    const hue = MODELS[i]?.hue ?? 'gray'
    const f = EFFORTS.indexOf(effort)
    const effortColor = f >= 0 ? EFFORT_COLORS[f] : 'gray'
    let counter: RenderElement | null = null
    if (label && (await read($, countMode))) {
      const { n, prev } = await read($, counted)
      const now = grouped(n)
      const was = grouped(prev).padStart(now.length).slice(-now.length)
      const runs: { text: string; isHot: boolean }[] = []
      for (let k = 0; k < now.length; k++) {
        const ch = now.charAt(k)
        const isHot = ch !== was.charAt(k)
        const last = runs[runs.length - 1]
        if (last && last.isHot === isHot) last.text += ch
        else runs.push({ text: ch, isHot })
      }
      counter = (
        <Button key="ctx" plain onPress={() => toggleCount($)}>
          {runs.map((r, k) => (
            <Text key={`d${k}`} bold={r.isHot} color={ctxColor(n, 0)}>
              {r.text}
            </Text>
          ))}
          <Text color={ctxColor(n, 0)}>{` / ${kTok(ctx.window)}`}</Text>
        </Button>
      )
    } else if (label) counter = <Button key="ctx" plain dimColor label={label} onPress={() => toggleCount($)} />
    return (
      <Box flexDirection="row" justifyContent="flex-end" alignItems="center" gap={1} width={e.props.bodyColumns}>
        {counter}
        {up ? null : (
          <Box key="pick" flexDirection="row" alignItems="center" gap={1}>
            <Button key="to-pane" plain dimColor label={tr.toPane} onPress={() => openPane($, 'button')} />
            <Box flexDirection="row" alignItems="center" borderStyle="round" borderColor={hue} paddingRight={modelChord ? 1 : 0}>
              <Button key="m-prev" plain dimColor label=" ◀ " action={MODEL_PREV} onPress={() => pick($, 'model', -1)} />
              <Text bold color={hue}>
                {modelLabel(model)}
                {p.model ? ' •' : ''}
              </Text>
              <Button key="m-next" plain dimColor label=" ▶ " action={MODEL_NEXT} onPress={() => pick($, 'model', 1)} />
              {modelChord ? <Text key="chord" dimColor>{modelChord}</Text> : null}
            </Box>
            <Box flexDirection="row" alignItems="center" borderStyle="round" borderColor={effortColor} paddingRight={effortChord ? 1 : 0}>
              <Button key="e-prev" plain dimColor label=" ◀ " action={EFFORT_DOWN} onPress={() => pick($, 'effort', -1)} />
              <Text bold color={effortColor}>
                {`${effort || 'auto'}${p.effort ? ' •' : ''} `}
              </Text>
              <Text>
                {EFFORTS.map((lv, k) => (
                  <Text key={lv} color={f >= 0 && k <= f ? EFFORT_COLORS[k] : 'gray'}>{'▁▃▄▆█'[k]}</Text>
                ))}
              </Text>
              <Button key="e-next" plain dimColor label=" ▶ " action={EFFORT_UP} onPress={() => pick($, 'effort', 1)} />
              {effortChord ? <Text key="chord" dimColor>{effortChord}</Text> : null}
            </Box>
          </Box>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const label = ctxLabel(await read($, context))
    if (!label) return next(e)
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>{`${e.props.hint}${e.props.hint ? '  ·  ' : ''}${label}`}</Text>
  })

  on('command.run', { command: 'ClauDiscobombulating' }, async $ => {
    const opened = await $.ui.open({ id: PANE, title: 'ClauDiscobombulating', columns: PANE_COLS })
    return { text: opened.isPlaced ? tr.paneOpen : tr.paneWaits }
  })

  on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    // pointer rows count from the window's first row, the zones from the tree's — 2026-10-11
    const row = e.pointer?.row === undefined ? undefined : e.pointer.row + e.offset
    if (row === undefined || e.origin.kind !== 'person') return next(e)
    const turn = settingWheel.get(row)
    if (turn) {
      const at = Date.now()
      if (at - lastWheel < WHEEL_GAP_MS) return {}
      lastWheel = at
      await turn(e.by < 0 ? 1 : -1)
      return {}
    }
    const zone = within(row, paneRows.tree)
      ? 'tree'
      : within(row, paneRows.agents)
        ? 'agents'
        : within(row, paneRows.model)
          ? 'model'
          : within(row, paneRows.effort)
            ? 'effort'
            : within(row, paneRows.timer)
              ? 'timer'
              : ''
    if (!zone) return next(e)
    // the two lists take one row per event, no wheel debounce — 2026-10-29
    if (zone === 'tree') {
      await update($, tree, x => ({ ...x, top: clamp(x.top + (e.by < 0 ? -1 : 1), 0, treeMax) }) as Tree)
      return {}
    }
    if (zone === 'agents') {
      await update($, agentsTop, x => clamp(x + (e.by < 0 ? 1 : -1), 0, agentsMax))
      return {}
    }
    const dir = e.by < 0 ? 1 : -1
    // one wheel notch arrives as several events on Windows (3 lines per notch) — 2026-10-02
    const now = Date.now()
    if (now - lastWheel < WHEEL_GAP_MS) return next(e)
    lastWheel = now
    if (zone === 'model') await pick($, 'model', dir).catch(() => undefined)
    else if (zone === 'effort') await pick($, 'effort', dir).catch(() => undefined)
    else {
      const col = e.pointer?.column ?? 0
      if ((await read($, timer).catch(() => ({ at: 0 }))).at) return next(e)
      await nudgeDraft($, col < (isTimerBig ? BIG_COLON_COL : TIMER_COLON_COL) ? 'h' : 'm', dir).catch(() => undefined)
    }
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Input, Text } = $.ui.resolve(e)
    const width = Math.max(18, e.props.bodyColumns)
    const latestV = await read($, latest)
    const prefsNow = { ...PREF_DEFAULTS, ...(await read($, prefs)) }
    settingWheel = new Map()
    const hasUpdate = !!latestV && newerThan(latestV, pluginVersion) && prefsNow.updateNotify && !prefsNow.silentUpdate
    const headRows = hasUpdate ? 4 : 3
    const name = [...$.plugin.name]
    const hues = glow(name.length)
    const banner = (
      <Box flexDirection="column" alignItems="center" borderStyle="round" borderColor={hues[0]} width={width}>
        <Box flexDirection="row">
          <Button key="name" plain onPress={() => startDance($)}>
            {name.map((ch, k) => (
              <Text key={`n${k}`} bold color={hues[k]}>
                {ch}
              </Text>
            ))}
          </Button>
          <Text>{'  '}</Text>
          <Button key="version" plain onPress={() => recheckVersion($)}>
            <Text dimColor>{`v${pluginVersion}`}</Text>
          </Button>
        </Box>
        {hasUpdate ? (
          <Button key="update" plain onPress={() => void doUpdate($)}>
            <Text color="#f0b429">{fit(tr.updateHint(latestV), Math.max(1, width - 2))}</Text>
          </Button>
        ) : null}
        {/* gear ink overflows right of its engine cell: 2-cell bg + right half cap centres it — 2026-11-07 */}
        <Box position="absolute" top={0} right={0} width={4} paddingLeft={1}>
          <Button key="gear" plain onPress={() => update($, settings, v => !v)} hover={{ scope: 'gear', inverse: false, backgroundColor: GEAR_LIT }}>
            <Text color="#9a9aab">{'⚙ '}</Text>
          </Button>
          <Box position="absolute" top={0} left={3} display="none" hover={{ scope: 'gear', display: 'flex' }}>
            <Text color={GEAR_LIT}>▌</Text>
          </Box>
        </Box>
      </Box>
    )
    const danceAt = await read($, dance)
    const fadeK = await read($, reveal)
    const danceMs = danceAt > 0 ? (await $.clock.now()) - danceAt : DANCE_MS
    if (danceMs < DANCE_MS && e.surface === 'terminal') {
      const { Raster } = $.ui.resolve(e)
      // no taller than the visible body: a taller tree scrolls a row mid-dance and strands a blitted row — 2026-10-11
      const rows = headRows + Math.max(STAGE_MIN_ROWS, Math.min(e.props.scroll.bodyRows - headRows - 1, e.props.placement === 'dock' ? 60 : 20))
      const toRgb = (h: string | undefined) => parseInt((h ?? '#cccccc').slice(1), 16)
      const head: Head = { name: name.join(''), colors: hues.map(toRgb), tail: `  v${pluginVersion}`, update: hasUpdate ? tr.updateHint(latestV).slice(0, Math.max(1, width - 2)) : '', border: toRgb(hues[0]) }
      stage = { columns: width, rows, head }
      paneRows = { timer: [-1, -1], model: [-1, -1], effort: [-1, -1], tree: [-1, -1], agents: [-1, -1] }
      const cells = danceCells(width, rows, Math.max(0, danceMs) / 1000, tr.boom, head)
      return (
        <Box flexDirection="column" width={width} height={rows} backgroundColor="black">
          <Raster key="dance" columns={width} rows={rows} cells={cells} />
        </Box>
      )
    }
    const cur = await read($, live)
    const p = await read($, pending)
    const agentV = await read($, agents)
    const agentList = Object.entries(agentV).sort((a, b) => (a[1].born ?? 0) - (b[1].born ?? 0))
    const model = p.model || cur.model
    const effort = p.effort || cur.effort
    const i = modelIndex(model)
    const hue = MODELS[i]?.hue ?? 'gray'
    const f = EFFORTS.indexOf(effort)
    const effortColor = f >= 0 ? EFFORT_COLORS[f] : 'gray'
    const alarm = await read($, timer)
    const d = await shownDraft($)
    const isArmed = alarm.at > 0
    const isStockText = !alarm.text || alarm.text === tr.defaultText
    const at = isArmed ? new Date(alarm.at) : undefined
    const hh = at ? at.getHours() : d.h
    const mm = at ? at.getMinutes() : d.m
    const S_LABEL = '≡ Sessions'
    const C_LABEL = '⇊ Compact'
    const R_LABEL = '⟲ Resume'
    const groupMin = cells(S_LABEL) + 1 + 4
    const isWide = width >= PANE_COLS && groupMin + cells(C_LABEL) + cells(R_LABEL) + 4 <= width - 2
    const third = Math.floor((width - 2) / 3)
    const groupW = isWide ? Math.max(groupMin, width - 2 - 2 * third) : width
    const compactW = isWide ? Math.ceil((width - 2 - groupW) / 2) : width
    const resumeW = isWide ? width - 2 - groupW - compactW : width
    // ↶ gets ≈¼ of the pair, odd so it centres, never squeezing the Sessions label — 2026-11-03
    const lastRoom = Math.max(1, Math.min(5, Math.floor((groupW - 4) / 4), groupW - 4 - cells(S_LABEL)))
    const lastIn = lastRoom % 2 ? lastRoom : lastRoom - 1
    const sessIn = groupW - 4 - lastIn
    const fireAt = isArmed ? alarm.at : nextAt(d.h, d.m, Date.now())
    const fieldW = width - 4
    const isBig = width >= BIG_TIMER_COLS
    const timerRows = isBig ? TIMER_ROWS + 2 : TIMER_ROWS
    const fillW = Math.max(0, fieldW - 8 - cells(isStockText ? tr.defaultText : alarm.text || tr.placeholder))
    // read only so the countdown redraws each minute — 2026-10-11
    await read($, minute)
    const body = e.props.scroll.bodyRows
    const cardRows = isWide ? 3 : 9
    const gap = body >= headRows + timerRows + cardRows + 6 + 3 ? 1 : 0
    const timerAt = headRows + gap
    const modelAt = timerAt + timerRows + gap + cardRows + gap
    const folderAt = modelAt + 6
    const fixedRows = folderAt + 3
    paneWidth = width
    isTimerBig = isBig
    // a child cannot paint on its own border (clipped to the inside), so titles are later siblings — 2026-10-11
    const framed = (key: string, text: string, box: unknown, foot?: unknown) => (
      <Box key={key} flexDirection="column" width={width}>
        {box}
        <Box position="absolute" top={0} left={2}>
          <Text color="#9a9aab">{` ${text} `}</Text>
        </Box>
        {foot ? (
          <Box position="absolute" bottom={0} right={2}>
            {foot}
          </Box>
        ) : null}
      </Box>
    )
    if (await read($, settings)) {
      paneRows = { timer: [-1, -1], model: [-1, -1], effort: [-1, -1], tree: [-1, -1], agents: [-1, -1] }
      const innerW = Math.max(1, width - 2)
      const groups = settingGroups($, prefsNow)
      groups.at(-1)?.rows.push({ id: 'back', label: tr.back, press: () => update($, settings, () => false) })
      const boxRows = groups.reduce((n, g) => n + g.rows.length + 2, 0)
      const apart = body >= headRows + boxRows + groups.length ? 1 : 0
      const lineOf = new Map<string, number>()
      let line = headRows
      for (const g of groups) {
        line += apart
        g.rows.forEach((row, r) => {
          lineOf.set(row.id, r + 1)
          if (row.nudge) settingWheel.set(line + r + 1, row.nudge)
        })
        line += g.rows.length + 2
      }
      const border = (row: SettingRow, isRight: boolean) => (
        <Box key={`${row.id}-${isRight ? 'br' : 'bl'}`} position="absolute" top={lineOf.get(row.id) ?? 0} {...(isRight ? { right: 0 } : { left: 0 })}>
          <Button key={`${row.id}-${isRight ? 'br' : 'bl'}`} plain onPress={() => void row.press?.()} hover={{ scope: `set-${row.id}`, inverse: true }}>
            <Text color="#6c6c7c">{'│'}</Text>
          </Button>
        </Box>
      )
      // a row's text is padded to its width, so one Button covers it and its hover inverts one bar — 2026-11-03
      const settingRow = (row: SettingRow) => {
        const mark = row.on === undefined ? '' : row.nudge ? (row.on ? '●' : '○') : row.on ? `● ${tr.on}` : `○ ${tr.off}`
        const tail = row.nudge ? VALUE_COLS + 6 : 0
        const room = Math.max(1, innerW - tail - 1 - (mark ? cells(mark) + 1 : 0))
        const label = cells(row.label) > room - 1 ? `${row.label.slice(0, Math.max(1, room - 2))}…` : row.label
        const text = ` ${fit(label, room)}${mark ? `${mark} ` : ''}`
        const color = row.on === undefined ? '#9a9aab' : row.on ? '#3fbf8f' : '#6c6c7c'
        const { nudge } = row
        return (
          <Box key={`row-${row.id}`} flexDirection="row" height={1} width={innerW}>
            {row.press ? (
              <Button key={row.id} plain onPress={() => void row.press?.()} hover={{ scope: `set-${row.id}`, inverse: true }}>
                <Text color={color}>{text}</Text>
              </Button>
            ) : (
              <Text color={color}>{text}</Text>
            )}
            {nudge ? (
              <Button key={`${row.id}-down`} plain onPress={() => void nudge(-1)}>
                <Text color="#9a9aab">{' ◀ '}</Text>
              </Button>
            ) : null}
            {nudge ? <Text bold color={row.on === false ? '#6c6c7c' : '#e6e6ef'}>{centred(row.value ?? '', VALUE_COLS)}</Text> : null}
            {nudge ? (
              <Button key={`${row.id}-up`} plain onPress={() => void nudge(1)}>
                <Text color="#9a9aab">{' ▶ '}</Text>
              </Button>
            ) : null}
          </Box>
        )
      }
      return (
        <Box flexDirection="column" width={width} height={Math.max(body, line)} overflow="hidden" backgroundColor="black">
          {banner}
          {groups.map(g => (
            <Box key={`group-${g.id}`} flexDirection="column" paddingTop={apart} width={width}>
              {framed(
                `set-${g.id}`,
                g.title,
                <Box flexDirection="column" width={width}>
                  <Box flexDirection="column" borderStyle="round" borderColor="#6c6c7c" width={width}>
                    {g.rows.map(settingRow)}
                  </Box>
                  {g.rows.filter(row => row.press).flatMap(row => (row.nudge ? [border(row, false)] : [border(row, false), border(row, true)]))}
                </Box>,
              )}
            </Box>
          ))}
        </Box>
      )
    }
    // a Box border takes no press: its glyphs redrawn as Buttons, one hover scope inverting them all, make one target — 2026-10-31
    const edgeBar = (id: string, top: number, text: string, color: string, onPress: () => unknown, scope: string) => (
      <Box key={id} position="absolute" top={top} left={0}>
        <Button key={id} plain onPress={onPress} hover={{ scope, inverse: true }}>
          <Text color={color}>{text}</Text>
        </Button>
      </Box>
    )
    const edgeSides = (key: string, rows: number[], color: string, onPress: () => unknown, scope: string) =>
      rows.flatMap(r => [
        <Box key={`${key}-el${r}`} position="absolute" top={r} left={0}>
          <Button key={`${key}-el${r}`} plain onPress={onPress} hover={{ scope, inverse: true }}>
            <Text color={color}>{'│'}</Text>
          </Button>
        </Box>,
        <Box key={`${key}-er${r}`} position="absolute" top={r} right={0}>
          <Button key={`${key}-er${r}`} plain onPress={onPress} hover={{ scope, inverse: true }}>
            <Text color={color}>{'│'}</Text>
          </Button>
        </Box>,
      ])
    const edges = (key: string, w: number, tall: number, color: string, onPress: () => unknown) => [
      edgeBar(`${key}-et`, 0, `╭${'─'.repeat(w - 2)}╮`, color, onPress, `card-${key}`),
      edgeBar(`${key}-eb`, tall - 1, `╰${'─'.repeat(w - 2)}╯`, color, onPress, `card-${key}`),
      ...edgeSides(key, Array.from({ length: tall - 2 }, (_, r) => r + 1), color, onPress, `card-${key}`),
    ]
    // a multi-line Button inverts only its first line on hover: one Button per line, one scope — 2026-10-31
    // inverse:false cancels the pointer's own inversion: inverted half blocks read as other glyphs — 2026-10-31
    const bigPart = (key: string, lines: string[], color: string, onPress?: () => unknown, bg?: string, boldRow?: number, scope = key) => (
      <Box key={key} flexDirection="column">
        {lines.map((line, r) =>
          bg && onPress ? (
            <Button key={`${key}-${r}`} plain onPress={onPress} hover={{ scope, inverse: true }}>
              <Text bold={boldRow === undefined || r === boldRow} color={color} backgroundColor={bg}>{line}</Text>
            </Button>
          ) : onPress ? (
            // a Text child's own colour outranks the hover one, so the digits ride as a bare label in the default fg — 2026-10-31
            <Button key={`${key}-${r}`} plain label={line} onPress={onPress} hover={{ scope: key, inverse: false, color: DIGIT_HOVER }} />
          ) : (
            <Text key={`${key}-${r}`} bold color={color} backgroundColor={bg}>{line}</Text>
          ),
        )}
      </Box>
    )
    const digitColor = isArmed ? '#f0b429' : '#ececf1'
    const pillKey = isArmed ? 'timer-cancel' : 'timer-arm'
    const pillText = isArmed ? tr.cancelBtn : tr.sendBtn
    const pillColor = isArmed ? '#9a9aab' : '#3fbf8f'
    const pillBg = isArmed ? '#2a2a34' : '#173d30'
    const pillPress = isArmed ? () => update($, timer, t => ({ ...t, at: 0 })) : () => armTimer($)
    const countdown = `${tr.via} ${inFor(fireAt - Date.now())}`
    // 2 cols each side, less only when the pane is too narrow for them — 2026-10-31
    const pillW = Math.min(Math.max(cells(pillText), cells(countdown)) + 4, width - 4 - 17 - 2)
    const card = (key: string, label: string, color: string, cardW: number, onPress: () => unknown) => {
      const inner = cardW - 2
      const left = Math.max(0, Math.floor((inner - cells(label)) / 2))
      return (
        <Box key={`card-${key}`} flexDirection="column" width={cardW}>
          <Box width={cardW} borderStyle="round" borderColor={color} overflow="hidden">
            <Button key={key} plain onPress={onPress} hover={{ scope: `card-${key}`, inverse: true }}>
              <Text color={color}>{fit(' '.repeat(left) + label, inner)}</Text>
            </Button>
          </Box>
          {edges(key, cardW, 3, color, onPress)}
        </Box>
      )
    }
    // two cards touching, each with its own border: a shared seam cell would light with one half only and skew it — 2026-11-03
    const sessionsCard = (color: string) => (
      <Box key="sessions-pair" flexDirection="row" width={groupW}>
        {card('sessions', S_LABEL, color, sessIn + 2, () => sessions($))}
        {card('last', tr.lastSession, color, lastIn + 2, () => lastSession($))}
      </Box>
    )
    const t = await read($, tree)
    const tNames = [...t.dirs, ...t.drives]
    const tPaths = [...t.dirs.map(n => joinDir(t.dir, n)), ...t.drives.map(d => `${d}/`)]
    const tCount = 1 + tNames.length
    const tShown = t.mode === 'closed' ? 0 : Math.max(1, Math.ceil((t.step / TREE_FRAMES) * tCount))
    const aNeed = agentList.length ? agentList.length * 3 + 1 : 0
    // a missing clock must not fail the draw: the born frames then read real time — 2026-10-29
    let now = Date.now()
    try {
      now = await $.clock.now()
    } catch {}
    // read only so the grow frames redraw the pane — 2026-10-29
    await read($, grow)
    const aHidden = agentList.reduce((n, [, a]) => n + hiddenLines(a, now), 0)
    const free = body - fixedRows
    let tRows = 0
    let aRows = 0
    let height = body
    if (free < 0) {
      // the fixed part alone is taller than the pane: it scrolls whole, as before — 2026-10-29
      tRows = tShown
      aRows = aNeed
      height = fixedRows + tRows + aRows + (tRows && aRows ? 1 : 0)
    } else if (tShown && aNeed) {
      if (tShown + aNeed <= free) {
        tRows = tShown
        aRows = aNeed
      } else {
        aRows = Math.min(aNeed, Math.ceil(free / 2))
        tRows = Math.max(0, free - aRows)
        if (tRows < TREE_MIN_ROWS) {
          tRows = Math.min(TREE_MIN_ROWS, free)
          aRows = Math.max(0, free - tRows)
        }
      }
    } else if (tShown) tRows = Math.min(tShown, free)
    else if (aNeed) aRows = Math.min(aNeed, free)
    if (aNeed > 0 && aRows >= aNeed) aRows = Math.max(1, aNeed - aHidden)
    if (free >= 0 && tRows + aRows > free) aRows = Math.max(0, free - tRows)
    const agentsAt = height - aRows
    const treeTop = Math.min(t.top, Math.max(0, tCount - tRows))
    const tView = Math.min(tShown, tRows)
    const aInner = Math.max(0, aRows - 2)
    const aMax = Math.max(0, agentList.length * 3 - 1 - aInner)
    const aOff = Math.min(await read($, agentsTop), aMax)
    const aStart = Math.max(0, agentList.length * 3 - 1 - aInner - aOff)
    treeMax = Math.max(0, tCount - tRows)
    agentsMax = aMax
    paneRows = {
      timer: [timerAt + 1, timerAt + (isBig ? 4 : 2)],
      model: [modelAt, modelAt + 2],
      effort: [modelAt + 3, modelAt + 5],
      tree: tRows > 0 ? [folderAt + 3, folderAt + 3 + tRows - 1] : [-1, -1],
      agents: aRows > 2 ? [agentsAt + 1, agentsAt + aRows - 2] : [-1, -1],
    }
    const tW = Math.max(6, width - 2 - (tCount > tRows ? 1 : 0))
    const bar = (key: string, total: number, top: number, rows: number) => {
      if (total <= rows || rows <= 0) return null
      const thumb = Math.max(1, Math.round((rows / total) * rows))
      const at = Math.round((top / Math.max(1, total - rows)) * (rows - thumb))
      return (
        <Box key={key} flexDirection="column" width={1}>
          {Array.from({ length: rows }, (_, i) =>
            i >= at && i < at + thumb ? <Text key={`t${i}`} color="#e6e6ef">{'┃'}</Text> : <Text key={`t${i}`} dimColor>{'│'}</Text>,
          )}
        </Box>
      )
    }
    const treeRow = (k: number) => {
      const clip = (s: string) => (s.length > tW - 6 ? `${s.slice(0, Math.max(1, tW - 7))}…` : s)
      if (k === 0) {
        const here = `  ✓ ${tr.here}`
        const isRoot = isRootDir(t.dir)
        return (
          <Box key="tree-up" flexDirection="row" justifyContent="space-between" height={1} width={tW}>
            {isRoot ? null : (
              <Button key="up" plain onPress={() => enterDir($, parentDir(t.dir))}>
                <Text color="#b678e0">{fit('‹ ..', tW - cells(here))}</Text>
              </Button>
            )}
            <Button key="here" plain onPress={() => selectDir($, t.dir)}>
              <Text color="#3fbf8f">{isRoot ? ' '.repeat(Math.max(0, tW - cells(here))) + here : here}</Text>
            </Button>
          </Box>
        )
      }
      return (
        <Box key={`tree-${k}`} flexDirection="row" justifyContent="space-between" height={1} width={tW}>
          <Button key={`go-${k}`} plain onPress={() => enterDir($, tPaths[k - 1] ?? t.dir)}>
            <Text color="#9ad0f0">{fit(`▸ ${clip(tNames[k - 1] ?? '')}`, tW - 3)}</Text>
          </Button>
          <Button key={`pick-${k}`} plain onPress={() => selectDir($, tPaths[k - 1] ?? t.dir)}>
            <Text color="#3fbf8f">{'  →'}</Text>
          </Button>
        </Box>
      )
    }
    const aLines: RenderElement[] = []
    agentList.forEach(([id, a], k) => {
      if (k > 0) aLines.push(<Box key={`sp-${id}`} height={1} />)
      aLines.push(
        <Box key={`m-${id}`} flexDirection="row" justifyContent="space-between" height={1}>
          {a.cli ? (
            <Text bold color={SHELL_HUE} wrap="truncate-end">
              {a.model ? `${a.cli} · ${a.model}` : a.cli}
            </Text>
          ) : (
            <Text bold color={MODELS[modelIndex(a.model)]?.hue ?? 'gray'}>
              {modelLabel(a.model)}
            </Text>
          )}
          <Text color={effortTone(a.effort)}>{a.effort || (a.cli ? '' : 'auto')}</Text>
        </Box>,
      )
      aLines.push(
        <Box key={`l-${id}`} height={1}>
          {a.done ? (
            <Text bold={doneLook(a.frame ?? 0).bold} color={doneLook(a.frame ?? 0).color}>
              {doneLook(a.frame ?? 0).text}
            </Text>
          ) : (
            <Text color="#9a9aab" wrap="truncate-end">{a.line}</Text>
          )}
        </Box>,
      )
    })
    const folder = await read($, cwd)
    const folderName = folder ? baseName(folder) : ''
    const folderMax = Math.max(4, width - 12)
    const folderLabel = `📁 ${tr.folder}${folderName ? `  ${folderName.length > folderMax ? `${folderName.slice(0, folderMax - 1)}…` : folderName}` : ''}`
    const pane = (
      <Box flexDirection="column" width={width} height={height} overflow="hidden" backgroundColor="black">
        {banner}
        {gap ? <Box height={1} /> : null}
        {framed(
          'timer',
          tr.timer,
          <Box flexDirection="column" borderStyle="round" borderColor={isArmed ? '#f0b429' : '#6c6c7c'} paddingX={1} width={width}>
            {isBig ? (
              <Box flexDirection="row" justifyContent="space-between">
                <Box flexDirection="row">
                  {bigPart('t-h', bigDigits(two(hh)), digitColor, isArmed ? undefined : () => nudgeDraft($, 'h', 1))}
                  {bigPart('t-colon', ['   ', ' ▀ ', ' ▀ '], '#6c6c7c')}
                  {bigPart('t-m', bigDigits(two(mm)), digitColor, isArmed ? undefined : () => nudgeDraft($, 'm', 1))}
                </Box>
                <Box key={pillKey} flexDirection="column">
                  <Text color={pillBg} hover={{ scope: pillKey, color: pillColor }}>{'▁'.repeat(pillW)}</Text>
                  {bigPart(`${pillKey}-t`, [pillText, countdown].map(s => centred(s, pillW)), pillColor, pillPress, pillBg, 0, pillKey)}
                  <Text color={pillBg} hover={{ scope: pillKey, color: pillColor }}>{'▔'.repeat(pillW)}</Text>
                </Box>
              </Box>
            ) : (
              <Box flexDirection="row" justifyContent="space-between">
                <Box flexDirection="row">
                  <Text color={digitColor}>{'⏰ '}</Text>
                  {bigPart('t-h', [two(hh)], digitColor, isArmed ? undefined : () => nudgeDraft($, 'h', 1))}
                  <Text color="#6c6c7c">{':'}</Text>
                  {bigPart('t-m', [two(mm)], digitColor, isArmed ? undefined : () => nudgeDraft($, 'm', 1))}
                </Box>
                {bigPart(pillKey, [` ${pillText} `], pillColor, pillPress, pillBg)}
              </Box>
            )}
            {/* 3 cols = "⏰ ": the countdown starts under the digits — 2026-10-30 */}
            {isBig ? null : (
              <Box paddingLeft={3}>
                <Text dimColor>{countdown}</Text>
              </Box>
            )}
            {isArmed ? (
              <Box flexDirection="row" borderStyle="round" borderColor="#3a3a48" backgroundColor="#1c1c24" paddingX={1}>
                <Text color="#9a9aab">{'✎ '}</Text>
                <Text color="#9a9aab" wrap="truncate-end">{alarm.text}</Text>
              </Box>
            ) : (
              <Box key="field" flexDirection="column" width={fieldW}>
                <Box flexDirection="row" borderStyle="round" borderColor="#9a9aab" backgroundColor="#1c1c24" width={fieldW}>
                  <Button key="timer-pen" plain onPress={() => focusText($)} hover={{ scope: 'field', inverse: false }}>
                    <Text color="#9a9aab">{' ✎ '}</Text>
                  </Button>
                  {/* Input has no select-all: the untouched default rides as placeholder, so the first keystroke replaces it — 2026-10-29 */}
                  <Input key="timer-text" placeholder={isStockText ? tr.defaultText : tr.placeholder} submitLabel="" value={isStockText ? '' : alarm.text} onInput={v => update($, timer, t => ({ ...t, text: v }))} onSubmit={async v => { await update($, timer, t => ({ ...t, text: v || t.text || tr.defaultText })); await armTimer($) }} />
                  {/* the Input takes a press on its text only; shrinks when the focused Input draws its own ⏎ hint — 2026-10-30 */}
                  <Box flexGrow={1} flexShrink={1} width={fillW} height={1} overflow="hidden">
                    <Button key="timer-fill" plain onPress={() => focusText($)} hover={{ scope: 'field', inverse: false }}>
                      <Text>{' '.repeat(fillW)}</Text>
                    </Button>
                  </Box>
                  {/* the Input's own ⏎ is a hint only, a click on it does nothing — 2026-10-29 */}
                  <Button key="timer-enter" plain onPress={() => armTimer($)}>
                    <Text>{' ⏎ '}</Text>
                  </Button>
                </Box>
              </Box>
            )}
          </Box>,
        )}
        {gap ? <Box height={1} /> : null}
        <Box flexDirection={isWide ? 'row' : 'column'} gap={isWide ? 1 : 0} width={width}>
          {sessionsCard('#b678e0')}
          {card('compact', C_LABEL, '#4f9cf0', compactW, () => compact($))}
          {card('resume', R_LABEL, '#3fbf8f', resumeW, () => resume($, e.surface))}
        </Box>
        {gap ? <Box height={1} /> : null}
        {framed(
          'model',
          tr.model,
          <Box flexDirection="row" justifyContent="space-between" borderStyle="round" borderColor={hue} paddingRight={1} width={width}>
            <Box flexDirection="row">
              <Button key="m-prev" plain dimColor label=" ◀ " action={MODEL_PREV} onPress={() => pick($, 'model', -1)} />
              <Text bold color={hue}>
                {` ${modelLabel(model)}${p.model ? ' •' : ''} `}
              </Text>
              <Button key="m-next" plain dimColor label=" ▶ " action={MODEL_NEXT} onPress={() => pick($, 'model', 1)} />
            </Box>
            <Text>
              {MODELS.map((m, k) => (
                <Text key={m.family} color={k === i ? hue : 'gray'}>{`${k ? ' ' : ''}${k === i ? '●' : '·'}`}</Text>
              ))}
            </Text>
          </Box>,
          modelChord ? (
            <Text>
              <Text>{' '}</Text>
              <Text bold color="#9a9aab">{modelChord}</Text>
              <Text dimColor>{` ${tr.chordHint} `}</Text>
            </Text>
          ) : null,
        )}
        {framed(
          'effort',
          'Effort',
          <Box flexDirection="row" justifyContent="space-between" borderStyle="round" borderColor={effortColor} paddingRight={1} width={width}>
            <Box flexDirection="row">
              <Button key="e-prev" plain dimColor label=" ◀ " action={EFFORT_DOWN} onPress={() => pick($, 'effort', -1)} />
              <Text bold color={effortColor}>
                {` ${effort || 'auto'}${p.effort ? ' •' : ''} `}
              </Text>
              <Button key="e-next" plain dimColor label=" ▶ " action={EFFORT_UP} onPress={() => pick($, 'effort', 1)} />
            </Box>
            <Text>
              {EFFORTS.map((lv, k) => (
                <Text key={lv} color={f >= 0 && k <= f ? EFFORT_COLORS[k] : 'gray'}>{'▁▃▄▆█'[k]}</Text>
              ))}
            </Text>
          </Box>,
          effortChord ? (
            <Text>
              <Text>{' '}</Text>
              <Text bold color="#9a9aab">{effortChord}</Text>
              <Text dimColor>{` ${tr.chordHint} `}</Text>
            </Text>
          ) : null,
        )}
        {/* a borderless row under a gap: boxed like Model/Effort it read as one more picker — 2026-10-29 */}
        <Box key="folder" flexDirection="column" width={width}>
          <Box height={1} />
          <Button key="folder-btn" plain onPress={() => toggleFolder($)}>
            <Text color="#c9a36b">{fit(` ${folderLabel}`, width - 2)}</Text>
            <Text color="#c9a36b">{tView > 0 ? '▴ ' : '▾ '}</Text>
          </Button>
          <Text color="#3a3a48">{'╌'.repeat(width)}</Text>
        </Box>
        {tView > 0 ? (
          <Box key="tree" flexDirection="row" width={width} height={tView} overflow="hidden" paddingX={1}>
            <Box flexDirection="column" width={tW} overflow="hidden">
              {Array.from({ length: tView }, (_, i) => treeRow(treeTop + i))}
            </Box>
            {tCount > tRows ? bar('tree-bar', tCount, treeTop, tView) : null}
          </Box>
        ) : null}
        <Box key="fill" flexGrow={1} />
        {aRows > 0
          ? framed(
              'subagents',
              tr.subagents,
              <Box flexDirection="column" borderStyle="round" borderColor="#b678e0" paddingX={1} width={width} height={aRows} overflow="hidden">
                <Box flexDirection="row" height={aInner}>
                  <Box flexDirection="column" flexGrow={1}>
                    {aLines.slice(aStart, aStart + aInner)}
                  </Box>
                  {aLines.length > aInner ? bar('agents-bar', aLines.length, aStart, aInner) : null}
                </Box>
              </Box>,
            )
          : null}
      </Box>
    )
    if (danceAt <= 0 || fadeK >= 1) return pane
    return fadeTree(pane, fadeK, FG_RGB, (text, color) => <Text color={color}>{text}</Text>) as RenderElement
  })

  on('ui.render', { component: 'Pane', requestId: PREFS_PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const p = { ...PREF_DEFAULTS, ...(await read($, prefs)) }
    return (
      <Box flexDirection="column" paddingX={1} width={e.props.bodyColumns}>
        {plainSettings($, { Box, Button, Text }, p, e.props.bodyColumns - 2)}
      </Box>
    )
  })

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (e.surface === 'desktop') return next(e)
    const ls = await read($, limits)
    const cache = await read($, cacheLeft)
    const ctxTokens = (await read($, context)).tokens
    if (ls.length === 0 && cache < 0) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const now = Date.now()
    // read only so a changed threshold redraws the cache label — 2026-12-09
    await read($, prefs)
    const look = cacheLook(cache, ctxTokens)
    const isAt = await read($, showResetAt)
    const five = ls.find(l => l.kind === 'five_hour')?.resetsAt
    const fiveLabel = five ? (isAt ? `${tr.at} ${two(new Date(five).getHours())}:${two(new Date(five).getMinutes())}` : resetIn(five, now)) : ''
    return (
      <Box flexDirection="row" gap={2}>
        {e.props.modes.length > 0 ? <Text dimColor>{e.props.modes.join(' & ')}</Text> : null}
        {showsCache(cache, e.surface) ? <Text bold={look.isBold} color={look.color}>{look.text}</Text> : null}
        {ls.slice(0, 3).map(l => {
          const n = Math.round(Math.min(l.percentUsed, 100) / 10)
          return (
            <Box key={l.kind} flexDirection="row">
            <Text>
              <Text dimColor>{shortName(l.kind)} </Text>
              <Text color={tone(l.percentUsed)}>{'━'.repeat(n)}</Text>
              <Text color="gray">{'─'.repeat(10 - n)}</Text>
              <Text bold color={tone(l.percentUsed)}> {Math.round(l.percentUsed)}%</Text>
              {l.resetsAt && l.kind !== 'five_hour' ? <Text dimColor> ({resetIn(l.resetsAt, now)})</Text> : null}
            </Text>
            {l.kind === 'five_hour' && fiveLabel ? <Button key="reset-toggle" plain dimColor label={` (${fiveLabel})`} onPress={() => update($, showResetAt, v => !v)} /> : null}
            </Box>
          )
        })}
      </Box>
    )
  })
}

