import { expect, mock, test } from 'claude-code/testing'

async function setup($: any, on: any, replies: any[], tokens = 450000) {
  const ran: string[] = []
  const asked: string[] = []
  const toasts: string[] = []
  mock.store(on, { intro: '3.5', smart: true, done: false, question: false })
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('settings.read', () => ({ value: { effortLevel: 'high' } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1000000, tokens }, rateLimits: [] } }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('session.info', () => ({ value: { state: { status: 'idle' } } }))
  on('session.start', (_$: any, e: any) => ({ cwd: e.cwd }))
  on('session.attach', (_$: any, e: any) => ({ clientId: e.clientId }))
  on('turn.start', (_$: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('prompt.read', () => ({ value: { text: '' } }))
  on('ui.toast', (_$: any, e: any) => {
    toasts.push(e.text ?? e.message ?? '')
    return { value: undefined }
  })
  on('env.get', (_$: any, e: any) => ({ value: e.name === 'CLAUDISCOBOMBULATING_LANG' ? 'en' : undefined }))
  on('env.set', () => ({ value: undefined }))
  on('command.run', (_$: any, e: any) => {
    ran.push(e.command)
    return { text: 'ok' }
  })
  const usage = { input_tokens: 0, output_tokens: 0 }
  on('model.complete', (_$: any, e: any) => {
    if (e.model === 'haiku' && e.effort === 'low') return { value: { isAnswered: true, text: 'FINAL', usage, model: 'h' } }
    asked.push(e.prompt)
    return { value: { usage, model: 'h', ...replies.shift() } }
  })
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  return { ran, asked, toasts }
}

const finish = async ($: any, id: string) => {
  await $.turn.start({ text: 'hi', turnId: id })
  await $.turn.complete({ answer: 'Done.', durationMs: 1, isAborted: false, turnId: id, reason: 'answer' })
}

test('smart: a finished task compacts', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, [{ isAnswered: true, text: 'true' }])
  await finish($, 't1')
  await clock.advance(5000)
  expect(s.ran).toContain('compact')
})

test('smart: an empty reply is asked again', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, [{ isAnswered: false, reason: 'empty-reply' }, { isAnswered: true, text: 'true' }])
  await finish($, 't1')
  await clock.advance(5000)
  expect(s.asked.length).toBe(2)
  expect(s.ran).toContain('compact')
})

test('smart: unfinished leaves the session alone and waits 15 min', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, [{ isAnswered: true, text: 'false' }, { isAnswered: true, text: 'true' }])
  await finish($, 't1')
  await clock.advance(5000)
  await finish($, 't2')
  await clock.advance(5000)
  expect(s.asked.length).toBe(1)
  expect(s.ran).not.toContain('compact')
})

test('smart: a call that failed does not use up the 15 min', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, [{ isAnswered: false, reason: 'api-error', status: 529 }, { isAnswered: true, text: 'true' }])
  await finish($, 't1')
  await clock.advance(5000)
  await finish($, 't2')
  await clock.advance(5000)
  expect(s.asked.length).toBe(2)
  expect(s.ran).toContain('compact')
})

test('smart: under the threshold nothing is asked', { timeoutMs: 20000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 100_000_000 })
  const s = await setup($, on, [{ isAnswered: true, text: 'true' }], 347000)
  await finish($, 't1')
  await clock.advance(5000)
  expect(s.asked.length).toBe(0)
})
