import {
  ALLOWED_ATMOSPHERES,
  ALLOWED_GLOWS,
  ALLOWED_GRADIENT_IDS,
  ALLOWED_MOTIONS,
  ALLOWED_NODE_KINDS,
  ALLOWED_TONES,
  ENGINE_LIMITS,
  WORLD_SPEC_VERSION,
  type Atmosphere,
  type Condition,
  type ControlDef,
  type DerivedVarDef,
  type EventRule,
  type Expr,
  type FillWhenRule,
  type MetricDef,
  type Mutation,
  type NarrativeRule,
  type NodeBinding,
  type NodeGlow,
  type NodeMotion,
  type Palette,
  type SceneNode,
  type StateVarDef,
  type TraceProbe,
  type TraceStep,
  type WorldPlan,
  type WorldSpec,
} from './schema'

export interface ValidationIssue {
  path: string
  message: string
}

export interface ValidationResult<T> {
  ok: boolean
  value?: T
  issues: ValidationIssue[]
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,47}$/
const IDENT_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,31}$/
const ACTION_ID_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const PATH_D_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]+$/
const DASHARRAY_RE = /^[0-9]+(?:\.[0-9]+)?(?:[,\s]+[0-9]+(?:\.[0-9]+)?)*$/
const FORBIDDEN_TEXT_RE =
  /<\s*\/?\s*script\b|javascript:|data:|https?:\/\/|on[a-z]+\s*=|expression\s*\(/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isSafeString(value: unknown, minLen: number, maxLen: number): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length < minLen || value.length > maxLen) return false
  if (FORBIDDEN_TEXT_RE.test(value)) return false
  return true
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value)
}

function isAllowedPaint(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value === 'none') return true
  if (HEX_COLOR_RE.test(value)) return true
  return (ALLOWED_GRADIENT_IDS as readonly string[]).includes(value)
}

function isInEnum<T extends string>(value: unknown, list: readonly T[]): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

function validatePalette(raw: unknown, path: string, issues: ValidationIssue[]): Palette | undefined {
  if (!isRecord(raw)) {
    issues.push({ path, message: 'palette 必须是对象' })
    return undefined
  }
  const keys: (keyof Palette)[] = [
    'skyTop',
    'skyBottom',
    'surface',
    'accent',
    'accentSoft',
    'ink',
    'panel',
  ]
  const out: Partial<Palette> = {}
  for (const key of keys) {
    const val = raw[key]
    if (!isHexColor(val)) {
      issues.push({ path: `${path}.${key}`, message: '必须是合法的十六进制颜色（如 #102a38）' })
    } else {
      out[key] = val
    }
  }
  if (keys.some((k) => !out[k])) return undefined
  return out as Palette
}

interface VarMeta {
  type: 'number' | 'boolean'
  mutable: boolean
}

function validateCondition(
  raw: unknown,
  path: string,
  vars: Map<string, VarMeta>,
  issues: ValidationIssue[],
  depth = 1,
  budget = { count: 0 },
): Condition | undefined {
  if (depth > ENGINE_LIMITS.maxConditionDepth) {
    issues.push({ path, message: `条件嵌套深度超过上限 ${ENGINE_LIMITS.maxConditionDepth}` })
    return undefined
  }
  budget.count += 1
  if (budget.count > ENGINE_LIMITS.maxConditionNodes) {
    issues.push({ path, message: `条件节点数超过上限 ${ENGINE_LIMITS.maxConditionNodes}` })
    return undefined
  }
  if (!isRecord(raw) || typeof raw.op !== 'string') {
    issues.push({ path, message: '条件必须是包含 op 的对象' })
    return undefined
  }
  const op = raw.op
  switch (op) {
    case 'eq':
    case 'neq': {
      const ref = raw.ref
      if (typeof ref !== 'string' || !vars.has(ref)) {
        issues.push({ path: `${path}.ref`, message: `引用了未声明变量: ${String(ref)}` })
        return undefined
      }
      const meta = vars.get(ref)!
      const val = raw.value
      if (meta.type === 'boolean' && typeof val !== 'boolean') {
        issues.push({ path: `${path}.value`, message: `布尔变量 ${ref} 必须与 boolean 比较` })
        return undefined
      }
      if (meta.type === 'number' && !isFiniteNumber(val)) {
        issues.push({ path: `${path}.value`, message: `数值变量 ${ref} 必须与有限数字比较` })
        return undefined
      }
      return { op, ref, value: val as number | boolean }
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const ref = raw.ref
      if (typeof ref !== 'string' || !vars.has(ref)) {
        issues.push({ path: `${path}.ref`, message: `引用了未声明变量: ${String(ref)}` })
        return undefined
      }
      if (vars.get(ref)!.type !== 'number') {
        issues.push({ path: `${path}.ref`, message: `比较运算符 ${op} 只能用于数值变量 ${ref}` })
        return undefined
      }
      if (!isFiniteNumber(raw.value)) {
        issues.push({ path: `${path}.value`, message: '比较值必须是有限数字' })
        return undefined
      }
      return { op, ref, value: raw.value }
    }
    case 'between': {
      const ref = raw.ref
      if (typeof ref !== 'string' || !vars.has(ref)) {
        issues.push({ path: `${path}.ref`, message: `引用了未声明变量: ${String(ref)}` })
        return undefined
      }
      if (vars.get(ref)!.type !== 'number') {
        issues.push({ path: `${path}.ref`, message: `between 只能用于数值变量 ${ref}` })
        return undefined
      }
      if (!isFiniteNumber(raw.min) || !isFiniteNumber(raw.max) || raw.min > raw.max) {
        issues.push({ path, message: 'between 必须提供合法的 min <= max' })
        return undefined
      }
      return { op, ref, min: raw.min, max: raw.max }
    }
    case 'and':
    case 'or': {
      if (!Array.isArray(raw.args) || raw.args.length < 1 || raw.args.length > 6) {
        issues.push({ path: `${path}.args`, message: `${op} 必须包含 1 到 6 个子条件` })
        return undefined
      }
      const args: Condition[] = []
      for (let i = 0; i < raw.args.length; i++) {
        const sub = validateCondition(raw.args[i], `${path}.args[${i}]`, vars, issues, depth + 1, budget)
        if (sub) args.push(sub)
      }
      return args.length === raw.args.length ? { op, args } : undefined
    }
    case 'not': {
      const arg = validateCondition(raw.arg, `${path}.arg`, vars, issues, depth + 1, budget)
      return arg ? { op, arg } : undefined
    }
    default:
      issues.push({ path: `${path}.op`, message: `不允许的条件运算符: ${op}` })
      return undefined
  }
}

