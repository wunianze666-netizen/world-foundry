import type { Ai } from '@cloudflare/workers-types'
import type { Check } from '../src/contract'
import {
  ALLOWED_ATMOSPHERES,
  ALLOWED_GLOWS,
  ALLOWED_MOTIONS,
  ALLOWED_TONES,
  type WorldPlan,
} from '../src/engine/schema'
import { validateWorldPlan, type ValidationIssue } from '../src/engine/validate'
import {
  ALLOWED_RECIPE_CONTROL_KINDS,
  ALLOWED_RECIPE_EFFECTS,
  ALLOWED_RECIPE_SHAPES,
  compileRecipeToWorldSpec,
  isLegacyWorldSpecCandidate,
  RECIPE_LIMITS,
  RECIPE_SCHEMA,
  RECIPE_STAGE_HEIGHT,
  RECIPE_STAGE_WIDTH,
} from './recipe'
import type { Env } from './types'
import { presentGeneratedWorld, promptTitle } from './world-copy'

export const DEFAULT_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const MAX_RAW_MODEL_CHARS = 64_000
const MODEL_TIMEOUT_MS = 45_000

export function resolveAiModel(env: Env): string {
  const configured = env.AI_MODEL?.trim()
  return configured && configured.length > 0 ? configured : DEFAULT_AI_MODEL
}

export function isGenerationAvailable(env: Env): boolean {
  return Boolean(env.AI && typeof env.AI.run === 'function')
}

export class ModelUnavailableError extends Error {
  constructor(message = '实时生成模型尚未配置（缺少 Cloudflare Workers AI 绑定）。') {
    super(message)
    this.name = 'ModelUnavailableError'
  }
}

export class ModelCallError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ModelCallError'
  }
}

export class ModelTemporarilyUnavailableError extends ModelCallError {
  constructor(message: string) {
    super(message)
    this.name = 'ModelTemporarilyUnavailableError'
  }
}

function extractJsonPayload(
  rawOutput: unknown,
): { ok: true; value: unknown } | { ok: false; rawText: string; reason: string } {
  if (rawOutput === null || rawOutput === undefined) {
    return { ok: false, rawText: '', reason: '模型返回空响应' }
  }

  let candidate: unknown = rawOutput
  if (typeof rawOutput === 'object') {
    const result = rawOutput as {
      response?: unknown
      choices?: { message?: { content?: unknown } }[]
    }
    if ('response' in result) candidate = result.response
    else if (Array.isArray(result.choices)) candidate = result.choices[0]?.message?.content
  }

  if (typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate)) {
    return { ok: true, value: candidate }
  }

  if (typeof candidate !== 'string') {
    return { ok: false, rawText: String(candidate), reason: '模型响应不是 JSON 字符串或对象' }
  }

  const trimmed = candidate.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_RAW_MODEL_CHARS) {
    return { ok: false, rawText: trimmed.slice(0, 500), reason: '模型响应长度为空或超出上限' }
  }

  // Strip optional markdown code fences if emitted despite json_schema mode
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim()

  try {
    return { ok: true, value: JSON.parse(unfenced) }
  } catch {
    // Attempt bounded extraction of outermost JSON object
    const firstBrace = unfenced.indexOf('{')
    const lastBrace = unfenced.lastIndexOf('}')
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const slice = unfenced.slice(firstBrace, lastBrace + 1)
      try {
        return { ok: true, value: JSON.parse(slice) }
      } catch {
        // fall through
      }
    }
    return { ok: false, rawText: unfenced.slice(0, 600), reason: '模型返回的文本无法解析为合法 JSON' }
  }
}

