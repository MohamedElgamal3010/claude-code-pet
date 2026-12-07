import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mood } from '../types'

// Mohamed pet: one mood at a time, drawn in a pane beside the chat and in an
// always-on-top window (window/pet-window.ps1) that reads the same mood from a
// state file. Poses per state come from assets/pet-states.json.

type $ = EngineInterface

const PANE = 'mohamed-pet'
const TITLE = 'Mohamed pet'
const ROTATE_MS = 1500
const YAWN_AFTER_MS = 5 * 60_000
const SLEEP_AFTER_MS = 15 * 60_000
const BIG_WIN_MS = 5 * 60_000
const ASKS_PERSON = new Set(['AskUserQuestion', 'ExitPlanMode'])
// A subagent's call returns when the subagent stops (SubagentStop).
const SUBAGENT_TOOLS = new Set(['Agent', 'Task'])

type StateDef = { label: string; poses: string[]; tools?: string[]; hook?: string }

const LABELS: Record<string, string> = {
  idle: 'idle',
  session_start: 'hello!',
  prompt_received: 'thinking…',
  working: 'working…',
  reading_files: 'reading files…',
  searching_web: 'searching the web…',
  running_command: 'running a command…',
  subagent: 'helper is back',
  needs_you: 'needs you!',
  tool_failed: 'that failed',
  done: 'done!',
  big_win: 'big win!',
  compacting: 'tidying up memory…',
  idle_5min: 'yawn…',
  idle_15min: 'zzz',
  session_end: 'bye!',
}

let states: Record<string, StateDef> = { idle: { label: 'idle', poses: ['idle'] } }
let current: Mood = { state: 'idle', label: 'idle', poses: ['idle'], since: 0 }
let frame = 0
let busy = false
let lastActivity = Date.now()
let revert: { cancel(): void } | undefined
let ticker: { cancel(): void } | undefined
let stateFile: string | undefined
let showCount = 0
const svgCache = new Map<string, string>()
const pngCache = new Map<string, string>()

// Change the tag when Mood's fields change: it declines what an earlier
// version stored, which outlives a reload.
const mood = atom({ plugin: 'mohamed-pet', key: 'mood' } as const, current, {
  shape: 'mood-1',
})

async function loadStates($: $): Promise<void> {
  const next: Record<string, StateDef> = { idle: { label: 'idle', poses: ['idle'] } }
  try {
    const file = JSON.parse(await $.fs.read(`${$.plugin.root}/assets/pet-states.json`)) as {
      default?: string
      states?: Record<string, { poses?: string[]; tools?: string[]; hook?: string }>
    }
    for (const [key, def] of Object.entries(file.states ?? {})) {
      if (!def.poses || def.poses.length === 0) continue
      next[key] = { label: LABELS[key] ?? key, poses: def.poses, tools: def.tools, hook: def.hook }
    }
    if (file.default) next.idle = { label: 'idle', poses: [file.default] }
  } catch (err) {
    $.ui.log(`mohamed-pet: could not read pet-states.json (${String(err)})`, { to: 'debug' })
  }
  states = next
}

/** The state for a tool about to run: the first PreToolUse state listing it. */
function stateForTool(tool: string): string {
  if (ASKS_PERSON.has(tool)) return 'needs_you'
  for (const [key, def] of Object.entries(states)) {
    if (def.tools?.includes(tool)) return key
  }
  return 'working'
}

async function writeState($: $): Promise<void> {
  if (!stateFile) return
  try {
    await $.fs.write(stateFile, JSON.stringify({ ...current, show: showCount }))
  } catch (err) {
    $.ui.log(`mohamed-pet: state file write failed (${String(err)})`, { to: 'debug' })
  }
}

async function setMood($: $, key: string, revertMs?: number): Promise<void> {
  try {
    await applyMood($, key, revertMs)
  } catch (err) {
    $.ui.log(`mohamed-pet: ${String(err)}`, { to: 'debug' })
  }
}

async function applyMood($: $, key: string, revertMs?: number): Promise<void> {
  const def = states[key] ?? states.idle ?? { label: 'idle', poses: ['idle'] }
  revert?.cancel()
  revert = undefined
  if (current.state !== key) {
    current = { state: key, label: def.label, poses: def.poses, since: Date.now() }
    frame = 0
    await update($, mood, () => current)
    await writeState($)
    $.ui.invalidate('ui.render')
  }
  if (revertMs !== undefined) {
    revert = $.clock.after(revertMs, () => {
      void setMood($, busy ? 'working' : 'idle')
    })
  }
}

function touch(): void {
  lastActivity = Date.now()
}

function tick($: $): void {
  frame += 1
  if (current.poses.length > 1) $.ui.invalidate('ui.render')
  if (busy || current.state === 'needs_you') return
  const quiet = Date.now() - lastActivity
  if (quiet >= SLEEP_AFTER_MS) {
    if (current.state !== 'idle_15min') void setMood($, 'idle_15min')
  } else if (quiet >= YAWN_AFTER_MS) {
    if (current.state !== 'idle_5min') void setMood($, 'idle_5min')
  }
}