function validateExpr(
  raw: unknown,
  path: string,
  vars: Map<string, VarMeta>,
  issues: ValidationIssue[],
  depth = 1,
  budget = { count: 0 },
): Expr | undefined {
  if (depth > ENGINE_LIMITS.maxExprDepth) {
    issues.push({ path, message: `表达式深度超过上限 ${ENGINE_LIMITS.maxExprDepth}` })
    return undefined
  }
  budget.count += 1
  if (budget.count > ENGINE_LIMITS.maxExprNodes) {
    issues.push({ path, message: `表达式节点数超过上限 ${ENGINE_LIMITS.maxExprNodes}` })
    return undefined
  }
  // Numeric shorthand normalizes to the existing bounded literal operation.
  if (typeof raw === 'number') raw = { op: 'const', value: raw }
  if (!isRecord(raw) || typeof raw.op !== 'string') {
    issues.push({ path, message: '表达式必须是数值或包含 op 的对象' })
    return undefined
  }
  const op = raw.op
  switch (op) {
    case 'const': {
      if (
        !isFiniteNumber(raw.value) ||
        raw.value < ENGINE_LIMITS.minNumberValue ||
        raw.value > ENGINE_LIMITS.maxNumberValue
      ) {
        issues.push({ path: `${path}.value`, message: '常量超出允许的数值范围' })
        return undefined
      }
      return { op, value: raw.value }
    }
    case 'var': {
      if (typeof raw.ref !== 'string' || !vars.has(raw.ref)) {
        issues.push({ path: `${path}.ref`, message: `表达式引用了未声明变量: ${String(raw.ref)}` })
        return undefined
      }
      return { op, ref: raw.ref }
    }
    case 'add':
    case 'mul': {
      if (!Array.isArray(raw.args) || raw.args.length < 2 || raw.args.length > 6) {
        issues.push({ path: `${path}.args`, message: `${op} 必须包含 2 到 6 个子表达式` })
        return undefined
      }
      const args: Expr[] = []
      for (let i = 0; i < raw.args.length; i++) {
        const sub = validateExpr(raw.args[i], `${path}.args[${i}]`, vars, issues, depth + 1, budget)
        if (sub) args.push(sub)
      }
      return args.length === raw.args.length ? { op, args } : undefined
    }
    case 'sub':
    case 'mod': {
      const left = validateExpr(raw.left, `${path}.left`, vars, issues, depth + 1, budget)
      const right = validateExpr(raw.right, `${path}.right`, vars, issues, depth + 1, budget)
      return left && right ? { op, left, right } : undefined
    }
    case 'div': {
      const left = validateExpr(raw.left, `${path}.left`, vars, issues, depth + 1, budget)
      const right = validateExpr(raw.right, `${path}.right`, vars, issues, depth + 1, budget)
      if (raw.fallback !== undefined && !isFiniteNumber(raw.fallback)) {
        issues.push({ path: `${path}.fallback`, message: 'div.fallback 必须是有限数字' })
        return undefined
      }
      return left && right
        ? { op, left, right, ...(raw.fallback !== undefined ? { fallback: raw.fallback } : {}) }
        : undefined
    }
    case 'clamp': {
      const value = validateExpr(raw.value, `${path}.value`, vars, issues, depth + 1, budget)
      if (!isFiniteNumber(raw.min) || !isFiniteNumber(raw.max) || raw.min >= raw.max) {
        issues.push({ path, message: 'clamp 必须提供 min < max' })
        return undefined
      }
      return value ? { op, value, min: raw.min, max: raw.max } : undefined
    }
    case 'lerp': {
      const t = validateExpr(raw.t, `${path}.t`, vars, issues, depth + 1, budget)
      if (!isFiniteNumber(raw.from) || !isFiniteNumber(raw.to)) {
        issues.push({ path, message: 'lerp 必须提供有限的 from 与 to' })
        return undefined
      }
      return t ? { op, t, from: raw.from, to: raw.to } : undefined
    }
    case 'norm': {
      const value = validateExpr(raw.value, `${path}.value`, vars, issues, depth + 1, budget)
      if (!isFiniteNumber(raw.min) || !isFiniteNumber(raw.max) || raw.min >= raw.max) {
        issues.push({ path, message: 'norm 必须提供 min < max' })
        return undefined
      }
      return value ? { op, value, min: raw.min, max: raw.max } : undefined
    }
    case 'abs': {
      const value = validateExpr(raw.value, `${path}.value`, vars, issues, depth + 1, budget)
      return value ? { op, value } : undefined
    }
    case 'round': {
      const value = validateExpr(raw.value, `${path}.value`, vars, issues, depth + 1, budget)
      const decimals = raw.decimals ?? 0
      if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 3) {
        issues.push({ path: `${path}.decimals`, message: 'round.decimals 必须是 0..3 的整数' })
        return undefined
      }
      return value ? { op, value, decimals } : undefined
    }
    case 'wave': {
      const value = validateExpr(raw.value, `${path}.value`, vars, issues, depth + 1, budget)
      if (!isFiniteNumber(raw.period) || raw.period <= 0) {
        issues.push({ path: `${path}.period`, message: 'wave.period 必须 > 0' })
        return undefined
      }
      const amplitude = raw.amplitude ?? 1
      const phase = raw.phase ?? 0
      if (!isFiniteNumber(amplitude) || Math.abs(amplitude) > 1000 || !isFiniteNumber(phase)) {
        issues.push({ path, message: 'wave 参数超出范围' })
        return undefined
      }
      return value ? { op, value, period: raw.period, amplitude, phase } : undefined
    }
    case 'if': {
      const when = validateCondition(raw.when, `${path}.when`, vars, issues, 1, { count: 0 })
      const thenExpr = validateExpr(raw.then, `${path}.then`, vars, issues, depth + 1, budget)
      const elseExpr = validateExpr(raw.else, `${path}.else`, vars, issues, depth + 1, budget)
      return when && thenExpr && elseExpr ? { op, when, then: thenExpr, else: elseExpr } : undefined
    }
    default:
      issues.push({ path: `${path}.op`, message: `不允许的表达式运算符: ${op}` })
      return undefined
  }
}

