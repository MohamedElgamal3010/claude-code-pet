import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'mohamed-pet',
  component: 'Pane',
  requestId: 'mohamed-pet',
  props: {
    title: 'Mohamed pet',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const STATES = JSON.stringify({
  default: 'idle',
  states: {
    prompt_received: { hook: 'UserPromptSubmit', poses: ['thinking'] },
    reading_files: { hook: 'PreToolUse', tools: ['Read'], poses: ['reading'] },
    working: { hook: 'PreToolUse', poses: ['laptop-working'] },
    tool_failed: { hook: 'PostToolUseFailure', poses: ['frustrated'] },
    done: { hook: 'Stop', poses: ['thumbs-up', 'celebrate'] },
  },
})

test('the pane follows prompt, tool and failure', async ($, on) => {
  const writes: string[] = []
  on('command.register', () => ({ value: { command: 'pet' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data', CLAUDE_PID: '0' } }))
  on('fs.read', (_, e) => ({
    value: String(e.path).endsWith('.json') ? STATES : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>`,
  }))
  on('fs.write', (_, e) => {
    writes.push(JSON.stringify(e))
    return { value: undefined }
  })
  // Timers are refused so the revert-to-idle timer never fires mid-test.
  on('clock.after', () => ({ deny: 'held in test' }))
  on('clock.every', () => ({ deny: 'held in test' }))
  on('ui.log', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => e)
  on('tool.call', () => ({ result: {}, isError: true }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'hi' } as Parameters<typeof $.prompt.submit>[0])

  let ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('thinking…')
  await ui.unmount()

  await $.tool.call({ tool: 'Read', file_path: '/x' })
  ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text' }))?.text).toBe('that failed')
  expect(await ui.find({ type: 'Svg' })).toBeDefined()
  await ui.unmount()

  expect(writes.join(' ')).toContain('reading_files')
})
