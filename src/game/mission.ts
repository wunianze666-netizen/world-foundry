export type MissionMode = 'start' | 'tide' | 'bearing' | 'signal' | 'complete'

export type MissionStage = 'start' | 'tidepool' | 'beacon' | 'compass' | 'signal' | 'complete'

export interface MissionHotspot {
  x: number
  y: number
  label: string
}

export type MissionAction =
  | { type: 'value'; value: number }
  | { type: 'action' }
  | { type: 'hotspot' }

export interface MissionState {
  readonly stage: MissionStage
  readonly chapter: number
  readonly total: number
  readonly tide: number
  readonly bearing: number
  readonly signal: number
  readonly clueFound: boolean
  readonly bearingsLocked: number
  readonly compassRetrieved: boolean
  readonly signalsSent: number
  readonly feedback: string
}

export interface MissionView {
  headline: string
  instruction: string
  feedback: string
  chapter: number
  total: number
  mode: MissionMode
  value: number
  min: number
  max: number
  step: number
  valueLabel: string
  actionLabel: string
  hotspot?: MissionHotspot
}

const TOTAL_CHAPTERS = 4

const TIDE_RANGE = { min: 0.4, max: 4.8, step: 0.2, initial: 4.2, compassInitial: 3.0 } as const
const TIDEPOOL_WINDOW = { min: 1.6, max: 2.4 } as const
const EXTREME_LOW_TIDE_MAX = 0.8

const BEARING_RANGE = { min: 0, max: 355, step: 5, initial: 180 } as const
const BEARING_TOLERANCE = 5

interface BearingTarget {
  readonly name: string
  readonly target: number
  readonly landmark: string
  readonly clueNote: string
}

const BEARING_TARGETS: readonly BearingTarget[] = [
  {
    name: '新月基准',
    target: 65,
    landmark: '东北东弯月',
    clueNote: '065° 新月基准',
  },
  {
    name: '外礁航道',
    target: 220,
    landmark: '西南外礁涌道',
    clueNote: '220° 外礁航道',
  },
  {
    name: '西北远崖',
    target: 315,
    landmark: '西北玄武岩海岬',
    clueNote: '315° 西北远崖',
  },
] as const

const SIGNAL_RANGE = { min: 100, max: 900, step: 50, initial: 100 } as const

interface SignalPulseTarget {
  readonly name: string
  readonly target: number
  readonly hint: string
}

const SIGNAL_TARGETS: readonly SignalPulseTarget[] = [
  {
    name: '起芒破雾',
    target: 300,
    hint: '按罗盘内环「起芒」刻度，将光强调至 300 lm 后点击发射第一段破雾光脉。',
  },
  {
    name: '满辉主闪',
    target: 750,
    hint: '按罗盘中环「满辉」刻度（较首段 300 lm 增幅 +450 lm），将光强调至 750 lm 后点击发射。',
  },
  {
    name: '收稳归航',
    target: 500,
    hint: '按罗盘外环「收稳」刻度，将光强回调至 500 lm 后点击发射第三段归航光脉。',
  },
] as const

// Normalized coordinates in the LEFT half (768x1024 portrait) of public/exhibit-covers.webp
const HOTSPOTS = {
  starfish: { x: 0.63, y: 0.75, label: '勘察潮池海星' },
  telescope: { x: 0.53, y: 0.15, label: '触发穹顶黄铜主镜' },
  compass: { x: 0.48, y: 0.84, label: '拾取黄铜罗盘' },
  lantern: { x: 0.41, y: 0.27, label: '点亮观星台总信号' },
} as const satisfies Record<string, MissionHotspot>

function snapToStep(raw: number, min: number, max: number, step: number, decimals: number): number | null {
  if (!Number.isFinite(raw)) return null
  const clamped = Math.min(max, Math.max(min, raw))
  const steps = Math.round((clamped - min) / step)
  const snapped = min + steps * step
  const factor = 10 ** decimals
  const rounded = Math.round(snapped * factor) / factor
  return Math.min(max, Math.max(min, rounded))
}