function startWindow($: $, env: Record<string, string>): void {
  if (!stateFile) return
  const root = $.plugin.root
  const argv = [
    'powershell.exe',
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-STA',
    '-WindowStyle',
    'Hidden',
    '-File',
    `${root}/window/pet-window.ps1`,
    '-PosesDir',
    `${root}/assets/poses`,
    '-StateFile',
    stateFile,
    '-ParentPid',
    env.CLAUDE_PID ?? '0',
  ]
  // The loop is the child's life: the window closes when this mod unloads.
  void (async () => {
    const child = $.process.spawn({ argv })
    for await (const { text } of child) $.ui.log(`mohamed-pet window: ${text}`, { to: 'debug' })
  })().catch(err => {
    $.ui.log(`mohamed-pet: window did not start (${String(err)})`, { to: 'debug' })
  })
}

async function readAsset($: $, path: string, as: 'text' | 'bytes'): Promise<string> {
  if (as === 'text') return $.fs.read(path)
  const { base64 } = await $.fs.read(path, { as: 'bytes' })
  return base64
}

async function svgFor($: $, pose: string): Promise<string> {
  let svg = svgCache.get(pose)
  if (svg === undefined) {
    svg = await readAsset($, `${$.plugin.root}/assets/svg/${pose}.svg`, 'text').catch(() =>
      readAsset($, `${$.plugin.root}/assets/svg/idle.svg`, 'text'),
    )
    svgCache.set(pose, svg)
  }
  return svg
}

async function pngFor($: $, pose: string): Promise<string | undefined> {
  let png = pngCache.get(pose)
  if (png === undefined) {
    const list = await $.fs.list(`${$.plugin.root}/assets/poses`).catch(() => [])
    const name = list.find(f => f.name.replace(/^\d+-/, '') === `${pose}.png`)?.name
    if (!name) return undefined
    png = await readAsset($, `${$.plugin.root}/assets/poses/${name}`, 'bytes')
    pngCache.set(pose, png)
  }
  return png
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await loadStates($)
    await $.command.register({ name: 'pet', description: 'Show the Mohamed pet window and pane' })
    const env = await $.process.hookEnv()
    stateFile = env.CLAUDE_PLUGIN_DATA ? `${env.CLAUDE_PLUGIN_DATA}/state.json` : undefined
    busy = false
    touch()
    current = { ...current, state: '' }
    await setMood($, 'session_start', 6000)
    startWindow($, env)
    ticker?.cancel()
    ticker = $.clock.every(ROTATE_MS, () => tick($))
    void $.ui.open({ id: PANE, title: TITLE })

    return started
  })

  on('command.run', { command: 'pet' }, async $ => {
    showCount += 1
    await writeState($)
    await $.ui.open({ id: PANE, title: TITLE, focus: true })

    return { text: 'Pet window and pane shown.' }
  })

  on('prompt.submit', async ($, e, next) => {
    busy = true
    touch()
    await setMood($, 'prompt_received')

    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    busy = true
    touch()
    await setMood($, stateForTool(e.tool))
    const ran = await next(e)
    touch()
    if (ran.deny === undefined && ran.isError === true) await setMood($, 'tool_failed', 4000)
    else if (SUBAGENT_TOOLS.has(e.tool)) await setMood($, 'subagent', 3000)

    return ran
  }).catch(($, e, next) => next(e))

  // Allowed and about to run: leave needs_you once the person has answered.
  on('tool.run', async ($, e, next) => {
    if (current.state === 'needs_you' && !ASKS_PERSON.has(e.tool)) {
      await setMood($, stateForTool(e.tool))
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    if (verdict.decision === 'ask') await setMood($, 'needs_you')

    return verdict
  }).catch(($, e, next) => next(e))

  on('session.compact', async ($, e, next) => {
    await setMood($, 'compacting')
    const compacted = await next(e)
    await setMood($, busy ? 'working' : 'idle')

    return compacted
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    busy = false
    touch()
    if (e.reason === 'aborted' || e.isAborted) await setMood($, 'idle')
    else if (e.reason === 'error') await setMood($, 'tool_failed', 8000)
    else await setMood($, e.durationMs >= BIG_WIN_MS ? 'big_win' : 'done', 8000)

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    ticker?.cancel()
    await setMood($, 'session_end')

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const shown = await read($, mood)
    const pose = shown.poses[frame % Math.max(1, shown.poses.length)] ?? 'idle'

    if (e.surface === 'terminal') {
      const { Box, Text, Image } = $.ui.resolve(e)
      const png = await pngFor($, pose)

      return (
        <Box flexDirection="column" alignItems="center">
          {png !== undefined && (
            <Image key="pet" source={{ png }} columns={24} rows={12} alt={shown.label} />
          )}
          <Text dimColor>{shown.label}</Text>
        </Box>
      )
    }

    const { Box, Text, Svg } = $.ui.resolve(e)
    const svg = await svgFor($, pose)

    return (
      <Box flexDirection="column" alignItems="center">
        <Svg source={svg} alt={`Mohamed pet: ${shown.label}`} width={200} height={200} />
        <Text dimColor>{shown.label}</Text>
      </Box>
    )
  })
}
