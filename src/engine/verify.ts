import type { Check } from '../contract'
import { auditCompiledHtml, compileWorldHtml } from './compiler'
import type { ControlDef, WorldSpec } from './schema'
import {
  applyTraceStep,
  createInitialState,
  evaluateCondition,
  evaluateSceneVisuals,
  evaluateSnapshot,
  runTrace,
  type NodeVisualState,
  type StateMap,
  type WorldSnapshot,
} from './simulator'
import { validateWorldSpec } from './validate'

export interface VerificationResult {
  ok: boolean
  spec?: WorldSpec
  html: string
  checks: Check[]
  summary: string
}

function stateSignature(state: StateMap): string {
  const keys = Object.keys(state).sort()
  return keys.map((k) => `${k}=${String(state[k])}`).join('|')
}

function diffVisualSnapshots(
  a: Record<string, NodeVisualState>,
  b: Record<string, NodeVisualState>,
): string[] {
  const changed: string[] = []
  for (const id of Object.keys(a)) {
    const va = a[id]
    const vb = b[id]
    if (!vb) continue
    if (
      va.visible !== vb.visible ||
      Math.abs(va.opacity - vb.opacity) > 1e-3 ||
      Math.abs(va.translateX - vb.translateX) > 1e-2 ||
      Math.abs(va.translateY - vb.translateY) > 1e-2 ||
      Math.abs(va.rotate - vb.rotate) > 1e-2 ||
      Math.abs(va.scale - vb.scale) > 1e-3 ||
      va.fill !== vb.fill ||
      va.stroke !== vb.stroke ||
      va.glow !== vb.glow
    ) {
      changed.push(id)
    }
  }
  return changed
}

function checkBoundsInvariant(spec: WorldSpec, state: StateMap): string | null {
  for (const def of spec.states) {
    const val = state[def.id]
    if (def.type === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return `状态 ${def.id} 出现非有限数值`
      }
      if (val < def.min - 1e-6 || val > def.max + 1e-6) {
        return `状态 ${def.id}=${val} 超出 [${def.min}, ${def.max}]`
      }
    } else if (typeof val !== 'boolean') {
      return `布尔状态 ${def.id} 类型异常`
    }
  }
  return null
}

function exploreControl(spec: WorldSpec, ctrl: ControlDef): WorldSnapshot[] {
  const snapshots: WorldSnapshot[] = []
  let state = createInitialState(spec)
  snapshots.push(evaluateSnapshot(spec, state))

  if (ctrl.kind === 'slider') {
    const def = spec.states.find((s) => s.id === ctrl.stateId)
    if (def && def.type === 'number') {
      const mid = def.min + (def.max - def.min) / 2
      const quarter = def.min + (def.max - def.min) * 0.25
      const threeQuarter = def.min + (def.max - def.min) * 0.75
      for (const v of [def.min, quarter, mid, threeQuarter, def.max, def.initial]) {
        state = applyTraceStep(spec, state, { type: 'slider', controlId: ctrl.id, value: v })
        snapshots.push(evaluateSnapshot(spec, state))
      }
    }
  } else if (ctrl.kind === 'button') {
    for (let i = 0; i < 5; i++) {
      state = applyTraceStep(spec, state, { type: 'button', controlId: ctrl.id })
      snapshots.push(evaluateSnapshot(spec, state))
    }
  } else if (ctrl.kind === 'toggle') {
    for (const val of [true, false, true]) {
      state = applyTraceStep(spec, state, { type: 'toggle', controlId: ctrl.id, value: val })
      snapshots.push(evaluateSnapshot(spec, state))
    }
  }

  return snapshots
}

