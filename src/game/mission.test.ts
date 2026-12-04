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
  expect(view.headline.length).toBeLessThanOrEqual(16)
  expect(view.instruction.length).toBeGreaterThan(0)
  expect(view.instruction.length).toBeLessThanOrEqual(40)
  expect(typeof view.feedback).toBe('string')
  if (view.note !== undefined) {
    expect(view.note.length).toBeGreaterThan(0)
  }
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

function assertHintDoesNotAdvance(state: MissionState): MissionState {
  const hinted = missionReducer(state, { type: 'hint' })
  expect(hinted.stage).toBe(state.stage)
  expect(hinted.chapter).toBe(state.chapter)
  expect(hinted.tide).toBe(state.tide)
  expect(hinted.bearing).toBe(state.bearing)
  expect(hinted.signal).toBe(state.signal)
  expect(hinted.clueFound).toBe(state.clueFound)
  expect(hinted.bearingsLocked).toBe(state.bearingsLocked)
  expect(hinted.compassRetrieved).toBe(state.compassRetrieved)
  expect(hinted.signalsSent).toBe(state.signalsSent)
  expect(hinted.route).toBe(state.route)
  expect(hinted.feedback).toContain('提示：')
  assertValidView(getMissionView(hinted))
  return hinted
}

function playRoute(
  start: MissionState,
  bearings: readonly [number, number, number],
  signals: readonly [number, number, number],
): MissionState {
  return dispatchAll(start, [
    // Start -> Chapter 1 (tidepool)
    { type: 'action' },
    { type: 'value', value: 2.0 },
    { type: 'hotspot' }, // inspect starfish clue
    { type: 'action' }, // ascend to observatory dome -> Chapter 2
    // Chapter 2 (beacon)
    { type: 'value', value: bearings[0] },
    { type: 'action' },
    { type: 'value', value: bearings[1] },
    { type: 'action' },
    { type: 'value', value: bearings[2] },
    { type: 'action' },
    { type: 'hotspot' }, // trigger brass telescope beam -> Chapter 3
    // Chapter 3 (compass at extreme low tide <= 0.8 m)
    { type: 'value', value: 0.6 },
    { type: 'hotspot' }, // retrieve brass compass
    { type: 'action' }, // enter signal console -> Chapter 4
    // Chapter 4 (3 rhythm-independent optical pulses)
    { type: 'value', value: signals[0] },
    { type: 'action' },
    { type: 'value', value: signals[1] },
    { type: 'action' },
    { type: 'value', value: signals[2] },
    { type: 'action' },
    { type: 'hotspot' }, // light observatory signal -> complete
  ])
}

const ROUTE_0_BEARINGS = [65, 220, 315] as const
const ROUTE_0_SIGNALS = [300, 750, 500] as const
const ROUTE_1_BEARINGS = [40, 140, 285] as const
const ROUTE_1_SIGNALS = [250, 600, 850] as const

