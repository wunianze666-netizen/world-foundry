import {
  ALLOWED_ATMOSPHERES,
  ALLOWED_GLOWS,
  ALLOWED_GRADIENT_IDS,
  ALLOWED_MOTIONS,
  ALLOWED_TONES,
  ENGINE_LIMITS,
  WORLD_SPEC_VERSION,
  type Atmosphere,
  type ControlDef,
  type DerivedVarDef,
  type EventRule,
  type MetricDef,
  type NarrativeRule,
  type NarrativeTone,
  type NodeBinding,
  type NodeGlow,
  type NodeMotion,
  type Palette,
  type SceneNode,
  type StateVarDef,
  type TraceProbe,
  type TraceStep,
  type WorldSpec,
} from '../src/engine/schema'
import type { ValidationIssue, ValidationResult } from '../src/engine/validate'

export const RECIPE_STAGE_WIDTH = 640
export const RECIPE_STAGE_HEIGHT = 390

export const ALLOWED_RECIPE_CONTROL_KINDS = ['slider', 'button', 'toggle'] as const
export type RecipeControlKind = (typeof ALLOWED_RECIPE_CONTROL_KINDS)[number]

export const ALLOWED_RECIPE_SHAPES = [
  'rect',
  'roundedRect',
  'circle',
  'ellipse',
  'ring',
  'triangle',
  'diamond',
  'arch',
  'wave',
  'line',
  'text',
] as const
export type RecipeShapeKind = (typeof ALLOWED_RECIPE_SHAPES)[number]

export const ALLOWED_RECIPE_EFFECTS = [
  'none',
  'opacity',
  'shiftX',
  'shiftY',
  'rotate',
  'scale',
  'reveal',
  'hide',
  'tint',
] as const
export type RecipeEffectKind = (typeof ALLOWED_RECIPE_EFFECTS)[number]

export const RECIPE_LIMITS = {
  maxRecipeBytes: 32_000,
  minLayers: 6,
  maxLayers: 20,
  minActiveVisualLayers: 3,
  minNarratives: 2,
  maxNarratives: 6,
  minButtonSteps: 2,
  maxButtonSteps: 5,
  minCoordX: -120,
  maxCoordX: RECIPE_STAGE_WIDTH + 120,
  minCoordY: -120,
  maxCoordY: RECIPE_STAGE_HEIGHT + 120,
  maxShapeWidth: RECIPE_STAGE_WIDTH + 120,
  maxShapeHeight: RECIPE_STAGE_HEIGHT + 120,
} as const

export interface RecipeControl {
  kind: RecipeControlKind
  label: string
  stateLabel: string
  unit: string
  min: number
  max: number
  step: number
  initial: number
  lowLabel: string
  highLabel: string
}

export interface RecipeNarrative {
  threshold: number
  title: string
  detail: string
  tone: NarrativeTone
}

export interface RecipeLayer {
  id: string
  shape: RecipeShapeKind
  x: number
  y: number
  width: number
  height: number
  fill: string
  stroke: string
  opacity: number
  glow: NodeGlow
  motion: NodeMotion
  text: string
  effect: RecipeEffectKind
  effectFrom: number
  effectTo: number
  threshold: number
  activeFill: string
}

export interface WorldRecipe {
  title: string
  summary: string
  caption: string
  atmosphere: Atmosphere
  palette: Palette
  control: RecipeControl
  narratives: RecipeNarrative[]
  layers: RecipeLayer[]
}

export type RecipeCompileResult =
  | { ok: true; recipe: WorldRecipe; spec: WorldSpec; issues: [] }
  | { ok: false; issues: ValidationIssue[] }

const PALETTE_KEYS: readonly (keyof Palette)[] = [
  'skyTop',
  'skyBottom',
  'surface',
  'accent',
  'accentSoft',
  'ink',
  'panel',
]

const stringSchema = { type: 'string' }
const numberSchema = { type: 'number' }

const controlSchemaProps = {
  kind: { type: 'string', enum: [...ALLOWED_RECIPE_CONTROL_KINDS] },
  label: stringSchema,
  stateLabel: stringSchema,
  unit: stringSchema,
  min: numberSchema,
  max: numberSchema,
  step: numberSchema,
  initial: numberSchema,
  lowLabel: stringSchema,
  highLabel: stringSchema,
}

const narrativeSchemaProps = {
  threshold: numberSchema,
  title: { type: 'string', minLength: 1, maxLength: 48 },
  detail: { type: 'string', minLength: 1, maxLength: 140 },
  tone: { type: 'string', enum: [...ALLOWED_TONES] },
}

const layerSchemaProps = {
  id: stringSchema,
  shape: { type: 'string', enum: [...ALLOWED_RECIPE_SHAPES] },
  x: numberSchema,
  y: numberSchema,
  width: numberSchema,
  height: numberSchema,
  fill: stringSchema,
  stroke: stringSchema,
  opacity: numberSchema,
  glow: { type: 'string', enum: [...ALLOWED_GLOWS] },
  motion: { type: 'string', enum: [...ALLOWED_MOTIONS] },
  text: stringSchema,
  effect: { type: 'string', enum: [...ALLOWED_RECIPE_EFFECTS] },
  effectFrom: numberSchema,
  effectTo: numberSchema,
  threshold: numberSchema,
  activeFill: stringSchema,
}

const recipeRootProps = {
  title: stringSchema,
  summary: stringSchema,
  caption: stringSchema,
  atmosphere: { type: 'string', enum: [...ALLOWED_ATMOSPHERES] },
  palette: {
    type: 'object',
    properties: Object.fromEntries(PALETTE_KEYS.map((key) => [key, stringSchema])),
    required: [...PALETTE_KEYS],
  },
  control: {
    type: 'object',
    properties: controlSchemaProps,
    required: Object.keys(controlSchemaProps),
  },
  narratives: {
    type: 'array',
    items: {
      type: 'object',
      properties: narrativeSchemaProps,
      required: Object.keys(narrativeSchemaProps),
    },
    minItems: 2,
    maxItems: 4,
  },
  layers: {
    type: 'array',
    items: {
      type: 'object',
      properties: layerSchemaProps,
      required: Object.keys(layerSchemaProps),
    },
    minItems: 6,
    maxItems: 14,
  },
}

