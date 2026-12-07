/** Minimal undo/redo stacks. The current state lives outside; this only stores the other states. */
export interface History<T> {
  past: T[]
  future: T[]
}

export const HISTORY_LIMIT = 100

export function emptyHistory<T>(): History<T> {
  return { past: [], future: [] }
}

/** Record `present` before it changes. Clears the redo stack. */
export function pushHistory<T>(h: History<T>, present: T, limit = HISTORY_LIMIT): History<T> {
  return { past: [...h.past, present].slice(-limit), future: [] }
}

export function undoHistory<T>(h: History<T>, present: T): { history: History<T>; state: T } | null {
  const state = h.past[h.past.length - 1]
  if (state === undefined) return null
  return { state, history: { past: h.past.slice(0, -1), future: [present, ...h.future] } }
}

export function redoHistory<T>(h: History<T>, present: T): { history: History<T>; state: T } | null {
  const state = h.future[0]
  if (state === undefined) return null
  return { state, history: { past: [...h.past, present], future: h.future.slice(1) } }
}
