import type {
  Condition,
  Expr,
  NarrativeRule,
  NodeGlow,
  NumberStateVar,
  SceneNode,
  StateVarDef,
  TraceStep,
  WorldSpec,
} from './schema'

export type StateMap = Record<string, number | boolean>
export type ScopeMap = Record<string, number | boolean>

export interface WorldSnapshot {
  state: StateMap
  derived: Record<string, number>
  scope: ScopeMap
  narrative: NarrativeRule
  metrics: { id: string; label: string; value: number | boolean; unit?: string; maxDisplay?: number }[]
}

export interface NodeVisualState {
  id: string
  visible: boolean
  opacity: number
  translateX: number
  translateY: number
  rotate: number
  scale: number
  fill: string
  stroke: string
  glow: NodeGlow
}

const EPSILON = 1e-6

function sanitizeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback
}

function roundToPrecision(value: number, decimals = 6): number {
  const factor = 10 ** decimals
  return Math.round((value + Number.EPSILON) * factor) / factor
}

export function clampNumberState(def: NumberStateVar, raw: number): number {
  const safe = sanitizeFinite(raw, def.initial)
  const clamped = Math.min(def.max, Math.max(def.min, safe))
  // Snap gently when close to step grid to avoid floating-point drift like 0.30000000000000004
  const steps = Math.round((clamped - def.min) / def.step)
  const snapped = def.min + steps * def.step
  if (Math.abs(snapped - clamped) <= def.step * 0.5 + EPSILON) {
    return roundToPrecision(Math.min(def.max, Math.max(def.min, snapped)), 4)
  }
  return roundToPrecision(clamped, 4)
}

export function createInitialState(spec: WorldSpec): StateMap {
  const state: StateMap = {}
  for (const def of spec.states) {
    state[def.id] = def.initial
  }
  return state
}

export function readNumber(scope: ScopeMap, ref: string): number {
  const val = scope[ref]
  if (typeof val === 'number') return sanitizeFinite(val)
  if (typeof val === 'boolean') return val ? 1 : 0
  return 0
}

export function evaluateCondition(cond: Condition, scope: ScopeMap): boolean {
  switch (cond.op) {
    case 'eq': {
      const actual = scope[cond.ref]
      if (typeof cond.value === 'boolean') return Boolean(actual) === cond.value
      return Math.abs(readNumber(scope, cond.ref) - cond.value) <= EPSILON
    }
    case 'neq': {
      const actual = scope[cond.ref]
      if (typeof cond.value === 'boolean') return Boolean(actual) !== cond.value
      return Math.abs(readNumber(scope, cond.ref) - cond.value) > EPSILON
    }
    case 'gt':
      return readNumber(scope, cond.ref) > cond.value + EPSILON
    case 'gte':
      return readNumber(scope, cond.ref) >= cond.value - EPSILON
    case 'lt':
      return readNumber(scope, cond.ref) < cond.value - EPSILON
    case 'lte':
      return readNumber(scope, cond.ref) <= cond.value + EPSILON
    case 'between': {
      const v = readNumber(scope, cond.ref)
      return v >= cond.min - EPSILON && v <= cond.max + EPSILON
    }
    case 'and':
      return cond.args.every((sub) => evaluateCondition(sub, scope))
    case 'or':
      return cond.args.some((sub) => evaluateCondition(sub, scope))
    case 'not':
      return !evaluateCondition(cond.arg, scope)
  }
}