/**
 * Compact flat JSON Schema for Cloudflare Workers AI Llama 3.3 structured output.
 * Intentionally avoids anyOf/oneOf/$ref unions so Workers AI grammar decoding stays fast and reliable.
 */
export const RECIPE_SCHEMA = {
  type: 'object',
  properties: recipeRootProps,
  required: Object.keys(recipeRootProps),
}

const ACTION_ID_RE = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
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
  if (trimmed.length < minLen || trimmed.length > maxLen) return false
  if (FORBIDDEN_TEXT_RE.test(value)) return false
  return true
}

function isOptionalSafeString(value: unknown, maxLen: number): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length === 0) return true
  if (trimmed.length > maxLen) return false
  if (FORBIDDEN_TEXT_RE.test(value)) return false
  return true
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim())
}

function isAllowedPaint(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed === 'none') return true
  if (HEX_COLOR_RE.test(trimmed)) return true
  return (ALLOWED_GRADIENT_IDS as readonly string[]).includes(trimmed)
}

function isInEnum<T extends string>(value: unknown, list: readonly T[]): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

function roundNum(value: number, decimals = 2): number {
  const factor = 10 ** decimals
  return Math.round((value + Number.EPSILON) * factor) / factor
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function nearInteger(value: number, tolerance = 1e-3): boolean {
  return Math.abs(value - Math.round(value)) <= tolerance
}

function overlapsStage(minX: number, minY: number, maxX: number, maxY: number): boolean {
  return maxX > 0 && minX < RECIPE_STAGE_WIDTH && maxY > 0 && minY < RECIPE_STAGE_HEIGHT
}

function deterministicHashHex(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

function makeWorldSlug(recipe: WorldRecipe): string {
  const ascii = recipe.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28)
  const digest = deterministicHashHex(
    `${recipe.title}|${recipe.summary}|${recipe.control.kind}|${recipe.layers.map((l) => l.id).join(',')}`,
  )
  return ascii.length >= 2 ? `${ascii}-${digest}` : `world-${digest}`
}

/**
 * Safely identifies a historical full WorldSpec candidate (used by existing unit fixtures/drafts)
 * as distinct from a flat WorldRecipe payload.
 */
export function isLegacyWorldSpecCandidate(input: unknown): boolean {
  if (!isRecord(input)) return false
  return (
    input.version === WORLD_SPEC_VERSION &&
    Array.isArray(input.states) &&
    Array.isArray(input.controls) &&
    Array.isArray(input.nodes) &&
    !('layers' in input)
  )
}

function validatePalette(raw: unknown, issues: ValidationIssue[]): Palette | undefined {
  if (!isRecord(raw)) {
    issues.push({ path: 'palette', message: 'palette 必须是对象' })
    return undefined
  }
  const out: Partial<Palette> = {}
  for (const key of PALETTE_KEYS) {
    const val = raw[key]
    if (!isHexColor(val)) {
      issues.push({ path: `palette.${key}`, message: '必须是合法的十六进制颜色（如 #102a38）' })
    } else {
      out[key] = val.trim()
    }
  }
  if (PALETTE_KEYS.some((k) => !out[k])) return undefined
  return out as Palette
}

function validateControl(raw: unknown, issues: ValidationIssue[]): RecipeControl | undefined {
  if (!isRecord(raw)) {
    issues.push({ path: 'control', message: 'control 必须是对象' })
    return undefined
  }
  const startIssues = issues.length
  if (!isInEnum<RecipeControlKind>(raw.kind, ALLOWED_RECIPE_CONTROL_KINDS)) {
    issues.push({
      path: 'control.kind',
      message: `control.kind 必须是 ${ALLOWED_RECIPE_CONTROL_KINDS.join(' / ')} 之一`,
    })
  }
  if (!isSafeString(raw.label, 1, 36)) {
    issues.push({ path: 'control.label', message: 'control.label 必填且为 1..36 位安全文本' })
  }
  if (!isSafeString(raw.stateLabel, 1, 24)) {
    issues.push({ path: 'control.stateLabel', message: 'control.stateLabel 必填且为 1..24 位安全文本' })
  }
  if (!isOptionalSafeString(raw.unit, 12)) {
    issues.push({ path: 'control.unit', message: 'control.unit 须为空字符串或 1..12 位安全文本' })
  }
  if (!isOptionalSafeString(raw.lowLabel, 16)) {
    issues.push({ path: 'control.lowLabel', message: 'control.lowLabel 须为空字符串或 1..16 位安全文本' })
  }
  if (!isOptionalSafeString(raw.highLabel, 16)) {
    issues.push({ path: 'control.highLabel', message: 'control.highLabel 须为空字符串或 1..16 位安全文本' })
  }

  const numKeys = ['min', 'max', 'step', 'initial'] as const
  for (const key of numKeys) {
    const v = raw[key]
    if (!isFiniteNumber(v) || v < ENGINE_LIMITS.minNumberValue || v > ENGINE_LIMITS.maxNumberValue) {
      issues.push({ path: `control.${key}`, message: `control.${key} 必须是合法范围内的有限数字` })
    }
  }

  if (issues.length > startIssues) return undefined

  const kind = raw.kind as RecipeControlKind
  const min = raw.min as number
  const max = raw.max as number
  const step = raw.step as number
  const initial = raw.initial as number

  if (kind === 'slider') {
    if (min >= max) {
      issues.push({ path: 'control', message: 'slider 必须满足 min < max' })
    }
    if (step <= 0 || step > max - min) {
      issues.push({ path: 'control.step', message: 'slider.step 必须 > 0 且 <= max - min' })
    }
    if (initial < min || initial > max) {
      issues.push({ path: 'control.initial', message: 'slider.initial 必须落在 [min, max] 范围内' })
    }
    if (min < max && step > 0 && step <= max - min) {
      const spanSteps = (max - min) / step
      if (!nearInteger(spanSteps, 1e-3)) {
        issues.push({
          path: 'control.step',
          message: 'slider 的 (max - min) 必须能被 step 整除，确保滑块可准确抵达最大与最小值',
        })
      }
    }
  } else if (kind === 'button') {
    if (min >= max) {
      issues.push({ path: 'control', message: 'button 计数循环必须满足 min < max' })
    }
    if (step <= 0) {
      issues.push({ path: 'control.step', message: 'button.step 必须 > 0' })
    }
    if (initial < min || initial > max) {
      issues.push({ path: 'control.initial', message: 'button.initial 必须落在 [min, max] 范围内' })
    }
    if (min < max && step > 0) {
      const totalSteps = (max - min) / step
      const roundedSteps = Math.round(totalSteps)
      if (
        !nearInteger(totalSteps, 1e-3) ||
        roundedSteps < RECIPE_LIMITS.minButtonSteps ||
        roundedSteps > RECIPE_LIMITS.maxButtonSteps
      ) {
        issues.push({
          path: 'control.max',
          message: `button 循环步数 (max - min) / step 必须为 ${RECIPE_LIMITS.minButtonSteps}..${RECIPE_LIMITS.maxButtonSteps} 的整数`,
        })
      }
      if (initial >= min && initial <= max && !nearInteger((initial - min) / step, 1e-3)) {
        issues.push({
          path: 'control.initial',
          message: 'button.initial 必须位于 min + k * step 步进格点上',
        })
      }
    }
  } else if (kind === 'toggle') {
    if (min !== 0 || max !== 1 || step !== 1) {
      issues.push({
        path: 'control',
        message: 'toggle 控件必须固定使用 min: 0, max: 1, step: 1',
      })
    }
    if (initial !== 0 && initial !== 1) {
      issues.push({
        path: 'control.initial',
        message: 'toggle.initial 只能为 0（关闭）或 1（开启）',
      })
    }
  }

  if (issues.length > startIssues) return undefined

  return {
    kind,
    label: (raw.label as string).trim(),
    stateLabel: (raw.stateLabel as string).trim(),
    unit: (raw.unit as string).trim(),
    min,
    max,
    step,
    initial,
    lowLabel: (raw.lowLabel as string).trim(),
    highLabel: (raw.highLabel as string).trim(),
  }
}

function validateNarratives(raw: unknown, issues: ValidationIssue[]): RecipeNarrative[] {
  if (
    !Array.isArray(raw) ||
    raw.length < RECIPE_LIMITS.minNarratives ||
    raw.length > RECIPE_LIMITS.maxNarratives
  ) {
    issues.push({
      path: 'narratives',
      message: `narratives 必须包含 ${RECIPE_LIMITS.minNarratives}..${RECIPE_LIMITS.maxNarratives} 条叙事阶段`,
    })
    return []
  }

  const out: RecipeNarrative[] = []
  const distinctThresholds = new Set<number>()
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    const np = `narratives[${i}]`
    if (!isRecord(item)) {
      issues.push({ path: np, message: '叙事项必须是对象' })
      continue
    }
    const before = issues.length
    if (!isFiniteNumber(item.threshold) || item.threshold < 0 || item.threshold > 1) {
      issues.push({ path: `${np}.threshold`, message: 'threshold 必须在 0..1 之间' })
    }
    if (!isSafeString(item.title, 1, 48)) {
      issues.push({ path: `${np}.title`, message: 'narratives.title 必填且为 1..48 位安全文本' })
    }
    if (!isSafeString(item.detail, 1, 140)) {
      issues.push({ path: `${np}.detail`, message: 'narratives.detail 必填且为 1..140 位安全文本' })
    }
    if (!isInEnum<NarrativeTone>(item.tone, ALLOWED_TONES)) {
      issues.push({ path: `${np}.tone`, message: `narratives.tone 必须是 ${ALLOWED_TONES.join(' / ')}` })
    }
    if (issues.length === before) {
      const th = roundNum(item.threshold as number, 3)
      distinctThresholds.add(th)
      out.push({
        threshold: th,
        title: (item.title as string).trim(),
        detail: (item.detail as string).trim(),
        tone: item.tone as NarrativeTone,
      })
    }
  }

  if (out.length === raw.length) {
    if (distinctThresholds.size < 2) {
      issues.push({
        path: 'narratives',
        message: 'narratives 至少需要 2 个不同的 threshold 阈值以在交互中切换文案',
      })
    }
    const hasHighThreshold = out.some((n) => n.threshold > 0 && n.threshold <= 1)
    if (!hasHighThreshold) {
      issues.push({
        path: 'narratives',
        message: 'narratives 至少需要一条 threshold > 0 的交互触发叙事',
      })
    }
  }

  return out
}