function formatTide(meters: number): string {
  return `${meters.toFixed(1)} m`
}

function formatBearing(degrees: number): string {
  return `${String(degrees).padStart(3, '0')}°`
}

function compassDirection(degrees: number): string {
  const sectors = ['正北 (N)', '东北 (NE)', '正东 (E)', '东南 (SE)', '正南 (S)', '西南 (SW)', '正西 (W)', '西北 (NW)']
  const index = Math.round((((degrees % 360) + 360) % 360) / 45) % 8
  return sectors[index]
}

function tideZoneLabel(meters: number): string {
  if (meters >= 3.4) return '满潮漫堤'
  if (meters > TIDEPOOL_WINDOW.max) return '初退岩阶'
  if (meters >= TIDEPOOL_WINDOW.min) return '中退潮池'
  if (meters > EXTREME_LOW_TIDE_MAX) return '浅滩退水'
  return '极枯露礁'
}

function signalToneLabel(lumens: number): string {
  if (lumens <= 200) return '微光'
  if (lumens <= 400) return '起芒'
  if (lumens <= 600) return '稳辉'
  return '满辉'
}

function isInTidepoolWindow(tide: number): boolean {
  return tide >= TIDEPOOL_WINDOW.min && tide <= TIDEPOOL_WINDOW.max
}

function isAtExtremeLowTide(tide: number): boolean {
  return tide <= EXTREME_LOW_TIDE_MAX
}

function isBearingAligned(current: number, target: number): boolean {
  return Math.abs(current - target) <= BEARING_TOLERANCE
}

function tidepoolValueFeedback(tide: number, clueFound: boolean): string {
  if (clueFound) {
    return `当前潮高 ${formatTide(tide)}；你已记下潮池刻痕（065° / 220° / 315°），可直接登上青铜穹顶。`
  }
  if (tide > TIDEPOOL_WINDOW.max) {
    return tide >= 3.4
      ? `海水正处于 ${formatTide(tide)} 满潮位，阶梯状玄武岩潮池被浪花浸没，请继续调低潮高。`
      : `潮高降至 ${formatTide(tide)}，上层石阶已露湿痕，但右下海星潮池仍在浪下，再退至 2.4 m 以下即可探池。`
  }
  if (tide < TIDEPOOL_WINDOW.min) {
    return `潮高 ${formatTide(tide)} 已退过中层潮池，池水抽干后海藻遮住了石壁刻痕；请回调至 1.6 m–2.4 m。`
  }
  return `潮高 ${formatTide(tide)} 正好蓄住一汪清澈中退潮池，朱红海星已在右下玄武岩池底清晰显露！`
}

function bearingValueFeedback(bearing: number, bearingsLocked: number): string {
  if (bearingsLocked >= BEARING_TARGETS.length) {
    return `三向方位均已锁定（当前主镜 ${formatBearing(bearing)}），点击穹顶黄铜主镜即可向下折射导引光柱。`
  }
  const target = BEARING_TARGETS[bearingsLocked]
  const diff = target.target - bearing
  const absDiff = Math.abs(diff)
  if (absDiff <= BEARING_TOLERANCE) {
    return `主镜读数 ${formatBearing(bearing)}，已精准套住「${target.name}」（目标 ${formatBearing(target.target)}），点击按钮锁定！`
  }
  const direction = diff > 0 ? '向右调高' : '向左调低'
  if (absDiff <= 25) {
    return `很接近「${target.name}」了！当前 ${formatBearing(bearing)}，只需再${direction}约 ${absDiff}° 至 ${formatBearing(target.target)} 附近。`
  }
  return `当前主镜指向 ${formatBearing(bearing)}（${compassDirection(bearing)}），请${direction}至 ${formatBearing(target.target)} 附近以对准${target.landmark}。`
}