async function requestStructuredOutput(
  ai: Ai,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  temperature: number,
  schema?: object,
): Promise<unknown> {
  try {
    // Use Workers AI Llama 3.3 JSON mode (cast through unknown for custom env.AI_MODEL flexibility)
    const runFn = ai.run.bind(ai) as (
      modelId: string,
      input: Record<string, unknown>,
    ) => Promise<unknown>
    const gemma = model.startsWith('@cf/google/gemma-4-')
    const structuredSchema = gemma && schema
      ? { name: 'world_foundry', schema, strict: false }
      : schema
    const inference = runFn(model, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      ...(gemma
        ? { max_completion_tokens: maxTokens, chat_template_kwargs: { enable_thinking: false } }
        : { max_tokens: maxTokens }),
      temperature,
      response_format: schema
        ? { type: 'json_schema', json_schema: structuredSchema }
        : { type: 'json_object' },
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        inference,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new ModelTemporarilyUnavailableError('模型响应超时，已保留当前生成进度。')),
            MODEL_TIMEOUT_MS,
          )
        }),
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  } catch (err) {
    if (err instanceof ModelCallError) throw err
    throw new ModelTemporarilyUnavailableError('模型服务暂时无法响应，已保留当前生成进度。')
  }
}

const paletteKeys = ['skyTop', 'skyBottom', 'surface', 'accent', 'accentSoft', 'ink', 'panel']
const stringSchema = { type: 'string' }
const stringListSchema = { type: 'array', items: stringSchema, minItems: 1, maxItems: 4 }

const planProperties = {
  title: stringSchema,
  summary: stringSchema,
  atmosphere: { type: 'string', enum: ALLOWED_ATMOSPHERES },
  palette: {
    type: 'object',
    properties: Object.fromEntries(paletteKeys.map((key) => [key, stringSchema])),
    required: paletteKeys,
  },
  primaryMechanic: stringSchema,
  controlsPlan: stringListSchema,
  visualLayers: { ...stringListSchema, minItems: 2 },
  verificationGoals: stringListSchema,
}
const PLAN_SCHEMA = {
  type: 'object',
  properties: planProperties,
  required: Object.keys(planProperties),
}

const PLAN_SYSTEM_PROMPT = `你是 World Foundry（世界铸造台）的微缩交互世界规划师。
请仅输出一个合法的 JSON 对象（不要包含 Markdown 代码块或额外解释）。
JSON 结构必须严格满足：
{
  "title": "简短中文世界标题（2-18字）",
  "summary": "一句话说明玩法与视觉反馈（15-90字）",
  "atmosphere": "${ALLOWED_ATMOSPHERES.join('" | "')}",
  "palette": {
    "skyTop": "#RRGGBB",
    "skyBottom": "#RRGGBB",
    "surface": "#RRGGBB",
    "accent": "#RRGGBB",
    "accentSoft": "#RRGGBB",
    "ink": "#RRGGBB",
    "panel": "#RRGGBB"
  },
  "primaryMechanic": "清晰说明主控件（滑块连续调节、按钮计数阈值循环或开关切换）如何改变世界状态与视觉",
  "controlsPlan": ["主控件设计...", "可选次控件..."],
  "visualLayers": ["背景层...", "随状态变化的互动主体层...", "随阈值显露或点亮的细节层..."],
  "verificationGoals": ["动作轨迹验证目标1...", "动作轨迹验证目标2..."]
}
禁止任何外部链接、脚本或 HTML 代码。`

