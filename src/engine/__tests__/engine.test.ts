import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { auditCompiledHtml, compileWorldHtml, WORLD_CSP_POLICY } from '../compiler'
import { exhibits, fireflyPostSpec, tideClockSpec } from '../exhibits'
import {
  applyTraceStep,
  createInitialState,
  evaluateSceneVisuals,
  evaluateSnapshot,
  runTrace,
} from '../simulator'
import { validateWorldSpec } from '../validate'
import { verifyWorld } from '../verify'

interface StubEl {
  tagName: string
  id: string
  className: string
  type: string
  min: string
  max: string
  step: string
  value: string
  textContent: string
  attrs: Record<string, string>
  style: {
    opacity: string
    pointerEvents: string
    vars: Record<string, string>
    setProperty: (k: string, v: string) => void
  }
  children: StubEl[]
  listeners: Record<string, ((ev: unknown) => void)[]>
  appendChild: (child: StubEl) => StubEl
  setAttribute: (k: string, v: string) => void
  getAttribute: (k: string) => string | null
  removeAttribute: (k: string) => void
  addEventListener: (type: string, fn: (ev: unknown) => void) => void
  dispatch: (type: string, ev?: Record<string, unknown>) => void
}

function createDomHarness(html: string) {
  const specMatch = /<script id="wf-spec" type="application\/json">([\s\S]*?)<\/script>/.exec(html)
  const runtimeMatch = /<\/script>\s*<script>([\s\S]*?)<\/script>/.exec(html)
  if (!specMatch || !runtimeMatch) {
    throw new Error('无法从编译产物中提取规范或固定运行时脚本')
  }

  const allNodes: StubEl[] = []
  const byId = new Map<string, StubEl>()

  function makeEl(tag: string): StubEl {
    const el: StubEl = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      type: '',
      min: '',
      max: '',
      step: '',
      value: '',
      textContent: '',
      attrs: {},
      style: {
        opacity: '',
        pointerEvents: '',
        vars: {},
        setProperty(k: string, v: string) {
          this.vars[k] = v
        },
      },
      children: [],
      listeners: {},
      appendChild(child: StubEl) {
        this.children.push(child)
        return child
      },
      setAttribute(k: string, v: string) {
        this.attrs[k] = String(v)
        if (k === 'id') {
          this.id = String(v)
          byId.set(this.id, this)
        }
      },
      getAttribute(k: string) {
        return k in this.attrs ? this.attrs[k] : null
      },
      removeAttribute(k: string) {
        delete this.attrs[k]
      },
      addEventListener(type: string, fn: (ev: unknown) => void) {
        if (!this.listeners[type]) this.listeners[type] = []
        this.listeners[type].push(fn)
      },
      dispatch(type: string, ev: Record<string, unknown> = {}) {
        const fns = this.listeners[type] ?? []
        const payload = { target: this, preventDefault: () => {}, ...ev }
        for (const fn of fns) fn(payload)
      },
    }
    const proxy = new Proxy(el, {
      set(target, prop, value) {
        if (prop === 'id' && typeof value === 'string') {
          target.id = value
          byId.set(value, proxy)
          return true
        }
        ;(target as unknown as Record<PropertyKey, unknown>)[prop] = value
        return true
      },
    })
    allNodes.push(proxy)
    return proxy
  }

  const appEl = makeEl('div')
  appEl.id = 'wf-app'
  const specEl = makeEl('script')
  specEl.id = 'wf-spec'
  specEl.textContent = specMatch[1]
  const docElement = makeEl('html')

  const runtimeReports: unknown[] = []
  const windowListeners: Record<string, ((ev: unknown) => void)[]> = {}
  const sandbox = {
    document: {
      documentElement: docElement,
      activeElement: null as StubEl | null,
      getElementById(id: string) {
        return byId.get(id) ?? null
      },
      createElement(tag: string) {
        return makeEl(tag)
      },
      createElementNS(_ns: string, tag: string) {
        return makeEl(tag)
      },
    },
    window: {
      parent: { postMessage(report: unknown) { runtimeReports.push(report) } },
      addEventListener(type: string, fn: (ev: unknown) => void) {
        if (!windowListeners[type]) windowListeners[type] = []
        windowListeners[type].push(fn)
      },
    },
    Number,
    Math,
    JSON,
    String,
    Boolean,
    Object,
    Array,
    isFinite,
  }

  vm.runInNewContext(runtimeMatch[1], sandbox, { timeout: 1000 })

  return {
    allNodes,
    runtimeReports,
    rootStyleVars: docElement.style.vars,
    byId,
    findByNodeId(nodeId: string) {
      return allNodes.find((n) => n.attrs['data-node-id'] === nodeId)
    },
    findNarrativeTitle() {
      return allNodes.find((n) => n.className === 'wf-narrative-title')
    },
    dispatchWindowKey(key: string) {
      const fns = windowListeners['keydown'] ?? []
      for (const fn of fns) fn({ key, preventDefault: () => {} })
    },
  }
}

