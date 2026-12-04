import type { SceneNode, WorldSpec } from '../src/engine/schema'

export function promptTitle(prompt: string): string {
  const named = /《([^《》]{1,32})》/u.exec(prompt)?.[1]
  const opening = prompt.split(/[。！？!?，,；;：:\r\n]/u, 1)[0]
    .replace(/^(?:请(?:帮我)?)?\s*(?:帮我)?(?:制作|创建|生成|设计|造|做|改造成|改成)\s*(?:一个|一座|一间|一台|一片|一艘|一扇)?\s*/u, '')
  const title = (named ?? opening).trim()
  // Use the visitor's exact phrasing. Unusual or long openings get a stable title.
  return /^[\p{L}\p{N}\s·、-]{2,25}$/u.test(title) ? title : '我的交互作品'
}

function cleanSceneText(node: SceneNode, prompt: string): SceneNode {
  if (node.kind === 'group') {
    return { ...node, children: node.children.map(child => cleanSceneText(child, prompt)) }
  }
  if (node.kind === 'text' && !prompt.includes(node.text)) {
    // Preserve the layout while replacing unrequested machine-written scene text.
    return { ...node, text: '·' }
  }
  return node
}

function displayUnit(unit: string | undefined, prompt: string): string | undefined {
  if (!unit) return undefined
  return /^(?:%|°|°C|度|步|格|次|轮|秒|米|m|cm|lm)$/u.test(unit) || prompt.includes(unit) ? unit : undefined
}

export function presentGeneratedWorld(spec: WorldSpec, prompt: string): WorldSpec {
  const primary = spec.controls.find(control => control.primary)
  if (!primary) return spec
  const caption = {
    slider: '拖动滑杆，观察画面随刻度变化。',
    toggle: '切换开关，查看两种场景状态。',
    button: '按下按钮，观察画面逐步变化。',
  }[primary.kind]

  const controls = spec.controls.map(control => {
    switch (control.kind) {
      case 'slider': return { ...control, label: '场景刻度', minLabel: '低', maxLabel: '高', shortcutHint: '方向键' }
      case 'toggle': return { ...control, label: '场景开关', onLabel: '开启', offLabel: '关闭' }
      case 'button': return { ...control, label: '推进一格', shortcutHint: 'Enter' }
    }
  })
  const metricLabel = { slider: '当前刻度', toggle: '开关状态', button: '当前步数' }[primary.kind]

  return {
    ...spec,
    title: promptTitle(prompt),
    summary: `这是一件可操作的微型作品，场景由 ${spec.nodes.length} 个图层组成。`,
    stage: { ...spec.stage, caption },
    controls,
    states: spec.states.map(state => state.type === 'number'
      ? { ...state, label: metricLabel, unit: displayUnit(state.unit, prompt) }
      : { ...state, label: metricLabel }),
    narratives: spec.narratives.map(narrative => ({
      ...narrative,
      title: narrative.when ? '场景发生变化' : '起始场景',
      detail: narrative.when ? '观察图层的变化。' : caption,
    })),
    metrics: spec.metrics?.map((metric, index) => ({
      ...metric,
      label: index === 0 ? metricLabel : '轮次',
      unit: index === 0 ? displayUnit(metric.unit, prompt) : '轮',
    })),
    probes: spec.probes?.map((probe, index) => ({ ...probe, label: `交互路径 ${index + 1}` })),
    nodes: spec.nodes.map(node => cleanSceneText(node, prompt)),
  }
}