const RECIPE_BUILD_SYSTEM_PROMPT = `你是 World Foundry 的微缩交互世界配方构建师。
请根据用户创意与已确认规划，原创设计一个扁平的 WorldRecipe JSON 对象（仅输出合法 JSON，禁止任何脚本、HTML 或外部 URL）。
服务端编译器会把你的配方确定性编译为完整可交互 SVG 舞台（画布宽 ${RECIPE_STAGE_WIDTH}、高 ${RECIPE_STAGE_HEIGHT}，左上角 (0,0)，中心 (320,195)）。

必须严格遵守以下规范：
1. 基础信息：
   - title (2..24字)、summary (10..120字)、caption (4..56字操作提示)。
   - atmosphere 属于 [${ALLOWED_ATMOSPHERES.join(', ')}]。
   - palette 包含 7 个 #RRGGBB 十六进制色值：skyTop, skyBottom, surface, accent, accentSoft, ink, panel。
2. 主控件 control（根据创意自由选择 ${ALLOWED_RECIPE_CONTROL_KINDS.join(' / ')}，所有动效由同一归一化进度 progress ∈ [0, 1] 驱动）：
   - slider（连续滑块）：只生成一个主滑块，一切图层效果由该滑块驱动。min < max，step > 0 且 (max - min) 能被 step 整除（如 min:0, max:100, step:5, initial:30），initial 在 [min, max] 内；lowLabel/highLabel 为两端文字。
   - button（计数阈值循环）：min < max，step > 0，总步数 (max - min)/step 为 ${RECIPE_LIMITS.minButtonSteps}..${RECIPE_LIMITS.maxButtonSteps} 的整数（如 min:0, max:3, step:1, initial:0 表示按 3 次依次触发、第 4 次归零循环）；initial 在步进格点上。
   - toggle（状态开关）：固定 min:0, max:1, step:1，initial 只能是 0（关）或 1（开）；lowLabel 为关闭文案，highLabel 为开启文案。
   - unit 为单位（如 "%"、"次" 或空字符串 ""）。
3. 叙事 narratives（2..4 条）：
   - 每项含 threshold (0..1)、非空短标题 title、非空一句话描述 detail、tone (${ALLOWED_TONES.join('/')})。
   - 至少包含 2 个不同的 threshold（例如 0、0.45、0.85），且至少 1 条 threshold > 0。
4. 视觉图层 layers（6..14 个，按从后到前绘制顺序原创构图）：
   - id：字母开头的唯一英文标识（如 "sky-bg", "moon-disc", "lantern-1"）。
   - shape：${ALLOWED_RECIPE_SHAPES.join(', ')}。
   - 坐标与尺寸：x, y 为左上角（text 为锚点中心，line 为起点）；所有面积图元的 width、height 必须 >= 4 且落在舞台可见区内；line 用 (width, height) 表示相对偏移且长度 >= 8；text 用 height 表示字号 (10..40) 且 text 必填（非 text 图层 text 填 ""）。
   - fill：#RRGGBB、内置渐变 "url(#grad-sky)" / "url(#grad-surface)" / "url(#grad-accent)" / "url(#grad-glow)" 或 "none"（text 必须用 #RRGGBB）；stroke 填 ""、"none" 或 #RRGGBB；fill 与 stroke 不可同时不可见。
   - opacity 在 0.05..1；使用 opacity 动效时图元可从 0 开始；glow 属于 [${ALLOWED_GLOWS.join(', ')}]；motion 属于 [${ALLOWED_MOTIONS.join(', ')}]。
   - 语义效果 effect（属于 [${ALLOWED_RECIPE_EFFECTS.join(', ')}]）：
     * 至少 4 个非文字图元（底限 ${RECIPE_LIMITS.minActiveVisualLayers} 个）使用非 "none" 的 effect，形成丰富多层次联动！
     * "opacity"：effectFrom/effectTo ∈ [0, 1] 且差值 >= 0.15。
     * "shiftX"：effectFrom/effectTo ∈ [-320, 320] 且差值 >= 8。
     * "shiftY"：effectFrom/effectTo ∈ [-240, 240] 且差值 >= 8。
     * "rotate"：effectFrom/effectTo ∈ [-360, 360] 且差值 >= 8（自动绕图元中心旋转）。
     * "scale"：effectFrom/effectTo ∈ [0.25, 2.5] 且差值 >= 0.1（自动绕图元中心缩放）。
     * "reveal"：progress >= threshold 时显露，threshold ∈ [0.05, 1]。显露后应完全可见时将 opacity 设为 1。
     * "hide"：progress <= threshold 时可见、超过时隐藏，threshold ∈ [0, 0.95]。
     * "tint"：progress >= threshold 时切换为 activeFill，threshold ∈ [0.05, 1]，activeFill 必须是与基础色不同的 #RRGGBB。
     * 其他未使用的参数字段填 0 或 "" 即可。`

const NAMED_PAINT: Readonly<Record<string, string>> = {
  amber: '#FFBF00',
  black: '#000000',
  blue: '#0000FF',
  cyan: '#00FFFF',
  gold: '#FFD700',
  navy: '#000080',
  silver: '#C0C0C0',
  teal: '#008080',
  transparent: 'none',
  white: '#FFFFFF',
  yellow: '#FFFF00',
}

function modelObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeRecipePresentation(payload: unknown): unknown {
  if (!modelObject(payload)) return payload
  const palette = modelObject(payload.palette) ? payload.palette : {}

  function paint(value: unknown): unknown {
    if (typeof value !== 'string') return value
    const key = value.trim()
    const paletteKey = key.replace(/^palette\./, '')
    if (paletteKeys.includes(paletteKey) && typeof palette[paletteKey] === 'string') {
      return palette[paletteKey]
    }
    const name = key.toLowerCase()
    return Object.hasOwn(NAMED_PAINT, name) ? NAMED_PAINT[name] : key
  }

  return {
    ...payload,
    // These strings are written by the app anyway. Keep the model's real thresholds.
    narratives: Array.isArray(payload.narratives)
      ? payload.narratives.map(item => modelObject(item)
        ? { ...item, title: '场景状态', detail: '观察控件引发的画面变化。' }
        : item)
      : payload.narratives,
    layers: Array.isArray(payload.layers)
      ? payload.layers.map(layer => modelObject(layer)
        ? { ...layer, fill: paint(layer.fill), stroke: paint(layer.stroke), activeFill: paint(layer.activeFill) }
        : layer)
      : payload.layers,
  }
}

function adaptModelCandidate(
  payload: unknown,
  prompt: string,
): unknown {
  // Retain safe read compatibility for historical full WorldSpec drafts/unit fixtures.
  if (isLegacyWorldSpecCandidate(payload)) {
    return payload
  }

  const compiled = compileRecipeToWorldSpec(normalizeRecipePresentation(payload))
  if (compiled.ok) {
    return presentGeneratedWorld(compiled.spec, prompt)
  }

  const issueSummary = compiled.issues
    .slice(0, 6)
    .map((issue) => `${issue.path}: ${issue.message}`)
    .join('；')

  return {
    _recipeError: issueSummary || '世界配方校验失败',
    _recipeIssues: compiled.issues.slice(0, 12),
    _previousRecipe: payload,
    title: promptTitle(prompt),
  }
}

function readRecipeDiagnostic(previousSpec: unknown): {
  error?: string
  issues: ValidationIssue[]
  previousRecipe?: unknown
} {
  if (typeof previousSpec !== 'object' || previousSpec === null || Array.isArray(previousSpec)) {
    return { issues: [] }
  }
  const rec = previousSpec as Record<string, unknown>
  const issues: ValidationIssue[] = Array.isArray(rec._recipeIssues)
    ? rec._recipeIssues.filter(
        (item): item is ValidationIssue =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Record<string, unknown>).path === 'string' &&
          typeof (item as Record<string, unknown>).message === 'string',
      )
    : []
  const error = typeof rec._recipeError === 'string' ? rec._recipeError : undefined
  const previousRecipe = '_previousRecipe' in rec ? rec._previousRecipe : undefined
  return { error, issues, previousRecipe }
}

export async function runPlanCall(
  env: Env,
  prompt: string,
  previousSummary?: string,
): Promise<{ plan: WorldPlan; model: string }> {
  if (!isGenerationAvailable(env) || !env.AI) {
    throw new ModelUnavailableError()
  }
  const model = env.AI_PLAN_MODEL?.trim() || resolveAiModel(env)
  const userPrompt = previousSummary
    ? `用户原始/迭代创意：${prompt}\n已有版本概要：${previousSummary}\n请在此基础上规划一个全新可玩版本，输出 WorldPlan JSON。`
    : `用户创意：${prompt}\n请规划一个具有清晰机制与诗意视觉的微缩可玩世界，输出 WorldPlan JSON。`

  const raw = await requestStructuredOutput(env.AI, model, PLAN_SYSTEM_PROMPT, userPrompt, 1100, 0.25, PLAN_SCHEMA)
  const extracted = extractJsonPayload(raw)
  if (!extracted.ok) {
    throw new ModelCallError(`规划阶段 JSON 解析失败：${extracted.reason}`)
  }
  const validated = validateWorldPlan(extracted.value)
  if (!validated.ok || !validated.value) {
    const detail = validated.issues
      .slice(0, 4)
      .map((i) => `${i.path}: ${i.message}`)
      .join('；')
    throw new ModelCallError(`规划输出未通过结构校验：${detail}`)
  }
  return { plan: validated.value, model }
}

