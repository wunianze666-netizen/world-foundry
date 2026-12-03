/**
 * Which short artwork transition (if any) a newly shown artifact gets.
 *
 * - `aperture`: switching to a public exhibit — an optical iris opens on the new scene.
 * - `tide`: one of the visitor's own verified versions takes the stage — a tide line rises over it.
 * - `none`: first paint, unchanged artifact, or no user interaction yet (e.g. silent resume at boot).
 *
 * Pure so it can be unit-tested; Stage keeps the result in state so a re-render never restarts it.
 */
export type RevealKind = 'none' | 'aperture' | 'tide'

export interface RevealState {
  key: string | null
  kind: RevealKind
}

export interface RevealTarget {
  key: string
  origin: 'project' | 'exhibit'
}

export function nextReveal(prev: RevealState, target: RevealTarget | null, enabled: boolean): RevealState {
  const key = target?.key ?? null
  if (key === prev.key) return prev
  if (!target || prev.key === null || !enabled) return { key, kind: 'none' }
  return { key, kind: target.origin === 'project' ? 'tide' : 'aperture' }
}
