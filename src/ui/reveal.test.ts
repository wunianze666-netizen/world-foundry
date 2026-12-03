import { describe, expect, it } from 'vitest'
import { nextReveal, type RevealState } from './reveal'

const exhibitA = { key: 'exhibit:a', origin: 'exhibit' as const }
const exhibitB = { key: 'exhibit:b', origin: 'exhibit' as const }
const version2 = { key: 'version:v2', origin: 'project' as const }

describe('nextReveal', () => {
  it('returns the same state object when the artifact is unchanged (no restart, no remount)', () => {
    const prev: RevealState = { key: 'exhibit:a', kind: 'aperture' }
    expect(nextReveal(prev, exhibitA, true)).toBe(prev)
  })

  it('never animates the first artifact shown', () => {
    expect(nextReveal({ key: null, kind: 'none' }, exhibitA, true)).toEqual({ key: 'exhibit:a', kind: 'none' })
  })

  it('opens an aperture when switching to another exhibit', () => {
    expect(nextReveal({ key: 'exhibit:a', kind: 'none' }, exhibitB, true)).toEqual({
      key: 'exhibit:b',
      kind: 'aperture',
    })
  })

  it('raises a tide line when a project version takes the stage', () => {
    expect(nextReveal({ key: 'exhibit:a', kind: 'none' }, version2, true)).toEqual({
      key: 'version:v2',
      kind: 'tide',
    })
  })

  it('stays still before the visitor has acted (silent resume at boot)', () => {
    expect(nextReveal({ key: 'exhibit:a', kind: 'none' }, version2, false)).toEqual({
      key: 'version:v2',
      kind: 'none',
    })
  })

  it('resets when the stage empties', () => {
    expect(nextReveal({ key: 'exhibit:a', kind: 'none' }, null, true)).toEqual({ key: null, kind: 'none' })
  })
})