export function evaluateExpr(expr: Expr, scope: ScopeMap): number {
  let out = 0
  switch (expr.op) {
    case 'const':
      out = expr.value
      break
    case 'var':
      out = readNumber(scope, expr.ref)
      break
    case 'add':
      out = expr.args.reduce((acc, sub) => acc + evaluateExpr(sub, scope), 0)
      break
    case 'sub':
      out = evaluateExpr(expr.left, scope) - evaluateExpr(expr.right, scope)
      break
    case 'mul':
      out = expr.args.reduce((acc, sub) => acc * evaluateExpr(sub, scope), 1)
      break
    case 'div': {
      const denom = evaluateExpr(expr.right, scope)
      if (Math.abs(denom) < 1e-9) {
        out = expr.fallback ?? 0
      } else {
        out = evaluateExpr(expr.left, scope) / denom
      }
      break
    }
    case 'mod': {
      const denom = evaluateExpr(expr.right, scope)
      if (Math.abs(denom) < 1e-9) {
        out = 0
      } else {
        const left = evaluateExpr(expr.left, scope)
        out = ((left % denom) + Math.abs(denom)) % Math.abs(denom)
      }
      break
    }
    case 'clamp': {
      const val = evaluateExpr(expr.value, scope)
      out = Math.min(expr.max, Math.max(expr.min, val))
      break
    }
    case 'lerp': {
      const rawT = evaluateExpr(expr.t, scope)
      const t = Math.min(1, Math.max(0, rawT))
      out = expr.from + (expr.to - expr.from) * t
      break
    }
    case 'norm': {
      const val = evaluateExpr(expr.value, scope)
      const span = expr.max - expr.min
      out = span <= 1e-9 ? 0 : Math.min(1, Math.max(0, (val - expr.min) / span))
      break
    }
    case 'abs':
      out = Math.abs(evaluateExpr(expr.value, scope))
      break
    case 'round': {
      const val = evaluateExpr(expr.value, scope)
      out = roundToPrecision(val, expr.decimals ?? 0)
      break
    }
    case 'wave': {
      const val = evaluateExpr(expr.value, scope)
      const amp = expr.amplitude ?? 1
      const phase = expr.phase ?? 0
      out = Math.sin(2 * Math.PI * (val / expr.period + phase)) * amp
      break
    }
    case 'if':
      out = evaluateCondition(expr.when, scope)
        ? evaluateExpr(expr.then, scope)
        : evaluateExpr(expr.else, scope)
      break
  }
  return roundToPrecision(sanitizeFinite(out, 0), 6)
}

export function computeScope(spec: WorldSpec, state: StateMap): {
  derived: Record<string, number>
  scope: ScopeMap
} {
  const scope: ScopeMap = { ...state }
  const derived: Record<string, number> = {}
  if (spec.derived) {
    for (const def of spec.derived) {
      const val = evaluateExpr(def.expr, scope)
      derived[def.id] = val
      scope[def.id] = val
    }
  }
  return { derived, scope }
}

function getStateDefMap(spec: WorldSpec): Map<string, StateVarDef> {
  return new Map(spec.states.map((s) => [s.id, s]))
}

function runRulesForTrigger(spec: WorldSpec, state: StateMap, trigger: string): StateMap {
  const next: StateMap = { ...state }
  const defMap = getStateDefMap(spec)

  for (const rule of spec.rules) {
    if (rule.on !== trigger) continue
    const { scope } = computeScope(spec, next)
    if (rule.when && !evaluateCondition(rule.when, scope)) continue

    for (const eff of rule.effects) {
      if (eff.op === 'reset') {
        if (eff.target) {
          const def = defMap.get(eff.target)
          if (def) next[def.id] = def.initial
        } else {
          for (const def of spec.states) {
            next[def.id] = def.initial
          }
        }
        continue
      }

      const def = defMap.get(eff.target)
      if (!def) continue

      if (eff.op === 'set') {
        if (def.type === 'number' && typeof eff.value === 'number') {
          next[def.id] = clampNumberState(def, eff.value)
        } else if (def.type === 'boolean' && typeof eff.value === 'boolean') {
          next[def.id] = eff.value
        }
      } else if (eff.op === 'setExpr' && def.type === 'number') {
        const liveScope = computeScope(spec, next).scope
        next[def.id] = clampNumberState(def, evaluateExpr(eff.expr, liveScope))
      } else if (eff.op === 'add' && def.type === 'number') {
        const current = typeof next[def.id] === 'number' ? (next[def.id] as number) : def.initial
        const raw = current + eff.amount
        if (eff.wrap) {
          const span = def.max - def.min + def.step
          const offset = (((raw - def.min) % span) + span) % span
          next[def.id] = clampNumberState(def, def.min + offset)
        } else {
          next[def.id] = clampNumberState(def, raw)
        }
      } else if (eff.op === 'toggle' && def.type === 'boolean') {
        next[def.id] = !Boolean(next[def.id])
      }
    }

    if (rule.stop) break
  }

  return next
}

export function setStateValue(
  spec: WorldSpec,
  state: StateMap,
  stateId: string,
  value: number | boolean,
): StateMap {
  const def = spec.states.find((s) => s.id === stateId)
  if (!def) return { ...state }
  const next: StateMap = { ...state }
  if (def.type === 'number' && typeof value === 'number') {
    next[stateId] = clampNumberState(def, value)
  } else if (def.type === 'boolean' && typeof value === 'boolean') {
    next[stateId] = value
  } else {
    return next
  }
  return runRulesForTrigger(spec, next, `change:${stateId}`)
}

export function dispatchAction(spec: WorldSpec, state: StateMap, actionId: string): StateMap {
  return runRulesForTrigger(spec, state, actionId)
}

