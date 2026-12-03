import type { Ai } from '@cloudflare/workers-types'
import type { Check } from '../src/contract'
import {
  ALLOWED_ATMOSPHERES,
  ALLOWED_GLOWS,
  ALLOWED_MOTIONS,
  ALLOWED_NODE_KINDS,
  ENGINE_LIMITS,
  WORLD_SPEC_VERSION,
  type WorldPlan,
} from '../src/engine/schema'
import { validateWorldPlan } from '../src/engine/validate'
import type { Env } from './types'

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

function extractJsonPayload(rawOutput: unknown): { ok: true; value: unknown } | { ok: false; rawText: string; reason: string } {
  if (rawOutput === null || rawOutput === undefined) {
    return { ok: false, rawText: '', reason: '模型返回空响应' }
  }

  let candidate: unknown = rawOutput
  if (typeof rawOutput === 'object' && 'response' in (rawOutput as Record<string, unknown>)) {
    candidate = (rawOutput as Record<string, unknown>).response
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

  // Strip optional markdown code fences if emitted despite json_object mode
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

async function runLlamaJson(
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
    const inference = runFn(model, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: maxTokens,
      temperature,
      response_format: schema
        ? { type: 'json_schema', json_schema: schema }
        : { type: 'json_object' },
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        inference,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new ModelCallError('模型响应超时，请稍后重试。')), MODEL_TIMEOUT_MS)
        }),
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  } catch (err) {
    if (err instanceof ModelCallError) throw err
    throw new ModelCallError('模型服务暂时无法响应，请稍后重试。')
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
    properties: Object.fromEntries(paletteKeys.map(key => [key, stringSchema])),
    required: paletteKeys,
  },
  primaryMechanic: stringSchema,
  controlsPlan: stringListSchema,
  visualLayers: stringListSchema,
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
  "primaryMechanic": "清晰说明主控件（滑块算术或按钮阈值循环）如何改变世界状态与视觉",
  "controlsPlan": ["主控件设计...", "可选次控件..."],
  "visualLayers": ["背景层...", "随状态变化的互动主体层...", "随阈值显露或点亮的细节层..."],
  "verificationGoals": ["动作轨迹验证目标1...", "动作轨迹验证目标2..."]
}
禁止任何外部链接、脚本或 HTML 代码。`

const BUILD_SCHEMA_GUIDE = `你是 World Foundry 的声明式微缩世界构建器。
你必须严格输出单个 WorldSpec v${WORLD_SPEC_VERSION} JSON 对象，禁止输出任何 JS/HTML/CSS 代码或外部 URL。
核心硬性约束：
1. version: ${WORLD_SPEC_VERSION}；id: 小写字母/数字/短横线 slug；title (1..48字)；summary (1..160字)；atmosphere 属于 [${ALLOWED_ATMOSPHERES.join(', ')}]。
2. palette: 7个十六进制色值 skyTop, skyBottom, surface, accent, accentSoft, ink, panel。
3. stage: { "width": 640, "height": 390, "caption": "操作提示" }。
4. states: 1..${ENGINE_LIMITS.maxStates} 项，每项为 { id, label, type: "number", min, max, step, initial, unit? } 或 { id, label, type: "boolean", initial }。initial 必须在 [min, max] 内且 min < max, step > 0。
5. derived (可选 0..${ENGINE_LIMITS.maxDerived}): 仅引用 states 或更早的 derived。允许的 expr.op: const, var, add(args:2..6), sub(left,right), mul(args:2..6), div(left,right,fallback?), mod(left,right), clamp(value,min,max), lerp(t,from,to), norm(value,min,max), abs(value), round(value,decimals?), wave(value,period,amplitude?,phase?), if(when,then,else)。
6. controls: 1..${ENGINE_LIMITS.maxControls} 项，且必须有且仅有 1 项 "primary": true：
   - slider: { id, kind: "slider", label, primary?, stateId, minLabel?, maxLabel?, shortcutHint? }
   - button: { id, kind: "button", label, primary?, actionId, shortcutHint? }。按钮的 id 用于探针 controlId，actionId 用于规则 on。建议统一取同一个字符串，例如按钮 id/actionId 和 rule.on 都用 "press"。rule.id 则独立命名。
   - toggle: { id, kind: "toggle", label, primary?, stateId, onLabel?, offLabel? }
7. rules: 0..${ENGINE_LIMITS.maxRules} 项，每项 { id, on, when?, effects: 1..8, stop? }。
   - condition.op: eq, neq, gt, gte, lt, lte, between(ref,min,max), and(args), or(args), not(arg)。
   - effect.op: set(target,value), setExpr(target,expr), add(target,amount,wrap?), toggle(target), reset(target?)。每次点击只需递增计数时，用 {"op":"add","target":"count","amount":1}。若另有视觉开关，从计数派生显示或用绑定条件；只修改 states 中声明的可变变量。
   - 若做按钮阈值循环（如第4次归零），将阈值重置规则放前面并设 "stop": true，递增规则放后面。