function compassTideValueFeedback(tide: number, compassRetrieved: boolean): string {
  if (compassRetrieved) {
    return `当前潮高 ${formatTide(tide)}；黄铜罗盘已安全收好，可随时返回观星台点亮信号。`
  }
  if (tide > TIDEPOOL_WINDOW.max) {
    return `海面尚在 ${formatTide(tide)} 高位，穹顶导引光柱正落于水下深礁；请将潮高持续退至 0.8 m 及以下。`
  }
  if (tide > EXTREME_LOW_TIDE_MAX) {
    return `当前潮高 ${formatTide(tide)}，已越过海星潮池，但最前方的底层暗槽仍在浪下，请继续退至 0.8 m 以下。`
  }
  return `潮高退至 ${formatTide(tide)} 极枯露礁！穹顶光柱正照在最底层玄武岩暗槽的黄铜罗盘上。`
}

function signalValueFeedback(signal: number, signalsSent: number): string {
  if (signalsSent >= SIGNAL_TARGETS.length) {
    return `三段光脉均已蓄能完毕（当前 ${signal} lm），点击观星台暖光拱窗即可向全湾发出信号。`
  }
  const pulse = SIGNAL_TARGETS[signalsSent]
  const diff = pulse.target - signal
  if (diff === 0) {
    return `光强 ${signal} lm 与「${pulse.name}」刻度完全契合，点击按钮发射第 ${signalsSent + 1}/3 段光脉！`
  }
  const absDiff = Math.abs(diff)
  if (diff > 0) {
    return absDiff === SIGNAL_RANGE.step
      ? `当前 ${signal} lm 仅差一格（再调高 ${SIGNAL_RANGE.step} lm 即达 ${pulse.target} lm）。`
      : `当前光强 ${signal} lm 偏暗，尚难穿透外海夜雾，请调高至 ${pulse.target} lm。`
  }
  return absDiff === SIGNAL_RANGE.step
    ? `当前 ${signal} lm 略亮一格（再调低 ${SIGNAL_RANGE.step} lm 即达 ${pulse.target} lm）。`
    : `当前光强 ${signal} lm 过炽，会在海雾中炫光散射，请回调至 ${pulse.target} lm。`
}

export function newMission(): MissionState {
  return {
    stage: 'start',
    chapter: 0,
    total: TOTAL_CHAPTERS,
    tide: TIDE_RANGE.initial,
    bearing: BEARING_RANGE.initial,
    signal: SIGNAL_RANGE.initial,
    clueFound: false,
    bearingsLocked: 0,
    compassRetrieved: false,
    signalsSent: 0,
    feedback: '夜雾正涌向玄武岩观星台，返航小舟等待着精准的潮汐灯标信号。',
  }
}

export function missionReducer(state: MissionState, action: MissionAction): MissionState {
  switch (action.type) {
    case 'value':
      return handleValue(state, action.value)
    case 'action':
      return handleAction(state)
    case 'hotspot':
      return handleHotspot(state)
  }
}