export function applyTraceStep(spec: WorldSpec, state: StateMap, step: TraceStep): StateMap {
  if (step.type === 'action') {
    return dispatchAction(spec, state, step.actionId)
  }
  const ctrl = spec.controls.find((c) => c.id === step.controlId)
  if (!ctrl) return { ...state }
  if (step.type === 'slider' && ctrl.kind === 'slider') {
    return setStateValue(spec, state, ctrl.stateId, step.value)
  }
  if (step.type === 'button' && ctrl.kind === 'button') {
    return dispatchAction(spec, state, ctrl.actionId)
  }
  if (step.type === 'toggle' && ctrl.kind === 'toggle') {
    const nextVal = step.value !== undefined ? step.value : !Boolean(state[ctrl.stateId])
    return setStateValue(spec, state, ctrl.stateId, nextVal)
  }
  return { ...state }
}

export function pickNarrative(spec: WorldSpec, scope: ScopeMap): NarrativeRule {
  for (const rule of spec.narratives) {
    if (!rule.when || evaluateCondition(rule.when, scope)) {
      return rule
    }
  }
  return spec.narratives[spec.narratives.length - 1]
}

export function evaluateSnapshot(spec: WorldSpec, state: StateMap): WorldSnapshot {
  const { derived, scope } = computeScope(spec, state)
  const narrative = pickNarrative(spec, scope)
  const metrics = (spec.metrics ?? []).map((m) => ({
    id: m.id,
    label: m.label,
    value: scope[m.ref] ?? 0,
    ...(m.unit ? { unit: m.unit } : {}),
    ...(m.maxDisplay !== undefined ? { maxDisplay: m.maxDisplay } : {}),
  }))
  return {
    state: { ...state },
    derived,
    scope,
    narrative,
    metrics,
  }
}

function collectNodeVisuals(
  nodes: SceneNode[],
  scope: ScopeMap,
  parentVisible: boolean,
  out: Record<string, NodeVisualState>,
): void {
  for (const node of nodes) {
    const bind = node.bind
    const selfVisible = bind?.visibleWhen ? evaluateCondition(bind.visibleWhen, scope) : true
    const visible = parentVisible && selfVisible
    const baseOpacity = node.opacity ?? 1
    const boundOpacity = bind?.opacity ? Math.min(1, Math.max(0, evaluateExpr(bind.opacity, scope))) : baseOpacity
    const opacity = visible ? roundToPrecision(boundOpacity, 4) : 0
    const translateX = bind?.translateX
      ? Math.min(600, Math.max(-600, evaluateExpr(bind.translateX, scope)))
      : 0
    const translateY = bind?.translateY
      ? Math.min(600, Math.max(-600, evaluateExpr(bind.translateY, scope)))
      : 0
    const rotate = bind?.rotate
      ? Math.min(720, Math.max(-720, evaluateExpr(bind.rotate, scope)))
      : 0
    const scale = bind?.scale ? Math.min(3, Math.max(0.1, evaluateExpr(bind.scale, scope))) : 1

    let fill = node.fill ?? 'none'
    let stroke = node.stroke ?? 'none'
    let glow: NodeGlow = node.glow ?? 'none'
    if (bind?.fillWhen) {
      for (const rule of bind.fillWhen) {
        if (evaluateCondition(rule.when, scope)) {
          fill = rule.fill
          if (rule.stroke !== undefined) stroke = rule.stroke
          if (rule.glow !== undefined) glow = rule.glow
          break
        }
      }
    }

    out[node.id] = {
      id: node.id,
      visible,
      opacity,
      translateX: roundToPrecision(translateX, 3),
      translateY: roundToPrecision(translateY, 3),
      rotate: roundToPrecision(rotate, 3),
      scale: roundToPrecision(scale, 4),
      fill,
      stroke,
      glow,
    }

    if (node.kind === 'group') {
      collectNodeVisuals(node.children, scope, visible, out)
    }
  }
}

export function evaluateSceneVisuals(
  spec: WorldSpec,
  snapshot: WorldSnapshot,
): Record<string, NodeVisualState> {
  const visuals: Record<string, NodeVisualState> = {}
  collectNodeVisuals(spec.nodes, snapshot.scope, true, visuals)
  return visuals
}

export function runTrace(
  spec: WorldSpec,
  steps: TraceStep[],
  initialState?: StateMap,
): {
  initial: WorldSnapshot
  history: WorldSnapshot[]
  final: WorldSnapshot
} {
  let state = initialState ? { ...initialState } : createInitialState(spec)
  const initial = evaluateSnapshot(spec, state)
  const history: WorldSnapshot[] = []
  for (const step of steps) {
    state = applyTraceStep(spec, state, step)
    history.push(evaluateSnapshot(spec, state))
  }
  const final = history.length > 0 ? history[history.length - 1] : initial
  return { initial, history, final }
}
