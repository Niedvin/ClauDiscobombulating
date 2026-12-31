const ONE = new Set([
  '--agent', '--agents', '--append-system-prompt', '--append-system-prompt-file', '--autocompact', '--debug-file', '--effort',
  '--environment', '--fallback-model', '--input-format', '--json-schema', '--max-budget-usd', '--model', '-n', '--name',
  '--output-format', '--permission-mode', '--permission-prompts', '--permission-prompt-tool', '--plugin-url',
  '--remote-control-session-name-prefix', '--session-id', '--setting-sources', '--settings', '--system-prompt',
  '--system-prompt-file', '--system-prompt-snapshot', '--max-turns',
])
const MANY = new Set(['--add-dir', '--allowedTools', '--allowed-tools', '--betas', '--disallowedTools', '--disallowed-tools', '--file', '--mcp-config', '--plugin-dir', '--tools'])
const OPTIONAL = new Set(['-d', '--debug', '--cloud', '--from-pr', '--prompt-suggestions', '--remote-control', '-r', '--resume', '--teleport', '-w', '--worktree'])
// one-shot or session-picking flags: the relaunch names its own session — 2026-11-03
const DROP = new Set(['-c', '--continue', '-r', '--resume', '--session-id', '--fork-session', '-p', '--print', '--from-pr', '--teleport', '--cloud', '-w', '--worktree', '--tmux', '--bg', '--background', '--desktop', '--file', '-h', '--help', '-v', '--version'])

const flagName = (t: string) => (t.startsWith('--') ? t.split('=')[0]! : t)

export function keptFlags(args: readonly string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const t = args[i]!
    if (t === '--') break
    if (!t.startsWith('-') || t === '-') continue
    const name = flagName(t)
    const take: string[] = [t]
    if (!t.includes('=')) {
      if (ONE.has(name)) {
        if (i + 1 < args.length) take.push(args[++i]!)
      } else if (MANY.has(name)) {
        while (i + 1 < args.length && !args[i + 1]!.startsWith('-')) take.push(args[++i]!)
      } else if (OPTIONAL.has(name) && i + 1 < args.length && !args[i + 1]!.startsWith('-')) take.push(args[++i]!)
    }
    if (!DROP.has(name)) out.push(...take)
  }
  return out
}

export function startMode(args: readonly string[]): string {
  if (args.includes('--dangerously-skip-permissions')) return 'bypassPermissions'
  const i = args.findIndex(a => a === '--permission-mode' || a.startsWith('--permission-mode='))
  if (i < 0) return ''
  return args[i]!.includes('=') ? args[i]!.split('=')[1]! : (args[i + 1] ?? '')
}

export function relaunchArgv(argv: readonly string[], sessionId: string, mode: string): string[] {
  const [bin = 'claude', ...rest] = argv
  const flags = keptFlags(rest)
  if (mode && mode !== 'default' && mode !== startMode(rest)) flags.push('--permission-mode', mode)
  return [bin, ...flags, ...(sessionId ? ['--resume', sessionId] : [])]
}

export const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

// quote rules of the C runtime, enough for claude's own flags — 2026-11-03
export function splitWin(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let isQuoted = false
  let has = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (c === '"') {
      isQuoted = !isQuoted
      has = true
    } else if (!isQuoted && (c === ' ' || c === '\t')) {
      if (has || cur) out.push(cur)
      cur = ''
      has = false
    } else cur += c
  }
  if (has || cur) out.push(cur)
  return out
}

const SHELLS = new Set(['bash', 'zsh', 'fish', 'sh', 'dash', 'ksh', 'tcsh', 'csh', 'nu', 'elvish', 'xonsh', 'pwsh', 'powershell'])
export const isShell = (comm: string) => SHELLS.has(comm.replace(/^-/, '').replace(/\.exe$/i, '').split('/').pop()!.toLowerCase())

const TERMS: Record<string, (cwd: string, cmd: string) => string[]> = {
  'xfce4-terminal': (cwd, cmd) => ['xfce4-terminal', `--working-directory=${cwd}`, '-x', 'sh', '-c', cmd],
  'gnome-terminal-server': (cwd, cmd) => ['gnome-terminal', `--working-directory=${cwd}`, '--', 'sh', '-c', cmd],
  'gnome-terminal': (cwd, cmd) => ['gnome-terminal', `--working-directory=${cwd}`, '--', 'sh', '-c', cmd],
  'kgx': (cwd, cmd) => ['kgx', `--working-directory=${cwd}`, '-e', 'sh', '-c', cmd],
  'ptyxis-agent': (cwd, cmd) => ['ptyxis', '--new-window', `--working-directory=${cwd}`, '--', 'sh', '-c', cmd],
  'konsole': (cwd, cmd) => ['konsole', '--workdir', cwd, '-e', 'sh', '-c', cmd],
  'kitty': (cwd, cmd) => ['kitty', '--directory', cwd, 'sh', '-c', cmd],
  'alacritty': (cwd, cmd) => ['alacritty', '--working-directory', cwd, '-e', 'sh', '-c', cmd],
  'wezterm-gui': (cwd, cmd) => ['wezterm', 'start', '--cwd', cwd, '--', 'sh', '-c', cmd],
  'foot': (cwd, cmd) => ['foot', '--working-directory', cwd, 'sh', '-c', cmd],
  'tilix': (cwd, cmd) => ['tilix', '--working-directory', cwd, '-e', `sh -c ${shq(cmd)}`],
  'terminator': (cwd, cmd) => ['terminator', `--working-directory=${cwd}`, '-x', 'sh', '-c', cmd],
  'xterm': (cwd, cmd) => ['xterm', '-e', 'sh', '-c', `cd ${shq(cwd)} && ${cmd}`],
}

