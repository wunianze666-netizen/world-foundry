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
  | { type: 'hint' }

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
  readonly route: number
}

export interface MissionView {
  headline: string
  instruction: string
  feedback: string
  note?: string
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

const SIGNAL_RANGE = { min: 100, max: 900, step: 50, initial: 100 } as const

interface BearingTarget {
  readonly name: string
  readonly target: number
}

interface SignalPulseTarget {
  readonly name: string
  readonly ring: string
  readonly target: number
}

interface MissionRoute {
  readonly bearings: readonly [BearingTarget, BearingTarget, BearingTarget]
  readonly signals: readonly [SignalPulseTarget, SignalPulseTarget, SignalPulseTarget]
}

const ROUTES: readonly [MissionRoute, MissionRoute] = [
  {
    bearings: [
      { name: '弯月', target: 65 },
      { name: '外礁', target: 220 },
      { name: '远崖', target: 315 },
    ],
    signals: [
      { name: '起芒', ring: '内环', target: 300 },
      { name: '满辉', ring: '中环', target: 750 },
      { name: '收稳', ring: '外环', target: 500 },
    ],
  },
  {
    bearings: [
      { name: '东屿', target: 40 },
      { name: '南岬', target: 140 },
      { name: '西湾', target: 285 },
    ],
    signals: [
      { name: '初光', ring: '内环', target: 250 },
      { name: '稳照', ring: '中环', target: 600 },
      { name: '长明', ring: '外环', target: 850 },
    ],
  },
] as const

// Normalized coordinates in the LEFT half (768x1024 portrait) of public/exhibit-covers.webp
const HOTSPOTS = {
  starfish: { x: 0.63, y: 0.75, label: '查看海星潮池' },
  telescope: { x: 0.53, y: 0.15, label: '折射主镜光柱' },
  compass: { x: 0.48, y: 0.84, label: '拾取黄铜罗盘' },
  lantern: { x: 0.41, y: 0.27, label: '点亮总信号' },
} as const satisfies Record<string, MissionHotspot>

function normalizeRouteIndex(route: number): number {
  if (!Number.isFinite(route)) return 0
  const idx = Math.trunc(route) % ROUTES.length
  return idx < 0 ? idx + ROUTES.length : idx
}

function getRoute(state: MissionState): MissionRoute {
  return ROUTES[normalizeRouteIndex(state.route)]
}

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

function formatBearingNote(route: MissionRoute): string {
  const entries = route.bearings.map((item) => `${item.name} ${formatBearing(item.target)}`)
  return `石壁刻痕：${entries.join(' · ')}`
}

function formatSignalNote(route: MissionRoute): string {
  const entries = route.signals.map((item) => `${item.name} ${item.target} lm`)
  return `罗盘刻盘：${entries.join(' · ')}`
}

function compassDirection(degrees: number): string {
  const sectors = ['正北', '东北', '正东', '东南', '正南', '西南', '正西', '西北']
  const index = Math.round((((degrees % 360) + 360) % 360) / 45) % 8
  return sectors[index]
}

function tideZoneLabel(meters: number): string {
  if (meters >= 3.4) return '满潮'
  if (meters > TIDEPOOL_WINDOW.max) return '初退'
  if (meters >= TIDEPOOL_WINDOW.min) return '潮池露头'
  if (meters > EXTREME_LOW_TIDE_MAX) return '浅滩'
  return '极枯'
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
    return '刻痕已经记好了，直接登上穹顶就行。'
  }
  if (tide > TIDEPOOL_WINDOW.max) {
    return tide >= 3.4
      ? '海水还漫着石阶，再往下退。'
      : '石阶露头了，潮池还在浪下，继续退到 2.4 m 以下。'
  }
  if (tide < TIDEPOOL_WINDOW.min) {
    return '退过头了，海藻遮住了池壁，回调到 1.6–2.4 m。'
  }
  return '水位刚好，右下的海星潮池露出来了。'
}