function validateBinding(
  raw: unknown,
  path: string,
  vars: Map<string, VarMeta>,
  issues: ValidationIssue[],
): NodeBinding | undefined {
  if (!isRecord(raw)) {
    issues.push({ path, message: 'bind 必须是对象' })
    return undefined
  }
  const out: NodeBinding = {}
  if (raw.visibleWhen !== undefined) {
    const cond = validateCondition(raw.visibleWhen, `${path}.visibleWhen`, vars, issues)
    if (cond) out.visibleWhen = cond
  }
  const exprFields: ('opacity' | 'translateX' | 'translateY' | 'rotate' | 'scale')[] = [
    'opacity',
    'translateX',
    'translateY',
    'rotate',
    'scale',
  ]
  for (const field of exprFields) {
    if (raw[field] !== undefined) {
      const expr = validateExpr(raw[field], `${path}.${field}`, vars, issues)
      if (expr) out[field] = expr
    }
  }
  for (const originField of ['rotateOrigin', 'scaleOrigin'] as const) {
    if (raw[originField] !== undefined) {
      const arr = raw[originField]
      if (
        !Array.isArray(arr) ||
        arr.length !== 2 ||
        !isFiniteNumber(arr[0]) ||
        !isFiniteNumber(arr[1])
      ) {
        issues.push({ path: `${path}.${originField}`, message: '必须是 [x, y] 数字元组' })
      } else {
        out[originField] = [arr[0], arr[1]]
      }
    }
  }
  if (raw.fillWhen !== undefined) {
    if (
      !Array.isArray(raw.fillWhen) ||
      raw.fillWhen.length < 1 ||
      raw.fillWhen.length > ENGINE_LIMITS.maxFillWhen
    ) {
      issues.push({
        path: `${path}.fillWhen`,
        message: `fillWhen 必须包含 1 到 ${ENGINE_LIMITS.maxFillWhen} 条规则`,
      })
    } else {
      const rules: FillWhenRule[] = []
      for (let i = 0; i < raw.fillWhen.length; i++) {
        const item = raw.fillWhen[i]
        const itemPath = `${path}.fillWhen[${i}]`
        if (!isRecord(item)) {
          issues.push({ path: itemPath, message: 'fillWhen 项必须是对象' })
          continue
        }
        const when = validateCondition(item.when, `${itemPath}.when`, vars, issues)
        if (!isAllowedPaint(item.fill)) {
          issues.push({ path: `${itemPath}.fill`, message: 'fill 不是允许的颜色或内置渐变' })
          continue
        }
        if (item.stroke !== undefined && !isAllowedPaint(item.stroke)) {
          issues.push({ path: `${itemPath}.stroke`, message: 'stroke 不是允许的颜色或内置渐变' })
          continue
        }
        if (item.glow !== undefined && !isInEnum<NodeGlow>(item.glow, ALLOWED_GLOWS)) {
          issues.push({ path: `${itemPath}.glow`, message: 'glow 不在白名单中' })
          continue
        }
        if (when) {
          rules.push({
            when,
            fill: item.fill,
            ...(item.stroke !== undefined ? { stroke: item.stroke } : {}),
            ...(item.glow !== undefined ? { glow: item.glow } : {}),
          })
        }
      }
      if (rules.length > 0) out.fillWhen = rules
    }
  }
  return out
}