function handleValue(state: MissionState, rawValue: number): MissionState {
  switch (state.stage) {
    case 'start':
      return {
        ...state,
        feedback: '请先点击「开始观星台值守」登上玄武岩栈道，再调节潮汐水位。',
      }

    case 'tidepool': {
      const nextTide = snapToStep(rawValue, TIDE_RANGE.min, TIDE_RANGE.max, TIDE_RANGE.step, 1)
      if (nextTide === null) {
        return {
          ...state,
          feedback: `潮位读数无效，保持当前潮高 ${formatTide(state.tide)}。`,
        }
      }
      return {
        ...state,
        tide: nextTide,
        feedback: tidepoolValueFeedback(nextTide, state.clueFound),
      }
    }

    case 'beacon': {
      const nextBearing = snapToStep(rawValue, BEARING_RANGE.min, BEARING_RANGE.max, BEARING_RANGE.step, 0)
      if (nextBearing === null) {
        return {
          ...state,
          feedback: `方位读数无效，主镜保持在 ${formatBearing(state.bearing)}。`,
        }
      }
      return {
        ...state,
        bearing: nextBearing,
        feedback: bearingValueFeedback(nextBearing, state.bearingsLocked),
      }
    }

    case 'compass': {
      const nextTide = snapToStep(rawValue, TIDE_RANGE.min, TIDE_RANGE.max, TIDE_RANGE.step, 1)
      if (nextTide === null) {
        return {
          ...state,
          feedback: `潮位读数无效，保持当前潮高 ${formatTide(state.tide)}。`,
        }
      }
      return {
        ...state,
        tide: nextTide,
        feedback: compassTideValueFeedback(nextTide, state.compassRetrieved),
      }
    }

    case 'signal': {
      const nextSignal = snapToStep(rawValue, SIGNAL_RANGE.min, SIGNAL_RANGE.max, SIGNAL_RANGE.step, 0)
      if (nextSignal === null) {
        return {
          ...state,
          feedback: `光强读数无效，保持当前 ${state.signal} lm。`,
        }
      }
      return {
        ...state,
        signal: nextSignal,
        feedback: signalValueFeedback(nextSignal, state.signalsSent),
      }
    }

    case 'complete':
      return {
        ...state,
        feedback: '本次观星信号任务已圆满完成，点击下方按钮可重置并重新体验。',
      }
  }
}

function handleAction(state: MissionState): MissionState {
  switch (state.stage) {
    case 'start':
      return {
        ...state,
        stage: 'tidepool',
        chapter: 1,
        tide: TIDE_RANGE.initial,
        feedback: '你踏上湿润的玄武岩栈道。当前正值 4.2 m 满潮，先调低潮高露出中退潮池吧。',
      }

    case 'tidepool': {
      if (state.clueFound) {
        return {
          ...state,
          stage: 'beacon',
          chapter: 2,
          bearing: BEARING_RANGE.initial,
          feedback: '你沿着石阶登上青铜穹顶。请依潮池刻痕依次校准 065°、220°、315° 三个方位。',
        }
      }
      if (!isInTidepoolWindow(state.tide)) {
        return {
          ...state,
          feedback: tidepoolValueFeedback(state.tide, false),
        }
      }
      return {
        ...state,
        feedback: `潮高 ${formatTide(state.tide)} 正好露出中退潮池，请先点击画面右下的「${HOTSPOTS.starfish.label}」热点读取岩壁刻痕。`,
      }
    }

    case 'beacon': {
      if (state.bearingsLocked >= BEARING_TARGETS.length) {
        return {
          ...state,
          feedback: `三向方位均已就位，请点击画面顶部的「${HOTSPOTS.telescope.label}」热点，将校准光柱投向礁底暗槽。`,
        }
      }
      const currentTarget = BEARING_TARGETS[state.bearingsLocked]
      if (!isBearingAligned(state.bearing, currentTarget.target)) {
        const diff = currentTarget.target - state.bearing
        const direction = diff > 0 ? '向右调高' : '向左调低'
        return {
          ...state,
          feedback: `尚未对准「${currentTarget.name}」（当前 ${formatBearing(state.bearing)}，偏差 ${Math.abs(diff)}°）；请${direction}至 ${formatBearing(currentTarget.target)}（±${BEARING_TOLERANCE}°）再锁定。`,
        }
      }
      const nextLocked = state.bearingsLocked + 1
      if (nextLocked < BEARING_TARGETS.length) {
        const nextTarget = BEARING_TARGETS[nextLocked]
        return {
          ...state,
          bearingsLocked: nextLocked,
          feedback: `已锁定「${currentTarget.name}」(${nextLocked}/3)！下一目标：转至 ${formatBearing(nextTarget.target)} 对准${nextTarget.landmark}。`,
        }
      }
      return {
        ...state,
        bearingsLocked: nextLocked,
        feedback: `已锁定「${currentTarget.name}」(3/3)！青铜棱镜三向光路贯通，点击穹顶上的「${HOTSPOTS.telescope.label}」即可向下投射导引光柱。`,
      }
    }

    case 'compass': {
      if (state.compassRetrieved) {
        return {
          ...state,
          stage: 'signal',
          chapter: 4,
          signal: SIGNAL_RANGE.initial,
          feedback: '黄铜罗盘已嵌入灯室仪盘，三圈灯语刻度亮起：起芒 300 lm → 满辉 750 lm → 收稳 500 lm。',
        }
      }
      if (!isAtExtremeLowTide(state.tide)) {
        return {
          ...state,
          feedback: compassTideValueFeedback(state.tide, false),
        }
      }
      return {
        ...state,
        feedback: `极枯礁槽已显露（${formatTide(state.tide)}），请先点击画面下方的「${HOTSPOTS.compass.label}」热点拾取罗盘。`,
      }
    }

    case 'signal': {
      if (state.signalsSent >= SIGNAL_TARGETS.length) {
        return {
          ...state,
          feedback: `三段光脉已蓄能完毕，请点击观星台塔身拱窗上的「${HOTSPOTS.lantern.label}」热点发出总信号。`,
        }
      }
      const pulse = SIGNAL_TARGETS[state.signalsSent]
      if (state.signal !== pulse.target) {
        const direction = state.signal < pulse.target ? '调高' : '调低'
        return {
          ...state,
          feedback: `当前 ${state.signal} lm 与「${pulse.name}」不符，已发出的 ${state.signalsSent} 段光脉不受影响；请${direction}至 ${pulse.target} lm 再发射。`,
        }
      }
      const nextSent = state.signalsSent + 1
      if (nextSent < SIGNAL_TARGETS.length) {
        const nextPulse = SIGNAL_TARGETS[nextSent]
        return {
          ...state,
          signalsSent: nextSent,
          feedback: `第 ${nextSent}/3 段「${pulse.name}」（${pulse.target} lm）发射成功！接下来准备「${nextPulse.name}」（${nextPulse.target} lm）。`,
        }
      }
      return {
        ...state,
        signalsSent: nextSent,
        feedback: `第 3/3 段「${pulse.name}」（${pulse.target} lm）齐备！点击画面中观星台暖光拱窗的「${HOTSPOTS.lantern.label}」点亮全湾灯标。`,
      }
    }

    case 'complete':
      return newMission()
  }
}