function bearingValueFeedback(bearing: number, bearingsLocked: number, route: MissionRoute): string {
  if (bearingsLocked >= route.bearings.length) {
    return '三处方位都锁好了，直接点顶部主镜打光。'
  }
  const target = route.bearings[bearingsLocked]
  const diff = target.target - bearing
  const absDiff = Math.abs(diff)
  if (absDiff <= BEARING_TOLERANCE) {
    return `镜筒对稳「${target.name}」了，现在可以锁定。`
  }
  const direction = diff > 0 ? '往右调高' : '往左调低'
  if (absDiff <= 25) {
    return `离「${target.name}」很近了，再${direction}一点。`
  }
  return `当前指向${compassDirection(bearing)}，${direction}找「${target.name}」。`
}

function compassTideValueFeedback(tide: number, compassRetrieved: boolean): string {
  if (compassRetrieved) {
    return '罗盘已经收好了，回灯室去发信号吧。'
  }
  if (tide > TIDEPOOL_WINDOW.max) {
    return '水位还高，光柱落在水下，继续往下退。'
  }
  if (tide > EXTREME_LOW_TIDE_MAX) {
    return '已退过海星池，底层暗槽还在浪下，再退到 0.8 m 以下。'
  }
  return '退到极枯了，光柱正照着槽里的黄铜罗盘。'
}

function signalValueFeedback(signal: number, signalsSent: number, route: MissionRoute): string {
  if (signalsSent >= route.signals.length) {
    return '三段光都齐了，直接点塔身暖窗发总信号。'
  }
  const pulse = route.signals[signalsSent]
  const diff = pulse.target - signal
  if (diff === 0) {
    return `亮度刚好压在「${pulse.name}」刻度上，可以发射。`
  }
  const absDiff = Math.abs(diff)
  if (diff > 0) {
    return absDiff === SIGNAL_RANGE.step
      ? `只差一格，再调高一格就到「${pulse.name}」。`
      : `当前 ${signal} lm 偏暗，再往高处推。`
  }
  return absDiff === SIGNAL_RANGE.step
    ? `高了一格，回调一格就到「${pulse.name}」。`
    : `当前 ${signal} lm 偏亮，往低处回调。`
}

function createMissionForRoute(route: number): MissionState {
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
    feedback: '',
    route: normalizeRouteIndex(route),
  }
}

export function newMission(): MissionState {
  return createMissionForRoute(0)
}

export function missionReducer(state: MissionState, action: MissionAction): MissionState {
  switch (action.type) {
    case 'value':
      return handleValue(state, action.value)
    case 'action':
      return handleAction(state)
    case 'hotspot':
      return handleHotspot(state)
    case 'hint':
      return handleHint(state)
  }
}

function handleValue(state: MissionState, rawValue: number): MissionState {
  const route = getRoute(state)

  switch (state.stage) {
    case 'start':
      return {
        ...state,
        feedback: '先点下方开始值守，再调潮位。',
      }

    case 'tidepool': {
      const nextTide = snapToStep(rawValue, TIDE_RANGE.min, TIDE_RANGE.max, TIDE_RANGE.step, 1)
      if (nextTide === null) {
        return {
          ...state,
          feedback: `潮位没变动，仍停在 ${formatTide(state.tide)}。`,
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
          feedback: `方位没变动，主镜仍指着 ${formatBearing(state.bearing)}。`,
        }
      }
      return {
        ...state,
        bearing: nextBearing,
        feedback: bearingValueFeedback(nextBearing, state.bearingsLocked, route),
      }
    }

    case 'compass': {
      const nextTide = snapToStep(rawValue, TIDE_RANGE.min, TIDE_RANGE.max, TIDE_RANGE.step, 1)
      if (nextTide === null) {
        return {
          ...state,
          feedback: `潮位没变动，仍停在 ${formatTide(state.tide)}。`,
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
          feedback: `亮度没变动，仍停在 ${state.signal} lm。`,
        }
      }
      return {
        ...state,
        signal: nextSignal,
        feedback: signalValueFeedback(nextSignal, state.signalsSent, route),
      }
    }

    case 'complete':
      return {
        ...state,
        feedback: '信号已经稳稳亮着了，点下方「再值一班」可以换刻痕重玩。',
      }
  }
}

