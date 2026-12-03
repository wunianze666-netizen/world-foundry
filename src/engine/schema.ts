export const WORLD_SPEC_VERSION = 1 as const

export const ENGINE_LIMITS = {
  maxSpecBytes: 48_000,
  maxHtmlBytes: 120_000,
  maxStates: 12,
  maxDerived: 16,
  maxControls: 6,
  maxRules: 24,
  maxEffectsPerRule: 8,
  maxNarratives: 12,
  maxMetrics: 4,
  maxNodes: 64,
  maxNodeDepth: 3,
  maxProbes: 8,
  maxStepsPerProbe: 12,
  maxExprDepth: 6,
  maxExprNodes: 24,
  maxConditionDepth: 4,
  maxConditionNodes: 16,
  maxPathLength: 600,
  maxPolygonPoints: 24,
  maxFillWhen: 4,
  minStageWidth: 400,
  maxStageWidth: 960,
  minStageHeight: 260,
  maxStageHeight: 640,
  minNumberValue: -10_000,
  maxNumberValue: 10_000,
} as const

export const ALLOWED_ATMOSPHERES = [
  'coastal',
  'nocturne',
  'botanical',
  'workshop',
  'celestial',
  'paper',
] as const
export type Atmosphere = (typeof ALLOWED_ATMOSPHERES)[number]

export const ALLOWED_NODE_KINDS = [
  'rect',
  'circle',
  'ellipse',
  'line',
  'polygon',
  'path',
  'text',
  'group',
] as const
export type SceneNodeKind = (typeof ALLOWED_NODE_KINDS)[number]

export const ALLOWED_GLOWS = ['none', 'soft', 'warm', 'cyan', 'gold'] as const
export type NodeGlow = (typeof ALLOWED_GLOWS)[number]

export const ALLOWED_MOTIONS = [
  'none',
  'bob',
  'sway',
  'twinkle',
  'float',
  'pulse',
  'drift',
] as const
export type NodeMotion = (typeof ALLOWED_MOTIONS)[number]

export const ALLOWED_TONES = ['calm', 'active', 'highlight', 'warn'] as const
export type NarrativeTone = (typeof ALLOWED_TONES)[number]

export const ALLOWED_GRADIENT_IDS = [
  'url(#grad-sky)',
  'url(#grad-surface)',
  'url(#grad-accent)',
  'url(#grad-glow)',
] as const

export interface Palette {
  skyTop: string
  skyBottom: string
  surface: string
  accent: string
  accentSoft: string
  ink: string
  panel: string
}

export interface StageConfig {
  width: number
  height: number
  caption?: string
}

export interface NumberStateVar {
  id: string
  label: string
  type: 'number'
  min: number
  max: number
  step: number
  initial: number
  unit?: string
}

export interface BooleanStateVar {
  id: string
  label: string
  type: 'boolean'
  initial: boolean
}

export type StateVarDef = NumberStateVar | BooleanStateVar

export type Condition =
  | { op: 'eq'; ref: string; value: number | boolean }
  | { op: 'neq'; ref: string; value: number | boolean }
  | { op: 'gt'; ref: string; value: number }
  | { op: 'gte'; ref: string; value: number }
  | { op: 'lt'; ref: string; value: number }
  | { op: 'lte'; ref: string; value: number }
  | { op: 'between'; ref: string; min: number; max: number }
  | { op: 'and'; args: Condition[] }
  | { op: 'or'; args: Condition[] }
  | { op: 'not'; arg: Condition }

export type Expr =
  | { op: 'const'; value: number }
  | { op: 'var'; ref: string }
  | { op: 'add'; args: Expr[] }
  | { op: 'sub'; left: Expr; right: Expr }
  | { op: 'mul'; args: Expr[] }
  | { op: 'div'; left: Expr; right: Expr; fallback?: number }
  | { op: 'mod'; left: Expr; right: Expr }
  | { op: 'clamp'; value: Expr; min: number; max: number }
  | { op: 'lerp'; t: Expr; from: number; to: number }
  | { op: 'norm'; value: Expr; min: number; max: number }
  | { op: 'abs'; value: Expr }
  | { op: 'round'; value: Expr; decimals?: number }
  | { op: 'wave'; value: Expr; period: number; amplitude?: number; phase?: number }
  | { op: 'if'; when: Condition; then: Expr; else: Expr }