describe('World Foundry Engine - Built-in Exhibits', () => {
  it('exports 2 verified playable exhibits matching the Exhibit contract', () => {
    expect(exhibits).toHaveLength(2)
    expect(exhibits.map((e) => e.id)).toEqual(['tide-clock', 'firefly-post'])

    for (const ex of exhibits) {
      expect(ex.title.length).toBeGreaterThan(0)
      expect(ex.summary.length).toBeGreaterThan(0)
      expect(ex.prompt.length).toBeGreaterThan(0)
      expect(ex.accent).toMatch(/^#[0-9a-fA-F]{6}$/)
      expect(ex.html).toContain(WORLD_CSP_POLICY)
      expect(ex.checks.length).toBeGreaterThanOrEqual(5)
      expect(ex.checks.every((c) => c.passed)).toBe(true)
      // Server checks must clearly identify themselves as server-side checks
      expect(ex.checks.every((c) => c.label.includes('服务端'))).toBe(true)
    }
  })

  it('潮汐钟: moving water and staged intertidal details respond deterministically to slider arithmetic and spring tide toggle', () => {
    const initial = evaluateSnapshot(tideClockSpec, createInitialState(tideClockSpec))
    const initialVisuals = evaluateSceneVisuals(tideClockSpec, initial)
    expect(initial.derived.waterLevel).toBe(84)
    expect(initial.derived.revealedCount).toBe(0)
    expect(initialVisuals['intertidal-1-kelp'].visible).toBe(false)
    expect(initialVisuals['intertidal-4-compass'].visible).toBe(false)

    // Lower tide progressively via slider
    const mid = runTrace(tideClockSpec, [
      { type: 'slider', controlId: 'tide-slider', value: 48 },
    ]).final
    const midVisuals = evaluateSceneVisuals(tideClockSpec, mid)
    expect(mid.derived.waterLevel).toBe(48)
    expect(mid.derived.revealedCount).toBe(2)
    expect(mid.derived.waterOffsetY).toBeGreaterThan(initial.derived.waterOffsetY)
    expect(midVisuals['water-main-layer'].translateY).toBeGreaterThan(
      initialVisuals['water-main-layer'].translateY,
    )
    expect(midVisuals['dial-hand'].rotate).not.toBe(initialVisuals['dial-hand'].rotate)
    expect(midVisuals['intertidal-1-kelp'].visible).toBe(true)
    expect(midVisuals['intertidal-2-pool'].visible).toBe(true)
    expect(midVisuals['intertidal-3-algae'].visible).toBe(false)

    // Low tide at 22 without spring tide leaves deepest sunken compass submerged
    const lowNormal = runTrace(tideClockSpec, [
      { type: 'slider', controlId: 'tide-slider', value: 22 },
    ]).final
    expect(lowNormal.derived.waterLevel).toBe(22)
    expect(lowNormal.derived.revealedCount).toBe(3)
    expect(evaluateSceneVisuals(tideClockSpec, lowNormal)['intertidal-4-compass'].visible).toBe(false)

    // Enabling spring tide multiplies range (22 * 1.24 - 16 = 11.28 <= 16) -> reveals compass!
    const lowSpring = runTrace(tideClockSpec, [
      { type: 'toggle', controlId: 'spring-toggle', value: true },
      { type: 'slider', controlId: 'tide-slider', value: 22 },
    ]).final
    expect(lowSpring.derived.waterLevel).toBeCloseTo(11.28, 2)
    expect(lowSpring.derived.revealedCount).toBe(4)
    expect(evaluateSceneVisuals(tideClockSpec, lowSpring)['intertidal-4-compass'].visible).toBe(true)

    // Flood back to high tide re-submerges all intertidal details
    const floodBack = runTrace(tideClockSpec, [
      { type: 'toggle', controlId: 'spring-toggle', value: true },
      { type: 'slider', controlId: 'tide-slider', value: 22 },
      { type: 'slider', controlId: 'tide-slider', value: 96 },
    ]).final
    expect(floodBack.derived.waterLevel).toBe(100)
    expect(floodBack.derived.revealedCount).toBe(0)
  })

  it('萤火邮局: three deliveries light three windows sequentially and fourth delivery resets cleanly', () => {
    let state = createInitialState(fireflyPostSpec)
    const snap0 = evaluateSnapshot(fireflyPostSpec, state)
    const vis0 = evaluateSceneVisuals(fireflyPostSpec, snap0)
    expect(snap0.state.deliveries).toBe(0)
    expect(vis0['window-1-pane'].fill).toBe('#182234')
    expect(vis0['window-2-pane'].fill).toBe('#182234')
    expect(vis0['window-3-pane'].fill).toBe('#182234')

    // 1st delivery -> window 1 lit
    state = applyTraceStep(fireflyPostSpec, state, { type: 'button', controlId: 'deliver-btn' })
    const snap1 = evaluateSnapshot(fireflyPostSpec, state)
    const vis1 = evaluateSceneVisuals(fireflyPostSpec, snap1)
    expect(snap1.state.deliveries).toBe(1)
    expect(vis1['window-1-pane'].fill).toBe('#ffd166')
    expect(vis1['window-1-pane'].glow).toBe('warm')
    expect(vis1['window-2-pane'].fill).toBe('#182234')
    expect(vis1['window-3-pane'].fill).toBe('#182234')

    // 2nd delivery -> windows 1 & 2 lit
    state = applyTraceStep(fireflyPostSpec, state, { type: 'button', controlId: 'deliver-btn' })
    const snap2 = evaluateSnapshot(fireflyPostSpec, state)
    const vis2 = evaluateSceneVisuals(fireflyPostSpec, snap2)
    expect(snap2.state.deliveries).toBe(2)
    expect(vis2['window-1-pane'].fill).toBe('#ffd166')
    expect(vis2['window-2-pane'].fill).toBe('#ffcf5c')
    expect(vis2['window-3-pane'].fill).toBe('#182234')
    expect(vis2['window-2-spill'].visible).toBe(true)

    // 3rd delivery -> all 3 windows lit + chimney sparks
    state = applyTraceStep(fireflyPostSpec, state, { type: 'button', controlId: 'deliver-btn' })
    const snap3 = evaluateSnapshot(fireflyPostSpec, state)
    const vis3 = evaluateSceneVisuals(fireflyPostSpec, snap3)
    expect(snap3.state.deliveries).toBe(3)
    expect(snap3.state.nightsCompleted).toBe(0)
    expect(vis3['window-1-pane'].fill).toBe('#ffd166')
    expect(vis3['window-2-pane'].fill).toBe('#ffcf5c')
    expect(vis3['window-3-pane'].fill).toBe('#ffe184')
    expect(vis3['window-3-pane'].glow).toBe('gold')
    expect(vis3['chimney-sparks'].visible).toBe(true)

    // 4th delivery -> RESETS to 0, increments nightsCompleted to 1, extinguishes all 3 windows!
    state = applyTraceStep(fireflyPostSpec, state, { type: 'button', controlId: 'deliver-btn' })
    const snap4 = evaluateSnapshot(fireflyPostSpec, state)
    const vis4 = evaluateSceneVisuals(fireflyPostSpec, snap4)
    expect(snap4.state.deliveries).toBe(0)
    expect(snap4.state.nightsCompleted).toBe(1)
    expect(vis4['window-1-pane'].fill).toBe('#182234')
    expect(vis4['window-2-pane'].fill).toBe('#182234')
    expect(vis4['window-3-pane'].fill).toBe('#182234')
    expect(vis4['chimney-sparks'].visible).toBe(false)
    expect(vis4['firefly-courier'].translateX).toBe(0)

    // 5th delivery -> re-enters fresh cycle
    state = applyTraceStep(fireflyPostSpec, state, { type: 'button', controlId: 'deliver-btn' })
    const snap5 = evaluateSnapshot(fireflyPostSpec, state)
    expect(snap5.state.deliveries).toBe(1)
    expect(snap5.state.nightsCompleted).toBe(1)
  })
})

describe('World Foundry Engine - Validation & Security Allowlist', () => {
  it('normalizes numeric literals and button id aliases without adding new actions', () => {
    const candidate = structuredClone(fireflyPostSpec)
    const button = candidate.controls.find(control => control.primary && control.kind === 'button')
    if (!button || button.kind !== 'button') throw new Error('Expected delivery button')
    for (const node of candidate.nodes) {
      if (node.actionId === button.actionId) node.actionId = button.id
    }
    for (const rule of candidate.rules) {
      if (rule.on === button.actionId) {
        rule.on = button.id
        rule.effects = rule.effects.map(effect => effect.op === 'add'
          ? {
              op: 'setExpr',
              target: effect.target,
              expr: { op: 'add', args: [{ op: 'var', ref: effect.target }, effect.amount] },
            } as unknown as typeof effect
          : effect)
      }
    }
    const result = verifyWorld(candidate)
    expect(result.checks.filter(check => !check.passed)).toEqual([])
    expect(result.spec?.controls.find(control => control.primary)).toMatchObject({
      actionId: button.id,
    })
  })

  it('rejects external URLs, script tags, invalid primitives, and out-of-range states', () => {
    const mutated = structuredClone(fireflyPostSpec) as unknown as Record<string, unknown>
    mutated.title = '<script>alert(1)</script>'
    const resScript = validateWorldSpec(mutated)
    expect(resScript.ok).toBe(false)

    const withUrl = structuredClone(fireflyPostSpec)
    withUrl.summary = 'Visit https://evil.example/a.js for assets'
    expect(validateWorldSpec(withUrl).ok).toBe(false)

    const withBadColor = structuredClone(fireflyPostSpec)
    withBadColor.palette.accent = 'url(https://evil.example/bg.png)'
    expect(validateWorldSpec(withBadColor).ok).toBe(false)

    const withOutOfBounds = structuredClone(tideClockSpec)
    if (withOutOfBounds.states[0].type === 'number') {
      withOutOfBounds.states[0].initial = 999
    }
    expect(validateWorldSpec(withOutOfBounds).ok).toBe(false)

    const withTwoPrimary = structuredClone(fireflyPostSpec)
    withTwoPrimary.controls[1].primary = true
    expect(validateWorldSpec(withTwoPrimary).ok).toBe(false)

    const withBadNode = structuredClone(fireflyPostSpec)
    ;(withBadNode.nodes as unknown[]).push({
      id: 'evil-fo',
      kind: 'foreignObject',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    })
    expect(validateWorldSpec(withBadNode).ok).toBe(false)
  })

  it('flags non-reactive visuals and failing probes during verifyWorld', () => {
    const staticSpec = structuredClone(fireflyPostSpec)
    // Strip all visual bindings so the scene never reacts
    const stripBind = (nodes: typeof staticSpec.nodes) => {
      for (const n of nodes) {
        delete n.bind
        if (n.kind === 'group') stripBind(n.children)
      }
    }
    stripBind(staticSpec.nodes)

    const verified = verifyWorld(staticSpec)
    expect(verified.ok).toBe(false)
    const visualCheck = verified.checks.find((c) => c.id === 'visual-reactivity')
    expect(visualCheck?.passed).toBe(false)

    // Failing probe check
    const badProbeSpec = structuredClone(fireflyPostSpec)
    badProbeSpec.probes = [
      {
        id: 'impossible-probe',
        label: '断言第1次投递就等于3（必然失败）',
        steps: [{ type: 'button', controlId: 'deliver-btn' }],
        expect: { op: 'eq', ref: 'deliveries', value: 3 },
      },
    ]
    const probeVerified = verifyWorld(badProbeSpec)
    expect(probeVerified.ok).toBe(false)
    expect(probeVerified.checks.find((c) => c.id === 'trace-probes')?.passed).toBe(false)
  })

  it('compiled HTML runtime executes cleanly in isolation and matches simulator behavior', () => {
    // 1. Test Firefly Post compiled HTML runtime via keyboard Space & click
    const postHtml = compileWorldHtml(fireflyPostSpec)
    expect(auditCompiledHtml(postHtml, fireflyPostSpec).passed).toBe(true)

    const postDom = createDomHarness(postHtml)
    const deliverBtn = postDom.byId.get('wf-ctrl-deliver-btn')
    expect(deliverBtn?.getAttribute('data-primary-control')).toBe('true')

    const w1Outer = postDom.findByNodeId('window-1-pane')!
    const w3Outer = postDom.findByNodeId('window-3-pane')!
    const w1Shape = w1Outer.children[0]
    const w3Shape = w3Outer.children[0]

    expect(w1Shape.getAttribute('fill')).toBe('#182234')

    // Keyboard Space dispatches 1st delivery
    postDom.dispatchWindowKey(' ')
    expect(w1Shape.getAttribute('fill')).toBe('#ffd166')
    expect(w3Shape.getAttribute('fill')).toBe('#182234')

    // Click 2nd and 3rd deliveries
    deliverBtn!.dispatch('click')
    deliverBtn!.dispatch('click')
    expect(w3Shape.getAttribute('fill')).toBe('#ffe184')
    expect(postDom.findNarrativeTitle()?.textContent).toContain('3/3')

    // 4th click resets
    deliverBtn!.dispatch('click')
    expect(w1Shape.getAttribute('fill')).toBe('#182234')
    expect(w3Shape.getAttribute('fill')).toBe('#182234')
    expect(postDom.findNarrativeTitle()?.textContent).toContain('0/3')

    // 2. Test Tide Clock compiled HTML runtime via slider input + keyboard arrows
    const tideHtml = compileWorldHtml(tideClockSpec)
    expect(auditCompiledHtml(tideHtml, tideClockSpec).passed).toBe(true)

    const tideDom = createDomHarness(tideHtml)
    expect(tideDom.runtimeReports).toEqual([{ type: 'world-foundry.runtime', state: 'ready' }])
    expect(tideDom.rootStyleVars['--wf-ink']).toBeUndefined()
    expect(tideDom.rootStyleVars['--wf-panel']).toBeUndefined()
    expect(tideDom.rootStyleVars['--wf-scene-accent']).toBe(tideClockSpec.palette.accent)
    const slider = tideDom.byId.get('wf-ctrl-tide-slider')!
    expect(slider.getAttribute('data-primary-control')).toBe('true')
    const waterLayer = tideDom.findByNodeId('water-main-layer')!
    const initialTransform = waterLayer.getAttribute('transform') ?? ''

    // Move slider down to 12 to reveal all 4 intertidal layers
    slider.value = '12'
    slider.dispatch('input')
    expect(waterLayer.getAttribute('transform')).not.toBe(initialTransform)
    expect(tideDom.findByNodeId('intertidal-4-compass')?.style.opacity).toBe('1')
    expect(tideDom.findNarrativeTitle()?.textContent).toContain('黄铜罗盘')

    // Keyboard ArrowRight raises tide step by step
    tideDom.dispatchWindowKey('ArrowRight')
    expect(Number(slider.value)).toBe(14)
  })
})
