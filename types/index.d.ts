/** What the pet is showing: a state from pet-states.json and its poses. */
export type Mood = {
  state: string
  label: string
  poses: string[]
  /** ms since the epoch when this mood began */
  since: number
}

declare module 'claude-code' {
  interface PluginState {
    'mohamed-pet': { mood: Shaped<Mood> }
  }
}