function validateLayer(
  raw: unknown,
  index: number,
  seenIds: Set<string>,
  issues: ValidationIssue[],
): RecipeLayer | undefined {
  const lp = `layers[${index}]`
  if (!isRecord(raw)) {
    issues.push({ path: lp, message: 'layer 必须是对象' })
    return undefined
  }
  const before = issues.length

  if (typeof raw.id !== 'string' || !ACTION_ID_RE.test(raw.id.trim())) {
    issues.push({ path: `${lp}.id`, message: 'layer.id 必须为字母开头的 1..32 位 ASCII 标识' })
  } else if (seenIds.has(raw.id.trim())) {
    issues.push({ path: `${lp}.id`, message: `重复的 layer.id: ${raw.id.trim()}` })
  } else {
    seenIds.add(raw.id.trim())
  }

  if (!isInEnum<RecipeShapeKind>(raw.shape, ALLOWED_RECIPE_SHAPES)) {
    issues.push({ path: `${lp}.shape`, message: `不允许的图层形状: ${String(raw.shape)}` })
  }

  if (!isFiniteNumber(raw.x) || raw.x < RECIPE_LIMITS.minCoordX || raw.x > RECIPE_LIMITS.maxCoordX) {
    issues.push({
      path: `${lp}.x`,
      message: `x 必须在 ${RECIPE_LIMITS.minCoordX}..${RECIPE_LIMITS.maxCoordX} 之间`,
    })
  }
  if (!isFiniteNumber(raw.y) || raw.y < RECIPE_LIMITS.minCoordY || raw.y > RECIPE_LIMITS.maxCoordY) {
    issues.push({
      path: `${lp}.y`,
      message: `y 必须在 ${RECIPE_LIMITS.minCoordY}..${RECIPE_LIMITS.maxCoordY} 之间`,
    })
  }
  if (!isFiniteNumber(raw.width)) {
    issues.push({ path: `${lp}.width`, message: 'width 必须是有限数字' })
  }
  if (!isFiniteNumber(raw.height)) {
    issues.push({ path: `${lp}.height`, message: 'height 必须是有限数字' })
  }

  if (!isAllowedPaint(raw.fill)) {
    issues.push({ path: `${lp}.fill`, message: 'fill 必须是 #RRGGBB、内置渐变 url(#grad-*) 或 none' })
  }
  const strokeRaw = typeof raw.stroke === 'string' ? raw.stroke.trim() : undefined
  if (strokeRaw === undefined || (strokeRaw !== '' && !isAllowedPaint(strokeRaw))) {
    issues.push({ path: `${lp}.stroke`, message: 'stroke 必须为空字符串、none、#RRGGBB 或内置渐变' })
  }
  // A state-bound opacity overrides the base value. A lamp may start dark
  // and still become visibly active as its independently checked effect runs.
  // In reveal mode the threshold owns the hidden state. A zero written by
  // the model means initially hidden, so it must be fully painted once revealed.
  const baseOpacity = raw.effect === 'reveal' && raw.opacity === 0 ? 1 : raw.opacity
  const minOpacity = raw.effect === 'opacity' ? 0 : 0.05
  if (!isFiniteNumber(baseOpacity) || baseOpacity < minOpacity || baseOpacity > 1) {
    issues.push({ path: `${lp}.opacity`, message: `opacity 必须在 ${minOpacity}..1 之间` })
  }
  if (!isInEnum<NodeGlow>(raw.glow, ALLOWED_GLOWS)) {
    issues.push({ path: `${lp}.glow`, message: 'glow 不在允许白名单内' })
  }
  if (!isInEnum<NodeMotion>(raw.motion, ALLOWED_MOTIONS)) {
    issues.push({ path: `${lp}.motion`, message: 'motion 不在允许白名单内' })
  }
  if (!isOptionalSafeString(raw.text, 48)) {
    issues.push({ path: `${lp}.text`, message: 'text 包含非法字符或超过 48 字' })
  }
  if (!isInEnum<RecipeEffectKind>(raw.effect, ALLOWED_RECIPE_EFFECTS)) {
    issues.push({ path: `${lp}.effect`, message: `不允许的语义效果: ${String(raw.effect)}` })
  }
  if (!isFiniteNumber(raw.effectFrom)) {
    issues.push({ path: `${lp}.effectFrom`, message: 'effectFrom 必须是有限数字' })
  }
  if (!isFiniteNumber(raw.effectTo)) {
    issues.push({ path: `${lp}.effectTo`, message: 'effectTo 必须是有限数字' })
  }
  if (!isFiniteNumber(raw.threshold)) {
    issues.push({ path: `${lp}.threshold`, message: 'threshold 必须是有限数字' })
  }
  if (typeof raw.activeFill !== 'string') {
    issues.push({ path: `${lp}.activeFill`, message: 'activeFill 必须是字符串' })
  }

  if (issues.length > before) return undefined

  const shape = raw.shape as RecipeShapeKind
  const x = raw.x as number
  const y = raw.y as number
  const width = raw.width as number
  const height = raw.height as number
  const fill = (raw.fill as string).trim()
  const stroke = strokeRaw!
  const text = (raw.text as string).trim()
  const effect = raw.effect as RecipeEffectKind
  const effectFrom = raw.effectFrom as number
  const effectTo = raw.effectTo as number
  const threshold = raw.threshold as number
  const activeFill = (raw.activeFill as string).trim()

  // Shape-specific geometry, sign, bounds & visibility checks
  if (shape === 'line') {
    if (
      Math.abs(width) > RECIPE_STAGE_WIDTH ||
      Math.abs(height) > RECIPE_STAGE_HEIGHT ||
      Math.hypot(width, height) < 8
    ) {
      issues.push({
        path: lp,
        message: 'line 线段长度必须 >= 8 且端点偏移不得超出舞台尺寸',
      })
    }
    const x2 = x + width
    const y2 = y + height
    if (
      x2 < RECIPE_LIMITS.minCoordX ||
      x2 > RECIPE_LIMITS.maxCoordX ||
      y2 < RECIPE_LIMITS.minCoordY ||
      y2 > RECIPE_LIMITS.maxCoordY
    ) {
      issues.push({ path: lp, message: 'line 终点超出允许舞台边界' })
    } else if (
      !overlapsStage(Math.min(x, x2), Math.min(y, y2), Math.max(x, x2) + 1, Math.max(y, y2) + 1)
    ) {
      issues.push({ path: lp, message: 'line 必须落在可见舞台区域内' })
    }
  } else if (shape === 'text') {
    if (!isSafeString(text, 1, 48)) {
      issues.push({ path: `${lp}.text`, message: 'text 图层必须提供 1..48 字的安全文本内容' })
    }
    if (height < 10 || height > 40) {
      issues.push({ path: `${lp}.height`, message: 'text 图层的字号 height 必须在 10..40 之间' })
    }
    if (width < 0 || width > RECIPE_STAGE_WIDTH) {
      issues.push({ path: `${lp}.width`, message: 'text 图层的 width 必须在 0..640 之间' })
    }
    if (x < 12 || x > RECIPE_STAGE_WIDTH - 12 || y < 14 || y > RECIPE_STAGE_HEIGHT - 6) {
      issues.push({ path: lp, message: 'text 图层位置必须在可见舞台安全区内' })
    }
    if (!isHexColor(fill)) {
      issues.push({ path: `${lp}.fill`, message: 'text 图层的 fill 必须是合法 #RRGGBB 颜色' })
    }
  } else {
    if (
      width < 4 ||
      width > RECIPE_LIMITS.maxShapeWidth ||
      height < 4 ||
      height > RECIPE_LIMITS.maxShapeHeight
    ) {
      issues.push({
        path: lp,
        message: `${shape} 的 width 和 height 必须为正数且在 4..${RECIPE_LIMITS.maxShapeWidth} 之间`,
      })
    } else if (!overlapsStage(x, y, x + width, y + height)) {
      issues.push({ path: lp, message: `${shape} 位于舞台之外，必须与可见区域 [0..640, 0..390] 重叠` })
    }
  }

  // Visible paint checks
  const isStrokePrimary = shape === 'line' || shape === 'ring'
  const effectiveStroke = stroke !== '' && stroke !== 'none' ? stroke : fill
  if (isStrokePrimary) {
    if (effectiveStroke === 'none' || !isAllowedPaint(effectiveStroke)) {
      issues.push({ path: `${lp}.stroke`, message: `${shape} 必须具有可见的描边或填充颜色` })
    }
  } else if (shape !== 'text') {
    const hasFill = fill !== 'none'
    const hasStroke = stroke !== '' && stroke !== 'none'
    if (!hasFill && !hasStroke) {
      issues.push({ path: lp, message: '图元的 fill 与 stroke 不能同时为 none/空' })
    }
  }

  // Semantic effect parameter checks
  switch (effect) {
    case 'none':
      break
    case 'opacity':
      if (effectFrom < 0 || effectFrom > 1 || effectTo < 0 || effectTo > 1) {
        issues.push({ path: lp, message: 'opacity 效果的 effectFrom 与 effectTo 必须在 0..1 之间' })
      } else if (Math.abs(effectTo - effectFrom) < 0.15) {
        issues.push({
          path: lp,
          message: 'opacity 效果的 |effectTo - effectFrom| 必须 >= 0.15 以产生明显变化',
        })
      }
      break
    case 'shiftX':
      if (effectFrom < -320 || effectFrom > 320 || effectTo < -320 || effectTo > 320) {
        issues.push({ path: lp, message: 'shiftX 效果的位移必须在 -320..320 之间' })
      } else if (Math.abs(effectTo - effectFrom) < 8) {
        issues.push({ path: lp, message: 'shiftX 效果的位移跨度必须 >= 8 像素' })
      }
      break
    case 'shiftY':
      if (effectFrom < -240 || effectFrom > 240 || effectTo < -240 || effectTo > 240) {
        issues.push({ path: lp, message: 'shiftY 效果的位移必须在 -240..240 之间' })
      } else if (Math.abs(effectTo - effectFrom) < 8) {
        issues.push({ path: lp, message: 'shiftY 效果的位移跨度必须 >= 8 像素' })
      }
      break
    case 'rotate':
      if (effectFrom < -360 || effectFrom > 360 || effectTo < -360 || effectTo > 360) {
        issues.push({ path: lp, message: 'rotate 效果的角度必须在 -360..360 之间' })
      } else if (Math.abs(effectTo - effectFrom) < 8) {
        issues.push({ path: lp, message: 'rotate 效果的角度跨度必须 >= 8 度' })
      }
      break
    case 'scale':
      if (effectFrom < 0.25 || effectFrom > 2.5 || effectTo < 0.25 || effectTo > 2.5) {
        issues.push({ path: lp, message: 'scale 效果的缩放倍率必须在 0.25..2.5 之间' })
      } else if (Math.abs(effectTo - effectFrom) < 0.1) {
        issues.push({ path: lp, message: 'scale 效果的缩放差值必须 >= 0.1' })
      }
      break
    case 'reveal':
      if (threshold < 0.05 || threshold > 1) {
        issues.push({ path: `${lp}.threshold`, message: 'reveal 效果的 threshold 必须在 0.05..1 之间' })
      }
      break
    case 'hide':
      if (threshold < 0 || threshold > 0.95) {
        issues.push({ path: `${lp}.threshold`, message: 'hide 效果的 threshold 必须在 0..0.95 之间' })
      }
      break
    case 'tint': {
      if (threshold < 0.05 || threshold > 1) {
        issues.push({ path: `${lp}.threshold`, message: 'tint 效果的 threshold 必须在 0.05..1 之间' })
      }
      if (!isHexColor(activeFill)) {
        issues.push({ path: `${lp}.activeFill`, message: 'tint 效果必须提供合法的 #RRGGBB activeFill' })
      } else {
        const basePaint = isStrokePrimary ? effectiveStroke : fill
        if (activeFill.toLowerCase() === basePaint.toLowerCase()) {
          issues.push({
            path: `${lp}.activeFill`,
            message: 'tint 效果的 activeFill 必须与基础颜色不同以形成可观测变化',
          })
        }
      }
      break
    }
  }

  if (issues.length > before) return undefined

  return {
    id: (raw.id as string).trim(),
    shape,
    x: roundNum(x),
    y: roundNum(y),
    width: roundNum(width),
    height: roundNum(height),
    fill,
    stroke,
    opacity: roundNum(baseOpacity as number, 3),
    glow: raw.glow as NodeGlow,
    motion: raw.motion as NodeMotion,
    text,
    effect,
    effectFrom: roundNum(effectFrom, 3),
    effectTo: roundNum(effectTo, 3),
    threshold: roundNum(threshold, 3),
    activeFill,
  }
}