function validateSceneNode(
  raw: unknown,
  path: string,
  vars: Map<string, VarMeta>,
  knownActions: Set<string>,
  seenIds: Set<string>,
  counter: { total: number },
  depth: number,
  issues: ValidationIssue[],
): SceneNode | undefined {
  if (depth > ENGINE_LIMITS.maxNodeDepth) {
    issues.push({ path, message: `场景节点层级超过上限 ${ENGINE_LIMITS.maxNodeDepth}` })
    return undefined
  }
  counter.total += 1
  if (counter.total > ENGINE_LIMITS.maxNodes) {
    issues.push({ path, message: `场景节点总数超过上限 ${ENGINE_LIMITS.maxNodes}` })
    return undefined
  }
  if (!isRecord(raw)) {
    issues.push({ path, message: '场景节点必须是对象' })
    return undefined
  }
  if (typeof raw.id !== 'string' || !ACTION_ID_RE.test(raw.id)) {
    issues.push({ path: `${path}.id`, message: '节点 id 不合法' })
    return undefined
  }
  if (seenIds.has(raw.id)) {
    issues.push({ path: `${path}.id`, message: `重复的节点 id: ${raw.id}` })
    return undefined
  }
  seenIds.add(raw.id)

  if (!isInEnum(raw.kind, ALLOWED_NODE_KINDS)) {
    issues.push({ path: `${path}.kind`, message: `不允许的图元类型: ${String(raw.kind)}` })
    return undefined
  }

  const base: {
    id: string
    fill?: string
    stroke?: string
    strokeWidth?: number
    strokeDasharray?: string
    opacity?: number
    glow?: NodeGlow
    motion?: NodeMotion
    actionId?: string
    roleLabel?: string
    bind?: NodeBinding
  } = { id: raw.id }

  if (raw.fill !== undefined) {
    if (!isAllowedPaint(raw.fill)) {
      issues.push({ path: `${path}.fill`, message: 'fill 不在颜色或内置渐变白名单内' })
    } else {
      base.fill = raw.fill
    }
  }
  if (raw.stroke !== undefined) {
    if (!isAllowedPaint(raw.stroke)) {
      issues.push({ path: `${path}.stroke`, message: 'stroke 不在颜色白名单内' })
    } else {
      base.stroke = raw.stroke
    }
  }
  if (raw.strokeWidth !== undefined) {
    if (!isFiniteNumber(raw.strokeWidth) || raw.strokeWidth < 0 || raw.strokeWidth > 16) {
      issues.push({ path: `${path}.strokeWidth`, message: 'strokeWidth 必须在 0..16 之间' })
    } else {
      base.strokeWidth = raw.strokeWidth
    }
  }
  if (raw.strokeDasharray !== undefined) {
    if (
      typeof raw.strokeDasharray !== 'string' ||
      raw.strokeDasharray.length > 32 ||
      !DASHARRAY_RE.test(raw.strokeDasharray)
    ) {
      issues.push({ path: `${path}.strokeDasharray`, message: 'strokeDasharray 格式非法' })
    } else {
      base.strokeDasharray = raw.strokeDasharray
    }
  }
  if (raw.opacity !== undefined) {
    if (!isFiniteNumber(raw.opacity) || raw.opacity < 0 || raw.opacity > 1) {
      issues.push({ path: `${path}.opacity`, message: 'opacity 必须在 0..1 之间' })
    } else {
      base.opacity = raw.opacity
    }
  }
  if (raw.glow !== undefined) {
    if (!isInEnum<NodeGlow>(raw.glow, ALLOWED_GLOWS)) {
      issues.push({ path: `${path}.glow`, message: 'glow 不在白名单内' })
    } else {
      base.glow = raw.glow
    }
  }
  if (raw.motion !== undefined) {
    if (!isInEnum<NodeMotion>(raw.motion, ALLOWED_MOTIONS)) {
      issues.push({ path: `${path}.motion`, message: 'motion 不在白名单内' })
    } else {
      base.motion = raw.motion
    }
  }
  if (raw.actionId !== undefined) {
    if (typeof raw.actionId !== 'string' || !knownActions.has(raw.actionId)) {
      issues.push({ path: `${path}.actionId`, message: `热区绑定了不存在的动作: ${String(raw.actionId)}` })
    } else {
      base.actionId = raw.actionId
    }
  }
  if (raw.roleLabel !== undefined) {
    if (!isSafeString(raw.roleLabel, 1, 48)) {
      issues.push({ path: `${path}.roleLabel`, message: 'roleLabel 非法或过长' })
    } else {
      base.roleLabel = raw.roleLabel
    }
  }
  if (raw.bind !== undefined) {
    const bind = validateBinding(raw.bind, `${path}.bind`, vars, issues)
    if (bind) base.bind = bind
  }

  const coordOk = (v: unknown): v is number => isFiniteNumber(v) && v >= -600 && v <= 1600
  const sizeOk = (v: unknown): v is number => isFiniteNumber(v) && v >= 0 && v <= 1600

  switch (raw.kind) {
    case 'rect': {
      if (!coordOk(raw.x) || !coordOk(raw.y) || !sizeOk(raw.width) || !sizeOk(raw.height)) {
        issues.push({ path, message: 'rect 几何尺寸无效' })
        return undefined
      }
      if (raw.rx !== undefined && !sizeOk(raw.rx)) {
        issues.push({ path: `${path}.rx`, message: 'rect.rx 无效' })
      }
      if (raw.ry !== undefined && !sizeOk(raw.ry)) {
        issues.push({ path: `${path}.ry`, message: 'rect.ry 无效' })
      }
      return {
        ...base,
        kind: 'rect',
        x: raw.x,
        y: raw.y,
        width: raw.width,
        height: raw.height,
        ...(isFiniteNumber(raw.rx) ? { rx: raw.rx } : {}),
        ...(isFiniteNumber(raw.ry) ? { ry: raw.ry } : {}),
      }
    }
    case 'circle': {
      if (!coordOk(raw.cx) || !coordOk(raw.cy) || !sizeOk(raw.r) || raw.r <= 0) {
        issues.push({ path, message: 'circle 几何参数无效' })
        return undefined
      }
      return { ...base, kind: 'circle', cx: raw.cx, cy: raw.cy, r: raw.r }
    }
    case 'ellipse': {
      if (!coordOk(raw.cx) || !coordOk(raw.cy) || !sizeOk(raw.rx) || !sizeOk(raw.ry)) {
        issues.push({ path, message: 'ellipse 几何参数无效' })
        return undefined
      }
      return { ...base, kind: 'ellipse', cx: raw.cx, cy: raw.cy, rx: raw.rx, ry: raw.ry }
    }
    case 'line': {
      if (!coordOk(raw.x1) || !coordOk(raw.y1) || !coordOk(raw.x2) || !coordOk(raw.y2)) {
        issues.push({ path, message: 'line 坐标无效' })
        return undefined
      }
      return { ...base, kind: 'line', x1: raw.x1, y1: raw.y1, x2: raw.x2, y2: raw.y2 }
    }
    case 'polygon': {
      if (
        !Array.isArray(raw.points) ||
        raw.points.length < 3 ||
        raw.points.length > ENGINE_LIMITS.maxPolygonPoints
      ) {
        issues.push({ path: `${path}.points`, message: 'polygon 需要 3..24 个顶点' })
        return undefined
      }
      const pts: [number, number][] = []
      for (let i = 0; i < raw.points.length; i++) {
        const pt = raw.points[i]
        if (!Array.isArray(pt) || pt.length !== 2 || !coordOk(pt[0]) || !coordOk(pt[1])) {
          issues.push({ path: `${path}.points[${i}]`, message: 'polygon 顶点坐标非法' })
          return undefined
        }
        pts.push([pt[0], pt[1]])
      }
      return { ...base, kind: 'polygon', points: pts }
    }
    case 'path': {
      if (
        typeof raw.d !== 'string' ||
        raw.d.trim().length < 2 ||
        raw.d.length > ENGINE_LIMITS.maxPathLength ||
        !PATH_D_RE.test(raw.d)
      ) {
        issues.push({ path: `${path}.d`, message: 'path.d 不符合纯 SVG 路径白名单或超长' })
        return undefined
      }
      return { ...base, kind: 'path', d: raw.d }
    }
    case 'text': {
      if (
        !coordOk(raw.x) ||
        !coordOk(raw.y) ||
        !isSafeString(raw.text, 1, 48) ||
        !isFiniteNumber(raw.size) ||
        raw.size < 8 ||
        raw.size > 48
      ) {
        issues.push({ path, message: 'text 节点坐标、内容或字号无效' })
        return undefined
      }
      const anchor = raw.anchor ?? 'start'
      const weight = raw.weight ?? 'normal'
      if (!isInEnum(anchor, ['start', 'middle', 'end'] as const)) {
        issues.push({ path: `${path}.anchor`, message: 'text.anchor 无效' })
      }
      if (!isInEnum(weight, ['normal', 'bold'] as const)) {
        issues.push({ path: `${path}.weight`, message: 'text.weight 无效' })
      }
      return {
        ...base,
        kind: 'text',
        x: raw.x,
        y: raw.y,
        text: raw.text,
        size: raw.size,
        anchor: anchor as 'start' | 'middle' | 'end',
        weight: weight as 'normal' | 'bold',
      }
    }
    case 'group': {
      if (!Array.isArray(raw.children) || raw.children.length === 0) {
        issues.push({ path: `${path}.children`, message: 'group 必须包含至少一个子节点' })
        return undefined
      }
      const children: SceneNode[] = []
      for (let i = 0; i < raw.children.length; i++) {
        const child = validateSceneNode(
          raw.children[i],
          `${path}.children[${i}]`,
          vars,
          knownActions,
          seenIds,
          counter,
          depth + 1,
          issues,
        )
        if (child) children.push(child)
      }
      return { ...base, kind: 'group', children }
    }
  }
}