function handleHotspot(state: MissionState): MissionState {
  switch (state.stage) {
    case 'start':
      return {
        ...state,
        feedback: '任务尚未启程，请先点击「开始观星台值守」。',
      }

    case 'tidepool': {
      if (state.clueFound) {
        return {
          ...state,
          feedback: '潮池刻痕已记录完整（065° 新月、220° 外礁航道、315° 西北远崖），点击下方按钮即可登上穹顶。',
        }
      }
      if (!isInTidepoolWindow(state.tide)) {
        return {
          ...state,
          feedback: `当前潮高 ${formatTide(state.tide)} 无法近观潮池，请先将潮高调至 1.6 m–2.4 m 之间。`,
        }
      }
      return {
        ...state,
        clueFound: true,
        feedback:
          '朱红海星旁的玄武岩刻痕清晰浮现：主镜须依次对准「065° 新月基准」「220° 外礁航道」「315° 西北远崖」三处标点。',
      }
    }

    case 'beacon': {
      if (state.bearingsLocked < BEARING_TARGETS.length) {
        const currentTarget = BEARING_TARGETS[state.bearingsLocked]
        return {
          ...state,
          feedback: `主镜尚需完成三向定标（当前 ${state.bearingsLocked}/3），请先将方位调至 ${formatBearing(currentTarget.target)} 并点击锁定。`,
        }
      }
      return {
        ...state,
        stage: 'compass',
        chapter: 3,
        tide: TIDE_RANGE.compassInitial,
        feedback:
          '穹顶黄铜主镜折射出一束金青导引光柱，直指海湾最底层礁槽！趁潮位回落，将潮高退至 0.8 m 以下探寻沉礁遗物。',
      }
    }

    case 'compass': {
      if (state.compassRetrieved) {
        return {
          ...state,
          feedback: '黄铜罗盘已收在手中，点击下方按钮即可返回观星台灯室校准信号。',
        }
      }
      if (!isAtExtremeLowTide(state.tide)) {
        return {
          ...state,
          feedback: `当前潮高 ${formatTide(state.tide)}，暗槽仍在浪下，请先将潮高退至 0.8 m 及以下再拾取罗盘。`,
        }
      }
      return {
        ...state,
        compassRetrieved: true,
        feedback:
          '你从极枯暗槽中取回黄铜罗盘！表盖内侧镌刻着三段无须掐秒的稳定灯语：起芒 300 lm、满辉 750 lm、收稳 500 lm。',
      }
    }

    case 'signal': {
      if (state.signalsSent < SIGNAL_TARGETS.length) {
        const pulse = SIGNAL_TARGETS[state.signalsSent]
        return {
          ...state,
          feedback: `灯室蓄能尚未完成（${state.signalsSent}/3），请先将光强调至 ${pulse.target} lm 并点击发射「${pulse.name}」。`,
        }
      }
      return {
        ...state,
        stage: 'complete',
        chapter: TOTAL_CHAPTERS,
        feedback:
          '青铜穹顶与暖光拱窗齐声呼应，三段灯语化作稳定光柱穿透夜雾，外海小舟顺利循光归港！',
      }
    }

    case 'complete':
      return {
        ...state,
        feedback: '观星台灯标已常明不熄，点击下方「重新开始任务」即可再次值守。',
      }
  }
}