export function validateWorldRecipe(input: unknown): ValidationResult<WorldRecipe> {
  const issues: ValidationIssue[] = []
  if (!isRecord(input)) {
    return { ok: false, issues: [{ path: '$', message: 'WorldRecipe 必须是 JSON 对象' }] }
  }

  let byteLength = 0
  try {
    byteLength = new TextEncoder().encode(JSON.stringify(input)).length
  } catch {
    return { ok: false, issues: [{ path: '$', message: 'WorldRecipe 无法序列化为 JSON' }] }
  }
  if (byteLength > RECIPE_LIMITS.maxRecipeBytes) {
    return {
      ok: false,
      issues: [
        {
          path: '$',
          message: `WorldRecipe 体积 ${byteLength} 字节超过上限 ${RECIPE_LIMITS.maxRecipeBytes}`,
        },
      ],
    }
  }

  if (!isSafeString(input.title, 1, 48)) {
    issues.push({ path: 'title', message: 'title 必填且为 1..48 位安全文本' })
  }
  if (!isSafeString(input.summary, 4, 160)) {
    issues.push({ path: 'summary', message: 'summary 必填且为 4..160 位安全文本' })
  }
  if (!isSafeString(input.caption, 2, 64)) {
    issues.push({ path: 'caption', message: 'caption 必填且为 2..64 位安全文本' })
  }
  if (!isInEnum<Atmosphere>(input.atmosphere, ALLOWED_ATMOSPHERES)) {
    issues.push({
      path: 'atmosphere',
      message: `atmosphere 必须属于 ${ALLOWED_ATMOSPHERES.join(', ')}`,
    })
  }

  const palette = validatePalette(input.palette, issues)
  const control = validateControl(input.control, issues)
  const narratives = validateNarratives(input.narratives, issues)

  const layers: RecipeLayer[] = []
  const seenIds = new Set<string>()
  if (
    !Array.isArray(input.layers) ||
    input.layers.length < RECIPE_LIMITS.minLayers ||
    input.layers.length > RECIPE_LIMITS.maxLayers
  ) {
    issues.push({
      path: 'layers',
      message: `layers 必须包含 ${RECIPE_LIMITS.minLayers}..${RECIPE_LIMITS.maxLayers} 个场景图层`,
    })
  } else {
    for (let i = 0; i < input.layers.length; i++) {
      const layer = validateLayer(input.layers[i], i, seenIds, issues)
      if (layer) layers.push(layer)
    }

    const activeVisualCount = layers.filter(
      (layer) => layer.effect !== 'none' && layer.shape !== 'text',
    ).length
    if (activeVisualCount < RECIPE_LIMITS.minActiveVisualLayers) {
      issues.push({
        path: 'layers',
        message: `至少需要 ${RECIPE_LIMITS.minActiveVisualLayers} 个非文字图元绑定非 none 的语义交互效果（当前仅 ${activeVisualCount} 个）`,
      })
    }
  }

  if (issues.length > 0 || !palette || !control) {
    return { ok: false, issues }
  }

  return {
    ok: true,
    value: {
      title: (input.title as string).trim(),
      summary: (input.summary as string).trim(),
      caption: (input.caption as string).trim(),
      atmosphere: input.atmosphere as Atmosphere,
      palette,
      control,
      narratives,
      layers,
    },
    issues: [],
  }
}