export function verifyWorld(input: unknown): VerificationResult {
  const validation = validateWorldSpec(input)
  if (!validation.ok || !validation.value) {
    const topIssues = validation.issues
      .slice(0, 6)
      .map((i) => `${i.path}: ${i.message}`)
      .join('；')
    const checks: Check[] = [
      {
        id: 'schema-allowlist',
        label: '规范白名单与边界校验（服务端）',
        passed: false,
        detail: `发现 ${validation.issues.length} 项规范问题：${topIssues}`,
      },
      {
        id: 'state-invariants',
        label: '初始状态与派生公式校验（服务端）',
        passed: false,
        detail: '因规范白名单校验未通过，未进入状态仿真阶段',
      },
      {
        id: 'control-reachability',
        label: '交互动作轨迹模拟（服务端）',
        passed: false,
        detail: '因规范白名单校验未通过，未执行交互轨迹模拟',
      },
      {
        id: 'visual-reactivity',
        label: '场景视觉绑定响应校验（服务端）',
        passed: false,
        detail: '因规范白名单校验未通过，未计算视觉响应',
      },
      {
        id: 'csp-self-contained',
        label: '自包含 CSP 产物安全审计（服务端）',
        passed: false,
        detail: '规范未通过校验，拒绝编译为 HTML 产物',
      },
    ]
    return {
      ok: false,
      html: '',
      checks,
      summary: `服务端校验失败（0/${checks.length}）：${topIssues}`,
    }
  }

  const spec = validation.value
  const checks: Check[] = []

  checks.push({
    id: 'schema-allowlist',
    label: '规范白名单与边界校验（服务端）',
    passed: true,
    detail: `通过全部白名单与边界检查（${spec.states.length} 个状态、${spec.derived?.length ?? 0} 个派生公式、${spec.controls.length} 个控件、${spec.rules.length} 条规则）`,
  })

  // 2. Initial state & derived formula check
  const initialState = createInitialState(spec)
  const initialSnap = evaluateSnapshot(spec, initialState)
  const initBoundErr = checkBoundsInvariant(spec, initialSnap.state)
  const nonFiniteDerived = Object.entries(initialSnap.derived).find(([, v]) => !Number.isFinite(v))
  const invariantPassed = !initBoundErr && !nonFiniteDerived
  checks.push({
    id: 'state-invariants',
    label: '初始状态与派生公式校验（服务端）',
    passed: invariantPassed,
    detail: invariantPassed
      ? `初始状态均在安全边界内，${Object.keys(initialSnap.derived).length} 个派生算术值有限且可求值`
      : initBoundErr ?? `派生变量 ${nonFiniteDerived?.[0]} 产生非有限值`,
  })

  // 3. Deterministic control reachability & trace exploration
  const allSnapshots: WorldSnapshot[] = [initialSnap]
  const unresponsiveControls: string[] = []
  let primaryChanged = false
  let boundViolationDuringTrace: string | null = null
  const seenNarratives = new Set<string>([initialSnap.narrative.id])

  for (const ctrl of spec.controls) {
    const snaps = exploreControl(spec, ctrl)
    const sigs = new Set(snaps.map((s) => stateSignature(s.state)))
    if (sigs.size < 2) {
      // Allow a dedicated reset button if initial state is already reset and another control mutates state
      const isResetOnly =
        ctrl.kind === 'button' &&
        spec.rules
          .filter((r) => r.on === ctrl.actionId)
          .every((r) =>
            r.effects.every(
              (e) =>
                e.op === 'reset' ||
                (e.op === 'set' && initialState[e.target] === e.value),
            ),
          )
      if (!isResetOnly || ctrl.primary) {
        unresponsiveControls.push(ctrl.label)
      }
    } else if (ctrl.primary) {
      primaryChanged = true
    }

    for (const snap of snaps) {
      allSnapshots.push(snap)
      seenNarratives.add(snap.narrative.id)
      if (!boundViolationDuringTrace) {
        boundViolationDuringTrace = checkBoundsInvariant(spec, snap.state)
      }
    }
  }

  // Also test combined interaction (e.g. toggling boolean then sweeping slider)
  const toggleCtrls = spec.controls.filter((c) => c.kind === 'toggle')
  const sliderCtrls = spec.controls.filter((c) => c.kind === 'slider')
  if (toggleCtrls.length > 0 && sliderCtrls.length > 0) {
    let comboState = createInitialState(spec)
    comboState = applyTraceStep(spec, comboState, {
      type: 'toggle',
      controlId: toggleCtrls[0].id,
      value: true,
    })
    const sliderDef = spec.states.find((s) => s.id === sliderCtrls[0].stateId)
    if (sliderDef && sliderDef.type === 'number') {
      for (const v of [sliderDef.min, sliderDef.min + (sliderDef.max - sliderDef.min) * 0.25, sliderDef.max]) {
        comboState = applyTraceStep(spec, comboState, {
          type: 'slider',
          controlId: sliderCtrls[0].id,
          value: v,
        })
        const snap = evaluateSnapshot(spec, comboState)
        allSnapshots.push(snap)
        seenNarratives.add(snap.narrative.id)
      }
    }
  }

  const uniqueStates = new Set(allSnapshots.map((s) => stateSignature(s.state))).size
  const reachabilityPassed =
    primaryChanged && unresponsiveControls.length === 0 && !boundViolationDuringTrace
  checks.push({
    id: 'control-reachability',
    label: '交互动作轨迹模拟（服务端）',
    passed: reachabilityPassed,
    detail: reachabilityPassed
      ? `服务端确定性轨迹遍历 ${allSnapshots.length} 步，抵达 ${uniqueStates} 种不同状态、${seenNarratives.size} 条状态叙事（纯服务端规则模拟，非浏览器渲染）`
      : boundViolationDuringTrace ??
        (!primaryChanged
          ? '主交互控件在轨迹模拟中未引发任何状态变化'
          : `以下控件在轨迹模拟中无有效状态变化：${unresponsiveControls.join('、')}`),
  })

  // 4. Visual binding reactivity across simulated trace
  const initialVisuals = evaluateSceneVisuals(spec, initialSnap)
  const changedNodes = new Set<string>()
  for (const snap of allSnapshots.slice(1)) {
    const visuals = evaluateSceneVisuals(spec, snap)
    for (const nodeId of diffVisualSnapshots(initialVisuals, visuals)) {
      changedNodes.add(nodeId)
    }
  }
  const visualPassed = changedNodes.size >= 2
  checks.push({
    id: 'visual-reactivity',
    label: '场景视觉绑定响应校验（服务端）',
    passed: visualPassed,
    detail: visualPassed
      ? `轨迹驱动 ${changedNodes.size} 个场景图元发生可观测视觉变化（可见性/位移/旋转/着色/光晕）`
      : `仅检测到 ${changedNodes.size} 个图元响应状态变化（至少需要 2 个绑定图元随交互变化）`,
  })

  // 5. Explicit deterministic trace probes (or determinism replay check)
  if (spec.probes && spec.probes.length > 0) {
    const failedProbes: string[] = []
    for (const probe of spec.probes) {
      const result = runTrace(spec, probe.steps)
      const ok = evaluateCondition(probe.expect, result.final.scope)
      if (!ok) {
        failedProbes.push(
          `${probe.label}（终态 ${stateSignature(result.final.state)}）`,
        )
      }
    }
    const probesPassed = failedProbes.length === 0
    checks.push({
      id: 'trace-probes',
      label: '确定性轨迹断言校验（服务端）',
      passed: probesPassed,
      detail: probesPassed
        ? `全部 ${spec.probes.length}/${spec.probes.length} 条确定性动作轨迹断言通过`
        : `有 ${failedProbes.length}/${spec.probes.length} 条轨迹断言未通过：${failedProbes.join('；')}`,
    })
  } else {
    // Replay primary control twice to confirm pure determinism
    const primary = spec.controls.find((c) => c.primary)!
    const runA = exploreControl(spec, primary).map((s) => stateSignature(s.state)).join('>')
    const runB = exploreControl(spec, primary).map((s) => stateSignature(s.state)).join('>')
    const deterministic = runA === runB
    checks.push({
      id: 'trace-probes',
      label: '确定性重放一致性校验（服务端）',
      passed: deterministic,
      detail: deterministic
        ? '同一动作序列两次确定性重放产出完全一致的状态轨迹（服务端验证，不含浏览器执行）'
        : '状态机重放结果不一致',
    })
  }

  // 6. Compile to self-contained CSP HTML & audit
  const html = compileWorldHtml(spec)
  const audit = auditCompiledHtml(html, spec)
  checks.push({
    id: 'csp-self-contained',
    label: '自包含 CSP 产物安全审计（服务端）',
    passed: audit.passed,
    detail: audit.detail,
  })

  const passedCount = checks.filter((c) => c.passed).length
  const ok = passedCount === checks.length

  return {
    ok,
    spec,
    html: audit.passed ? html : '',
    checks,
    summary: ok
      ? `服务端校验全部通过（${passedCount}/${checks.length}，浏览器运行需由前端沙箱 iframe 承担）`
      : `服务端校验未通过（${passedCount}/${checks.length}）：${checks
          .filter((c) => !c.passed)
          .map((c) => `${c.label} - ${c.detail}`)
          .join('；')}`,
  }
}