export interface DerivedVarDef {
  id: string
  label: string
  expr: Expr
  unit?: string
}

export interface SliderControlDef {
  id: string
  kind: 'slider'
  label: string
  primary?: boolean
  stateId: string
  minLabel?: string
  maxLabel?: string
  shortcutHint?: string
}

export interface ButtonControlDef {
  id: string
  kind: 'button'
  label: string
  primary?: boolean
  actionId: string
  shortcutHint?: string
}

export interface ToggleControlDef {
  id: string
  kind: 'toggle'
  label: string
  primary?: boolean
  stateId: string
  onLabel?: string
  offLabel?: string
  shortcutHint?: string
}

export type ControlDef = SliderControlDef | ButtonControlDef | ToggleControlDef

export type Mutation =
  | { op: 'set'; target: string; value: number | boolean }
  | { op: 'setExpr'; target: string; expr: Expr }
  | { op: 'add'; target: string; amount: number; wrap?: boolean }
  | { op: 'toggle'; target: string }
  | { op: 'reset'; target?: string }

export interface EventRule {
  id: string
  on: string
  when?: Condition
  effects: Mutation[]
  stop?: boolean
}

export interface NarrativeRule {
  id: string
  when?: Condition
  title: string
  detail: string
  tone?: NarrativeTone
}

export interface MetricDef {
  id: string
  label: string
  ref: string
  unit?: string
  maxDisplay?: number
}

export interface FillWhenRule {
  when: Condition
  fill: string
  stroke?: string
  glow?: NodeGlow
}

export interface NodeBinding {
  visibleWhen?: Condition
  opacity?: Expr
  translateX?: Expr
  translateY?: Expr
  rotate?: Expr
  rotateOrigin?: [number, number]
  scale?: Expr
  scaleOrigin?: [number, number]
  fillWhen?: FillWhenRule[]
}

export interface BaseSceneNode {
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
}

export interface RectNode extends BaseSceneNode {
  kind: 'rect'
  x: number
  y: number
  width: number
  height: number
  rx?: number
  ry?: number
}

export interface CircleNode extends BaseSceneNode {
  kind: 'circle'
  cx: number
  cy: number
  r: number
}

export interface EllipseNode extends BaseSceneNode {
  kind: 'ellipse'
  cx: number
  cy: number
  rx: number
  ry: number
}

export interface LineNode extends BaseSceneNode {
  kind: 'line'
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface PolygonNode extends BaseSceneNode {
  kind: 'polygon'
  points: [number, number][]
}

export interface PathNode extends BaseSceneNode {
  kind: 'path'
  d: string
}

export interface TextNode extends BaseSceneNode {
  kind: 'text'
  x: number
  y: number
  text: string
  size: number
  anchor?: 'start' | 'middle' | 'end'
  weight?: 'normal' | 'bold'
}

export interface GroupNode extends BaseSceneNode {
  kind: 'group'
  children: SceneNode[]
}

export type SceneNode =
  | RectNode
  | CircleNode
  | EllipseNode
  | LineNode
  | PolygonNode
  | PathNode
  | TextNode
  | GroupNode

export type TraceStep =
  | { type: 'slider'; controlId: string; value: number }
  | { type: 'button'; controlId: string }
  | { type: 'toggle'; controlId: string; value?: boolean }
  | { type: 'action'; actionId: string }

export interface TraceProbe {
  id: string
  label: string
  steps: TraceStep[]
  expect: Condition
}

export interface WorldSpec {
  version: typeof WORLD_SPEC_VERSION
  id: string
  title: string
  summary: string
  atmosphere: Atmosphere
  palette: Palette
  stage: StageConfig
  states: StateVarDef[]
  derived?: DerivedVarDef[]
  controls: ControlDef[]
  rules: EventRule[]
  narratives: NarrativeRule[]
  metrics?: MetricDef[]
  nodes: SceneNode[]
  probes?: TraceProbe[]
}

export interface WorldPlan {
  title: string
  summary: string
  atmosphere: Atmosphere
  palette: Palette
  primaryMechanic: string
  controlsPlan: string[]
  visualLayers: string[]
  verificationGoals: string[]
}