function buildLayerBinding(layer: RecipeLayer, cx: number, cy: number): NodeBinding | undefined {
  const isStrokePrimary = layer.shape === 'line' || layer.shape === 'ring'
  switch (layer.effect) {
    case 'none':
      return undefined
    case 'opacity':
      return {
        opacity: {
          op: 'lerp',
          t: { op: 'var', ref: 'progress' },
          from: layer.effectFrom,
          to: layer.effectTo,
        },
      }
    case 'shiftX':
      return {
        translateX: {
          op: 'lerp',
          t: { op: 'var', ref: 'progress' },
          from: layer.effectFrom,
          to: layer.effectTo,
        },
      }
    case 'shiftY':
      return {
        translateY: {
          op: 'lerp',
          t: { op: 'var', ref: 'progress' },
          from: layer.effectFrom,
          to: layer.effectTo,
        },
      }
    case 'rotate':
      return {
        rotate: {
          op: 'lerp',
          t: { op: 'var', ref: 'progress' },
          from: layer.effectFrom,
          to: layer.effectTo,
        },
        rotateOrigin: [cx, cy],
      }
    case 'scale':
      return {
        scale: {
          op: 'lerp',
          t: { op: 'var', ref: 'progress' },
          from: layer.effectFrom,
          to: layer.effectTo,
        },
        scaleOrigin: [cx, cy],
      }
    case 'reveal':
      return {
        visibleWhen: { op: 'gte', ref: 'progress', value: layer.threshold },
      }
    case 'hide':
      return {
        visibleWhen: { op: 'lte', ref: 'progress', value: layer.threshold },
      }
    case 'tint':
      return {
        fillWhen: [
          isStrokePrimary
            ? {
                when: { op: 'gte', ref: 'progress', value: layer.threshold },
                fill: 'none',
                stroke: layer.activeFill,
                glow: layer.glow !== 'none' ? layer.glow : 'warm',
              }
            : {
                when: { op: 'gte', ref: 'progress', value: layer.threshold },
                fill: layer.activeFill,
                glow: layer.glow !== 'none' ? layer.glow : 'warm',
              },
        ],
      }
  }
}

