# ClauDiscobombulating

Mod for Claude Code (console + Claude desktop), plus a sidebar plugin for opencode. One plugin, mode picks itself by app.

> **On purpose:** *ClauDiscobombulating* — a **disco** + **bomb** mash-up, not a typo of "discombobulating". Renamed from `ClauDiscombobulating` in v1.1.7.

![ClauDiscobombulating in the console: side pane with timer, Sessions, Resume, Compact, model and effort; limits and cache timer in the footer](docs/preview.png)

| | Console | Desktop app |
| --- | --- | --- |
| Usage limits (5h, 7d) | footer | band above prompt |
| Cache timer | footer (after 5 min idle) | band above prompt (always) |
| Cache alert (toast + sound, 10 min before miss, from 250k tokens; off at 99%+ limits or right after a compact) | yes | yes |
| Auto compact at 99% of the 5h limit, from 250k tokens | yes | yes |
| Smart autocompact (opt-in) | yes | yes |
| Notifications: done, question, error, limit reached (opt-in) | yes | yes |
| Settings | `⚙` in the pane | `⚙` in the band |
| Model / effort pickers | above prompt | - |
| Context usage counter | above the prompt (right), click → live full count | under the prompt |
| Dancing Clawd (click the pane's name) | yes | - |
| Compact, Resume | pane | band above prompt |
| Side pane: message timer, Sessions, model, effort | yes | - |

- **Auto compact:** when the 5h limit reaches 99%, a running turn is stopped and `/compact` runs, once per 5h window. Never with a context under 250k tokens, and not when the 5h limit resets in less than 59 min: waiting is cheaper. Better a controlled compact now than the work dying on its own and re-reading the whole context after the reset. It does not resume the work afterwards. Skipped when a compaction (manual or the engine's own) already ran in the last 10 min. The limit is checked every 5 min below 75%, every minute from 75%, every 30 s from 90%, every second from 95%.
- **Sessions** opens `/resume`. **Resume** sends `--resume` (console) and asks first when cache is already missed — not asked at 99%+ limits or right after a compact.
- **Compact** (the button, both auto compacts, a typed `/compact`) always runs on Haiku at high effort, then restores model + effort. While it runs, a session opened elsewhere starts on Haiku: Claude Code saves the switch as the default.
- **Smart autocompact** (off until you say yes): the model you work with picks the moment itself. It is asked at the end of a turn, and inside a long turn after a commit or a closed plan step; a finished piece of work → compact, half-made work → nothing. Inside a turn the work goes on after the compact. Starts at 400k tokens of context (setting), and asks again only after the model has worked over 5 minutes since the last check, so a dialogue of short replies is left alone. Claude Code 2.1.334+ compacts most 1M models by itself at ≈367k, before that start: `/autocompact 1M` gives the full window back. One check on Opus at 300k: the context read from the cache, ≈0.5k new tokens (a few thousand more inside a turn) and ≈30 of output, ≈$0.06 at API prices.
- **Notifications** (off until you say yes): system toast + sound when Claude has finished, asks you something, failed with an error or hit the usage limit. Silent while Claude waits for subagents or background work. Each kind has its own switch and volume (40% by default). Windows: a click on the toast opens the exact terminal tab or Claude desktop session it came from (for that the mod compiles `plugin/assets/focus.cs` into `~/.claude/mods/ClauDiscobombulating-focus.exe` and registers the `claudiscobombulating:` link for your user; `install.ps1 -Uninstall` removes both).
- **Cache miss warning**: the alert, the red `⚠ Cache Miss` and the Resume question appear from 250k tokens; switch and threshold are in the settings.
- **Language:** Ukrainian when the system language is Ukrainian, English otherwise (`d`, `h`, `m`, `send`, `cancel`, …). Force it with env `CLAUDISCOBOMBULATING_LANG=uk` or `en`.
- **Limits shared between sessions:** every session shows the freshest limits, not only after its own first reply. Works on Windows, macOS and Linux.
- Sounds: `plugin/assets/`, mp3 128 kbit, installed with the plugin. Two packs for the notifications, switched in the settings (`Sound pack`): **Cats** (default) and **Light**, soft synthesized chimes in `plugin/assets/light/`. The cache alert is the same in both. Cats: done settles down, question goes up, error complains, limit sighs twice. All four are reshaped from [Kitten Mew](https://opengameart.org/content/kitten-mew) by AntumDeluge (CC0). Windows, macOS, Linux: system notification + sound (Linux: `notify-send` and any of ffplay, mpv, pw-play, paplay; a click raises the terminal with `wmctrl` or `xdotool`. macOS: allow notifications for Script Editor, or `brew install terminal-notifier` for a click that returns to the terminal).
- **ctrl+q cycles model, ctrl+e cycles effort** (console): on first start the mod adds these keys to `~/.claude/keybindings.json` (a backup goes to `~/.claude/.backups/`; keys you already use and any binding you already have for these actions are left alone; done once, so removing them sticks). the model ◀/▶ carry the engine actions `pane:previous` / `pane:next`, the effort ◀/▶ carry `chat:decreaseEffort` / `chat:increaseEffort`, so the keys live in `~/.claude/keybindings.json` (Global block): `ctrl+q` and `ctrl+e`, plus `alt+m` / `alt+shift+m` and `alt+e` / `alt+shift+e` (Alt keys work only with a Latin keyboard layout; Ctrl keys work on any layout). The engine takes `pane:*` over only while 2+ panes are open. Each block shows the key you bound (`alt+m змінити`); no binding, no hint. Ctrl+M is not possible: the terminal sends it as Enter.
- **Context:** a new session shows none until its first reply; a session picked with `/resume` shows its size at once. After a compact the counter shows `≈` and the local estimate `/context` uses, until the next reply.
- **Window fit** (console): a window too small for the pane (under 144 columns while the pane waits, or under 40 rows) is grown to 144×40; never shrunk. Windows Terminal (single-tab window), classic console, macOS/Linux terminals that take the standard resize request.
- **Context counter, live mode** (console): a click on `125k/1M` turns it into the full number, `125 432 / 1M`, rolling up as tokens arrive: the reply counted while it streams, each tool result and prompt the moment it lands, the exact figure taken from every API response. Colour slides green → pure yellow at 600k → pure red at 900k. Click again for the short form; the choice is kept across sessions.
- **Clawd dance** (console): a click on the plugin's name in the pane plays a 15 s disco dance — Clawd in block characters under a mirror ball. At the end a bomb falls out of his pocket and goes off (`BOOM!` / `БАХ!`): fire fills the whole pane, Clawd flies off, the fire dies to black and the pane fades back in. Both run locally: no request, no limits spent.
- **Update check**: the pane header reads the released version from GitHub when a session starts. When a newer release exists it draws `v1.1.8 ✦ нова v1.1.9`; a click runs `claude plugin update`. Restart applies.

## opencode

opencode already has a sidebar; the plugin adds its blocks there, under opencode's own context block:

- OpenCode Go limits (5h, 7d, month) with reset times, at the bottom of the sidebar, read every minute from opencode.ai with the Go key opencode already keeps (`auth.json`). No Go subscription → no block.
- Message timer (click or wheel on hours / minutes, click the text to edit it), Sessions, Resume, Compact. Resume and the timer send with the model picked in the prompt.
- Model (click opens the model list) and Effort, the model variant: ◀ ▶, the wheel over the box, or `ctrl+t` (opencode's own key, shown on the box).
- Update check: `✦ new vX` under the header; a click downloads the new files, opencode reloads them.
- Notifications with sound (opt-in, asked once): the agent finished, asks you something (a question, a permission), failed, or hit a limit. Silent while subagents or background jobs run. Each kind has its own switch and volume in ⚙.
- Smart autocompact (opt-in, asked once): from 400k tokens, after a final answer, the session's model reads the session and compacts only when the task is finished.
- Before the first message (opencode's home screen, which has no sidebar) the plugin draws its own panel on the right, same width: Sessions, Model, Effort and the limits. Terminal wider than 120 columns, as opencode's own sidebar.

Not in opencode: Claude limits, cache timer, 99% auto compact.

Files: `~/.config/opencode/plugins/claudiscobombulating/` (`tui.tsx`, `plugin.json`, `dance.ts`, `alerts.ts`, `assets/`). The install script asks for it when opencode is found.

## Install

Needs the `claude` CLI. One line, nothing to clone.

**Windows** (PowerShell):

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Niedvin/ClauDiscobombulating/main/install.ps1)))
```

**macOS / Linux**:

```bash
curl -fsSL https://raw.githubusercontent.com/Niedvin/ClauDiscobombulating/main/install.sh | bash
```

Restart Claude Code and the desktop app. One install serves both the console and the desktop app. When opencode is found, the script asks `[Y/n]` whether to add the opencode plugin too; restart opencode after.

### Why the script and not the two manual commands

- **Auto-update is on from the start.** The script writes the `autoUpdate` entry into `settings.json` for you. With the manual commands the mod never updates, until you edit that file by hand. A new release reaches you when its `version` goes up, nothing to run.
- **Install and update are the same line.** An old copy is removed first, so rerunning it updates right now, repairs a broken install, or moves an old one to the GitHub copy.
- **Moves you off the old names.** An install made under a previous name (`prompt-bar`, `ClauDiscombobulating`) is found and removed, so you do not end up with two copies.
- **Your settings stay.** Only the one `extraKnownMarketplaces` key is touched, and `settings.json` is copied to `.backups/` first (the copy is checked to be non-empty). The file is replaced in one step, never half-written.
- **One line to undo.** The same script with `-Uninstall` (Windows) or `--uninstall` (macOS / Linux) removes the plugin, the marketplace, the auto-update entry and the opencode plugin.
- **Same result on every system.** One source of truth, no copy-pasting JSON, no editing a file by hand on Windows and a different one on Mac.
- **Readable.** Both scripts are short and sit in this repo: [install.ps1](install.ps1), [install.sh](install.sh). Read before you run.
- **Your own fork.** `-Repo owner/name` (Windows) or env `CLAUDISCOBOMBULATING_REPO=owner/name` (macOS / Linux) installs and auto-updates from a fork instead.

By hand (no auto-update):

```
claude plugin marketplace add Niedvin/ClauDiscobombulating
claude plugin install ClauDiscobombulating@ClauDiscobombulating --scope user
```

Coming from the old name by hand: run `claude plugin uninstall ClauDiscombobulating@ClauDiscombobulating --scope user` and `claude plugin marketplace remove ClauDiscombobulating` first.

Updates are pulled only when `version` in `plugin/.claude-plugin/plugin.json` goes up.

## Uninstall

```powershell
& ([scriptblock]::Create((irm https://raw.githubusercontent.com/Niedvin/ClauDiscobombulating/main/install.ps1))) -Uninstall
```

```bash
curl -fsSL https://raw.githubusercontent.com/Niedvin/ClauDiscobombulating/main/install.sh | bash -s -- --uninstall
```