8. narratives: 1..12 项 { id, when?, title, detail, tone?: "calm"|"active"|"highlight"|"warn" }，最后一条必须无 when 作为兜底，且交互过程中至少触发 2 条不同叙事。
9. metrics (可选 1..4 项): { id, label, ref, unit?, maxDisplay? }。
10. nodes: 目标 8..12 个精心摆放的 SVG 场景节点（至少 6 个）（总数不超过 ${ENGINE_LIMITS.maxNodes}，嵌套深度不超过 ${ENGINE_LIMITS.maxNodeDepth}）：
   - 允许 kind: ${ALLOWED_NODE_KINDS.join(', ')}。
   - fill/stroke 仅允许 "none"、#RRGGBB 或 "url(#grad-sky)" / "url(#grad-surface)" / "url(#grad-accent)" / "url(#grad-glow)"。
   - 节点必须有唯一 id，例如 {"id":"lamp","kind":"circle","cx":320,"cy":160,"r":18,"fill":"#F2B65C","bind":{"visibleWhen":{"op":"gte","ref":"deliveries","value":1}}}。
   - 简单数值条件的字段为 op/ref/value，例如 {"op":"gte","ref":"deliveries","value":1}。表达式变量为 {"op":"var","ref":"deliveries"}。
   - glow 仅允许: ${ALLOWED_GLOWS.join(', ')}；motion 仅允许: ${ALLOWED_MOTIONS.join(', ')}。
   - 至少 3 个不同的可见图元分别绑定主控件状态。例如滑块同时改变云的位置、窗灯透明度和星环旋转；不要只改变文字或单个灯。至少 3 个节点包含 bind（visibleWhen / opacity / translateX / translateY / rotate+rotateOrigin / scale+scaleOrigin / fillWhen）且在交互时切实发生变化！
11. probes (建议 2..4 项): { id, label, steps: [{type:"slider",controlId,value}|{type:"button",controlId}|{type:"toggle",controlId,value}], expect: Condition }，用于服务端确定性轨迹断言。`

export async function runPlanCall(
  env: Env,
  prompt: string,
  previousSummary?: string,
): Promise<{ plan: WorldPlan; model: string }> {
  if (!isGenerationAvailable(env) || !env.AI) {
    throw new ModelUnavailableError()
  }
  const model = resolveAiModel(env)
  const userPrompt = previousSummary
    ? `用户原始/迭代创意：${prompt}\n已有版本概要：${previousSummary}\n请在此基础上规划一个全新可玩版本，输出 WorldPlan JSON。`
    : `用户创意：${prompt}\n请规划一个具有清晰机制与诗意视觉的微缩可玩世界，输出 WorldPlan JSON。`

  const raw = await runLlamaJson(env.AI, model, PLAN_SYSTEM_PROMPT, userPrompt, 1100, 0.25, PLAN_SCHEMA)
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
    '请严格按 WorldSpec v1 规范生成完整可运行的 JSON。确保所有引用的变量/动作均已声明、主控件(primary:true)唯一、至少3个视觉节点绑定了状态变化、所有 probes 断言与规则一致。仅输出 JSON 对象。',
  ].join('\n\n')

  const raw = await runLlamaJson(env.AI, model, BUILD_SCHEMA_GUIDE, userPrompt, 3200, 0.25)
  const extracted = extractJsonPayload(raw)
  if (!extracted.ok) {
    // Return diagnostic wrapper so verify records a clear failed evidence version and allows 1 repair
    return {
      specCandidate: {
        _parseError: extracted.reason,
        _rawPreview: extracted.rawText,
      },
      model,
    }
  }
  return { specCandidate: extracted.value, model }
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

  const userPrompt = [
    `用户创意：${prompt}`,
    plan ? `原始规划 WorldPlan：\n${JSON.stringify(plan, null, 2)}` : '',
    `上一版未通过服务端校验的失败检查项：\n${failedSummary}`,
    `上一版规范 JSON（截断保护）：\n${JSON.stringify(previousSpec).slice(0, 14_000)}`,
    '请针对上述失败检查项逐一修复，输出一个完整且严格合法的 WorldSpec v1 JSON 对象（不要省略任何必需字段，不要输出多余说明）。',
  ]
    .filter(Boolean)
    .join('\n\n')

  const raw = await runLlamaJson(env.AI, model, BUILD_SCHEMA_GUIDE, userPrompt, 3200, 0.2)
  const extracted = extractJsonPayload(raw)
  const repairReason = failedChecks
    .filter((c) => !c.passed)
    .map((c) => `${c.label}：${c.detail}`)
    .join('；')
    .slice(0, 280)

  if (!extracted.ok) {
    return {
      specCandidate: {
        _parseError: extracted.reason,
        _rawPreview: extracted.rawText,
      },
      model,
      repairReason,
    }
  }
  return {
    specCandidate: extracted.value,
    model,
    repairReason,
  }
}
