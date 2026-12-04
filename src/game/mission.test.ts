import { describe, expect, it } from 'vitest'
import {
  getMissionView,
  missionReducer,
  newMission,
  type MissionAction,
  type MissionState,
  type MissionView,
} from './mission'

function dispatchAll(initial: MissionState, actions: readonly MissionAction[]): MissionState {
  return actions.reduce((state, action) => missionReducer(state, action), initial)
}

function assertValidView(view: MissionView): void {
  expect(view.headline.length).toBeGreaterThan(0)
  expect(view.instruction.length).toBeGreaterThan(0)
  expect(view.feedback.length).toBeGreaterThan(0)
  expect(view.total).toBe(4)
  expect(view.chapter).toBeGreaterThanOrEqual(0)
  expect(view.chapter).toBeLessThanOrEqual(view.total)
  expect(view.min).toBeLessThan(view.max)
  expect(view.step).toBeGreaterThan(0)
  expect(view.value).toBeGreaterThanOrEqual(view.min)
  expect(view.value).toBeLessThanOrEqual(view.max)
  expect(view.valueLabel).toMatch(/\d+(?:\.\d+)?\s*(?:m|°|lm)/)
  expect(view.actionLabel.length).toBeGreaterThan(0)
  if (view.hotspot) {
    expect(view.hotspot.x).toBeGreaterThanOrEqual(0)
    expect(view.hotspot.x).toBeLessThanOrEqual(1)
    expect(view.hotspot.y).toBeGreaterThanOrEqual(0)
    expect(view.hotspot.y).toBeLessThanOrEqual(1)
    expect(view.hotspot.label.length).toBeGreaterThan(0)
  }
}

function playToComplete(start: MissionState = newMission()): MissionState {
  return dispatchAll(start, [
    // Start -> Chapter 1 (tidepool)
    { type: 'action' },
    { type: 'value', value: 2.0 },
    { type: 'hotspot' }, // inspect starfish clue
    { type: 'action' }, // ascend to observatory dome -> Chapter 2
    // Chapter 2 (beacon: 65, 220, 315)
    { type: 'value', value: 65 },
    { type: 'action' },
    { type: 'value', value: 220 },
    { type: 'action' },
    { type: 'value', value: 315 },
    { type: 'action' },
    { type: 'hotspot' }, // trigger brass telescope beam -> Chapter 3
    // Chapter 3 (compass at extreme low tide <= 0.8 m)
    { type: 'value', value: 0.6 },
    { type: 'hotspot' }, // retrieve brass compass
    { type: 'action' }, // enter signal console -> Chapter 4
    // Chapter 4 (3 rhythm-independent optical pulses: 300, 750, 500)
    { type: 'value', value: 300 },
    { type: 'action' },
    { type: 'value', value: 750 },
    { type: 'action' },
    { type: 'value', value: 500 },
    { type: 'action' },
    { type: 'hotspot' }, // light observatory signal -> complete
  ])
}

