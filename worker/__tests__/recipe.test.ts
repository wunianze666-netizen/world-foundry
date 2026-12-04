import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Ai, D1Database } from '@cloudflare/workers-types'
import { describe, expect, it } from 'vitest'
import type { Project } from '../../src/contract'
import type { WorldPlan } from '../../src/engine/schema'
import {
  applyTraceStep,
  createInitialState,
  evaluateSceneVisuals,
  evaluateSnapshot,
  runTrace,
} from '../../src/engine/simulator'
import { verifyWorld } from '../../src/engine/verify'
import { handleApiRequest } from '../app'
import {
  compileRecipeToWorldSpec,
  RECIPE_SCHEMA,
  validateWorldRecipe,
  type WorldRecipe,
} from '../recipe'
import type { Env } from '../types'

const MIGRATION_SQL = readFileSync(
  resolve(process.cwd(), 'migrations/0001_init.sql'),
  'utf8',
)

function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON;')
  sqlite.exec(MIGRATION_SQL)

  const makeStatement = (sql: string, boundParams: unknown[] = []) => ({
    bind(...values: unknown[]) {
      return makeStatement(sql, values)
    },
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const row = sqlite.prepare(sql).get(...(boundParams as never[])) as
        | Record<string, unknown>
        | undefined
      if (!row) return null
      if (colName) return (row[colName] as T) ?? null
      return row as T
    },
    async all<T = Record<string, unknown>>() {
      const results = sqlite.prepare(sql).all(...(boundParams as never[])) as T[]
      return {
        results,
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: results.length,
          rows_written: 0,
          last_row_id: 0,
          changed_db: false,
          changes: 0,
        },
      }
    },
    run() {
      const info = sqlite.prepare(sql).run(...(boundParams as never[]))
      return {
        results: [],
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: 0,
          rows_written: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
          changed_db: Number(info.changes ?? 0) > 0,
          changes: Number(info.changes ?? 0),
        },
      }
    },
    async raw() {
      return []
    },
  })

  const db = {
    prepare(sql: string) {
      return makeStatement(sql, [])
    },
    async batch(statements: { run: () => unknown }[]) {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map((statement) => statement.run())
        sqlite.exec('COMMIT')
        return results
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
    async exec(sql: string) {
      sqlite.exec(sql)
      return { count: 1, duration: 0 }
    },
    withSession() {
      return db
    },
    async dump() {
      return new ArrayBuffer(0)
    },
  } as unknown as D1Database

  return db
}

function createScriptedAi(outputs: unknown[]): {
  ai: Ai
  calls: { model: string; input: Record<string, unknown> }[]
} {
  const calls: { model: string; input: Record<string, unknown> }[] = []
  let idx = 0
  const ai = {
    async run(model: string, input: Record<string, unknown>) {
      calls.push({ model, input })
      const next = outputs[idx++]
      if (next instanceof Error) throw next
      return { response: typeof next === 'string' ? next : JSON.stringify(next) }
    },
  } as unknown as Ai
  return { ai, calls }
}

