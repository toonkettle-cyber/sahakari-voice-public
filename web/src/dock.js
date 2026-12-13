// B9.2 voice dock (S-M5, 03 "Voice states"): one state for the 96 px mic FAB at the bottom of
// every member screen. Pure, so the rules are testable without a browser.
//
//   ready     - mic FAB, "സംസാരിക്കൂ"
//   listening - listening bottom sheet (live transcript, level rings, Cancel / Done)
//   thinking  - dots; the FAB does nothing
//   speaking  - tonal FAB with a stop square; a tap is barge-in (stop speaking, listen now)
//   paused    - M-ASK-05 third miss: no listening loop; a tap resumes listening
export const DOCK_STATES = Object.freeze(['ready', 'listening', 'thinking', 'speaking', 'paused']);

export function dockState({ listening = false, busy = false, speaking = false, paused = false } = {}) {
  if (listening) return 'listening';
  if (busy) return 'thinking';
  if (speaking) return 'speaking';
  return paused ? 'paused' : 'ready';
}

/** What a tap on the FAB does in each state. */
export function fabAction(state) {
  return { ready: 'listen', paused: 'listen', listening: 'stop-listening', speaking: 'barge-in', thinking: 'none' }[state] || 'none';
}

/** The lang key (lang/*.json v5.dock.*) for the label under the FAB. */
export function dockLabelKey(state) {
  return { ready: 'speak', listening: 'listening', thinking: 'thinking', speaking: 'speaking', paused: 'paused' }[state] || 'speak';
}