describe('observatory mission reducer and view model', () => {
  it('completes the full four-chapter causally coupled route with valid view models at every step', () => {
    let state = newMission()
    let view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('start')
    expect(view.chapter).toBe(0)
    expect(view.hotspot).toBeUndefined()

    // Enter Chapter 1: Tidepool
    state = missionReducer(state, { type: 'action' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('tide')
    expect(view.chapter).toBe(1)
    expect(view.hotspot).toBeUndefined()

    // Lower tide into mid-ebb window -> starfish hotspot appears
    state = missionReducer(state, { type: 'value', value: 2.0 })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.value).toBe(2.0)
    expect(view.valueLabel).toContain('2.0 m')
    expect(view.hotspot).toEqual({ x: 0.63, y: 0.75, label: '勘察潮池海星' })

    // Inspect starfish hotspot -> discovers 3 bearings clue
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(state.clueFound).toBe(true)
    expect(view.feedback).toContain('065°')
    expect(view.feedback).toContain('220°')
    expect(view.feedback).toContain('315°')
    expect(view.hotspot).toBeUndefined()

    // Ascend to Chapter 2: Beacon bearings
    state = missionReducer(state, { type: 'action' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('bearing')
    expect(view.chapter).toBe(2)
    expect(view.hotspot).toBeUndefined()

    for (const [index, target] of [65, 220, 315].entries()) {
      state = missionReducer(state, { type: 'value', value: target })
      view = getMissionView(state)
      assertValidView(view)
      expect(view.value).toBe(target)
      expect(view.valueLabel).toContain(`${String(target).padStart(3, '0')}°`)

      state = missionReducer(state, { type: 'action' })
      expect(state.bearingsLocked).toBe(index + 1)
    }

    // All 3 bearings locked -> brass telescope hotspot activates
    view = getMissionView(state)
    assertValidView(view)
    expect(view.hotspot).toEqual({ x: 0.53, y: 0.15, label: '触发穹顶黄铜主镜' })

    // Trigger telescope hotspot -> enters Chapter 3 (extreme low tide for compass)
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('tide')
    expect(view.chapter).toBe(3)
    expect(view.hotspot).toBeUndefined()

    // Lower tide to extreme low tide -> sunken compass hotspot activates
    state = missionReducer(state, { type: 'value', value: 0.6 })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.value).toBe(0.6)
    expect(view.valueLabel).toContain('0.6 m')
    expect(view.hotspot).toEqual({ x: 0.48, y: 0.84, label: '拾取黄铜罗盘' })

    // Pick up brass compass -> reveals optical pulse code
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(state.compassRetrieved).toBe(true)
    expect(view.feedback).toContain('300 lm')
    expect(view.feedback).toContain('750 lm')
    expect(view.feedback).toContain('500 lm')
    expect(view.hotspot).toBeUndefined()

    // Enter Chapter 4: Optical signal pulses
    state = missionReducer(state, { type: 'action' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('signal')
    expect(view.chapter).toBe(4)
    expect(view.hotspot).toBeUndefined()

    for (const [index, lumens] of [300, 750, 500].entries()) {
      state = missionReducer(state, { type: 'value', value: lumens })
      view = getMissionView(state)
      assertValidView(view)
      expect(view.value).toBe(lumens)
      expect(view.valueLabel).toContain(`${lumens} lm`)

      state = missionReducer(state, { type: 'action' })
      expect(state.signalsSent).toBe(index + 1)
    }

    // All 3 pulses charged -> observatory arched windows hotspot activates
    view = getMissionView(state)
    assertValidView(view)
    expect(view.hotspot).toEqual({ x: 0.41, y: 0.27, label: '点亮观星台总信号' })

    // Trigger final lantern hotspot -> complete
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('complete')
    expect(view.chapter).toBe(4)
    expect(view.hotspot).toBeUndefined()
  })

  it('rejects wrong values and premature actions with soft hints and never regresses progress', () => {
    // Start stage ignores value/hotspot safely
    let state = newMission()
    state = missionReducer(state, { type: 'value', value: 1.0 })
    expect(state.stage).toBe('start')
    expect(state.tide).toBe(4.2)

    state = missionReducer(state, { type: 'hotspot' })
    expect(state.stage).toBe('start')

    // Chapter 1: high tide -> action and hotspot cannot advance
    state = missionReducer(state, { type: 'action' })
    state = missionReducer(state, { type: 'action' })
    expect(state.stage).toBe('tidepool')
    expect(state.clueFound).toBe(false)
    expect(getMissionView(state).feedback).toContain('4.2 m')

    state = missionReducer(state, { type: 'hotspot' })
    expect(state.clueFound).toBe(false)

    // Chapter 1: too low tide (< 1.6 m) hides hotspot and guides player back up
    state = missionReducer(state, { type: 'value', value: 1.0 })
    expect(getMissionView(state).hotspot).toBeUndefined()
    state = missionReducer(state, { type: 'action' })
    expect(state.stage).toBe('tidepool')
    expect(getMissionView(state).feedback).toContain('1.6 m–2.4 m')

    // Chapter 1: valid tide but action clicked before starfish hotspot does not advance
    state = missionReducer(state, { type: 'value', value: 2.0 })
    state = missionReducer(state, { type: 'action' })
    expect(state.stage).toBe('tidepool')
    expect(state.clueFound).toBe(false)
    expect(getMissionView(state).feedback).toContain('勘察潮池海星')

    // Advance properly to Chapter 2
    state = dispatchAll(state, [{ type: 'hotspot' }, { type: 'action' }])
    expect(state.stage).toBe('beacon')

    // Wrong bearing gives directional soft hint and does not lock
    state = dispatchAll(state, [{ type: 'value', value: 120 }, { type: 'action' }])
    expect(state.bearingsLocked).toBe(0)
    expect(getMissionView(state).feedback).toContain('向左调低')

    // Hotspot before all 3 bearings locked cannot skip Chapter 2
    state = missionReducer(state, { type: 'hotspot' })
    expect(state.stage).toBe('beacon')

    // Lock first bearing, then fail several times on second -> bearingsLocked stays 1 (no regression)
    state = dispatchAll(state, [
      { type: 'value', value: 65 },
      { type: 'action' },
      { type: 'value', value: 100 },
      { type: 'action' },
      { type: 'value', value: 300 },
      { type: 'action' },
    ])
    expect(state.bearingsLocked).toBe(1)
    expect(getMissionView(state).feedback).toContain('向左调低')

    // Complete Chapter 2 and enter Chapter 3
    state = dispatchAll(state, [
      { type: 'value', value: 220 },
      { type: 'action' },
      { type: 'value', value: 315 },
      { type: 'action' },
      { type: 'hotspot' },
    ])
    expect(state.stage).toBe('compass')

    // Chapter 3: tide at mid-ebb (1.8 m) is not extreme low -> no hotspot, cannot retrieve
    state = dispatchAll(state, [{ type: 'value', value: 1.8 }, { type: 'hotspot' }, { type: 'action' }])
    expect(state.stage).toBe('compass')
    expect(state.compassRetrieved).toBe(false)
    expect(getMissionView(state).hotspot).toBeUndefined()

    // Chapter 3: at extreme low tide, action before hotspot reminds player to pick up compass
    state = dispatchAll(state, [{ type: 'value', value: 0.8 }, { type: 'action' }])
    expect(state.stage).toBe('compass')
    expect(state.compassRetrieved).toBe(false)
    expect(getMissionView(state).feedback).toContain('拾取黄铜罗盘')

    // Enter Chapter 4
    state = dispatchAll(state, [{ type: 'hotspot' }, { type: 'action' }])
    expect(state.stage).toBe('signal')

    // Chapter 4: lock pulse 1, then submit many wrong values -> click-count independent, zero regression
    state = dispatchAll(state, [{ type: 'value', value: 300 }, { type: 'action' }])
    expect(state.signalsSent).toBe(1)

    for (const wrong of [100, 200, 450, 900, 700, 800]) {
      state = dispatchAll(state, [{ type: 'value', value: wrong }, { type: 'action' }])
      expect(state.stage).toBe('signal')
      expect(state.signalsSent).toBe(1)
    }
    expect(getMissionView(state).feedback).toContain('750 lm')

    // Premature hotspot does not complete Chapter 4
    state = missionReducer(state, { type: 'hotspot' })
    expect(state.stage).toBe('signal')
  })

  it('enforces numeric boundaries, step snapping, bearing tolerance edges, and handles repeated clicks safely', () => {
    // Immutability check with frozen state
    const frozenInitial = Object.freeze(newMission())
    const started = missionReducer(frozenInitial, { type: 'action' })
    expect(frozenInitial.stage).toBe('start')
    expect(started.stage).toBe('tidepool')

    // Tide clamping, step snapping, and NaN/Infinity resilience
    let state = missionReducer(started, { type: 'value', value: -10 })
    expect(state.tide).toBe(0.4)
    state = missionReducer(state, { type: 'value', value: 99 })
    expect(state.tide).toBe(4.8)
    state = missionReducer(state, { type: 'value', value: 2.13 })
    expect(state.tide).toBe(2.2)
    state = missionReducer(state, { type: 'value', value: Number.NaN })
    expect(state.tide).toBe(2.2)
    state = missionReducer(state, { type: 'value', value: Number.POSITIVE_INFINITY })
    expect(state.tide).toBe(2.2)

    // Exact tidepool window boundaries: 1.4 (out), 1.6 (in), 2.4 (in), 2.6 (out)
    expect(getMissionView(missionReducer(state, { type: 'value', value: 1.4 })).hotspot).toBeUndefined()
    expect(getMissionView(missionReducer(state, { type: 'value', value: 1.6 })).hotspot).toBeDefined()
    expect(getMissionView(missionReducer(state, { type: 'value', value: 2.4 })).hotspot).toBeDefined()
    expect(getMissionView(missionReducer(state, { type: 'value', value: 2.6 })).hotspot).toBeUndefined()

    // Repeated hotspot clicks after finding clue do not skip ahead
    state = dispatchAll(state, [{ type: 'value', value: 1.6 }, { type: 'hotspot' }, { type: 'hotspot' }])
    expect(state.stage).toBe('tidepool')
    expect(state.clueFound).toBe(true)

    // Move to Chapter 2 and verify bearing clamping, snapping, and ±5° tolerance boundaries
    state = missionReducer(state, { type: 'action' })
    state = missionReducer(state, { type: 'value', value: -30 })
    expect(state.bearing).toBe(0)
    state = missionReducer(state, { type: 'value', value: 500 })
    expect(state.bearing).toBe(355)
    state = missionReducer(state, { type: 'value', value: Number.NaN })
    expect(state.bearing).toBe(355)

    // Target 1 is 65° ± 5°: 55° and 75° fail; 60° succeeds; target 2 is 220° ± 5°: 225° succeeds; target 3 is 315°: 310° succeeds
    state = dispatchAll(state, [{ type: 'value', value: 55 }, { type: 'action' }])
    expect(state.bearingsLocked).toBe(0)
    state = dispatchAll(state, [{ type: 'value', value: 75 }, { type: 'action' }])
    expect(state.bearingsLocked).toBe(0)
    state = dispatchAll(state, [
      { type: 'value', value: 60 },
      { type: 'action' },
      { type: 'value', value: 225 },
      { type: 'action' },
      { type: 'value', value: 310 },
      { type: 'action' },
    ])
    expect(state.bearingsLocked).toBe(3)

    // Repeated action clicks once all 3 bearings are locked stay at beacon until telescope hotspot clicked
    state = dispatchAll(state, [{ type: 'action' }, { type: 'action' }])
    expect(state.stage).toBe('beacon')
    expect(state.bearingsLocked).toBe(3)

    // Move to Chapter 3 and check exact extreme low tide boundary: 1.0 (out) vs 0.8 (in) vs 0.4 (in)
    state = missionReducer(state, { type: 'hotspot' })
    expect(getMissionView(missionReducer(state, { type: 'value', value: 1.0 })).hotspot).toBeUndefined()
    expect(getMissionView(missionReducer(state, { type: 'value', value: 0.8 })).hotspot).toBeDefined()
    expect(getMissionView(missionReducer(state, { type: 'value', value: 0.4 })).hotspot).toBeDefined()

    // Repeated hotspot clicks after retrieving compass keep stage stable
    state = dispatchAll(state, [{ type: 'value', value: 0.8 }, { type: 'hotspot' }, { type: 'hotspot' }])
    expect(state.stage).toBe('compass')
    expect(state.compassRetrieved).toBe(true)

    // Move to Chapter 4 and verify signal clamping, snapping, and repeated action after 3 pulses
    state = missionReducer(state, { type: 'action' })
    state = missionReducer(state, { type: 'value', value: 0 })
    expect(state.signal).toBe(100)
    state = missionReducer(state, { type: 'value', value: 2000 })
    expect(state.signal).toBe(900)
    state = missionReducer(state, { type: 'value', value: 312 })
    expect(state.signal).toBe(300)
    state = missionReducer(state, { type: 'value', value: Number.NaN })
    expect(state.signal).toBe(300)

    state = dispatchAll(state, [
      { type: 'action' },
      { type: 'value', value: 750 },
      { type: 'action' },
      { type: 'value', value: 500 },
      { type: 'action' },
      { type: 'action' },
      { type: 'action' },
    ])
    expect(state.stage).toBe('signal')
    expect(state.signalsSent).toBe(3)
    expect(getMissionView(state).hotspot).toBeDefined()
  })

  it('supports clean replay reset from complete state and ignores extra value/hotspot events after completion', () => {
    const completed = playToComplete()
    expect(completed.stage).toBe('complete')
    expect(getMissionView(completed).mode).toBe('complete')

    // Extra value or hotspot calls in complete state remain safely completed
    const afterNoise = dispatchAll(completed, [
      { type: 'value', value: 200 },
      { type: 'hotspot' },
    ])
    expect(afterNoise.stage).toBe('complete')
    expect(afterNoise.signal).toBe(500)

    // Primary action in complete state resets to canonical initial state
    const reset = missionReducer(afterNoise, { type: 'action' })
    expect(reset).toEqual(newMission())
    expect(getMissionView(reset).mode).toBe('start')
    expect(getMissionView(reset).chapter).toBe(0)

    // Replaying a second full run succeeds cleanly
    const replayed = playToComplete(reset)
    expect(replayed.stage).toBe('complete')
    expect(replayed.chapter).toBe(4)
  })
})