function handleAction(state: MissionState): MissionState {
  const route = getRoute(state)

  switch (state.stage) {
    case 'start':
      return {
        ...state,
        stage: 'tidepool',
        chapter: 1,
        tide: TIDE_RANGE.initial,
        feedback: '',
      }

    case 'tidepool': {
      if (state.clueFound) {
        return {
          ...state,
          stage: 'beacon',
          chapter: 2,
          bearing: BEARING_RANGE.initial,
          feedback: '',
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
        feedback: `水位已经对了，先点画面右下的「${HOTSPOTS.starfish.label}」。`,
      }
    }

    case 'beacon': {
      if (state.bearingsLocked >= route.bearings.length) {
        return {
          ...state,
          feedback: `三处都锁稳了，点画面顶部的「${HOTSPOTS.telescope.label}」。`,
        }
      }
      const currentTarget = route.bearings[state.bearingsLocked]
      if (!isBearingAligned(state.bearing, currentTarget.target)) {
        const diff = currentTarget.target - state.bearing
        const direction = diff > 0 ? '往右调高' : '往左调低'
        const keepNote = state.bearingsLocked > 0 ? `前 ${state.bearingsLocked} 处保留着；` : ''
        return {
          ...state,
          feedback: `${keepNote}还没对上「${currentTarget.name}」（当前 ${formatBearing(state.bearing)}），${direction}再锁。`,
        }
      }
      const nextLocked = state.bearingsLocked + 1
      if (nextLocked < route.bearings.length) {
        const nextTarget = route.bearings[nextLocked]
        return {
          ...state,
          bearingsLocked: nextLocked,
          feedback: `「${currentTarget.name}」锁稳了（${nextLocked}/3），下一个找「${nextTarget.name}」。`,
        }
      }
      return {
        ...state,
        bearingsLocked: nextLocked,
        feedback: `「${currentTarget.name}」锁稳了（3/3），主镜光路已经贯通。`,
      }
    }

    case 'compass': {
      if (state.compassRetrieved) {
        return {
          ...state,
          stage: 'signal',
          chapter: 4,
          signal: SIGNAL_RANGE.initial,
          feedback: '',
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
        feedback: `暗槽已经露出，先点画面下方的「${HOTSPOTS.compass.label}」。`,
      }
    }

    case 'signal': {
      if (state.signalsSent >= route.signals.length) {
        return {
          ...state,
          feedback: `三段光都齐了，点塔身暖窗上的「${HOTSPOTS.lantern.label}」。`,
        }
      }
      const pulse = route.signals[state.signalsSent]
      if (state.signal !== pulse.target) {
        const direction = state.signal < pulse.target ? '往高处调' : '往低处调'
        const keepNote = state.signalsSent > 0 ? `前 ${state.signalsSent} 段已留稳；` : ''
        return {
          ...state,
          feedback: `${keepNote}当前 ${state.signal} lm 不合「${pulse.name}」刻度，${direction}再发。`,
        }
      }
      const nextSent = state.signalsSent + 1
      if (nextSent < route.signals.length) {
        const nextPulse = route.signals[nextSent]
        return {
          ...state,
          signalsSent: nextSent,
          feedback: `第 ${nextSent} 段「${pulse.name}」发出去了，下一段调到「${nextPulse.name}」。`,
        }
      }
      return {
        ...state,
        signalsSent: nextSent,
        feedback: `第 3 段「${pulse.name}」发出去了，三段灯语已经备齐。`,
      }
    }

    case 'complete':
      return createMissionForRoute(state.route + 1)
  }
}

function handleHotspot(state: MissionState): MissionState {
  const route = getRoute(state)

  switch (state.stage) {
    case 'start':
      return {
        ...state,
        feedback: '先点下方开始值守。',
      }

    case 'tidepool': {
      if (state.clueFound) {
        return {
          ...state,
          feedback: '三处刻痕都抄全了，点下方「登上穹顶」继续。',
        }
      }
      if (!isInTidepoolWindow(state.tide)) {
        return {
          ...state,
          feedback: `当前潮位 ${formatTide(state.tide)}，还看不了潮池，先调到 1.6–2.4 m。`,
        }
      }
      return {
        ...state,
        clueFound: true,
        feedback: '海星旁的岩壁刻着三处地标方位，已抄进笔记。',
      }
    }

    case 'beacon': {
      if (state.bearingsLocked < route.bearings.length) {
        const currentTarget = route.bearings[state.bearingsLocked]
        return {
          ...state,
          feedback: `主镜还差 ${route.bearings.length - state.bearingsLocked} 处没锁，先对准「${currentTarget.name}」锁定。`,
        }
      }
      return {
        ...state,
        stage: 'compass',
        chapter: 3,
        tide: TIDE_RANGE.compassInitial,
        feedback: '主镜折下一束光，照进海湾最底层的礁槽。',
      }
    }

    case 'compass': {
      if (state.compassRetrieved) {
        return {
          ...state,
          feedback: '罗盘已在手里，点下方「回灯室发信」继续。',
        }
      }
      if (!isAtExtremeLowTide(state.tide)) {
        return {
          ...state,
          feedback: `当前潮位 ${formatTide(state.tide)}，暗槽还在水下，先退到 0.8 m 以下。`,
        }
      }
      return {
        ...state,
        compassRetrieved: true,
        feedback: '打开罗盘表盖，三圈灯语刻度已经记进笔记。',
      }
    }

    case 'signal': {
      if (state.signalsSent < route.signals.length) {
        const pulse = route.signals[state.signalsSent]
        return {
          ...state,
          feedback: `灯语还差 ${route.signals.length - state.signalsSent} 段，先调好「${pulse.name}」发射。`,
        }
      }
      return {
        ...state,
        stage: 'complete',
        chapter: TOTAL_CHAPTERS,
        feedback: '这一班平安收尾；再值一班会换上另一套刻痕。',
      }
    }

    case 'complete':
      return {
        ...state,
        feedback: '信号已经稳稳亮着了，点下方「再值一班」可以换刻痕重玩。',
      }
  }
}

function handleHint(state: MissionState): MissionState {
  const route = getRoute(state)

  switch (state.stage) {
    case 'start':
      return {
        ...state,
        feedback: '提示：先点下方按钮开始值守，再调潮位。',
      }

    case 'tidepool': {
      if (state.clueFound) {
        return {
          ...state,
          feedback: '提示：刻痕已记好，点下方「登上穹顶」进入下一幕。',
        }
      }
      if (isInTidepoolWindow(state.tide)) {
        return {
          ...state,
          feedback: `提示：水位已经对了，直接点画面右下的「${HOTSPOTS.starfish.label}」。`,
        }
      }
      return {
        ...state,
        feedback: '提示：把潮位调到 1.6 m–2.4 m（例如 2.0 m），右下的海星就会露出来。',
      }
    }

    case 'beacon': {
      if (state.bearingsLocked >= route.bearings.length) {
        return {
          ...state,
          feedback: `提示：三处都锁好了，直接点画面顶部的「${HOTSPOTS.telescope.label}」。`,
        }
      }
      const target = route.bearings[state.bearingsLocked]
      return {
        ...state,
        feedback: `提示：把镜筒调到 ${formatBearing(target.target)}（±${BEARING_TOLERANCE}°）对准「${target.name}」，再点锁定。`,
      }
    }

    case 'compass': {
      if (state.compassRetrieved) {
        return {
          ...state,
          feedback: '提示：罗盘已经拿到，点下方「回灯室发信」进入最后一幕。',
        }
      }
      if (isAtExtremeLowTide(state.tide)) {
        return {
          ...state,
          feedback: `提示：水位够低了，直接点画面下方的「${HOTSPOTS.compass.label}」。`,
        }
      }
      return {
        ...state,
        feedback: '提示：把潮位一直退到 0.8 m 或更低（例如 0.6 m），底层礁槽才会露出。',
      }
    }

    case 'signal': {
      if (state.signalsSent >= route.signals.length) {
        return {
          ...state,
          feedback: `提示：三段光都齐了，直接点塔身暖窗上的「${HOTSPOTS.lantern.label}」。`,
        }
      }
      const pulse = route.signals[state.signalsSent]
      return {
        ...state,
        feedback: `提示：把亮度调到 ${pulse.target} lm（「${pulse.name}」），再点发射第 ${state.signalsSent + 1} 段光。`,
      }
    }

    case 'complete':
      return {
        ...state,
        feedback: '提示：这一班已经完成，点「再值一班」会换上另一套刻痕重玩。',
      }
  }
}

export function getMissionView(state: MissionState): MissionView {
  const route = getRoute(state)
  const routeIndex = normalizeRouteIndex(state.route)

  switch (state.stage) {
    case 'start':
      return {
        headline: routeIndex === 0 ? '海雾漫上来了' : '换潮再值一班',
        instruction:
          routeIndex === 0
            ? '今晚由你值守，先把灯标重新校准。'
            : '这班潮水露出的刻痕换了位置，重新校一遍灯标。',
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'start',
        value: state.tide,
        min: TIDE_RANGE.min,
        max: TIDE_RANGE.max,
        step: TIDE_RANGE.step,
        valueLabel: `${formatTide(state.tide)} · ${tideZoneLabel(state.tide)}`,
        actionLabel: routeIndex === 0 ? '开始值守' : '开始新一班',
      }

    case 'tidepool': {
      const canInspect = !state.clueFound && isInTidepoolWindow(state.tide)
      return {
        headline: state.clueFound ? '找到刻痕了' : canInspect ? '潮池露出来了' : '退潮看池',
        instruction: state.clueFound
          ? '三处方位已经抄下，上穹顶去对主镜。'
          : canInspect
            ? '点右下池底的海星，看看岩壁上的刻痕。'
            : '把潮位退到 1.6–2.4 m，露出右下的海星潮池。',
        feedback: state.feedback,
        ...(state.clueFound ? { note: formatBearingNote(route) } : {}),
        chapter: state.chapter,
        total: state.total,
        mode: 'tide',
        value: state.tide,
        min: TIDE_RANGE.min,
        max: TIDE_RANGE.max,
        step: TIDE_RANGE.step,
        valueLabel: state.clueFound
          ? `${formatTide(state.tide)} · 已记刻痕`
          : `${formatTide(state.tide)} · ${tideZoneLabel(state.tide)}`,
        actionLabel: state.clueFound ? '登上穹顶' : canInspect ? '先看潮池' : '继续调潮位',
        ...(canInspect ? { hotspot: { ...HOTSPOTS.starfish } } : {}),
      }
    }

    case 'beacon': {
      const allLocked = state.bearingsLocked >= route.bearings.length
      const currentTarget = allLocked ? null : route.bearings[state.bearingsLocked]
      const stepInstruction = allLocked
        ? '点顶部黄铜主镜，把光柱折向底层礁槽。'
        : state.bearingsLocked === 0
          ? `照刻痕把主镜转去对准「${currentTarget!.name}」，再点锁定。`
          : state.bearingsLocked === 1
            ? `接着把主镜对准「${currentTarget!.name}」，再点锁定。`
            : `最后对准「${currentTarget!.name}」，再点锁定。`

      return {
        headline: allLocked ? '主镜已贯通' : `对准主镜 (${state.bearingsLocked}/3)`,
        instruction: stepInstruction,
        feedback: state.feedback,
        note: formatBearingNote(route),
        chapter: state.chapter,
        total: state.total,
        mode: 'bearing',
        value: state.bearing,
        min: BEARING_RANGE.min,
        max: BEARING_RANGE.max,
        step: BEARING_RANGE.step,
        valueLabel: `${formatBearing(state.bearing)} · ${compassDirection(state.bearing)}`,
        actionLabel: allLocked ? '先点主镜' : `锁定「${currentTarget!.name}」`,
        ...(allLocked ? { hotspot: { ...HOTSPOTS.telescope } } : {}),
      }
    }

    case 'compass': {
      const canRetrieve = !state.compassRetrieved && isAtExtremeLowTide(state.tide)
      return {
        headline: state.compassRetrieved ? '拿到罗盘了' : canRetrieve ? '暗槽露底了' : '退到极枯',
        instruction: state.compassRetrieved
          ? '表盖里刻着三档光强，回灯室发信号。'
          : canRetrieve
            ? '点下面光柱照着的地方，拾起黄铜罗盘。'
            : '顺着光柱把潮位退到 0.8 m 以下，露出最底层礁槽。',
        feedback: state.feedback,
        ...(state.compassRetrieved ? { note: formatSignalNote(route) } : {}),
        chapter: state.chapter,
        total: state.total,
        mode: 'tide',
        value: state.tide,
        min: TIDE_RANGE.min,
        max: TIDE_RANGE.max,
        step: TIDE_RANGE.step,
        valueLabel: state.compassRetrieved
          ? `${formatTide(state.tide)} · 罗盘在手`
          : `${formatTide(state.tide)} · ${tideZoneLabel(state.tide)}`,
        actionLabel: state.compassRetrieved ? '回灯室发信' : canRetrieve ? '先取罗盘' : '继续退潮',
        ...(canRetrieve ? { hotspot: { ...HOTSPOTS.compass } } : {}),
      }
    }

    case 'signal': {
      const allSent = state.signalsSent >= route.signals.length
      const pulse = allSent ? null : route.signals[state.signalsSent]
      return {
        headline: allSent ? '灯语备齐了' : `三段灯语 (${state.signalsSent}/3)`,
        instruction: allSent
          ? '点塔身亮起的暖窗，把总信号发向海湾。'
          : `照罗盘${pulse!.ring}「${pulse!.name}」档调好亮度，发出第 ${state.signalsSent + 1} 段光。`,
        feedback: state.feedback,
        note: formatSignalNote(route),
        chapter: state.chapter,
        total: state.total,
        mode: 'signal',
        value: state.signal,
        min: SIGNAL_RANGE.min,
        max: SIGNAL_RANGE.max,
        step: SIGNAL_RANGE.step,
        valueLabel: allSent
          ? `${state.signal} lm · 三段已齐`
          : `${state.signal} lm · ${signalToneLabel(state.signal)}`,
        actionLabel: allSent ? '先点暖窗' : `发第 ${state.signalsSent + 1} 段「${pulse!.name}」`,
        ...(allSent ? { hotspot: { ...HOTSPOTS.lantern } } : {}),
      }
    }

    case 'complete':
      return {
        headline: '灯亮归港',
        instruction: '光柱穿过夜雾，湾外的小船正顺着灯光回来。',
        feedback: state.feedback,
        chapter: state.chapter,
        total: state.total,
        mode: 'complete',
        value: state.signal,
        min: SIGNAL_RANGE.min,
        max: SIGNAL_RANGE.max,
        step: SIGNAL_RANGE.step,
        valueLabel: `${state.signal} lm · 信号已亮`,
        actionLabel: '再值一班',
      }
  }
}