export function validateWorldSpec(input: unknown): ValidationResult<WorldSpec> {
  const issues: ValidationIssue[] = []
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '$', message: 'WorldSpec 必须是 JSON 对象' }] }
  }

  let serializedSize = 0
  try {
    serializedSize = new TextEncoder().encode(JSON.stringify(input)).length
  } catch {
    return { ok: false, issues: [{ path: '$', message: 'WorldSpec 无法序列化为 JSON' }] }
  }
  if (serializedSize > ENGINE_LIMITS.maxSpecBytes) {
    return {
      ok: false,
      issues: [
        {
          path: '$',
          message: `WorldSpec 体积 ${serializedSize} 字节超过上限 ${ENGINE_LIMITS.maxSpecBytes}`,
        },
      ],
    }
  }

  if (input.version !== WORLD_SPEC_VERSION) {
    issues.push({ path: 'version', message: `version 必须为 ${WORLD_SPEC_VERSION}` })
  }
  if (typeof input.id !== 'string' || !SLUG_RE.test(input.id)) {
    issues.push({ path: 'id', message: 'id 必须是 2..48 位小写字母/数字/短横线 slug' })
  }
  if (!isSafeString(input.title, 1, 48)) {
    issues.push({ path: 'title', message: 'title 必填且长度 1..48，不得包含脚本或外链' })
  }
  if (!isSafeString(input.summary, 1, 160)) {
    issues.push({ path: 'summary', message: 'summary 必填且长度 1..160，不得包含脚本或外链' })
  }
  if (!isInEnum<Atmosphere>(input.atmosphere, ALLOWED_ATMOSPHERES)) {
    issues.push({ path: 'atmosphere', message: `atmosphere 必须在 ${ALLOWED_ATMOSPHERES.join(', ')} 之中` })
  }

  const palette = validatePalette(input.palette, 'palette', issues)

  let stage: WorldSpec['stage'] | undefined
  if (!isRecord(input.stage)) {
    issues.push({ path: 'stage', message: 'stage 必须是对象' })
  } else {
    const w = input.stage.width
    const h = input.stage.height
    if (
      typeof w !== 'number' ||
      !Number.isInteger(w) ||
      w < ENGINE_LIMITS.minStageWidth ||
      w > ENGINE_LIMITS.maxStageWidth ||
      typeof h !== 'number' ||
      !Number.isInteger(h) ||
      h < ENGINE_LIMITS.minStageHeight ||
      h > ENGINE_LIMITS.maxStageHeight
    ) {
      issues.push({ path: 'stage', message: 'stage 宽高超出允许范围（宽 400..960，高 260..640）' })
    } else if (input.stage.caption !== undefined && !isSafeString(input.stage.caption, 1, 64)) {
      issues.push({ path: 'stage.caption', message: 'stage.caption 非法或过长' })
    } else {
      stage = {
        width: w,
        height: h,
        ...(typeof input.stage.caption === 'string' ? { caption: input.stage.caption } : {}),
      }
    }
  }

  const vars = new Map<string, VarMeta>()
  const states: StateVarDef[] = []
  if (
    !Array.isArray(input.states) ||
    input.states.length < 1 ||
    input.states.length > ENGINE_LIMITS.maxStates
  ) {
    issues.push({ path: 'states', message: `states 必须包含 1..${ENGINE_LIMITS.maxStates} 个状态变量` })
  } else {
    for (let i = 0; i < input.states.length; i++) {
      const s = input.states[i]
      const sp = `states[${i}]`
      if (!isRecord(s)) {
        issues.push({ path: sp, message: '状态定义必须是对象' })
        continue
      }
      if (typeof s.id !== 'string' || !IDENT_RE.test(s.id)) {
        issues.push({ path: `${sp}.id`, message: '状态 id 不合法' })
        continue
      }
      if (vars.has(s.id)) {
        issues.push({ path: `${sp}.id`, message: `重复的状态 id: ${s.id}` })
        continue
      }
      if (!isSafeString(s.label, 1, 32)) {
        issues.push({ path: `${sp}.label`, message: '状态 label 必填（1..32 字符）' })
        continue
      }
      if (s.type === 'number') {
        if (
          !isFiniteNumber(s.min) ||
          !isFiniteNumber(s.max) ||
          !isFiniteNumber(s.step) ||
          !isFiniteNumber(s.initial) ||
          s.min < ENGINE_LIMITS.minNumberValue ||
          s.max > ENGINE_LIMITS.maxNumberValue ||
          s.min >= s.max ||
          s.step <= 0 ||
          s.step > s.max - s.min ||
          s.initial < s.min ||
          s.initial > s.max
        ) {
          issues.push({ path: sp, message: `数值状态 ${s.id} 的 min/max/step/initial 不满足边界约束` })
          continue
        }
        if (s.unit !== undefined && !isSafeString(s.unit, 1, 12)) {
          issues.push({ path: `${sp}.unit`, message: 'unit 非法或过长' })
          continue
        }
        vars.set(s.id, { type: 'number', mutable: true })
        states.push({
          id: s.id,
          label: s.label,
          type: 'number',
          min: s.min,
          max: s.max,
          step: s.step,
          initial: s.initial,
          ...(typeof s.unit === 'string' ? { unit: s.unit } : {}),
        })
      } else if (s.type === 'boolean') {
        if (typeof s.initial !== 'boolean') {
          issues.push({ path: `${sp}.initial`, message: `布尔状态 ${s.id} 的 initial 必须是 boolean` })
          continue
        }
        vars.set(s.id, { type: 'boolean', mutable: true })
        states.push({
          id: s.id,
          label: s.label,
          type: 'boolean',
          initial: s.initial,
        })
      } else {
        issues.push({ path: `${sp}.type`, message: '状态 type 仅允许 number 或 boolean' })
      }
    }
  }

  const derived: DerivedVarDef[] = []
  if (input.derived !== undefined) {
    if (!Array.isArray(input.derived) || input.derived.length > ENGINE_LIMITS.maxDerived) {
      issues.push({ path: 'derived', message: `derived 最多包含 ${ENGINE_LIMITS.maxDerived} 项` })
    } else {
      for (let i = 0; i < input.derived.length; i++) {
        const d = input.derived[i]
        const dp = `derived[${i}]`
        if (!isRecord(d)) {
          issues.push({ path: dp, message: 'derived 项必须是对象' })
          continue
        }
        if (typeof d.id !== 'string' || !IDENT_RE.test(d.id)) {
          issues.push({ path: `${dp}.id`, message: 'derived.id 不合法' })
          continue
        }
        if (vars.has(d.id)) {
          issues.push({ path: `${dp}.id`, message: `派生变量名冲突: ${d.id}` })
          continue
        }
        if (!isSafeString(d.label, 1, 32)) {
          issues.push({ path: `${dp}.label`, message: 'derived.label 非法' })
          continue
        }
        if (d.unit !== undefined && !isSafeString(d.unit, 1, 12)) {
          issues.push({ path: `${dp}.unit`, message: 'derived.unit 非法' })
          continue
        }
        // Only earlier variables are in `vars` — structurally guarantees acyclic DAG
        const expr = validateExpr(d.expr, `${dp}.expr`, vars, issues)
        if (expr) {
          vars.set(d.id, { type: 'number', mutable: false })
          derived.push({
            id: d.id,
            label: d.label,
            expr,
            ...(typeof d.unit === 'string' ? { unit: d.unit } : {}),
          })
        }
      }
    }
  }

  // Validate rules first so we know declared actions, then cross-check with controls
  const rules: EventRule[] = []
  const ruleActions = new Set<string>()
  const seenRuleIds = new Set<string>()
  if (!Array.isArray(input.rules) || input.rules.length > ENGINE_LIMITS.maxRules) {
    issues.push({ path: 'rules', message: `rules 必须是最多 ${ENGINE_LIMITS.maxRules} 项的数组` })
  } else {
    for (let i = 0; i < input.rules.length; i++) {
      const r = input.rules[i]
      const rp = `rules[${i}]`
      if (!isRecord(r)) {
        issues.push({ path: rp, message: '规则必须是对象' })
        continue
      }
      if (typeof r.id !== 'string' || !ACTION_ID_RE.test(r.id) || seenRuleIds.has(r.id)) {
        issues.push({ path: `${rp}.id`, message: `规则 id 非法或重复: ${String(r.id)}` })
        continue
      }
      seenRuleIds.add(r.id)
      if (typeof r.on !== 'string') {
        issues.push({ path: `${rp}.on`, message: '规则 on 必须是动作名或 change:<stateId>' })
        continue
      }
      if (r.on.startsWith('change:')) {
        const sid = r.on.slice('change:'.length)
        if (!vars.has(sid) || !vars.get(sid)!.mutable) {
          issues.push({ path: `${rp}.on`, message: `change 监听了不存在的状态变量: ${sid}` })
          continue
        }
      } else if (!ACTION_ID_RE.test(r.on)) {
        issues.push({ path: `${rp}.on`, message: `规则触发动作名非法: ${r.on}` })
        continue
      } else {
        ruleActions.add(r.on)
      }

      const when =
        r.when !== undefined ? validateCondition(r.when, `${rp}.when`, vars, issues) : undefined
      if (
        !Array.isArray(r.effects) ||
        r.effects.length < 1 ||
        r.effects.length > ENGINE_LIMITS.maxEffectsPerRule
      ) {
        issues.push({
          path: `${rp}.effects`,
          message: `effects 必须包含 1..${ENGINE_LIMITS.maxEffectsPerRule} 个状态变更`,
        })
        continue
      }
      const effects: Mutation[] = []
      for (let j = 0; j < r.effects.length; j++) {
        const eff = r.effects[j]
        const ep = `${rp}.effects[${j}]`
        if (!isRecord(eff) || typeof eff.op !== 'string') {
          issues.push({ path: ep, message: 'effect 必须是包含 op 的对象' })
          continue
        }
        if (eff.op === 'reset') {
          if (eff.target !== undefined) {
            if (typeof eff.target !== 'string' || !vars.get(eff.target)?.mutable) {
              issues.push({ path: `${ep}.target`, message: `reset 目标无效: ${String(eff.target)}` })
              continue
            }
            effects.push({ op: 'reset', target: eff.target })
          } else {
            effects.push({ op: 'reset' })
          }
          continue
        }
        if (typeof eff.target !== 'string' || !vars.get(eff.target)?.mutable) {
          issues.push({ path: `${ep}.target`, message: `变更目标不是可变状态变量: ${String(eff.target)}` })
          continue
        }
        const meta = vars.get(eff.target)!
        switch (eff.op) {
          case 'set': {
            if (meta.type === 'boolean' && typeof eff.value !== 'boolean') {
              issues.push({ path: `${ep}.value`, message: `布尔状态 ${eff.target} 只能赋值为 boolean` })
              continue
            }
            if (meta.type === 'number' && !isFiniteNumber(eff.value)) {
              issues.push({ path: `${ep}.value`, message: `数值状态 ${eff.target} 只能赋值为有限数字` })
              continue
            }
            effects.push({ op: 'set', target: eff.target, value: eff.value as number | boolean })
            break
          }
          case 'setExpr': {
            if (meta.type !== 'number') {
              issues.push({ path: ep, message: `setExpr 只能作用于数值状态 ${eff.target}` })
              continue
            }
            const expr = validateExpr(eff.expr, `${ep}.expr`, vars, issues)
            if (expr) effects.push({ op: 'setExpr', target: eff.target, expr })
            break
          }
          case 'add': {
            if (meta.type !== 'number' || !isFiniteNumber(eff.amount)) {
              issues.push({ path: ep, message: `add 只能作用于数值状态 ${eff.target} 且 amount 为数字` })
              continue
            }
            effects.push({
              op: 'add',
              target: eff.target,
              amount: eff.amount,
              ...(typeof eff.wrap === 'boolean' ? { wrap: eff.wrap } : {}),
            })
            break
          }
          case 'toggle': {
            if (meta.type !== 'boolean') {
              issues.push({ path: ep, message: `toggle 只能作用于布尔状态 ${eff.target}` })
              continue
            }
            effects.push({ op: 'toggle', target: eff.target })
            break
          }
          default:
            issues.push({ path: `${ep}.op`, message: `不允许的 effect 运算符: ${eff.op}` })
        }
      }
      rules.push({
        id: r.id,
        on: r.on,
        ...(when ? { when } : {}),
        effects,
        ...(typeof r.stop === 'boolean' ? { stop: r.stop } : {}),
      })
    }
  }

  const controls: ControlDef[] = []
  const seenControlIds = new Set<string>()
  let primaryCount = 0
  if (
    !Array.isArray(input.controls) ||
    input.controls.length < 1 ||
    input.controls.length > ENGINE_LIMITS.maxControls
  ) {
    issues.push({ path: 'controls', message: `controls 必须包含 1..${ENGINE_LIMITS.maxControls} 个控件` })
  } else {
    for (let i = 0; i < input.controls.length; i++) {
      const c = input.controls[i]
      const cp = `controls[${i}]`
      if (!isRecord(c)) {
        issues.push({ path: cp, message: '控件定义必须是对象' })
        continue
      }
      if (typeof c.id !== 'string' || !ACTION_ID_RE.test(c.id) || seenControlIds.has(c.id)) {
        issues.push({ path: `${cp}.id`, message: `控件 id 非法或重复: ${String(c.id)}` })
        continue
      }
      seenControlIds.add(c.id)
      if (!isSafeString(c.label, 1, 36)) {
        issues.push({ path: `${cp}.label`, message: '控件 label 必填（1..36 字符）' })
        continue
      }
      const primary = c.primary === true
      if (primary) primaryCount += 1
      if (c.shortcutHint !== undefined && !isSafeString(c.shortcutHint, 1, 20)) {
        issues.push({ path: `${cp}.shortcutHint`, message: 'shortcutHint 非法' })
      }
      if (c.kind === 'slider') {
        if (
          typeof c.stateId !== 'string' ||
          !vars.get(c.stateId)?.mutable ||
          vars.get(c.stateId)?.type !== 'number'
        ) {
          issues.push({ path: `${cp}.stateId`, message: 'slider 必须绑定已声明的数值状态变量' })
          continue
        }
        if (c.minLabel !== undefined && !isSafeString(c.minLabel, 1, 16)) {
          issues.push({ path: `${cp}.minLabel`, message: 'minLabel 非法' })
        }
        if (c.maxLabel !== undefined && !isSafeString(c.maxLabel, 1, 16)) {
          issues.push({ path: `${cp}.maxLabel`, message: 'maxLabel 非法' })
        }
        controls.push({
          id: c.id,
          kind: 'slider',
          label: c.label,
          ...(primary ? { primary: true } : {}),
          stateId: c.stateId,
          ...(typeof c.minLabel === 'string' ? { minLabel: c.minLabel } : {}),
          ...(typeof c.maxLabel === 'string' ? { maxLabel: c.maxLabel } : {}),
          ...(typeof c.shortcutHint === 'string' ? { shortcutHint: c.shortcutHint } : {}),
        })
      } else if (c.kind === 'button') {
        // Model output sometimes uses the control's own id as its event name.
        // Accept it only when that exact event already has a valid rule.
        const actionId = typeof c.actionId === 'string' && ruleActions.has(c.actionId)
          ? c.actionId
          : ruleActions.has(c.id) ? c.id : undefined
        if (!actionId) {
          issues.push({
            path: `${cp}.actionId`,
            message: `button.actionId "${String(c.actionId)}" 未对应任何事件规则`,
          })
          continue
        }
        controls.push({
          id: c.id,
          kind: 'button',
          label: c.label,
          ...(primary ? { primary: true } : {}),
          actionId,
          ...(typeof c.shortcutHint === 'string' ? { shortcutHint: c.shortcutHint } : {}),
        })
      } else if (c.kind === 'toggle') {
        if (
          typeof c.stateId !== 'string' ||
          !vars.get(c.stateId)?.mutable ||
          vars.get(c.stateId)?.type !== 'boolean'
        ) {
          issues.push({ path: `${cp}.stateId`, message: 'toggle 必须绑定已声明的布尔状态变量' })
          continue
        }
        if (c.onLabel !== undefined && !isSafeString(c.onLabel, 1, 16)) {
          issues.push({ path: `${cp}.onLabel`, message: 'onLabel 非法' })
        }
        if (c.offLabel !== undefined && !isSafeString(c.offLabel, 1, 16)) {
          issues.push({ path: `${cp}.offLabel`, message: 'offLabel 非法' })
        }
        controls.push({
          id: c.id,
          kind: 'toggle',
          label: c.label,
          ...(primary ? { primary: true } : {}),
          stateId: c.stateId,
          ...(typeof c.onLabel === 'string' ? { onLabel: c.onLabel } : {}),
          ...(typeof c.offLabel === 'string' ? { offLabel: c.offLabel } : {}),
          ...(typeof c.shortcutHint === 'string' ? { shortcutHint: c.shortcutHint } : {}),
        })
      } else {
        issues.push({ path: `${cp}.kind`, message: `不允许的控件类型: ${String(c.kind)}` })
      }
    }
  }
  if (primaryCount !== 1) {
    issues.push({ path: 'controls', message: `必须有且仅有 1 个主控件（primary: true），当前为 ${primaryCount}` })
  }

  const narratives: NarrativeRule[] = []
  let hasFallbackNarrative = false
  if (
    !Array.isArray(input.narratives) ||
    input.narratives.length < 1 ||
    input.narratives.length > ENGINE_LIMITS.maxNarratives
  ) {
    issues.push({ path: 'narratives', message: `narratives 必须包含 1..${ENGINE_LIMITS.maxNarratives} 条` })
  } else {
    for (let i = 0; i < input.narratives.length; i++) {
      const n = input.narratives[i]
      const np = `narratives[${i}]`
      if (!isRecord(n)) {
        issues.push({ path: np, message: '叙事规则必须是对象' })
        continue
      }
      if (typeof n.id !== 'string' || !ACTION_ID_RE.test(n.id)) {
        issues.push({ path: `${np}.id`, message: 'narratives.id 不合法' })
        continue
      }
      if (!isSafeString(n.title, 1, 48) || !isSafeString(n.detail, 1, 140)) {
        issues.push({ path: np, message: 'narratives 的 title/detail 必填且受长度和安全约束' })
        continue
      }
      if (n.tone !== undefined && !isInEnum(n.tone, ALLOWED_TONES)) {
        issues.push({ path: `${np}.tone`, message: 'narratives.tone 不在白名单内' })
        continue
      }
      const when =
        n.when !== undefined ? validateCondition(n.when, `${np}.when`, vars, issues) : undefined
      if (n.when === undefined) hasFallbackNarrative = true
      narratives.push({
        id: n.id,
        ...(when ? { when } : {}),
        title: n.title,
        detail: n.detail,
        ...(n.tone !== undefined ? { tone: n.tone } : {}),
      })
    }
  }
  if (!hasFallbackNarrative) {
    issues.push({ path: 'narratives', message: 'narratives 必须包含至少一条无 when 的兜底叙事' })
  }

  const metrics: MetricDef[] = []
  if (input.metrics !== undefined) {
    if (!Array.isArray(input.metrics) || input.metrics.length > ENGINE_LIMITS.maxMetrics) {
      issues.push({ path: 'metrics', message: `metrics 最多包含 ${ENGINE_LIMITS.maxMetrics} 项` })
    } else {
      for (let i = 0; i < input.metrics.length; i++) {
        const m = input.metrics[i]
        const mp = `metrics[${i}]`
        if (!isRecord(m)) {
          issues.push({ path: mp, message: 'metric 必须是对象' })
          continue
        }
        if (typeof m.id !== 'string' || !ACTION_ID_RE.test(m.id)) {
          issues.push({ path: `${mp}.id`, message: 'metric.id 非法' })
          continue
        }
        if (!isSafeString(m.label, 1, 24)) {
          issues.push({ path: `${mp}.label`, message: 'metric.label 非法' })
          continue
        }
        if (typeof m.ref !== 'string' || !vars.has(m.ref)) {
          issues.push({ path: `${mp}.ref`, message: `metric 引用了未声明变量: ${String(m.ref)}` })
          continue
        }
        if (m.unit !== undefined && !isSafeString(m.unit, 1, 12)) {
          issues.push({ path: `${mp}.unit`, message: 'metric.unit 非法' })
          continue
        }
        if (m.maxDisplay !== undefined && !isFiniteNumber(m.maxDisplay)) {
          issues.push({ path: `${mp}.maxDisplay`, message: 'metric.maxDisplay 必须是数字' })
          continue
        }
        metrics.push({
          id: m.id,
          label: m.label,
          ref: m.ref,
          ...(typeof m.unit === 'string' ? { unit: m.unit } : {}),
          ...(isFiniteNumber(m.maxDisplay) ? { maxDisplay: m.maxDisplay } : {}),
        })
      }
    }
  }

  const nodes: SceneNode[] = []
  const seenNodeIds = new Set<string>()
  const nodeCounter = { total: 0 }
  if (!Array.isArray(input.nodes) || input.nodes.length < 4) {
    issues.push({ path: 'nodes', message: 'nodes 至少需要 4 个场景图元以形成完整可交互画面' })
  } else {
    for (let i = 0; i < input.nodes.length; i++) {
      const node = validateSceneNode(
        input.nodes[i],
        `nodes[${i}]`,
        vars,
        ruleActions,
        seenNodeIds,
        nodeCounter,
        1,
        issues,
      )
      if (node) nodes.push(node)
    }
  }

  const probes: TraceProbe[] = []
  if (input.probes !== undefined) {
    if (!Array.isArray(input.probes) || input.probes.length > ENGINE_LIMITS.maxProbes) {
      issues.push({ path: 'probes', message: `probes 最多包含 ${ENGINE_LIMITS.maxProbes} 条` })
    } else {
      const controlMap = new Map(controls.map((c) => [c.id, c]))
      for (let i = 0; i < input.probes.length; i++) {
        const p = input.probes[i]
        const pp = `probes[${i}]`
        if (!isRecord(p)) {
          issues.push({ path: pp, message: 'probe 必须是对象' })
          continue
        }
        if (typeof p.id !== 'string' || !ACTION_ID_RE.test(p.id) || !isSafeString(p.label, 1, 64)) {
          issues.push({ path: pp, message: 'probe.id 或 probe.label 非法' })
          continue
        }
        if (
          !Array.isArray(p.steps) ||
          p.steps.length < 1 ||
          p.steps.length > ENGINE_LIMITS.maxStepsPerProbe
        ) {
          issues.push({
            path: `${pp}.steps`,
            message: `probe.steps 必须包含 1..${ENGINE_LIMITS.maxStepsPerProbe} 步`,
          })
          continue
        }
        const steps: TraceStep[] = []
        for (let j = 0; j < p.steps.length; j++) {
          const st = p.steps[j]
          const stp = `${pp}.steps[${j}]`
          if (!isRecord(st) || typeof st.type !== 'string') {
            issues.push({ path: stp, message: 'step 必须是对象' })
            continue
          }
          if (st.type === 'slider') {
            const ctrl = typeof st.controlId === 'string' ? controlMap.get(st.controlId) : undefined
            if (!ctrl || ctrl.kind !== 'slider' || !isFiniteNumber(st.value)) {
              issues.push({ path: stp, message: 'slider step 必须引用 slider 控件并提供数值' })
              continue
            }
            steps.push({ type: 'slider', controlId: ctrl.id, value: st.value })
          } else if (st.type === 'button') {
            const ctrl = typeof st.controlId === 'string' ? controlMap.get(st.controlId) : undefined
            if (!ctrl || ctrl.kind !== 'button') {
              issues.push({ path: stp, message: 'button step 必须引用 button 控件' })
              continue
            }
            steps.push({ type: 'button', controlId: ctrl.id })
          } else if (st.type === 'toggle') {
            const ctrl = typeof st.controlId === 'string' ? controlMap.get(st.controlId) : undefined
            if (!ctrl || ctrl.kind !== 'toggle') {
              issues.push({ path: stp, message: 'toggle step 必须引用 toggle 控件' })
              continue
            }
            if (st.value !== undefined && typeof st.value !== 'boolean') {
              issues.push({ path: `${stp}.value`, message: 'toggle.value 必须是 boolean' })
              continue
            }
            steps.push({
              type: 'toggle',
              controlId: ctrl.id,
              ...(typeof st.value === 'boolean' ? { value: st.value } : {}),
            })
          } else if (st.type === 'action') {
            if (typeof st.actionId !== 'string' || !ruleActions.has(st.actionId)) {
              issues.push({ path: stp, message: 'action step 引用了未声明动作' })
              continue
            }
            steps.push({ type: 'action', actionId: st.actionId })
          } else {
            issues.push({ path: `${stp}.type`, message: `未知 step.type: ${st.type}` })
          }
        }
        const expect = validateCondition(p.expect, `${pp}.expect`, vars, issues)
        if (expect && steps.length === p.steps.length) {
          probes.push({ id: p.id, label: p.label, steps, expect })
        }
      }
    }
  }

  if (issues.length > 0 || !palette || !stage) {
    return { ok: false, issues }
  }

  const spec: WorldSpec = {
    version: WORLD_SPEC_VERSION,
    id: input.id as string,
    title: input.title as string,
    summary: input.summary as string,
    atmosphere: input.atmosphere as Atmosphere,
    palette,
    stage,
    states,
    ...(derived.length > 0 ? { derived } : {}),
    controls,
    rules,
    narratives,
    ...(metrics.length > 0 ? { metrics } : {}),
    nodes,
    ...(probes.length > 0 ? { probes } : {}),
  }

  return { ok: true, value: spec, issues: [] }
}