describe('observatory mission reducer and view model', () => {
  it('completes the default first route with discoverable note clues and no initial feedback duplication', () => {
    let state = newMission()
    let view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('start')
    expect(view.chapter).toBe(0)
    expect(view.feedback).toBe('')
    expect(view.note).toBeUndefined()
    expect(view.hotspot).toBeUndefined()

    // Enter Chapter 1: Tidepool (clean entry, no duplicate feedback, no leaked note)
    state = missionReducer(state, { type: 'action' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('tide')
    expect(view.chapter).toBe(1)
    expect(view.feedback).toBe('')
    expect(view.note).toBeUndefined()
    expect(view.hotspot).toBeUndefined()

    // Lower tide into mid-ebb window -> starfish hotspot appears, still no note leaked
    state = missionReducer(state, { type: 'value', value: 2.0 })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.value).toBe(2.0)
    expect(view.valueLabel).toContain('2.0 m')
    expect(view.note).toBeUndefined()
    expect(view.hotspot).toEqual({ x: 0.63, y: 0.75, label: '查看海星潮池' })

    // Inspect starfish hotspot -> discovers 3 bearings in view.note
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(state.clueFound).toBe(true)
    expect(view.note).toContain('弯月 065°')
    expect(view.note).toContain('外礁 220°')
    expect(view.note).toContain('远崖 315°')
    expect(view.hotspot).toBeUndefined()

    // Ascend to Chapter 2: Beacon bearings (note carries over, instruction uses landmark not answer)
    state = missionReducer(state, { type: 'action' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('bearing')
    expect(view.chapter).toBe(2)
    expect(view.feedback).toBe('')
    expect(view.note).toContain('065°')
    expect(view.note).toContain('220°')
    expect(view.note).toContain('315°')
    expect(view.instruction).toContain('弯月')
    expect(view.instruction).not.toContain('065°')
    expect(view.hotspot).toBeUndefined()

    for (const [index, target] of ROUTE_0_BEARINGS.entries()) {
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
    expect(view.hotspot).toEqual({ x: 0.53, y: 0.15, label: '折射主镜光柱' })

    // Trigger telescope hotspot -> enters Chapter 3 (extreme low tide for compass, no signal note yet)
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('tide')
    expect(view.chapter).toBe(3)
    expect(view.note).toBeUndefined()
    expect(view.feedback).not.toBe(view.instruction)
    expect(view.hotspot).toBeUndefined()

    // Lower tide to extreme low tide -> sunken compass hotspot activates
    state = missionReducer(state, { type: 'value', value: 0.6 })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.value).toBe(0.6)
    expect(view.valueLabel).toContain('0.6 m')
    expect(view.note).toBeUndefined()
    expect(view.hotspot).toEqual({ x: 0.48, y: 0.84, label: '拾取黄铜罗盘' })

    // Pick up brass compass -> reveals 3 signal intensities in view.note
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(state.compassRetrieved).toBe(true)
    expect(view.note).toContain('起芒 300 lm')
    expect(view.note).toContain('满辉 750 lm')
    expect(view.note).toContain('收稳 500 lm')
    expect(view.hotspot).toBeUndefined()

    // Enter Chapter 4: Optical signal pulses (note carries over, instruction names dial not number)
    state = missionReducer(state, { type: 'action' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('signal')
    expect(view.chapter).toBe(4)
    expect(view.feedback).toBe('')
    expect(view.note).toContain('300 lm')
    expect(view.note).toContain('750 lm')
    expect(view.note).toContain('500 lm')
    expect(view.instruction).toContain('起芒')
    expect(view.instruction).not.toContain('300')
    expect(view.hotspot).toBeUndefined()

    for (const [index, lumens] of ROUTE_0_SIGNALS.entries()) {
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
    expect(view.hotspot).toEqual({ x: 0.41, y: 0.27, label: '点亮总信号' })

    // Trigger final lantern hotspot -> complete
    state = missionReducer(state, { type: 'hotspot' })
    view = getMissionView(state)
    assertValidView(view)
    expect(view.mode).toBe('complete')
    expect(view.chapter).toBe(4)
    expect(view.note).toBeUndefined()
    expect(view.hotspot).toBeUndefined()
  })

  it('gives exact truthful hints for every step without mutating progress or creating loopholes', () => {
    // Route 0 full hint walkthrough
    let state = newMission()
    state = assertHintDoesNotAdvance(state)

    // Chapter 1: out of window -> in window -> clueFound
    state = missionReducer(state, { type: 'action' })
    let hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('1.6 m–2.4 m')

    state = missionReducer(state, { type: 'value', value: 2.0 })
    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('查看海星潮池')

    state = missionReducer(state, { type: 'hotspot' })
    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('登上穹顶')

    // Chapter 2: each hint gives exact current target bearing; following the parsed value succeeds
    state = missionReducer(state, { type: 'action' })
    for (const [index, expected] of ROUTE_0_BEARINGS.entries()) {
      hinted = assertHintDoesNotAdvance(state)
      const match = hinted.feedback.match(/(\d{3})°/)
      expect(match).not.toBeNull()
      const hintedTarget = Number(match![1])
      expect(hintedTarget).toBe(expected)

      // Repeated hint calls never skip or mutate progress
      assertHintDoesNotAdvance(hinted)

      state = dispatchAll(hinted, [
        { type: 'value', value: hintedTarget },
        { type: 'action' },
      ])
      expect(state.bearingsLocked).toBe(index + 1)
    }

    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('折射主镜光柱')

    // Chapter 3: compass tide hint -> hotspot hint -> advance hint
    state = missionReducer(state, { type: 'hotspot' })
    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('0.8 m')

    state = missionReducer(state, { type: 'value', value: 0.6 })
    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('拾取黄铜罗盘')

    state = missionReducer(state, { type: 'hotspot' })
    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('回灯室发信')

    // Chapter 4: each hint gives exact current target lumens; following the parsed value succeeds
    state = missionReducer(state, { type: 'action' })
    for (const [index, expected] of ROUTE_0_SIGNALS.entries()) {
      hinted = assertHintDoesNotAdvance(state)
      const match = hinted.feedback.match(/(\d+)\s*lm/)
      expect(match).not.toBeNull()
      const hintedTarget = Number(match![1])
      expect(hintedTarget).toBe(expected)

      state = dispatchAll(hinted, [
        { type: 'value', value: hintedTarget },
        { type: 'action' },
      ])
      expect(state.signalsSent).toBe(index + 1)
    }

    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('点亮总信号')

    state = missionReducer(state, { type: 'hotspot' })
    expect(state.stage).toBe('complete')
    hinted = assertHintDoesNotAdvance(state)
    expect(hinted.feedback).toContain('再值一班')
  })

  it('recovers cleanly from wrong moves with zero progress regression and blocks premature skips', () => {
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

    state = missionReducer(state, { type: 'hotspot' })
    expect(state.clueFound).toBe(false)

    // Chapter 1: too low tide (< 1.6 m) hides hotspot and guides player back up
    state = missionReducer(state, { type: 'value', value: 1.0 })
    expect(getMissionView(state).hotspot).toBeUndefined()
    state = missionReducer(state, { type: 'action' })
    expect(state.stage).toBe('tidepool')
    expect(getMissionView(state).feedback).toContain('1.6–2.4 m')

    // Chapter 1: valid tide but action clicked before starfish hotspot does not advance
    state = missionReducer(state, { type: 'value', value: 2.0 })
    state = missionReducer(state, { type: 'action' })
    expect(state.stage).toBe('tidepool')
    expect(state.clueFound).toBe(false)
    expect(getMissionView(state).feedback).toContain('查看海星潮池')

    // Advance properly to Chapter 2
    state = dispatchAll(state, [{ type: 'hotspot' }, { type: 'action' }])
    expect(state.stage).toBe('beacon')

    // Wrong bearing (including Route 1's answer 40) gives directional nudge and does not lock
    state = dispatchAll(state, [{ type: 'value', value: 120 }, { type: 'action' }])
    expect(state.bearingsLocked).toBe(0)
    expect(getMissionView(state).feedback).toContain('往左调低')

    state = dispatchAll(state, [{ type: 'value', value: ROUTE_1_BEARINGS[0] }, { type: 'action' }])
    expect(state.bearingsLocked).toBe(0)
    expect(getMissionView(state).feedback).toContain('往右调高')

    // Hotspot before all 3 bearings locked cannot skip Chapter 2
    state = missionReducer(state, { type: 'hotspot' })
    expect(state.stage).toBe('beacon')

    // Lock first bearing, then fail repeatedly (including re-clicking on 65) -> bearingsLocked stays 1
    state = dispatchAll(state, [
      { type: 'value', value: 65 },
      { type: 'action' },
      { type: 'action' },
      { type: 'value', value: 100 },
      { type: 'action' },
      { type: 'value', value: 300 },
      { type: 'action' },
    ])
    expect(state.bearingsLocked).toBe(1)
    expect(getMissionView(state).feedback).toContain('前 1 处保留着')
    expect(getMissionView(state).feedback).toContain('往左调低')

    // Recover and complete Chapter 2 -> Chapter 3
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

    // Route 1's first signal (250) does not unlock Route 0's first signal (300)
    state = dispatchAll(state, [{ type: 'value', value: ROUTE_1_SIGNALS[0] }, { type: 'action' }])
    expect(state.signalsSent).toBe(0)

    // Lock pulse 1, then submit many wrong values (including repeat 300) -> zero regression
    state = dispatchAll(state, [{ type: 'value', value: 300 }, { type: 'action' }])
    expect(state.signalsSent).toBe(1)

    for (const wrong of [300, 100, 200, 450, 900, 700, 800]) {
      state = dispatchAll(state, [{ type: 'value', value: wrong }, { type: 'action' }])
      expect(state.stage).toBe('signal')
      expect(state.signalsSent).toBe(1)
    }
    expect(getMissionView(state).feedback).toContain('前 1 段已留稳')

    // Premature hotspot does not complete Chapter 4
    state = missionReducer(state, { type: 'hotspot' })
    expect(state.stage).toBe('signal')

    // Recover cleanly to completion
    state = dispatchAll(state, [
      { type: 'value', value: 750 },
      { type: 'action' },
      { type: 'value', value: 500 },
      { type: 'action' },
      { type: 'hotspot' },
    ])
    expect(state.stage).toBe('complete')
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

  it('switches to an alternate replay route with distinct note clues and hints, then wraps cleanly back to default route', () => {
    const completedRoute0 = playRoute(newMission(), ROUTE_0_BEARINGS, ROUTE_0_SIGNALS)
    expect(completedRoute0.stage).toBe('complete')
    expect(completedRoute0.route).toBe(0)

    // Extra value or hotspot calls in complete state remain safely completed
    const afterNoise = dispatchAll(completedRoute0, [
      { type: 'value', value: 200 },
      { type: 'hotspot' },
    ])
    expect(afterNoise.stage).toBe('complete')
    expect(afterNoise.signal).toBe(500)

    // Primary action in complete state resets to Route 1
    let state = missionReducer(afterNoise, { type: 'action' })
    let view = getMissionView(state)
    assertValidView(view)
    expect(state.stage).toBe('start')
    expect(state.route).toBe(1)
    expect(view.mode).toBe('start')
    expect(view.chapter).toBe(0)
    expect(view.feedback).toBe('')
    expect(view.note).toBeUndefined()

    // Discover Route 1 bearing note in Chapter 1
    state = dispatchAll(state, [
      { type: 'action' },
      { type: 'value', value: 2.0 },
      { type: 'hotspot' },
    ])
    view = getMissionView(state)
    expect(view.note).toContain('东屿 040°')
    expect(view.note).toContain('南岬 140°')
    expect(view.note).toContain('西湾 285°')
    expect(view.note).not.toContain('065°')

    // Enter Chapter 2 on Route 1: Route 0 answers MUST fail (no loophole)
    state = missionReducer(state, { type: 'action' })
    state = dispatchAll(state, [{ type: 'value', value: ROUTE_0_BEARINGS[0] }, { type: 'action' }])
    expect(state.bearingsLocked).toBe(0)

    // Hints on Route 1 report Route 1's exact bearings
    for (const [index, expected] of ROUTE_1_BEARINGS.entries()) {
      const hinted = assertHintDoesNotAdvance(state)
      expect(hinted.feedback).toContain(`${String(expected).padStart(3, '0')}°`)
      state = dispatchAll(hinted, [
        { type: 'value', value: expected },
        { type: 'action' },
      ])
      expect(state.bearingsLocked).toBe(index + 1)
    }

    // Chapter 3 -> retrieve compass -> reveals Route 1 signal note
    state = dispatchAll(state, [
      { type: 'hotspot' },
      { type: 'value', value: 0.6 },
      { type: 'hotspot' },
    ])
    view = getMissionView(state)
    expect(view.note).toContain('初光 250 lm')
    expect(view.note).toContain('稳照 600 lm')
    expect(view.note).toContain('长明 850 lm')
    expect(view.note).not.toContain('300 lm')

    // Chapter 4 on Route 1: Route 0's first signal (300) MUST fail
    state = missionReducer(state, { type: 'action' })
    state = dispatchAll(state, [{ type: 'value', value: ROUTE_0_SIGNALS[0] }, { type: 'action' }])
    expect(state.signalsSent).toBe(0)

    // Hints on Route 1 report Route 1's exact signal intensities
    for (const [index, expected] of ROUTE_1_SIGNALS.entries()) {
      const hinted = assertHintDoesNotAdvance(state)
      expect(hinted.feedback).toContain(`${expected} lm`)
      state = dispatchAll(hinted, [
        { type: 'value', value: expected },
        { type: 'action' },
      ])
      expect(state.signalsSent).toBe(index + 1)
    }

    // Finish Route 1
    state = missionReducer(state, { type: 'hotspot' })
    expect(state.stage).toBe('complete')
    expect(state.route).toBe(1)

    // Replay again wraps cleanly back to canonical Route 0 (newMission())
    const wrapped = missionReducer(state, { type: 'action' })
    expect(wrapped).toEqual(newMission())

    // Confirm default Route 0 still completes cleanly after wrapping
    const completedAgain = playRoute(wrapped, ROUTE_0_BEARINGS, ROUTE_0_SIGNALS)
    expect(completedAgain.stage).toBe('complete')
    expect(completedAgain.route).toBe(0)
  })
})