export async function runBuildCall(
  env: Env,
  prompt: string,
  plan: WorldPlan,
): Promise<{ specCandidate: unknown; model: string }> {
  if (!isGenerationAvailable(env) || !env.AI) {
    throw new ModelUnavailableError()
  }
  const model = resolveAiModel(env)
  const userPrompt = [
    `用户创意：${prompt}`,
    `已确认的规划 WorldPlan：\n${JSON.stringify(plan, null, 2)}`,
    '请严格按 WorldRecipe 规范原创设计场景图层、配色、文字、控件与语义动效，仅输出合法 JSON 对象。确保至少 4 个非文字图元拥有有效的动态 effect 且所有坐标、范围、阈值完全合法。',
  ].join('\n\n')

  const raw = await requestStructuredOutput(
    env.AI,
    model,
    RECIPE_BUILD_SYSTEM_PROMPT,
    userPrompt,
    2800,
    0.25,
    RECIPE_SCHEMA,
  )
  const extracted = extractJsonPayload(raw)
  if (!extracted.ok) {
    // Return diagnostic wrapper so verify records a clear failed evidence version and allows 1 repair
    return {
      specCandidate: {
        _parseError: extracted.reason,
        _rawPreview: extracted.rawText,
        title: promptTitle(prompt),
      },
      model,
    }
  }
  return {
    specCandidate: adaptModelCandidate(extracted.value, prompt),
    model,
  }
}

export async function runRepairCall(
  env: Env,
  prompt: string,
  plan: WorldPlan | null,
  previousSpec: unknown,
  failedChecks: Check[],
): Promise<{ specCandidate: unknown; model: string; repairReason: string }> {
  if (!isGenerationAvailable(env) || !env.AI) {
    throw new ModelUnavailableError()
  }
  const model = resolveAiModel(env)
  const failedSummary = failedChecks
    .filter((c) => !c.passed)
    .map((c) => `- [${c.id}] ${c.label}: ${c.detail}`)
    .join('\n')

  const diag = readRecipeDiagnostic(previousSpec)
  const recipeIssueLines = diag.issues
    .slice(0, 8)
    .map((issue) => `- ${issue.path}: ${issue.message}`)
    .join('\n')

  const previousPayloadForPrompt = diag.previousRecipe ?? previousSpec
  const userPrompt = [
    `用户创意：${prompt}`,
    plan ? `原始规划 WorldPlan：\n${JSON.stringify(plan, null, 2)}` : '',
    failedSummary ? `上一版未通过服务端校验的失败检查项：\n${failedSummary}` : '',
    recipeIssueLines ? `上一版配方校验具体问题：\n${recipeIssueLines}` : '',
    `上一版配方/草稿 JSON（截断保护）：\n${JSON.stringify(previousPayloadForPrompt).slice(0, 12_000)}`,
    '请针对上述失败检查项与配方问题逐一修复，输出一个完整且严格合法的 WorldRecipe JSON 对象（仅输出 JSON，不要多余说明）。',
  ]
    .filter(Boolean)
    .join('\n\n')

  const raw = await requestStructuredOutput(
    env.AI,
    model,
    RECIPE_BUILD_SYSTEM_PROMPT,
    userPrompt,
    2800,
    0.2,
    RECIPE_SCHEMA,
  )
  const extracted = extractJsonPayload(raw)
  const checkSummary = failedChecks
    .filter((c) => !c.passed)
    .map((c) => `${c.label}：${c.detail}`)
    .join('；')
  const repairReason = (diag.error ? `配方校验：${diag.error}；${checkSummary}` : checkSummary).slice(
    0,
    280,
  )

  if (!extracted.ok) {
    return {
      specCandidate: {
        _parseError: extracted.reason,
        _rawPreview: extracted.rawText,
        ...(plan?.title ? { title: plan.title } : {}),
      },
      model,
      repairReason,
    }
  }
  return {
    specCandidate: adaptModelCandidate(extracted.value, prompt),
    model,
    repairReason,
  }
}
