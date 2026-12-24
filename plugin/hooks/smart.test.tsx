import { expect, mock, test } from 'claude-code/testing'

const WINDOW = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW'

async function setup($: any, on: any, verdicts: string[], o: { tokens?: number; kind?: string; threshold?: number; agents?: any[]; draft?: string } = {}) {
  const s = { ran: [] as string[], judged: [] as string[], kinds: [] as any[], env: [] as any[], tokens: o.tokens ?? 420000 }
  const env: Record<string, string | undefined> = { CLAUDISCOBOMBULATING_LANG: 'en' }
  mock.store(on, { intro: '3.5', smart: true, done: false, question: false })
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('settings.read', () => ({ value: { effortLevel: 'high' } }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 1000000, tokens: s.tokens, breakdown: { isAutoCompactEnabled: true, autoCompactThreshold: o.threshold ?? 967000 } },
      rateLimits: [],
    },
  }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('session.info', () => ({ value: { state: { status: 'idle' } } }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.attach', (_$: any, e: any) => ({ clientId: e.clientId }))
  on('session.compact', () => ({ messages: [{ role: 'assistant', text: 'summary', toolUses: [] }] }))
  on('turn.start', (_$: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.read', () => ({ value: { text: o.draft ?? '' } }))
  on('agent.list', () => ({ value: o.agents ?? [] }))
  on('tool.call', () => ({ result: 'ok' }))
  on('ui.toast', () => ({ value: undefined }))
  on('env.get', (_$: any, e: any) => ({ value: env[e.name] }))
  on('env.set', (_$: any, e: any) => {
    env[e.name] = e.value
    if (e.name === WINDOW) s.env.push(e.value)
    return { value: undefined }
  })
  on('command.run', (_$: any, e: any) => {
    s.ran.push(e.command)
    return { text: 'ok' }
  })
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  on('model.complete', (_$: any, e: any) => {
    s.kinds.push(e)
    return { value: { isAnswered: true, text: o.kind ?? 'DONE', usage, model: 's' } }
  })
  on('model.fork', (_$: any, e: any) => {
    s.judged.push(e.prompt)
    const text = verdicts.shift() ?? 'KEEP'
    return { value: text === 'FAIL' ? { isAnswered: false, reason: 'api-error', status: 529, usage } : { isAnswered: true, text, usage } }
  })
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  return s
}

const begin = ($: any, id: string) => $.turn.start({ text: 'hi', turnId: id })
const end = ($: any, id: string) => $.turn.complete({ answer: 'Done.', durationMs: 1, isAborted: false, turnId: id, reason: 'answer' })
const WORK = 6 * 60000
const finish = async ($: any, clock: any, id: string, workMs = WORK) => {
  await begin($, id)
  await clock.advance(workMs)
  await end($, id)
}
const tool = async ($: any, clock: any, name: string, input: any = {}) => {
  await $.tool.call({ tool: name, ...input })
  await clock.advance(100)
}

test('smart: a finished task compacts, on the main model\'s word', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['COMPACT - delivered'])
  await finish($, clock, 't1')
  await clock.advance(5000)
  expect(s.judged.length).toBe(1)
  expect(s.ran).toContain('compact')
})

test('smart: KEEP leaves the session alone, the next turn end asks again', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['KEEP - half made', 'COMPACT - done'])
  await finish($, clock, 't1')
  await clock.advance(5000)
  expect(s.ran).not.toContain('compact')
  await finish($, clock, 't2')
  await clock.advance(5000)
  expect(s.judged.length).toBe(2)
  expect(s.ran).toContain('compact')
})

test('smart: a failed call compacts nothing', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['FAIL'])
  await finish($, clock, 't1')
  await clock.advance(5000)
  expect(s.judged.length).toBe(1)
  expect(s.ran).not.toContain('compact')
})

test('smart: a draft in the prompt box holds the compact', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['COMPACT - done'], { draft: 'next task' })
  await finish($, clock, 't1')
  await clock.advance(5000)
  expect(s.ran).not.toContain('compact')
})

test('smart: nothing is asked under the stored 400k', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['KEEP'], { tokens: 399000 })
  await finish($, clock, 't1')
  await clock.advance(5000)
  expect(s.judged.length).toBe(0)
  s.tokens = 401000
  await finish($, clock, 't2', 1000)
  await clock.advance(5000)
  expect(s.judged.length).toBe(1)
})

test('smart: a dialogue of short replies is not asked again until 5 min of work add up', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['KEEP', 'KEEP'])
  await finish($, clock, 't0')
  await clock.advance(5000)
  expect(s.judged.length).toBe(1)
  for (let i = 1; i <= 4; i++) {
    await finish($, clock, `t${i}`, 60000)
    await clock.advance(10 * 60000)
  }
  expect(s.judged.length).toBe(1)
  await finish($, clock, 't5', 61000)
  await clock.advance(5000)
  expect(s.judged.length).toBe(2)
})

test('smart: mid-turn a commit gets judged, the window drops and comes back after the compaction', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['KEEP - first look', 'COMPACT - step closed'])
  await begin($, 't1')
  await clock.advance(WORK)
  await tool($, clock, 'Read', { file_path: '/a' })
  expect(s.judged.length).toBe(1)
  s.tokens = 435000
  await tool($, clock, 'Read', { file_path: '/a' })
  expect(s.judged.length).toBe(1)
  await tool($, clock, 'Bash', { command: 'git add -A && git commit -m x' })
  await tool($, clock, 'Read', { file_path: '/a' })
  expect(s.judged.length).toBe(1)
  await clock.advance(WORK)
  await tool($, clock, 'Read', { file_path: '/a' })
  expect(s.judged.length).toBe(2)
  expect(s.env).toEqual(['100001'])
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'hi', toolUses: [] }] })
  expect(s.env).toEqual(['100001', undefined])
  expect(s.ran).not.toContain('compact')
})

test('smart: a turn that ends before the forced compaction gives the window back', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['COMPACT - step closed', 'KEEP'])
  await begin($, 't1')
  await clock.advance(WORK)
  await tool($, clock, 'Read', { file_path: '/a' })
  await end($, 't1')
  await clock.advance(5000)
  expect(s.env).toEqual(['100001', undefined])
})

test('smart: a running subagent holds the mid-turn compaction, and its own calls ask nothing', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, ['COMPACT - step closed'], { agents: [{ id: 'a1', status: 'running' }] })
  await begin($, 't1')
  await clock.advance(WORK)
  await tool($, clock, 'Read', { file_path: '/a', agentId: 'a1' })
  expect(s.judged.length).toBe(0)
  await tool($, clock, 'Read', { file_path: '/a' })
  expect(s.judged.length).toBe(1)
  expect(s.env).toEqual([])
})