export function validateWorldPlan(input: unknown): ValidationResult<WorldPlan> {
  const issues: ValidationIssue[] = []
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '$', message: 'WorldPlan 必须是 JSON 对象' }] }
  }
  if (!isSafeString(input.title, 1, 48)) {
    issues.push({ path: 'title', message: 'title 必填（1..48 字符）' })
  }
  if (!isSafeString(input.summary, 1, 160)) {
    issues.push({ path: 'summary', message: 'summary 必填（1..160 字符）' })
  }
  if (!isInEnum<Atmosphere>(input.atmosphere, ALLOWED_ATMOSPHERES)) {
    issues.push({ path: 'atmosphere', message: 'atmosphere 不在白名单中' })
  }
  const palette = validatePalette(input.palette, 'palette', issues)
  if (!isSafeString(input.primaryMechanic, 4, 240)) {
    issues.push({ path: 'primaryMechanic', message: 'primaryMechanic 必填（4..240 字符）' })
  }

  const checkStringList = (key: string, min: number, max: number): string[] => {
    const val = input[key]
    if (!Array.isArray(val) || val.length < min || val.length > max) {
      issues.push({ path: key, message: `${key} 必须包含 ${min}..${max} 条文本` })
      return []
    }
    const items: string[] = []
    for (let i = 0; i < val.length; i++) {
      if (!isSafeString(val[i], 2, 160)) {
        issues.push({ path: `${key}[${i}]`, message: '条目文本无效或超长' })
      } else {
        items.push((val[i] as string).trim())
      }
    }
    return items
  }

  const controlsPlan = checkStringList('controlsPlan', 1, 6)
  const visualLayers = checkStringList('visualLayers', 2, 10)
  const verificationGoals = checkStringList('verificationGoals', 1, 6)

  if (issues.length > 0 || !palette) {
    return { ok: false, issues }
  }

  return {
    ok: true,
    value: {
      title: (input.title as string).trim(),
      summary: (input.summary as string).trim(),
      atmosphere: input.atmosphere as Atmosphere,
      palette,
      primaryMechanic: (input.primaryMechanic as string).trim(),
      controlsPlan,
      visualLayers,
      verificationGoals,
    },
    issues: [],
  }
}