export function getMissionView(state: MissionState): MissionView {
  switch (state.stage) {
    case 'start':
      return {
        headline: '潮汐观星台 · 夜雾值守',
        instruction: '海雾正漫过玄武岩礁岸，点击按钮开始今晚的潮汐观星台信号筹备任务。',
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'start',
        value: state.tide,
        min: TIDE_RANGE.min,
        max: TIDE_RANGE.max,
        step: TIDE_RANGE.step,
        valueLabel: `潮高 ${formatTide(state.tide)} · ${tideZoneLabel(state.tide)}`,
        actionLabel: '开始观星台值守',
      }

    case 'tidepool': {
      const canInspect = !state.clueFound && isInTidepoolWindow(state.tide)
      return {
        headline: '第一章 · 退潮探池寻刻痕',
        instruction: state.clueFound
          ? '已记下三向刻痕（065° 新月、220° 外礁航道、315° 西北远崖），点击按钮登上青铜穹顶。'
          : canInspect
            ? `中退潮池已清澈显露，点击画面右下的「${HOTSPOTS.starfish.label}」热点读取岩壁方位刻痕。`
            : '拨动潮高滑块，将海水退至 1.6 m–2.4 m 的中退潮池区间，使潮池海星显露。',
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'tide',
        value: state.tide,
        min: TIDE_RANGE.min,
        max: TIDE_RANGE.max,
        step: TIDE_RANGE.step,
        valueLabel: state.clueFound
          ? `潮高 ${formatTide(state.tide)} · 线索已记`
          : `潮高 ${formatTide(state.tide)} · ${tideZoneLabel(state.tide)}`,
        actionLabel: state.clueFound
          ? '登上穹顶校准信标'
          : canInspect
            ? '等待勘察潮池'
            : '确认当前潮位',
        ...(canInspect ? { hotspot: { ...HOTSPOTS.starfish } } : {}),
      }
    }

    case 'beacon': {
      const allLocked = state.bearingsLocked >= BEARING_TARGETS.length
      const currentTarget = allLocked ? null : BEARING_TARGETS[state.bearingsLocked]
      return {
        headline: `第二章 · 穹顶三向校光 (${state.bearingsLocked}/3)`,
        instruction: allLocked
          ? `三向方位已全部锁定，点击穹顶上的「${HOTSPOTS.telescope.label}」热点，将导引光柱投向深礁暗槽。`
          : `依潮池刻痕将主镜转至 ${formatBearing(currentTarget!.target)}（±${BEARING_TOLERANCE}°）对准${currentTarget!.landmark}，再点击锁定。`,
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'bearing',
        value: state.bearing,
        min: BEARING_RANGE.min,
        max: BEARING_RANGE.max,
        step: BEARING_RANGE.step,
        valueLabel: `方位 ${formatBearing(state.bearing)} · ${compassDirection(state.bearing)}`,
        actionLabel: allLocked
          ? '等待折射光柱'
          : `锁定第 ${state.bearingsLocked + 1}/3 方位`,
        ...(allLocked ? { hotspot: { ...HOTSPOTS.telescope } } : {}),
      }
    }

    case 'compass': {
      const canRetrieve = !state.compassRetrieved && isAtExtremeLowTide(state.tide)
      return {
        headline: '第三章 · 极枯深礁取罗盘',
        instruction: state.compassRetrieved
          ? '黄铜罗盘已收入囊中，点击按钮返回观星台灯室校准三段光脉信号。'
          : canRetrieve
            ? `极枯暗槽已显露，点击画面下方礁槽中的「${HOTSPOTS.compass.label}」热点取回罗盘。`
            : '穹顶导引光柱已指明深礁暗槽，将潮高退至 0.8 m 及以下的极枯水位。',
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'tide',
        value: state.tide,
        min: TIDE_RANGE.min,
        max: TIDE_RANGE.max,
        step: TIDE_RANGE.step,
        valueLabel: state.compassRetrieved
          ? `潮高 ${formatTide(state.tide)} · 罗盘在手`
          : `潮高 ${formatTide(state.tide)} · ${tideZoneLabel(state.tide)}`,
        actionLabel: state.compassRetrieved
          ? '携带罗盘进入信号台'
          : canRetrieve
            ? '等待拾取罗盘'
            : '确认极枯潮位',
        ...(canRetrieve ? { hotspot: { ...HOTSPOTS.compass } } : {}),
      }
    }

    case 'signal': {
      const allSent = state.signalsSent >= SIGNAL_TARGETS.length
      const pulse = allSent ? null : SIGNAL_TARGETS[state.signalsSent]
      return {
        headline: `第四章 · 罗盘三段灯语 (${state.signalsSent}/3)`,
        instruction: allSent
          ? `三段光脉蓄能完毕，点击塔身暖光拱窗上的「${HOTSPOTS.lantern.label}」热点向全湾发信。`
          : pulse!.hint,
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'signal',
        value: state.signal,
        min: SIGNAL_RANGE.min,
        max: SIGNAL_RANGE.max,
        step: SIGNAL_RANGE.step,
        valueLabel: allSent
          ? `光强 ${state.signal} lm · 三脉齐备`
          : `光强 ${state.signal} lm · ${signalToneLabel(state.signal)}`,
        actionLabel: allSent
          ? '等待点亮总灯'
          : `发射第 ${state.signalsSent + 1}/3 段光脉`,
        ...(allSent ? { hotspot: { ...HOTSPOTS.lantern } } : {}),
      }
    }

    case 'complete':
      return {
        headline: '观星信号已就绪 · 航道通明',
        instruction: '观星台导航信号已稳稳穿透海湾夜雾，可点击按钮重置任务再次体验。',
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'complete',
        value: state.signal,
        min: SIGNAL_RANGE.min,
        max: SIGNAL_RANGE.max,
        step: SIGNAL_RANGE.step,
        valueLabel: `光强 ${state.signal} lm · 信号常明`,
        actionLabel: '重新开始任务',
      }
  }
}