// `grid` = `stty size`: the only size a terminal takes where no X11 tool can move its window — 2026-12-31
export const sizeStep = (grid: string) => {
  const m = /^(\d+) (\d+)$/.exec(grid)
  return m && Number(m[1]) && Number(m[2]) ? `printf '\\033[8;${m[1]};${m[2]}t'; ` : ''
}

export function newWindow(term: string, cwd: string, argv: readonly string[], isInShell: boolean, grid = ''): string[] | undefined {
  const name = term.split('/').pop()!
  const make = TERMS[name]
  if (!make) return undefined
  const run = `${sizeStep(grid)}unset CLAUDECODE CLAUDE_CODE_ENTRYPOINT; ${isInShell ? '' : 'exec '}${argv.map(shq).join(' ')}${isInShell ? '; exec "${SHELL:-sh}"' : ''}`
  const win = make(cwd, run)
  // a claude-only xfce4 window comes from a --hold launcher (its .desktop entry) — 2026-11-03
  return name === 'xfce4-terminal' && !isInShell ? [win[0]!, '--hold', ...win.slice(1)] : win
}

// static gravity (10): xwininfo names the client area, wmctrl would place the frame there — 2026-12-31
const LOOK = (id: string) => `W=$(printf '0x%08x' ${id})
L() { LC_ALL=C wmctrl -lx | awk "$1"; }
C=$(L "\\$1==\\"$W\\"{print \\$3}")
S=$(xprop -id $W _NET_WM_STATE)
G=$(LC_ALL=C xwininfo -id $W | awk '/Absolute upper-left X/{x=$NF}/Absolute upper-left Y/{y=$NF}/^ *Width:/{w=$NF}/^ *Height:/{h=$NF}END{if(w&&h)print "10,"x","y","w","h}')`
// B sheds the ids that vanish: a terminal started anew gives its window the old one's id — 2026-12-31
const PLACE = `B=" $(L '{printf "%s ",$1}')"
[ -n "$C" ] && [ -n "$G" ] && (
  n=0
  while [ $n -lt 100 ]; do
    n=$((n+1)); sleep 0.1
    A=$(L '{print $1}')
    K=' '; for w in $A; do case "$B" in *" $w "*) K="$K$w ";; esac; done; B=$K
    for w in $(L "\\$3==\\"$C\\"{print \\$1}"); do
      case "$B" in *" $w "*) continue;; esac
      case "$S" in
        *FULLSCREEN*) wmctrl -i -r $w -b add,fullscreen;;
        *MAXIMIZED_VERT*MAXIMIZED_HORZ*|*MAXIMIZED_HORZ*MAXIMIZED_VERT*) wmctrl -i -r $w -b add,maximized_vert,maximized_horz;;
        *) wmctrl -i -r $w -e "$G"; sleep 0.4; wmctrl -i -r $w -e "$G";;
      esac
      exit
    done
  done
) &`

// TERM after 1.5 s (toast stays readable), KILL after 10 s, claude's own env, old X11 window closed — 2026-11-03
export function relaunchScript(pid: number, hasProc: boolean, envFile: string, open: string, windowId: string, canPlace = false): string {
  const isX11 = /^\d+$/.test(windowId)
  const isPlaced = canPlace && isX11
  return [
    hasProc ? `cp /proc/${pid}/environ ${shq(envFile)} 2>/dev/null` : ':',
    'sleep 1.5',
    isPlaced ? LOOK(windowId) : ':',
    `kill -TERM ${pid} 2>/dev/null`,
    'n=0',
    `while kill -0 ${pid} 2>/dev/null; do sleep 0.2; n=$((n+1)); [ $n = 50 ] && kill -KILL ${pid}; done`,
    // a window gone with claude leaves its id to the new one: closing it later closed that — 2026-12-31
    isX11 ? `sleep 0.3; O=$(wmctrl -l 2>/dev/null | grep -i "^$(printf '0x%08x' ${windowId}) ")` : ':',
    isPlaced ? PLACE : ':',
    `if [ -s ${shq(envFile)} ] && command -v bash >/dev/null; then`,
    `  bash -c 'mapfile -d "" E < "$1"; rm -f "$1"; shift; exec env -i "\${E[@]}" "$@"' _ ${shq(envFile)} sh -c ${shq(open)}`,
    `else env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT sh -c ${shq(open)}; fi`,
    isX11 ? `[ -n "$O" ] && sleep 1 && wmctrl -i -c ${windowId}` : ':',
  ].join('\n')
}

