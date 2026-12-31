import { expect, mock, test } from 'claude-code/testing'

const PANE_PROPS = { title: 't', isFocused: false, bodyColumns: 38, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } as const
const clean = (p: unknown) => String(p).replace(/\\/g, '/')
const USAGE = { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 5, model: 'claude-opus-5-5' }
// the call's types leave agentId out; the engine takes it riding along — 2026-10-15
const toolCall = ($: any, input: Record<string, unknown>) => $.tool.call(input) as Promise<unknown>

test('pane: the subagents box follows spawn, step, tool and completion', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.spawn', () => ({ model: 'claude-opus-5-5', agentId: 'a1' }))
  on('agent.list', () => ({ value: [] }))
  on('turn.step', async function* (_$: any, e: any) {
    yield { kind: 'text', index: 0, text: 'hi' }
    yield { kind: 'stop', stopReason: 'end_turn', usage: USAGE }
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn', usage: USAGE }
  })
  on('turn.complete', () => ({ text: '' }))
  let release = () => {}
  const gate = new Promise<void>(r => (release = r))
  on('tool.call', async () => {
    await gate
    return { result: {} }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const text = async () => JSON.stringify(await pane.drawn())
  expect(await text()).not.toContain('Субагенти')

  await $.agent.spawn({
    tool_use_id: 'tu1',
    prompt: 'read the repo',
    description: 'read',
    subagentType: 'Explore',
    provider: { plugin: 'engine', tier: 'core' },
    parentModel: 'claude-opus-5-5',
    background: true,
    fork: false,
  })
  await clock.advance(300)
  expect(await text()).toContain('Субагенти')
  expect(await text()).toContain('Opus 5.5')
  expect(await text()).toContain('стартує')

  const step = $.turn.step({ turnId: 't1', index: 0, model: 'claude-sonnet-4-5', effort: 'high', messageCount: 1, agentId: 'a1' })
  await step.next()
  expect(await text()).toContain('Sonnet 4.5')
  expect(await text()).toContain('"high"')
  expect(await text()).toContain('пише')
  while (!(await step.next()).done) {}
  expect(await text()).toContain('пише')

  const call = toolCall($, { tool: 'Read', file_path: 'C:/work/src/thing.ts', agentId: 'a1' })
  await clock.advance(100)
  expect(await text()).toContain('Read thing.ts')
  release()
  await call
  await clock.advance(100)
  expect(await text()).toContain('думає')
  expect(await text()).not.toContain('thing.ts')

  await $.turn.complete({ answer: 'done', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer', agentId: 'a1' })
  await clock.advance(600)
  expect(await text()).toContain('Готово')
  expect(await text()).not.toContain('думає')
  await clock.advance(2000)
  expect(await text()).not.toContain('Субагенти')
})

test('pane: a loop id the agent list does not name never draws', { timeoutMs: 20000 }, async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('turn.step', async function* (_$: any, e: any) {
    yield { kind: 'stop', stopReason: 'end_turn', usage: USAGE }
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: USAGE }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const stream = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1, agentId: 'engine-fork' })
  while (!(await stream.next()).done) {}
  expect(JSON.stringify(await pane.drawn())).not.toContain('Субагенти')
})

test('pane: an agent CLI reached by path or quoted path still gets a row', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  let n = 0
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('tool.call', () => ({ result: { backgroundTaskId: `bg${++n}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const text = async () => JSON.stringify(await pane.drawn())

  await toolCall($, { tool: 'Bash', command: '~/.opencode/bin/opencode run -m "opencode-go/deepseek-v4.1-flash#high" --auto "audit" </dev/null' })
  await clock.advance(400)
  expect(await text()).toContain('Субагенти')
  expect(await text()).toContain('opencode · deepseek-v4.1-flash')

  await toolCall($, { tool: 'PowerShell', command: '& "C:\\Users\\me\\.opencode\\bin\\opencode.exe" run -m "opencode-go/kimi-k2#max" --auto "audit"' })
  await clock.advance(400)
  expect(await text()).toContain('opencode · kimi-k2')
  expect(await text()).toContain('"max"')
})

test('pane: a short CLI name gets a row only where a command starts, not as a folder argument', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  let n = 0
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('tool.call', () => ({ result: { backgroundTaskId: `bg${++n}` } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const text = async () => JSON.stringify(await pane.drawn())

  await toolCall($, { tool: 'Bash', command: 'ls ~/projects/amp -t' })
  await toolCall($, { tool: 'Bash', command: 'tail -f ~/work/pi -e x' })
  await clock.advance(400)
  expect(await text()).not.toContain('Субагенти')

  await toolCall($, { tool: 'Bash', command: "bash -lc 'pi --model anthropic/claude-sonnet-5-5:high -p \"audit\"'" })
  await clock.advance(400)
  expect(await text()).toContain('Субагенти')
  expect(await text()).toContain('claude-sonnet-5-5')
})

test('pane: a log is read again only when its size or mtime moved', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const log = { text: '$ ls\nfirst-line\n', mtimeMs: 1, reads: 0 }
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('tool.call', () => ({ result: { backgroundTaskId: 'bg1' } }))
  on('fs.read', (_$: any, e: any, next: any) => (clean(e.path).endsWith('/work/run.log') ? (log.reads++, { value: log.text }) : next(e)))
  on('fs.stat', (_$: any, e: any, next: any) => (clean(e.path).endsWith('/work/run.log') ? { value: { kind: 'file', size: log.text.length, mtimeMs: log.mtimeMs } } : next(e)))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const text = async () => JSON.stringify(await pane.drawn())

  await toolCall($, { tool: 'Bash', command: 'opencode run -m "opencode-go/kimi-k2" "audit" > /work/run.log' })
  await clock.advance(4000)
  expect(await text()).toContain('first-line')
  const reads = log.reads
  await clock.advance(7000)
  expect(log.reads).toBe(reads)

  log.text += 'second-line\n'
  log.mtimeMs = 2
  await clock.advance(4000)
  expect(await text()).toContain('second-line')
})

test('pane: the row tails the redirect after the CLI, under a quoted cd', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const norm = (p: string) => p.replace(/\\/g, '/')
  const logs: Record<string, string> = {
    // `cd "…"; S=…; opencode … > gen/log`: the `;` must not join the cd path — 2026-11-02
    'E:/Moto G72/tools/obdass/generated/reports/bugs.log': '> build · deepseek-v4.1-flash\n$ git status\nwin-dev\n',
    // `git status > pre.txt && opencode … > run.log`: the first redirect is not the agent's — 2026-11-02
    'E:/Niedvin Keyboard/generated/reports/run.log': '$ ls build\nperf-line\n',
  }
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('session.id', () => ({ value: 's1' }))
  on('fs.read', (_$: any, e: any, next: any) => (norm(e.path) in logs ? { value: logs[norm(e.path)] } : next(e)))
  on('tool.call', () => ({ result: { backgroundTaskId: 'bg1' } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const text = async () => JSON.stringify(await pane.drawn())

  await toolCall($, {
    tool: 'Bash',
    command:
      'cd "/e/Moto G72/tools/obdass"; S="/c/x"; opencode run -m "opencode-go/deepseek-v4.1-flash#max" "$(cat "$S/bugs.txt")" > generated/reports/bugs.log 2>&1',
  })
  await clock.advance(4000)
  await new Promise(r => setTimeout(r, 50))
  expect(await text()).toContain('win-dev')

  await toolCall($, {
    tool: 'Bash',
    command:
      'cd "/e/Niedvin Keyboard" && git status --porcelain > generated/reports/pre.txt && opencode run -m "opencode-go/deepseek-v4.1-flash#max" --auto "spec" </dev/null > generated/reports/run.log 2>&1',
  })
  await clock.advance(4000)
  await new Promise(r => setTimeout(r, 50))
  expect(await text()).toContain('perf-line')
})

test('pane: TaskStop drops the shell row at once, with no task-notification', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  on('tool.call', () => ({ result: { backgroundTaskId: 'bg1' } }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const text = async () => JSON.stringify(await pane.drawn())

  await toolCall($, { tool: 'Bash', command: 'opencode run -m "opencode-go/deepseek-v4.1-flash#max" --auto "audit"' })
  await clock.advance(400)
  expect(await text()).toContain('opencode · deepseek-v4.1-flash')

  await toolCall($, { tool: 'TaskStop', task_id: 'bg1' })
  await clock.advance(100)
  expect(await text()).not.toContain('opencode · deepseek-v4.1-flash')
  expect(await text()).not.toContain('Субагенти')
})

test('pane: a quiet agy run shows the steps of its own transcript', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const two = (n: number) => String(n).padStart(2, '0')
  const at = (ms: number) => {
    const d = new Date(ms)
    return `cli-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}.log`
  }
  const root = '/home/u/.gemini/antigravity-cli'
  const chat = (id: string) => `${root}/brain/${id}/.system_generated/logs/transcript.jsonl`
  const ask = (text: string) => `${JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>` })}\n`
  const step = (o: Record<string, unknown>) => `${JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', model: 'gemini-helium-high', ...o })}\n`
  const started = (id: string) => `workspaceDirs=[/work] appDataDir=x\nPrint mode: conversation=${id}, sending message\n`
  const files: Record<string, string> = {
    '/work/two.md': 'check the "second" part',
    [`${root}/log/${at(400_000)}`]: started('c-old'),
    [`${root}/log/${at(1_001_000)}`]: started('c-two'),
    [`${root}/log/${at(1_002_000)}`]: started('c-one'),
    [chat('c-old')]: ask('fix the "first" part') + step({ content: 'old-run' }),
    [chat('c-one')]: ask('fix the "first" part') + step({ thinking: 'x', tool_calls: [{ name: 'read_file', args: { Path: '"/work/src/one.ts"' } }] }),
    [chat('c-two')]: ask('check the "second" part') + step({ tool_calls: [{ name: 'run_command', args: { CommandLine: '"npm test"', toolSummary: '"Run tests"' } }] }) + `${JSON.stringify({ type: 'GENERIC', status: 'DONE', content: 'raw-output' })}\n`,
  }
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: {} }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1 }, rateLimits: [] } }))
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'uk' : e.name === 'HOME' ? '/home/u' : undefined }))
  on('tool.register', (_$, e) => ({ value: { tool: e.name } }))
  on('command.register', (_$, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('agent.list', () => ({ value: [] }))
  const key = (p: unknown) => Object.keys(files).find(f => clean(p).endsWith(f))
  on('fs.read', (_$: any, e: any, next: any) => (key(e.path) ? { value: files[key(e.path)!] } : next(e)))
  on('fs.stat', (_$: any, e: any, next: any) => (key(e.path) ? { value: { kind: 'file', size: files[key(e.path)!]!.length, mtimeMs: 1 } } : next(e)))
  on('fs.list', (_$: any, e: any, next: any) =>
    clean(e.path).endsWith(`${root}/log`)
      ? { value: Object.keys(files).filter(f => f.startsWith(`${root}/log/`)).map(f => ({ name: f.split('/').pop()!, kind: 'file' })) }
      : next(e))
  let n = 0
  on('tool.call', () => ({ result: { backgroundTaskId: `bg${++n}` } }))
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'ClauDiscobombulating', surface: 'terminal', component: 'Pane', requestId: 'ClauDiscobombulating', props: PANE_PROPS })
  const text = async () => JSON.stringify(await pane.drawn())

  await toolCall($, { tool: 'Bash', command: 'cd /work && agy -p "fix the \\"first\\" part" --model gemini-helium-high </dev/null' })
  await toolCall($, { tool: 'Bash', command: 'cd /work && agy -p "$(cat two.md)" --model gemini-helium-high </dev/null > run.log 2>&1' })
  await clock.advance(7000)
  await new Promise(r => setTimeout(r, 50))
  expect(await text()).toContain('⚙ read_file one.ts')
  expect(await text()).toContain('⚙ run_command Run tests')
  expect(await text()).not.toContain('old-run')
  expect(await text()).not.toContain('стартує')

  files[chat('c-one')] += step({ content: 'all-fixed\nmore' })
  await clock.advance(4000)
  await new Promise(r => setTimeout(r, 50))
  expect(await text()).toContain('✎ all-fixed')
})