async function apiJson<T = Record<string, unknown>>(
  env: Env,
  path: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): Promise<{ status: number; data: T; headers: Headers }> {
  const headers = new Headers()
  if (options.cookie) headers.set('Cookie', options.cookie)
  let body: string | undefined
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  const req = new Request(`http://127.0.0.1:8787${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  })
  const res = await handleApiRequest(req, env)
  return { status: res.status, data: (await res.json()) as T, headers: res.headers }
}

const observatorySliderRecipe: WorldRecipe = {
  title: '云海天文星盘',
  summary: '拨动赤经刻度旋转铜制星环，云海缓缓退散并显露深空星群。',
  caption: '拖动星盘倾角滑块观察星环旋转、云层漂移与星群浮现',
  atmosphere: 'celestial',
  palette: {
    skyTop: '#081124',
    skyBottom: '#1c2f54',
    surface: '#132038',
    accent: '#f0b86c',
    accentSoft: '#fbe2ad',
    ink: '#f2f6fb',
    panel: '#09101d',
  },
  control: {
    kind: 'slider',
    label: '星盘赤经倾角',
    stateLabel: '赤经角度',
    unit: '°',
    min: 0,
    max: 100,
    step: 5,
    initial: 20,
    lowLabel: '暮云遮空',
    highLabel: '星环全开',
  },
  narratives: [
    {
      threshold: 0,
      title: '暮云低垂 · 铜环静候校星',
      detail: '观测台被薄雾笼罩，向右拨动赤经滑块拨开云层并启动星盘指针。',
      tone: 'calm',
    },
    {
      threshold: 0.45,
      title: '云隙初开 · 铜制星环转动',
      detail: '观测穹顶上方云带侧移，主星环与指针同步校准，北天亮星逐渐清晰。',
      tone: 'active',
    },
    {
      threshold: 0.85,
      title: '澄空见星 · 三重星标对齐',
      detail: '云幕退至天际，隐藏星标全部显露，天文台进入最佳深空观测窗。',
      tone: 'highlight',
    },
  ],
  layers: [
    {
      id: 'sky-backdrop',
      shape: 'rect',
      x: 0,
      y: 0,
      width: 640,
      height: 390,
      fill: 'url(#grad-sky)',
      stroke: '',
      opacity: 1,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'none',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'dome-base',
      shape: 'arch',
      x: 190,
      y: 230,
      width: 260,
      height: 160,
      fill: '#162540',
      stroke: '#3c5582',
      opacity: 1,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'none',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'cloud-band',
      shape: 'wave',
      x: 0,
      y: 270,
      width: 640,
      height: 120,
      fill: '#233b63',
      stroke: '',
      opacity: 0.85,
      glow: 'none',
      motion: 'drift',
      text: '',
      effect: 'shiftX',
      effectFrom: -36,
      effectTo: 48,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'dusk-veil',
      shape: 'rect',
      x: 60,
      y: 24,
      width: 520,
      height: 150,
      fill: '#1b2c4c',
      stroke: '',
      opacity: 0.65,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'hide',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.55,
      activeFill: '',
    },
    {
      id: 'brass-ring',
      shape: 'ring',
      x: 240,
      y: 80,
      width: 160,
      height: 160,
      fill: '#f0b86c',
      stroke: '#f0b86c',
      opacity: 0.9,
      glow: 'soft',
      motion: 'none',
      text: '',
      effect: 'rotate',
      effectFrom: -45,
      effectTo: 135,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'dial-needle',
      shape: 'line',
      x: 320,
      y: 160,
      width: 58,
      height: -42,
      fill: '#fbe2ad',
      stroke: '#fbe2ad',
      opacity: 1,
      glow: 'gold',
      motion: 'none',
      text: '',
      effect: 'rotate',
      effectFrom: -60,
      effectTo: 90,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'star-beacon',
      shape: 'diamond',
      x: 470,
      y: 56,
      width: 28,
      height: 28,
      fill: '#fbe2ad',
      stroke: '',
      opacity: 1,
      glow: 'gold',
      motion: 'twinkle',
      text: '',
      effect: 'reveal',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.7,
      activeFill: '',
    },
    {
      id: 'nebula-halo',
      shape: 'circle',
      x: 110,
      y: 44,
      width: 72,
      height: 72,
      fill: 'url(#grad-glow)',
      stroke: '',
      opacity: 0.9,
      glow: 'warm',
      motion: 'pulse',
      text: '',
      effect: 'opacity',
      effectFrom: 0.15,
      effectTo: 0.95,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'stage-label',
      shape: 'text',
      x: 320,
      y: 360,
      width: 180,
      height: 14,
      fill: '#fbe2ad',
      stroke: '',
      opacity: 0.9,
      glow: 'none',
      motion: 'none',
      text: '云海星盘观测台',
      effect: 'none',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0,
      activeFill: '',
    },
  ],
}

const rainDrumButtonRecipe: WorldRecipe = {
  title: '雨林青铜雨鼓',
  summary: '敲击三响依次激起声纹与骤雨光晕，第四击归静并累计完整雨律。',
  caption: '点击敲击按钮或按空格键：3 击成阵，第 4 击归零循环',
  atmosphere: 'botanical',
  palette: {
    skyTop: '#091b18',
    skyBottom: '#163830',
    surface: '#112a24',
    accent: '#5ce1b8',
    accentSoft: '#b8f7e4',
    ink: '#edf9f4',
    panel: '#071412',
  },
  control: {
    kind: 'button',
    label: '敲击青铜雨鼓',
    stateLabel: '鼓点进度',
    unit: '击',
    min: 0,
    max: 3,
    step: 1,
    initial: 0,
    lowLabel: '林静',
    highLabel: '雨阵齐鸣',
  },
  narratives: [
    {
      threshold: 0,
      title: '林下静鼓 · 等待第一声敲击',
      detail: '青铜雨鼓安卧林间石台，每次敲击将依次唤醒声纹环与雨幕。',
      tone: 'calm',
    },
    {
      threshold: 0.33,
      title: '初响起纹 · 铜面泛起青光',
      detail: '第一道与第二道声纹逐层点亮，林雾随鼓振缓缓上升。',
      tone: 'active',
    },
    {
      threshold: 1,
      title: '三击成雨 · 林冠光珠齐落',
      detail: '三响达成完整节律，再敲一次将收束雨幕并开始新一轮鼓律。',
      tone: 'highlight',
    },
  ],
  layers: [
    {
      id: 'canopy-bg',
      shape: 'rect',
      x: 0,
      y: 0,
      width: 640,
      height: 390,
      fill: 'url(#grad-sky)',
      stroke: '',
      opacity: 1,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'none',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'moss-ground',
      shape: 'rect',
      x: 0,
      y: 286,
      width: 640,
      height: 104,
      fill: 'url(#grad-surface)',
      stroke: '',
      opacity: 1,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'none',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'drum-body',
      shape: 'roundedRect',
      x: 248,
      y: 204,
      width: 144,
      height: 92,
      fill: '#2c4c43',
      stroke: '#5ce1b8',
      opacity: 1,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'tint',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.3,
      activeFill: '#3f7b6a',
    },
    {
      id: 'ripple-inner',
      shape: 'ring',
      x: 256,
      y: 122,
      width: 128,
      height: 128,
      fill: '#2e6b5b',
      stroke: '#2e6b5b',
      opacity: 0.9,
      glow: 'cyan',
      motion: 'none',
      text: '',
      effect: 'tint',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.3,
      activeFill: '#5ce1b8',
    },
    {
      id: 'ripple-outer',
      shape: 'ring',
      x: 214,
      y: 80,
      width: 212,
      height: 212,
      fill: '#5ce1b8',
      stroke: '#5ce1b8',
      opacity: 0.85,
      glow: 'cyan',
      motion: 'pulse',
      text: '',
      effect: 'scale',
      effectFrom: 0.65,
      effectTo: 1.25,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'rain-drop-left',
      shape: 'diamond',
      x: 140,
      y: 86,
      width: 22,
      height: 36,
      fill: '#b8f7e4',
      stroke: '',
      opacity: 0.95,
      glow: 'cyan',
      motion: 'bob',
      text: '',
      effect: 'reveal',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.65,
      activeFill: '',
    },
    {
      id: 'rain-crest',
      shape: 'circle',
      x: 468,
      y: 78,
      width: 48,
      height: 48,
      fill: '#b8f7e4',
      stroke: '',
      opacity: 0.9,
      glow: 'gold',
      motion: 'float',
      text: '',
      effect: 'reveal',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.95,
      activeFill: '',
    },
    {
      id: 'mist-rise',
      shape: 'wave',
      x: 0,
      y: 254,
      width: 640,
      height: 70,
      fill: '#23594b',
      stroke: '',
      opacity: 0.55,
      glow: 'none',
      motion: 'drift',
      text: '',
      effect: 'shiftY',
      effectFrom: 24,
      effectTo: -26,
      threshold: 0,
      activeFill: '',
    },
  ],
}

const lanternToggleRecipe: WorldRecipe = {
  title: '纸灯温室匣',
  summary: '拨动夜灯开关，在白昼日光与暖金纸灯之间切换温室氛围。',
  caption: '点击切换温室夜灯开关，观察纸灯点亮、光晕扩张与昼光退隐',
  atmosphere: 'paper',
  palette: {
    skyTop: '#161b26',
    skyBottom: '#2b3345',
    surface: '#1d2432',
    accent: '#f5b85b',
    accentSoft: '#ffe1a8',
    ink: '#f6f2ea',
    panel: '#11151f',
  },
  control: {
    kind: 'toggle',
    label: '温室纸灯开关',
    stateLabel: '夜灯状态',
    unit: '',
    min: 0,
    max: 1,
    step: 1,
    initial: 0,
    lowLabel: '白昼静置',
    highLabel: '暖灯点亮',
  },
  narratives: [
    {
      threshold: 0,
      title: '白昼静置 · 素纸灯笼未燃',
      detail: '日光斜照玻璃屋顶，纸灯处于熄灭状态。开启开关点亮夜色温室。',
      tone: 'calm',
    },
    {
      threshold: 1,
      title: '暖灯点亮 · 纸灯映暖叶影',
      detail: '琥珀暖光透出褶皱纸罩，玻璃拱顶下浮起温暖光晕与悬浮光点。',
      tone: 'highlight',
    },
  ],
  layers: [
    {
      id: 'room-bg',
      shape: 'rect',
      x: 0,
      y: 0,
      width: 640,
      height: 390,
      fill: 'url(#grad-sky)',
      stroke: '',
      opacity: 1,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'none',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'glass-roof',
      shape: 'triangle',
      x: 140,
      y: 44,
      width: 360,
      height: 112,
      fill: '#232c3d',
      stroke: '#60708f',
      opacity: 0.9,
      glow: 'none',
      motion: 'none',
      text: '',
      effect: 'none',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'daylight-beam',
      shape: 'ellipse',
      x: 180,
      y: 70,
      width: 280,
      height: 90,
      fill: '#7d98c4',
      stroke: '',
      opacity: 0.45,
      glow: 'soft',
      motion: 'none',
      text: '',
      effect: 'hide',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.5,
      activeFill: '',
    },
    {
      id: 'paper-lantern',
      shape: 'ellipse',
      x: 274,
      y: 162,
      width: 92,
      height: 116,
      fill: '#3c4559',
      stroke: '#8b95ab',
      opacity: 1,
      glow: 'warm',
      motion: 'sway',
      text: '',
      effect: 'tint',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.5,
      activeFill: '#f5b85b',
    },
    {
      id: 'warm-halo',
      shape: 'circle',
      x: 210,
      y: 110,
      width: 220,
      height: 220,
      fill: 'url(#grad-glow)',
      stroke: '',
      opacity: 0.9,
      glow: 'gold',
      motion: 'pulse',
      text: '',
      effect: 'opacity',
      effectFrom: 0.05,
      effectTo: 0.95,
      threshold: 0,
      activeFill: '',
    },
    {
      id: 'ember-spark',
      shape: 'diamond',
      x: 420,
      y: 184,
      width: 24,
      height: 24,
      fill: '#ffe1a8',
      stroke: '',
      opacity: 1,
      glow: 'gold',
      motion: 'float',
      text: '',
      effect: 'reveal',
      effectFrom: 0,
      effectTo: 0,
      threshold: 0.5,
      activeFill: '',
    },
  ],
}

const sampleObservatoryPlan: WorldPlan = {
  title: '云海天文星盘',
  summary: '拨动赤经滑块旋转星环并拨开云海显露深空星群。',
  atmosphere: 'celestial',
  palette: observatorySliderRecipe.palette,
  primaryMechanic: '滑块连续调节赤经倾角，同步驱动星环旋转、云带位移与星标显露',
  controlsPlan: ['星盘赤经倾角滑块'],
  visualLayers: ['夜空与天文穹顶', '旋转铜制星环与指针', '随角度漂移的云海与星标'],
  verificationGoals: ['滑块在上下限间驱动多图层变化', '叙事随进度切换'],
}

const sampleDrumPlan: WorldPlan = {
  title: '雨林青铜雨鼓',
  summary: '敲击三响唤醒声纹与雨幕，第四击归零循环。',
  atmosphere: 'botanical',
  palette: rainDrumButtonRecipe.palette,
  primaryMechanic: '主按钮按 3 次依次触发声纹变色、扩圈与雨珠显露，第 4 次归零循环',
  controlsPlan: ['敲击青铜雨鼓按钮'],
  visualLayers: ['雨林背景与青苔石台', '青铜雨鼓与内外声纹环', '随鼓点显露的雨珠与上升薄雾'],
  verificationGoals: ['3 次敲击到达阈值', '第 4 次归零并累计轮次'],
}

describe('Flat WorldRecipe Schema & Deterministic Compiler', () => {
  it('uses a strictly flat JSON Schema without unsupported union or ref keywords', () => {
    const schemaText = JSON.stringify(RECIPE_SCHEMA)
    expect(schemaText).not.toContain('"oneOf"')
    expect(schemaText).not.toContain('"anyOf"')
    expect(schemaText).not.toContain('"allOf"')
    expect(schemaText).not.toContain('"$ref"')
    expect(schemaText).not.toContain('"$defs"')
    expect(RECIPE_SCHEMA.required).toEqual([
      'title',
      'summary',
      'caption',
      'atmosphere',
      'palette',
      'control',
      'narratives',
      'layers',
    ])
  })

  it('compiles a slider recipe into a valid WorldSpec that passes full honest verifyWorld and simulates accurately', () => {
    const compiled = compileRecipeToWorldSpec(observatorySliderRecipe)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return

    const verified = verifyWorld(compiled.spec)
    expect(verified.ok).toBe(true)
    expect(verified.checks.every((c) => c.passed)).toBe(true)
    expect(verified.html).toContain('Content-Security-Policy')

    const lowSnap = runTrace(compiled.spec, [
      { type: 'slider', controlId: 'primary-slider', value: 0 },
    ]).final
    const highSnap = runTrace(compiled.spec, [
      { type: 'slider', controlId: 'primary-slider', value: 100 },
    ]).final

    const lowVis = evaluateSceneVisuals(compiled.spec, lowSnap)
    const highVis = evaluateSceneVisuals(compiled.spec, highSnap)

    expect(lowSnap.derived.progress).toBe(0)
    expect(highSnap.derived.progress).toBe(1)
    expect(lowVis['brass-ring'].rotate).toBe(-45)
    expect(highVis['brass-ring'].rotate).toBe(135)
    expect(lowVis['cloud-band'].translateX).toBe(-36)
    expect(highVis['cloud-band'].translateX).toBe(48)
    expect(lowVis['dusk-veil'].visible).toBe(true)
    expect(highVis['dusk-veil'].visible).toBe(false)
    expect(lowVis['star-beacon'].visible).toBe(false)
    expect(highVis['star-beacon'].visible).toBe(true)
    expect(lowSnap.narrative.title).not.toBe(highSnap.narrative.title)
  })

  it('allows a state-bound light to start fully dark while still verifying the scene', () => {
    const recipe = structuredClone(observatorySliderRecipe)
    const light = recipe.layers.find(layer => layer.effect === 'opacity')
    if (!light) throw new Error('Expected a bound light')
    light.opacity = 0
    light.effectFrom = 0
    light.effectTo = 1
    const result = compileRecipeToWorldSpec(recipe)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(verifyWorld(result.spec).ok).toBe(true)
  })

  it('shows a threshold-revealed lamp even when a recipe encodes its initial darkness as zero opacity', () => {
    const recipe = structuredClone(rainDrumButtonRecipe)
    const lamp = recipe.layers.find(layer => layer.effect === 'reveal')
    if (!lamp) throw new Error('Expected a reveal layer')
    lamp.opacity = 0
    const result = compileRecipeToWorldSpec(recipe)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.spec.nodes.find(node => node.id === lamp.id)?.opacity).toBe(1)
    expect(verifyWorld(result.spec).ok).toBe(true)
  })

  it('compiles a button threshold-cycle recipe with consistent actionId/rules and passes full honest verifyWorld', () => {
    const compiled = compileRecipeToWorldSpec(rainDrumButtonRecipe)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return

    const primaryCtrl = compiled.spec.controls.find((c) => c.primary)
    expect(primaryCtrl).toMatchObject({ kind: 'button', id: 'primary-action', actionId: 'primary-action' })
    expect(compiled.spec.rules[0]).toMatchObject({ on: 'primary-action', stop: true })
    expect(compiled.spec.rules[1]).toMatchObject({ on: 'primary-action' })

    const verified = verifyWorld(compiled.spec)
    expect(verified.ok).toBe(true)
    expect(verified.checks.every((c) => c.passed)).toBe(true)

    let state = createInitialState(compiled.spec)
    const vis0 = evaluateSceneVisuals(compiled.spec, evaluateSnapshot(compiled.spec, state))
    expect(vis0['ripple-inner'].stroke).toBe('#2e6b5b')
    expect(vis0['rain-crest'].visible).toBe(false)

    // 1st, 2nd, 3rd presses advance to max (3)
    for (let i = 1; i <= 3; i++) {
      state = applyTraceStep(compiled.spec, state, { type: 'button', controlId: 'primary-action' })
      expect(state.primaryValue).toBe(i)
    }
    const vis3 = evaluateSceneVisuals(compiled.spec, evaluateSnapshot(compiled.spec, state))
    expect(vis3['ripple-inner'].stroke).toBe('#5ce1b8')
    expect(vis3['ripple-outer'].scale).toBeCloseTo(1.25, 3)
    expect(vis3['rain-drop-left'].visible).toBe(true)
    expect(vis3['rain-crest'].visible).toBe(true)

    // 4th press resets to 0 and increments cycleCount
    state = applyTraceStep(compiled.spec, state, { type: 'button', controlId: 'primary-action' })
    expect(state.primaryValue).toBe(0)
    expect(state.cycleCount).toBe(1)
    const vis4 = evaluateSceneVisuals(compiled.spec, evaluateSnapshot(compiled.spec, state))
    expect(vis4['ripple-inner'].stroke).toBe('#2e6b5b')
    expect(vis4['rain-crest'].visible).toBe(false)
  })

  it('compiles a toggle recipe into a boolean-state WorldSpec that passes full honest verifyWorld', () => {
    const compiled = compileRecipeToWorldSpec(lanternToggleRecipe)
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return

    const verified = verifyWorld(compiled.spec)
    expect(verified.ok).toBe(true)
    expect(verified.checks.every((c) => c.passed)).toBe(true)

    const offSnap = runTrace(compiled.spec, [
      { type: 'toggle', controlId: 'primary-toggle', value: false },
    ]).final
    const onSnap = runTrace(compiled.spec, [
      { type: 'toggle', controlId: 'primary-toggle', value: true },
    ]).final

    expect(offSnap.state.primaryActive).toBe(false)
    expect(onSnap.state.primaryActive).toBe(true)
    const offVis = evaluateSceneVisuals(compiled.spec, offSnap)
    const onVis = evaluateSceneVisuals(compiled.spec, onSnap)
    expect(offVis['paper-lantern'].fill).toBe('#3c4559')
    expect(onVis['paper-lantern'].fill).toBe('#f5b85b')
    expect(offVis['daylight-beam'].visible).toBe(true)
    expect(onVis['daylight-beam'].visible).toBe(false)
    expect(onVis['ember-spark'].visible).toBe(true)
  })

  it('preserves original model-authored composition without keyword-to-preset substitution', () => {
    const customRecipe = structuredClone(observatorySliderRecipe)
    customRecipe.title = '琥珀沙漏实验舱'
    customRecipe.palette.accent = '#ff6b4a'
    customRecipe.control.min = 10
    customRecipe.control.max = 70
    customRecipe.control.step = 10
    customRecipe.control.initial = 30
    customRecipe.layers[4] = {
      ...customRecipe.layers[4],
      id: 'amber-crystal',
      shape: 'diamond',
      x: 185,
      y: 112,
      width: 64,
      height: 88,
      fill: '#ff6b4a',
      effect: 'scale',
      effectFrom: 0.7,
      effectTo: 1.5,
    }
    customRecipe.layers[8] = {
      ...customRecipe.layers[8],
      id: 'custom-caption',
      text: '自定义沙漏铭文',
      x: 210,
      y: 344,
    }

    const compiledA = compileRecipeToWorldSpec(observatorySliderRecipe)
    const compiledB = compileRecipeToWorldSpec(customRecipe)
    expect(compiledA.ok).toBe(true)
    expect(compiledB.ok).toBe(true)
    if (!compiledA.ok || !compiledB.ok) return

    expect(compiledB.spec.title).toBe('琥珀沙漏实验舱')
    expect(compiledB.spec.id).not.toBe(compiledA.spec.id)
    expect(compiledB.spec.palette.accent).toBe('#ff6b4a')
    expect(compiledB.spec.states[0]).toMatchObject({ min: 10, max: 70, step: 10, initial: 30 })

    const crystalNode = compiledB.spec.nodes.find((n) => n.id === 'amber-crystal')
    expect(crystalNode).toMatchObject({
      kind: 'polygon',
      fill: '#ff6b4a',
      bind: {
        scale: { op: 'lerp', from: 0.7, to: 1.5 },
        scaleOrigin: [217, 156],
      },
    })
    const textNode = compiledB.spec.nodes.find((n) => n.id === 'custom-caption')
    expect(textNode).toMatchObject({ kind: 'text', text: '自定义沙漏铭文', x: 210, y: 344 })
    expect(verifyWorld(compiledB.spec).ok).toBe(true)
  })

  it('strictly rejects wrong bounds, bad defaults, degenerate geometry, too few active layers, and unsafe strings', () => {
    // 1. Slider min >= max
    const badRange = structuredClone(observatorySliderRecipe)
    badRange.control.min = 80
    badRange.control.max = 40
    expect(validateWorldRecipe(badRange).ok).toBe(false)

    // 2. Slider initial out of [min, max]
    const badInitial = structuredClone(observatorySliderRecipe)
    badInitial.control.initial = 150
    expect(validateWorldRecipe(badInitial).ok).toBe(false)

    // 3. Slider non-divisible step
    const badStep = structuredClone(observatorySliderRecipe)
    badStep.control.step = 7
    expect(validateWorldRecipe(badStep).ok).toBe(false)

    // 4. Button stepCount out of 2..5 bounds
    const tooManyButtonSteps = structuredClone(rainDrumButtonRecipe)
    tooManyButtonSteps.control.max = 9
    expect(validateWorldRecipe(tooManyButtonSteps).ok).toBe(false)

    // 5. Toggle bad initial value
    const badToggleInit = structuredClone(lanternToggleRecipe)
    badToggleInit.control.initial = 2
    expect(validateWorldRecipe(badToggleInit).ok).toBe(false)

    // 6. Negative or zero shape dimensions
    const negativeSize = structuredClone(observatorySliderRecipe)
    negativeSize.layers[1].width = -40
    expect(validateWorldRecipe(negativeSize).ok).toBe(false)

    // 7. Off-screen shape
    const offScreen = structuredClone(observatorySliderRecipe)
    offScreen.layers[1].x = 700
    expect(validateWorldRecipe(offScreen).ok).toBe(false)

    // 8. Too few active non-text layers (only 1 dynamic non-text node + 1 animated text node)
    const singleActive = structuredClone(observatorySliderRecipe)
    for (const layer of singleActive.layers) {
      if (layer.id !== 'brass-ring') {
        layer.effect = 'none'
      }
    }
    singleActive.layers[8].effect = 'opacity'
    singleActive.layers[8].effectFrom = 0.2
    singleActive.layers[8].effectTo = 1
    const singleActiveRes = validateWorldRecipe(singleActive)
    expect(singleActiveRes.ok).toBe(false)
    expect(singleActiveRes.issues.some((i) => i.path === 'layers')).toBe(true)

    // 9. No-op opacity delta & bad reveal/hide/tint params
    const badEffects = structuredClone(observatorySliderRecipe)
    badEffects.layers[7].effectFrom = 0.5
    badEffects.layers[7].effectTo = 0.55 // delta < 0.15
    badEffects.layers[6].threshold = 0 // reveal threshold <= 0
    badEffects.layers[3].threshold = 1 // hide threshold >= 1
    expect(validateWorldRecipe(badEffects).ok).toBe(false)

    const sameTint = structuredClone(rainDrumButtonRecipe)
    sameTint.layers[2].activeFill = sameTint.layers[2].fill
    expect(validateWorldRecipe(sameTint).ok).toBe(false)

    // 10. Non-distinct narrative thresholds
    const flatNarratives = structuredClone(observatorySliderRecipe)
    flatNarratives.narratives.forEach((n) => {
      n.threshold = 0
    })
    expect(validateWorldRecipe(flatNarratives).ok).toBe(false)

    // 11. Script injection / external URL rejected
    const xssRecipe = structuredClone(observatorySliderRecipe)
    xssRecipe.title = '<script>alert(1)</script>'
    expect(validateWorldRecipe(xssRecipe).ok).toBe(false)
  })
})

describe('Worker API Recipe Pipeline (PLAN -> BUILD -> VERIFY -> max 1 REPAIR)', () => {
  it('runs PLAN -> BUILD (with flat RECIPE_SCHEMA) -> VERIFY -> SAVE for both slider and button recipes', async () => {
    const db = createTestD1()
    const draft = structuredClone(observatorySliderRecipe)
    draft.title = ':云海星裔坞'
    draft.summary = '炸击开关后图雾呈现'
    draft.caption = '炸击刻度'
    draft.control.label = '炸击刻度'
    draft.control.unit = '乱码单位'
    draft.narratives[0].title = ''
    draft.narratives[0].detail = ''
    draft.layers[0].fill = 'palette.skyTop'
    const { ai, calls } = createScriptedAi([
      sampleObservatoryPlan,
      draft,
      sampleDrumPlan,
      rainDrumButtonRecipe,
    ])
    const env: Env = { DB: db, AI: ai }

    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '云海上的天文星盘观测台' },
    })
    expect(created.status).toBe(201)
    const cookie = created.headers.get('Set-Cookie')!.split(';')[0]
    const pid = created.data.project.id

    // v1: plan -> build -> verify -> save
    let latest!: Project
    for (let i = 0; i < 4; i++) {
      const res = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
        method: 'POST',
        cookie,
      })
      expect(res.status).toBe(200)
      latest = res.data.project
    }
    expect(latest.status).toBe('ready')
    expect(latest.versions).toHaveLength(1)
    expect(latest.versions[0].title).toBe('云海上的天文星盘观测台')
    expect(latest.versions[0].html).toContain('拖动滑杆，观察画面随刻度变化。')
    expect(latest.versions[0].html).not.toMatch(/炸击|luminous|乱码单位/)
    expect(calls).toHaveLength(2)
    expect(latest.events.map(event => event.stage)).toEqual(['plan', 'build', 'verify', 'save'])
    expect(latest.versions[0].checks.every((c) => c.passed)).toBe(true)
    expect(calls[1].input.response_format).toEqual({
      type: 'json_schema',
      json_schema: RECIPE_SCHEMA,
    })

    // v2 revision with button-cycle recipe
    const revStart = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
      body: { prompt: '改造成三击成雨的雨林青铜雨鼓' },
    })
    expect(revStart.status).toBe(200)
    for (let i = 0; i < 3; i++) {
      const res = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
        method: 'POST',
        cookie,
      })
      expect(res.status).toBe(200)
      latest = res.data.project
    }
    expect(latest.status).toBe('ready')
    expect(latest.versions).toHaveLength(2)
    expect(latest.versions[1].title).toBe('三击成雨的雨林青铜雨鼓')
    expect(latest.versions[1].checks.every((c) => c.passed)).toBe(true)
    expect(latest.activeVersionId).toBe(latest.versions[1].id)
  })

  it('honestly rejects malformed build recipe in VERIFY, feeds issues + previous recipe into 1 REPAIR, and activates repaired v2', async () => {
    const db = createTestD1()

    // Malformed recipe: bad initial bound + only 1 active visual layer
    const badRecipe = structuredClone(rainDrumButtonRecipe)
    badRecipe.control.initial = 9
    for (const layer of badRecipe.layers) {
      if (layer.id !== 'drum-body') layer.effect = 'none'
    }

    const { ai, calls } = createScriptedAi([sampleDrumPlan, badRecipe, rainDrumButtonRecipe])
    const env: Env = { DB: db, AI: ai }

    const created = await apiJson<{ project: Project }>(env, '/api/projects', {
      method: 'POST',
      body: { prompt: '三击成阵的雨林青铜雨鼓' },
    })
    const cookie = created.headers.get('Set-Cookie')!.split(';')[0]
    const pid = created.data.project.id

    // plan -> build -> verify (must fail honestly!)
    await apiJson(env, `/api/projects/${pid}/step`, { method: 'POST', cookie })
    await apiJson(env, `/api/projects/${pid}/step`, { method: 'POST', cookie })
    const failedVerify = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(failedVerify.status).toBe(200)
    expect(failedVerify.data.project.activeVersionId).toBeNull()
    expect(failedVerify.data.project.versions).toHaveLength(1)
    expect(failedVerify.data.project.versions[0].checks[0].passed).toBe(false)
    expect(failedVerify.data.project.versions[0].checks[0].detail).toContain('control.initial')

    // repair call must use RECIPE_SCHEMA and include recipe validation details & previous recipe
    const repairRes = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(repairRes.status).toBe(200)
    expect(calls).toHaveLength(3)
    expect(calls[2].input.response_format).toEqual({
      type: 'json_schema',
      json_schema: RECIPE_SCHEMA,
    })
    const repairUserMsg = (calls[2].input.messages as { content: string }[])[1].content
    expect(repairUserMsg).toContain('schema-allowlist')
    expect(repairUserMsg).toContain('control.initial')
    expect(repairUserMsg).toContain('drum-body')

    // verify v2 -> passes, save -> activates v2
    const verifiedV2 = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(verifiedV2.data.project.versions).toHaveLength(2)
    expect(verifiedV2.data.project.versions[1].checks.every((c) => c.passed)).toBe(true)
    expect(verifiedV2.data.project.versions[1].repairReason).toContain('control.initial')

    const saved = await apiJson<{ project: Project }>(env, `/api/projects/${pid}/step`, {
      method: 'POST',
      cookie,
    })
    expect(saved.data.project.status).toBe('ready')
    expect(saved.data.project.activeVersionId).toBe(saved.data.project.versions[1].id)
  })
})