// this script starts hidden, and Windows then turns its "show normal" into "hide": SetWindowPlacement is for a maximized window only — 2026-12-31
// exit code 0: Windows Terminal keeps the tab of a process that died with another one — 2026-12-31
// a closed Terminal window may live on hidden and come back as the "new" one, so only visible windows count — 2026-12-31
const WINDOW_CS = `using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class Win {
  [DllImport("kernel32.dll")] static extern bool AttachConsole(uint pid);
  [DllImport("kernel32.dll")] static extern bool FreeConsole();
  [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr process, uint ms);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint kind);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr window, ref Placement at);
  [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr window, ref Placement at);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
  [DllImport("user32.dll")] static extern bool EnumWindows(Seen seen, IntPtr extra);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct Placement { public int Size, Flags, Show, MinX, MinY, MaxX, MaxY; public Rect Normal; }
  delegate bool Seen(IntPtr window, IntPtr extra);
  static IntPtr old;
  static Placement placed;
  static Rect rect;
  static List<IntPtr> before;
  static void Exact() { try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) {} }
  static bool IsTerminal(IntPtr window) {
    var kind = new StringBuilder(256);
    GetClassNameW(window, kind, 256);
    string name = kind.ToString();
    return IsWindowVisible(window) && (name == "CASCADIA_HOSTING_WINDOW_CLASS" || name == "ConsoleWindowClass");
  }
  static List<IntPtr> All() {
    var found = new List<IntPtr>();
    EnumWindows((window, extra) => { if (IsTerminal(window)) found.Add(window); return true; }, IntPtr.Zero);
    return found;
  }
  public static void Look(uint pid) {
    Exact();
    FreeConsole();
    if (!AttachConsole(pid)) return;
    IntPtr host = GetAncestor(GetConsoleWindow(), 3);
    FreeConsole();
    if (!IsTerminal(host)) return;
    placed.Size = Marshal.SizeOf(typeof(Placement));
    if (GetWindowPlacement(host, ref placed) && GetWindowRect(host, out rect)) old = host;
  }
  public static void End(uint pid) {
    IntPtr process = OpenProcess(0x100001, false, pid);
    TerminateProcess(process, 0);
    WaitForSingleObject(process, 10000);
  }
  public static bool IsOpen() {
    if (old == IntPtr.Zero) return true;
    for (int i = 0; i < 15 && IsTerminal(old); i++) Thread.Sleep(100);
    before = All();
    return before.Contains(old);
  }
  public static void Place() {
    Exact();
    if (old == IntPtr.Zero) return;
    IntPtr window = IntPtr.Zero;
    for (int i = 0, tries = before.Contains(old) ? 80 : 200; i < tries && window == IntPtr.Zero; i++) {
      Thread.Sleep(50);
      window = All().Find(w => !before.Contains(w));
    }
    if (window == IntPtr.Zero) return;
    bool isMax = placed.Show == 3;
    if (placed.Show == 2) rect = placed.Normal;
    for (int i = 0, steady = 0; i < 20 && steady < 5; i++, Thread.Sleep(100)) {
      Rect now;
      var at = new Placement { Size = placed.Size };
      GetWindowPlacement(window, ref at);
      GetWindowRect(window, out now);
      if (isMax ? at.Show == 3 : now.Equals(rect)) { steady++; continue; }
      steady = 0;
      if (isMax) SetWindowPlacement(window, ref placed);
      else SetWindowPos(window, IntPtr.Zero, rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top, 0x14);
    }
  }
}`

const psq = (a: string) => `'${a.replace(/'/g, "''")}'`
const winArg = (a: string) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)

// Windows PowerShell reads a script without a BOM as ANSI: a Cyrillic folder broke — 2026-12-31
export function relaunchWin(pid: number, cwd: string, argv: readonly string[], isTerminal: boolean): string {
  const list = (args: readonly string[]) => args.map(a => psq(winArg(a))).join(',')
  const rest = list(argv.slice(1))
  return [
    `\ufeffAdd-Type -TypeDefinition @'\n${WINDOW_CS}\n'@`,
    'Start-Sleep -Milliseconds 1000',
    `[Win]::Look(${pid}); [Win]::End(${pid}); $isOpen = [Win]::IsOpen()`,
    'Remove-Item Env:CLAUDECODE, Env:CLAUDE_CODE_ENTRYPOINT -ErrorAction SilentlyContinue',
    isTerminal
      ? `$at = if ($isOpen) { '0' } else { 'new' }; Start-Process wt.exe -ArgumentList (@('-w', $at) + @(${list(['nt', '-d', cwd, ...argv])}))`
      : `Start-Process ${psq(argv[0]!)} -WorkingDirectory ${psq(cwd)}${rest ? ` -ArgumentList ${rest}` : ''}`,
    '[Win]::Place()',
    'Remove-Item -LiteralPath $PSCommandPath -ErrorAction SilentlyContinue',
  ].join('\n')
}