function compileLayerToNode(layer: RecipeLayer): SceneNode {
  const { x, y, width, height } = layer
  const cx = layer.shape === 'text' ? roundNum(x) : roundNum(x + width / 2)
  const cy = layer.shape === 'text' ? roundNum(y) : roundNum(y + height / 2)
  const bind = buildLayerBinding(layer, cx, cy)
  const hasExplicitStroke = layer.stroke !== '' && layer.stroke !== 'none'
  const isStrokePrimary = layer.shape === 'line' || layer.shape === 'ring'
  const effectiveStroke = hasExplicitStroke ? layer.stroke : layer.fill

  const common = {
    id: layer.id,
    opacity: layer.opacity,
    ...(layer.glow !== 'none' ? { glow: layer.glow } : {}),
    ...(layer.motion !== 'none' ? { motion: layer.motion } : {}),
    ...(bind ? { bind } : {}),
  }

  switch (layer.shape) {
    case 'rect':
      return {
        ...common,
        kind: 'rect',
        x,
        y,
        width,
        height,
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    case 'roundedRect': {
      const r = roundNum(clamp(Math.min(width, height) * 0.22, 2, 24))
      return {
        ...common,
        kind: 'rect',
        x,
        y,
        width,
        height,
        rx: r,
        ry: r,
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    }
    case 'circle':
      return {
        ...common,
        kind: 'circle',
        cx,
        cy,
        r: roundNum(Math.max(2, Math.min(width, height) / 2)),
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    case 'ellipse':
      return {
        ...common,
        kind: 'ellipse',
        cx,
        cy,
        rx: roundNum(Math.max(2, width / 2)),
        ry: roundNum(Math.max(2, height / 2)),
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    case 'ring': {
      const radius = roundNum(Math.max(2, Math.min(width, height) / 2))
      const sw = roundNum(clamp(radius * 0.14, 2, 10))
      return {
        ...common,
        kind: 'circle',
        cx,
        cy,
        r: radius,
        fill: 'none',
        stroke: effectiveStroke,
        strokeWidth: sw,
      }
    }
    case 'triangle':
      return {
        ...common,
        kind: 'polygon',
        points: [
          [cx, y],
          [roundNum(x + width), roundNum(y + height)],
          [x, roundNum(y + height)],
        ],
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    case 'diamond':
      return {
        ...common,
        kind: 'polygon',
        points: [
          [cx, y],
          [roundNum(x + width), cy],
          [cx, roundNum(y + height)],
          [x, cy],
        ],
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    case 'arch': {
      const xRight = roundNum(x + width)
      const yBottom = roundNum(y + height)
      return {
        ...common,
        kind: 'path',
        d: `M ${x} ${yBottom} C ${x} ${y} ${xRight} ${y} ${xRight} ${yBottom} Z`,
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    }
    case 'wave': {
      const yCrest = roundNum(y + height * 0.28)
      const xQuarter = roundNum(x + width * 0.25)
      const xMid = roundNum(x + width * 0.5)
      const xRight = roundNum(x + width)
      const yBottom = roundNum(y + height)
      return {
        ...common,
        kind: 'path',
        d: `M ${x} ${yCrest} Q ${xQuarter} ${y} ${xMid} ${yCrest} T ${xRight} ${yCrest} L ${xRight} ${yBottom} L ${x} ${yBottom} Z`,
        fill: layer.fill,
        ...(hasExplicitStroke ? { stroke: layer.stroke, strokeWidth: 2 } : {}),
      }
    }
    case 'line':
      return {
        ...common,
        kind: 'line',
        x1: x,
        y1: y,
        x2: roundNum(x + width),
        y2: roundNum(y + height),
        fill: 'none',
        stroke: isStrokePrimary ? effectiveStroke : layer.fill,
        strokeWidth: 3,
      }
    case 'text':
      return {
        ...common,
        kind: 'text',
        x,
        y,
        text: layer.text,
        size: roundNum(height, 1),
        anchor: 'middle',
        weight: 'bold',
        fill: layer.fill,
      }
  }
}

function buildStateControlsRulesProbes(control: RecipeControl): {
  states: StateVarDef[]
  derived: DerivedVarDef[]
  controls: ControlDef[]
  rules: EventRule[]
  metrics: MetricDef[]
  probes: TraceProbe[]
} {
  if (control.kind === 'slider') {
    const states: StateVarDef[] = [
      {
        id: 'primaryValue',
        label: control.stateLabel,
        type: 'number',
        min: control.min,
        max: control.max,
        step: control.step,
        initial: control.initial,
        ...(control.unit ? { unit: control.unit } : {}),
      },
    ]
    const derived: DerivedVarDef[] = [
      {
        id: 'progress',
        label: '交互进度',
        expr: {
          op: 'norm',
          value: { op: 'var', ref: 'primaryValue' },
          min: control.min,
          max: control.max,
        },
      },
    ]
    const controls: ControlDef[] = [
      {
        id: 'primary-slider',
        kind: 'slider',
        label: control.label,
        primary: true,
        stateId: 'primaryValue',
        ...(control.lowLabel ? { minLabel: control.lowLabel } : {}),
        ...(control.highLabel ? { maxLabel: control.highLabel } : {}),
        shortcutHint: '← / →',
      },
    ]
    const metrics: MetricDef[] = [
      {
        id: 'm-primary',
        label: control.stateLabel,
        ref: 'primaryValue',
        ...(control.unit ? { unit: control.unit } : {}),
        maxDisplay: control.max,
      },
    ]
    const stepCount = Math.round((control.max - control.min) / control.step)
    const midVal = roundNum(control.min + Math.round(stepCount / 2) * control.step, 4)
    const probes: TraceProbe[] = [
      {
        id: 'probe-min',
        label: `${control.label}调至下限`,
        steps: [{ type: 'slider', controlId: 'primary-slider', value: control.min }],
        expect: { op: 'eq', ref: 'progress', value: 0 },
      },
      {
        id: 'probe-mid',
        label: `${control.label}调至中段`,
        steps: [{ type: 'slider', controlId: 'primary-slider', value: midVal }],
        expect: { op: 'eq', ref: 'primaryValue', value: midVal },
      },
      {
        id: 'probe-max',
        label: `${control.label}调至上限`,
        steps: [{ type: 'slider', controlId: 'primary-slider', value: control.max }],
        expect: { op: 'eq', ref: 'progress', value: 1 },
      },
    ]
    return { states, derived, controls, rules: [], metrics, probes }
  }

  if (control.kind === 'button') {
    const states: StateVarDef[] = [
      {
        id: 'primaryValue',
        label: control.stateLabel,
        type: 'number',
        min: control.min,
        max: control.max,
        step: control.step,
        initial: control.initial,
        ...(control.unit ? { unit: control.unit } : {}),
      },
      {
        id: 'cycleCount',
        label: '循环轮次',
        type: 'number',
        min: 0,
        max: 99,
        step: 1,
        initial: 0,
      },
    ]
    const derived: DerivedVarDef[] = [
      {
        id: 'progress',
        label: '交互进度',
        expr: {
          op: 'norm',
          value: { op: 'var', ref: 'primaryValue' },
          min: control.min,
          max: control.max,
        },
      },
    ]
    const controls: ControlDef[] = [
      {
        id: 'primary-action',
        kind: 'button',
        label: control.label,
        primary: true,
        actionId: 'primary-action',
        shortcutHint: 'Space / Enter',
      },
    ]
    const rules: EventRule[] = [
      {
        id: 'rule-reset-cycle',
        on: 'primary-action',
        when: { op: 'gte', ref: 'primaryValue', value: control.max },
        effects: [
          { op: 'set', target: 'primaryValue', value: control.min },
          { op: 'add', target: 'cycleCount', amount: 1 },
        ],
        stop: true,
      },
      {
        id: 'rule-step-forward',
        on: 'primary-action',
        effects: [{ op: 'add', target: 'primaryValue', amount: control.step }],
      },
    ]
    const metrics: MetricDef[] = [
      {
        id: 'm-primary',
        label: control.stateLabel,
        ref: 'primaryValue',
        ...(control.unit ? { unit: control.unit } : {}),
        maxDisplay: control.max,
      },
      {
        id: 'm-cycles',
        label: '轮次',
        ref: 'cycleCount',
      },
    ]

    const repeatPress = (count: number): TraceStep[] =>
      Array.from({ length: count }, () => ({ type: 'button', controlId: 'primary-action' }))
    const stepsToMax = Math.round((control.max - control.initial) / control.step)
    const probes: TraceProbe[] =
      stepsToMax > 0
        ? [
            {
              id: 'probe-reach-threshold',
              label: `连续触发 ${stepsToMax} 次抵达阈值`,
              steps: repeatPress(stepsToMax),
              expect: { op: 'eq', ref: 'primaryValue', value: roundNum(control.max, 4) },
            },
            {
              id: 'probe-reset-cycle',
              label: `第 ${stepsToMax + 1} 次触发归零循环`,
              steps: repeatPress(stepsToMax + 1),
              expect: {
                op: 'and',
                args: [
                  { op: 'eq', ref: 'primaryValue', value: roundNum(control.min, 4) },
                  { op: 'eq', ref: 'cycleCount', value: 1 },
                ],
              },
            },
          ]
        : [
            {
              id: 'probe-reset-from-max',
              label: '首次触发归零重置',
              steps: repeatPress(1),
              expect: {
                op: 'and',
                args: [
                  { op: 'eq', ref: 'primaryValue', value: roundNum(control.min, 4) },
                  { op: 'eq', ref: 'cycleCount', value: 1 },
                ],
              },
            },
            {
              id: 'probe-step-after-reset',
              label: '再次触发步进递增',
              steps: repeatPress(2),
              expect: {
                op: 'eq',
                ref: 'primaryValue',
                value: roundNum(control.min + control.step, 4),
              },
            },
          ]

    return { states, derived, controls, rules, metrics, probes }
  }

  // toggle
  const states: StateVarDef[] = [
    {
      id: 'primaryActive',
      label: control.stateLabel,
      type: 'boolean',
      initial: control.initial >= 1,
    },
  ]
  const derived: DerivedVarDef[] = [
    {
      id: 'progress',
      label: '交互进度',
      expr: {
        op: 'if',
        when: { op: 'eq', ref: 'primaryActive', value: true },
        then: { op: 'const', value: 1 },
        else: { op: 'const', value: 0 },
      },
    },
  ]
  const controls: ControlDef[] = [
    {
      id: 'primary-toggle',
      kind: 'toggle',
      label: control.label,
      primary: true,
      stateId: 'primaryActive',
      ...(control.highLabel ? { onLabel: control.highLabel } : {}),
      ...(control.lowLabel ? { offLabel: control.lowLabel } : {}),
      shortcutHint: 'Space',
    },
  ]
  const metrics: MetricDef[] = [
    {
      id: 'm-primary',
      label: control.stateLabel,
      ref: 'primaryActive',
    },
  ]
  const probes: TraceProbe[] = [
    {
      id: 'probe-toggle-on',
      label: `开启${control.label}`,
      steps: [{ type: 'toggle', controlId: 'primary-toggle', value: true }],
      expect: {
        op: 'and',
        args: [
          { op: 'eq', ref: 'primaryActive', value: true },
          { op: 'eq', ref: 'progress', value: 1 },
        ],
      },
    },
    {
      id: 'probe-toggle-off',
      label: `关闭${control.label}`,
      steps: [{ type: 'toggle', controlId: 'primary-toggle', value: false }],
      expect: {
        op: 'and',
        args: [
          { op: 'eq', ref: 'primaryActive', value: false },
          { op: 'eq', ref: 'progress', value: 0 },
        ],
      },
    },
  ]
  return { states, derived, controls, rules: [], metrics, probes }
}

function compileNarratives(narratives: RecipeNarrative[]): NarrativeRule[] {
  const sorted = [...narratives].sort((a, b) => b.threshold - a.threshold)
  return sorted.map((item, idx) => {
    const isFallback = idx === sorted.length - 1
    return {
      id: `nar-${idx}`,
      ...(!isFallback
        ? { when: { op: 'gte' as const, ref: 'progress', value: item.threshold } }
        : {}),
      title: item.title,
      detail: item.detail,
      tone: item.tone,
    }
  })
}

export function compileRecipeToWorldSpec(input: unknown): RecipeCompileResult {
  const validated = validateWorldRecipe(input)
  if (!validated.ok || !validated.value) {
    return { ok: false, issues: validated.issues }
  }

  const recipe = validated.value
  const { states, derived, controls, rules, metrics, probes } = buildStateControlsRulesProbes(
    recipe.control,
  )
  const narratives = compileNarratives(recipe.narratives)
  const nodes = recipe.layers.map(compileLayerToNode)

  const spec: WorldSpec = {
    version: WORLD_SPEC_VERSION,
    id: makeWorldSlug(recipe),
    title: recipe.title,
    summary: recipe.summary,
    atmosphere: recipe.atmosphere,
    palette: recipe.palette,
    stage: {
      width: RECIPE_STAGE_WIDTH,
      height: RECIPE_STAGE_HEIGHT,
      caption: recipe.caption,
    },
    states,
    derived,
    controls,
    rules,
    narratives,
    metrics,
    nodes,
    probes,
  }

  return { ok: true, recipe, spec, issues: [] }
}
