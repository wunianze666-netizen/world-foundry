import type { Exhibit } from '../contract'
import { WORLD_SPEC_VERSION, type WorldSpec } from './schema'
import { verifyWorld } from './verify'

export const tideClockSpec: WorldSpec = {
  version: WORLD_SPEC_VERSION,
  id: 'tide-clock',
  title: '潮汐钟',
  summary: '拨动月相潮位，海水沿礁岸缓缓涨落，依次显露海带岩礁、潮池海星、蓝眼泪藻纹与礁底黄铜罗盘。',
  atmosphere: 'coastal',
  palette: {
    skyTop: '#0a1824',
    skyBottom: '#17344a',
    surface: '#112534',
    accent: '#48bfe3',
    accentSoft: '#a7e4f7',
    ink: '#eef6fa',
    panel: '#08121b',
  },
  stage: {
    width: 640,
    height: 390,
    caption: '拖动潮汐滑块或按 ← / → 键控制海水涨落，开启天文大潮可探见最深处沉礁遗物',
  },
  states: [
    {
      id: 'tidePhase',
      label: '潮汐水位',
      type: 'number',
      min: 0,
      max: 100,
      step: 2,
      initial: 84,
      unit: '%',
    },
    {
      id: 'springTide',
      label: '天文大潮',
      type: 'boolean',
      initial: false,
    },
  ],
  derived: [
    {
      id: 'waterLevel',
      label: '实际潮位',
      unit: '%',
      expr: {
        op: 'clamp',
        min: 0,
        max: 100,
        value: {
          op: 'if',
          when: { op: 'eq', ref: 'springTide', value: true },
          then: {
            op: 'sub',
            left: { op: 'mul', args: [{ op: 'var', ref: 'tidePhase' }, { op: 'const', value: 1.24 }] },
            right: { op: 'const', value: 16 },
          },
          else: { op: 'var', ref: 'tidePhase' },
        },
      },
    },
    {
      id: 'waterMeters',
      label: '潮高',
      unit: 'm',
      expr: {
        op: 'round',
        decimals: 1,
        value: {
          op: 'lerp',
          t: { op: 'norm', value: { op: 'var', ref: 'waterLevel' }, min: 0, max: 100 },
          from: 0.3,
          to: 4.8,
        },
      },
    },
    {
      id: 'waterOffsetY',
      label: '水面位移',
      expr: {
        op: 'lerp',
        t: { op: 'norm', value: { op: 'var', ref: 'waterLevel' }, min: 0, max: 100 },
        from: 158,
        to: 0,
      },
    },
    {
      id: 'backWaveOffsetY',
      label: '远浪位移',
      expr: {
        op: 'add',
        args: [
          { op: 'var', ref: 'waterOffsetY' },
          { op: 'wave', value: { op: 'var', ref: 'tidePhase' }, period: 25, amplitude: 5, phase: 0 },
        ],
      },
    },
    {
      id: 'clockAngle',
      label: '潮钟表针角',
      expr: {
        op: 'lerp',
        t: { op: 'norm', value: { op: 'var', ref: 'tidePhase' }, min: 0, max: 100 },
        from: 215,
        to: 25,
      },
    },
    {
      id: 'moonOffsetY',
      label: '潮月高度',
      expr: {
        op: 'lerp',
        t: { op: 'norm', value: { op: 'var', ref: 'tidePhase' }, min: 0, max: 100 },
        from: 34,
        to: -8,
      },
    },
    {
      id: 'revealedCount',
      label: '显露潮间带细节',
      expr: {
        op: 'add',
        args: [
          {
            op: 'if',
            when: { op: 'lte', ref: 'waterLevel', value: 72 },
            then: { op: 'const', value: 1 },
            else: { op: 'const', value: 0 },
          },
          {
            op: 'if',
            when: { op: 'lte', ref: 'waterLevel', value: 52 },
            then: { op: 'const', value: 1 },
            else: { op: 'const', value: 0 },
          },
          {
            op: 'if',
            when: { op: 'lte', ref: 'waterLevel', value: 34 },
            then: { op: 'const', value: 1 },
            else: { op: 'const', value: 0 },
          },
          {
            op: 'if',
            when: { op: 'lte', ref: 'waterLevel', value: 16 },
            then: { op: 'const', value: 1 },
            else: { op: 'const', value: 0 },
          },
        ],
      },
    },
  ],
  controls: [
    {
      id: 'tide-slider',
      kind: 'slider',
      label: '潮汐刻度',
      primary: true,
      stateId: 'tidePhase',
      minLabel: '极枯露礁',
      maxLabel: '满潮漫堤',
      shortcutHint: '← / →',
    },
    {
      id: 'spring-toggle',
      kind: 'toggle',
      label: '天文大潮增幅',
      stateId: 'springTide',
      onLabel: '大潮 · 深退',
      offLabel: '常规潮汐',
    },
    {
      id: 'step-tide-btn',
      kind: 'button',
      label: '切换下一潮时',
      actionId: 'cycle-tide',
      shortcutHint: '步进潮段',
    },
  ],
  rules: [
    {
      id: 'cycle-to-mid-ebb',
      on: 'cycle-tide',
      when: { op: 'gt', ref: 'tidePhase', value: 70 },
      effects: [{ op: 'set', target: 'tidePhase', value: 50 }],
      stop: true,
    },
    {
      id: 'cycle-to-low-sand',
      on: 'cycle-tide',
      when: { op: 'gt', ref: 'tidePhase', value: 40 },
      effects: [{ op: 'set', target: 'tidePhase', value: 28 }],
      stop: true,
    },
    {
      id: 'cycle-to-deep-ebb',
      on: 'cycle-tide',
      when: { op: 'gt', ref: 'tidePhase', value: 18 },
      effects: [
        { op: 'set', target: 'tidePhase', value: 10 },
        { op: 'set', target: 'springTide', value: true },
      ],
      stop: true,
    },
    {
      id: 'cycle-back-flood',
      on: 'cycle-tide',
      when: { op: 'lte', ref: 'tidePhase', value: 18 },
      effects: [
        { op: 'set', target: 'tidePhase', value: 84 },
        { op: 'set', target: 'springTide', value: false },
      ],
      stop: true,
    },
  ],
  narratives: [
    {
      id: 'deep-relic',
      when: { op: 'lte', ref: 'waterLevel', value: 16 },
      title: '极枯深礁 · 沉船黄铜罗盘现世',
      detail: '海水退至最底层礁槽，藤壶岩礁、潮池海星、蓝眼泪藻纹与沉眠已久的黄铜罗盘全部显露。',
      tone: 'highlight',
    },
    {
      id: 'biolum-sand',
      when: { op: 'lte', ref: 'waterLevel', value: 34 },
      title: '低潮沙洲 · 蓝眼泪藻纹微亮',
      detail: '湿润浅滩退水成纹，螺旋鹦鹉螺壳旁泛起淡青色夜光微藻，再退些许即可见礁底暗槽。',
      tone: 'active',
    },
    {
      id: 'tide-pool',
      when: { op: 'lte', ref: 'waterLevel', value: 52 },
      title: '中退潮池 · 红海星与寄居蟹苏醒',
      detail: '中层礁洼留住一汪清澈潮池，朱红海星紧贴岩壁，小寄居蟹正沿着湿石边探头。',
      tone: 'active',
    },
    {
      id: 'kelp-ledge',
      when: { op: 'lte', ref: 'waterLevel', value: 72 },
      title: '初退岩阶 · 藤壶与海带初露水面',
      detail: '潮位回落，上层潮间带岩礁露出银白藤壶与随风轻摆的墨绿海带。',
      tone: 'calm',
    },
    {
      id: 'high-tide',
      title: '满潮漫堤 · 海湾浸没潮间带',
      detail: '月相引潮至高位，三层海浪没过礁石与潮池，木舟与黄铜潮标随涌浪轻浮。',
      tone: 'calm',
    },
  ],
  metrics: [
    { id: 'm-height', label: '潮高', ref: 'waterMeters', unit: 'm' },
    { id: 'm-revealed', label: '显露细节', ref: 'revealedCount', maxDisplay: 4 },
    { id: 'm-level', label: '水位', ref: 'waterLevel', unit: '%' },
  ],
  nodes: [
    // Sky backdrop
    {
      id: 'sky-bg',
      kind: 'rect',
      x: 0,
      y: 0,
      width: 640,
      height: 390,
      fill: 'url(#grad-sky)',
    },
    // Starlight cluster
    {
      id: 'stars-group',
      kind: 'group',
      motion: 'twinkle',
      children: [
        { id: 'star-1', kind: 'circle', cx: 88, cy: 48, r: 1.6, fill: '#d8f3ff', opacity: 0.8 },
        { id: 'star-2', kind: 'circle', cx: 162, cy: 32, r: 1.2, fill: '#d8f3ff', opacity: 0.65 },
        { id: 'star-3', kind: 'circle', cx: 248, cy: 56, r: 1.8, fill: '#ffe8b6', opacity: 0.78 },
        { id: 'star-4', kind: 'circle', cx: 344, cy: 36, r: 1.4, fill: '#d8f3ff', opacity: 0.7 },
        { id: 'star-5', kind: 'circle', cx: 432, cy: 58, r: 1.5, fill: '#d8f3ff', opacity: 0.75 },
      ],
    },
    // Moon + reflection aura moving with tide phase
    {
      id: 'moon-group',
      kind: 'group',
      bind: { translateY: { op: 'var', ref: 'moonOffsetY' } },
      children: [
        { id: 'moon-halo', kind: 'circle', cx: 210, cy: 84, r: 46, fill: 'url(#grad-glow)', opacity: 0.45 },
        { id: 'moon-disc', kind: 'circle', cx: 210, cy: 84, r: 21, fill: '#f6ebd2', glow: 'soft' },
        { id: 'moon-crater', kind: 'circle', cx: 204, cy: 79, r: 5, fill: '#e5d5b3', opacity: 0.55 },
      ],
    },
    // Distant coastal headland & miniature lighthouse
    {
      id: 'headland',
      kind: 'path',
      d: 'M 0 182 Q 74 146 154 176 L 194 186 L 0 186 Z',
      fill: '#0f2332',
    },
    {
      id: 'lighthouse-group',
      kind: 'group',
      children: [
        { id: 'lh-tower', kind: 'polygon', points: [[72, 166], [82, 166], [79, 128], [75, 128]], fill: '#dce8ef' },
        { id: 'lh-roof', kind: 'polygon', points: [[72, 128], [82, 128], [77, 120]], fill: '#c8553d' },
        { id: 'lh-beam', kind: 'polygon', points: [[80, 127], [176, 108], [176, 138]], fill: '#ffe7a8', opacity: 0.14, motion: 'pulse' },
        { id: 'lh-lamp', kind: 'circle', cx: 77, cy: 127, r: 3.5, fill: '#ffd166', glow: 'warm' },
      ],
    },
    // Brass Tide Clock Dial (upper right)
    {
      id: 'tide-dial-group',
      kind: 'group',
      actionId: 'cycle-tide',
      roleLabel: '点击潮汐钟盘切换下一潮段',
      children: [
        { id: 'dial-outer', kind: 'circle', cx: 554, cy: 76, r: 44, fill: '#102230', stroke: '#d4a65a', strokeWidth: 3 },
        { id: 'dial-inner', kind: 'circle', cx: 554, cy: 76, r: 37, fill: '#0b1924', stroke: '#5a788b', strokeWidth: 1, strokeDasharray: '3 5' },
        { id: 'dial-high-lbl', kind: 'text', x: 554, y: 50, text: '满', size: 10, anchor: 'middle', fill: '#a7e4f7', weight: 'bold' },
        { id: 'dial-low-lbl', kind: 'text', x: 554, y: 108, text: '枯', size: 10, anchor: 'middle', fill: '#f2c179', weight: 'bold' },
        {
          id: 'dial-hand',
          kind: 'line',
          x1: 554,
          y1: 76,
          x2: 554,
          y2: 45,
          stroke: '#f7d08a',
          strokeWidth: 2.8,
          glow: 'soft',
          bind: {
            rotate: { op: 'var', ref: 'clockAngle' },
            rotateOrigin: [554, 76],
          },
        },
        { id: 'dial-pin', kind: 'circle', cx: 554, cy: 76, r: 4, fill: '#e6b86a' },
      ],
    },
    // Stepped Intertidal Basin & Reefs (static background geology)
    {
      id: 'seabed-sand',
      kind: 'path',
      d: 'M 0 210 Q 130 205 225 245 T 450 302 Q 550 318 640 312 L 640 390 L 0 390 Z',
      fill: '#233642',
    },
    {
      id: 'reef-upper',
      kind: 'path',
      d: 'M 0 198 Q 76 184 156 218 Q 184 232 206 250 L 0 264 Z',
      fill: '#2e4452',
    },
    {
      id: 'reef-mid-pool',
      kind: 'path',
      d: 'M 178 248 Q 252 242 332 274 Q 368 292 388 308 L 154 316 Z',
      fill: '#283d4a',
    },
    {
      id: 'reef-low-shelf',
      kind: 'path',
      d: 'M 332 296 Q 430 294 522 320 L 640 336 L 640 390 L 310 390 Z',
      fill: '#1e303c',
    },
    // Intertidal Detail 1 (revealed <= 72%): Barnacles & swaying kelp
    {
      id: 'intertidal-1-kelp',
      kind: 'group',
      bind: { visibleWhen: { op: 'lte', ref: 'waterLevel', value: 72 } },
      children: [
        { id: 'kelp-1', kind: 'path', d: 'M 94 226 Q 84 202 96 188 Q 106 204 98 226', fill: '#2f9e79', motion: 'sway' },
        { id: 'kelp-2', kind: 'path', d: 'M 114 230 Q 124 205 112 190 Q 102 208 110 230', fill: '#3cb38a', motion: 'sway' },
        { id: 'barnacle-1', kind: 'polygon', points: [[132, 224], [142, 224], [139, 215], [135, 215]], fill: '#cfdbe2' },
        { id: 'barnacle-2', kind: 'polygon', points: [[144, 228], [156, 228], [152, 218], [147, 218]], fill: '#b8c8d1' },
      ],
    },
    // Intertidal Detail 2 (revealed <= 52%): Tide-pool with crimson starfish & hermit shell
    {
      id: 'intertidal-2-pool',
      kind: 'group',
      bind: { visibleWhen: { op: 'lte', ref: 'waterLevel', value: 52 } },
      children: [
        { id: 'pool-water', kind: 'ellipse', cx: 262, cy: 274, rx: 58, ry: 15, fill: '#2a738e', opacity: 0.85 },
        {
          id: 'starfish',
          kind: 'polygon',
          points: [
            [244, 260], [248, 269], [258, 270], [250, 276], [253, 285],
            [244, 280], [235, 285], [238, 276], [230, 270], [240, 269],
          ],
          fill: '#eb644c',
          glow: 'soft',
        },
        { id: 'crab-shell', kind: 'ellipse', cx: 292, cy: 274, rx: 11, ry: 8, fill: '#e9b872', stroke: '#9b6b37', strokeWidth: 1.5 },
        { id: 'crab-claw', kind: 'circle', cx: 303, cy: 277, r: 3.5, fill: '#d95d39' },
      ],
    },
    // Intertidal Detail 3 (revealed <= 34%): Bioluminescent algae ripples & nautilus shell
    {
      id: 'intertidal-3-algae',
      kind: 'group',
      bind: { visibleWhen: { op: 'lte', ref: 'waterLevel', value: 34 } },
      children: [
        { id: 'biolum-arc-1', kind: 'path', d: 'M 366 312 Q 396 302 428 314', fill: 'none', stroke: '#5ce1e6', strokeWidth: 3, glow: 'cyan', motion: 'pulse' },
        { id: 'biolum-arc-2', kind: 'path', d: 'M 384 324 Q 418 316 452 328', fill: 'none', stroke: '#7ef3f7', strokeWidth: 2.2, glow: 'cyan', motion: 'pulse' },
        { id: 'nautilus-outer', kind: 'circle', cx: 454, cy: 312, r: 12, fill: '#f3dec0', stroke: '#b88b58', strokeWidth: 1.5 },
        { id: 'nautilus-spiral', kind: 'circle', cx: 452, cy: 312, r: 6, fill: 'none', stroke: '#9f6c3d', strokeWidth: 1.4 },
      ],
    },
    // Intertidal Detail 4 (revealed <= 16%): Deep sunken brass ship compass
    {
      id: 'intertidal-4-compass',
      kind: 'group',
      bind: { visibleWhen: { op: 'lte', ref: 'waterLevel', value: 16 } },
      children: [
        { id: 'compass-aura', kind: 'circle', cx: 544, cy: 350, r: 28, fill: 'url(#grad-glow)', opacity: 0.7, motion: 'pulse' },
        { id: 'compass-case', kind: 'circle', cx: 544, cy: 350, r: 16, fill: '#d6a249', stroke: '#ffe7a6', strokeWidth: 2, glow: 'gold' },
        { id: 'compass-face', kind: 'circle', cx: 544, cy: 350, r: 11, fill: '#102430' },
        { id: 'compass-needle', kind: 'polygon', points: [[544, 341], [547, 350], [544, 359], [541, 350]], fill: '#ff7b54' },
      ],
    },
    // Moving Water Layers (covering intertidal shelf when waterLevel is high)
    {
      id: 'water-back-layer',
      kind: 'group',
      bind: { translateY: { op: 'var', ref: 'backWaveOffsetY' } },
      motion: 'drift',
      children: [
        {
          id: 'water-back-shape',
          kind: 'path',
          d: 'M -20 182 Q 70 170 160 182 T 340 182 T 520 182 T 680 182 L 680 440 L -20 440 Z',
          fill: '#1b5d7a',
          opacity: 0.56,
        },
      ],
    },
    {
      id: 'water-main-layer',
      kind: 'group',
      bind: { translateY: { op: 'var', ref: 'waterOffsetY' } },
      children: [
        {
          id: 'water-main-body',
          kind: 'path',
          d: 'M -20 192 Q 80 182 180 192 T 380 192 T 580 192 L 680 192 L 680 440 L -20 440 Z',
          fill: '#134963',
          opacity: 0.72,
        },
        {
          id: 'water-crest',
          kind: 'path',
          d: 'M -20 192 Q 80 182 180 192 T 380 192 T 580 192 L 680 192',
          fill: 'none',
          stroke: '#8ce0f5',
          strokeWidth: 2.5,
          opacity: 0.75,
        },
      ],
    },
    // Floating wooden skiff & brass buoy riding the exact water surface
    {
      id: 'floating-skiff',
      kind: 'group',
      actionId: 'cycle-tide',
      roleLabel: '点击潮标小舟推进潮汐阶段',
      bind: { translateY: { op: 'var', ref: 'waterOffsetY' } },
      motion: 'bob',
      children: [
        { id: 'skiff-hull', kind: 'polygon', points: [[312, 188], [372, 188], [362, 198], [322, 198]], fill: '#b36b43', stroke: '#f2c894', strokeWidth: 1.2 },
        { id: 'skiff-mast', kind: 'line', x1: 342, y1: 188, x2: 342, y2: 158, stroke: '#e8d5b7', strokeWidth: 2 },
        { id: 'skiff-lantern', kind: 'circle', cx: 342, cy: 162, r: 4, fill: '#ffd166', glow: 'warm' },
      ],
    },
    // Left pier stone tide gauge
    {
      id: 'pier-gauge',
      kind: 'group',
      children: [
        { id: 'gauge-post', kind: 'rect', x: 18, y: 164, width: 22, height: 196, rx: 4, fill: '#182b38', stroke: '#5d7c8f', strokeWidth: 1.2 },
        { id: 'gauge-4m', kind: 'text', x: 29, y: 188, text: '4m', size: 9, anchor: 'middle', fill: '#a7e4f7' },
        { id: 'gauge-3m', kind: 'text', x: 29, y: 232, text: '3m', size: 9, anchor: 'middle', fill: '#a7e4f7' },
        { id: 'gauge-2m', kind: 'text', x: 29, y: 276, text: '2m', size: 9, anchor: 'middle', fill: '#a7e4f7' },
        { id: 'gauge-1m', kind: 'text', x: 29, y: 320, text: '1m', size: 9, anchor: 'middle', fill: '#f2c179' },
      ],
    },
  ],
  probes: [
    {
      id: 'probe-high-tide',
      label: '满潮时潮间带细节被海水完全浸没',
      steps: [{ type: 'slider', controlId: 'tide-slider', value: 90 }],
      expect: {
        op: 'and',
        args: [
          { op: 'gte', ref: 'waterLevel', value: 85 },
          { op: 'eq', ref: 'revealedCount', value: 0 },
        ],
      },
    },
    {
      id: 'probe-mid-ebb',
      label: '中退潮显露海带岩礁与潮池海星两层细节',
      steps: [{ type: 'slider', controlId: 'tide-slider', value: 48 }],
      expect: {
        op: 'and',
        args: [
          { op: 'lte', ref: 'waterLevel', value: 52 },
          { op: 'eq', ref: 'revealedCount', value: 2 },
        ],
      },
    },
    {
      id: 'probe-low-sandbar',
      label: '低潮沙洲显露三层潮间带细节与蓝眼泪',
      steps: [{ type: 'slider', controlId: 'tide-slider', value: 28 }],
      expect: {
        op: 'and',
        args: [
          { op: 'lte', ref: 'waterLevel', value: 34 },
          { op: 'eq', ref: 'revealedCount', value: 3 },
        ],
      },
    },
    {
      id: 'probe-spring-deep-ebb',
      label: '天文大潮极枯时全部四层细节与沉礁罗盘现世',
      steps: [
        { type: 'toggle', controlId: 'spring-toggle', value: true },
        { type: 'slider', controlId: 'tide-slider', value: 22 },
      ],
      expect: {
        op: 'and',
        args: [
          { op: 'lte', ref: 'waterLevel', value: 16 },
          { op: 'eq', ref: 'revealedCount', value: 4 },
        ],
      },
    },
  ],
}

export const fireflyPostSpec: WorldSpec = {
  version: WORLD_SPEC_VERSION,
  id: 'firefly-post',
  title: '萤火邮局',
  summary: '按下主控按钮放飞萤火信使：三次投递依次点亮阁楼、驿站与钟楼三扇窗灯，第四次收灯归零开启新夜班。',
  atmosphere: 'nocturne',
  palette: {
    skyTop: '#0b1020',
    skyBottom: '#1a2540',
    surface: '#152034',
    accent: '#f6bd60',
    accentSoft: '#ffe6a7',
    ink: '#f6f2e9',
    panel: '#080d19',
  },
  stage: {
    width: 640,
    height: 390,
    caption: '按 Space / Enter 或点击主按钮投递萤火信；三灯齐亮后第四次投递收灯归零',
  },
  states: [
    {
      id: 'deliveries',
      label: '本轮投递',
      type: 'number',
      min: 0,
      max: 3,
      step: 1,
      initial: 0,
      unit: '封',
    },
    {
      id: 'nightsCompleted',
      label: '完成夜班',
      type: 'number',
      min: 0,
      max: 99,
      step: 1,
      initial: 0,
      unit: '轮',
    },
    {
      id: 'glowIntensity',
      label: '萤火灯晕',
      type: 'number',
      min: 40,
      max: 100,
      step: 5,
      initial: 75,
      unit: '%',
    },
  ],
  derived: [
    {
      id: 'glowAlpha',
      label: '灯晕透明度',
      expr: {
        op: 'lerp',
        t: { op: 'norm', value: { op: 'var', ref: 'glowIntensity' }, min: 40, max: 100 },
        from: 0.35,
        to: 0.92,
      },
    },
    {
      id: 'haloScale',
      label: '萤火光环倍率',
      expr: {
        op: 'lerp',
        t: { op: 'norm', value: { op: 'var', ref: 'glowIntensity' }, min: 40, max: 100 },
        from: 0.78,
        to: 1.32,
      },
    },
    {
      id: 'courierX',
      label: '信使横向位移',
      expr: {
        op: 'if',
        when: { op: 'eq', ref: 'deliveries', value: 0 },
        then: { op: 'const', value: 0 },
        else: {
          op: 'if',
          when: { op: 'eq', ref: 'deliveries', value: 1 },
          then: { op: 'const', value: 184 },
          else: {
            op: 'if',
            when: { op: 'eq', ref: 'deliveries', value: 2 },
            then: { op: 'const', value: 274 },
            else: { op: 'const', value: 368 },
          },
        },
      },
    },
    {
      id: 'courierY',
      label: '信使纵向位移',
      expr: {
        op: 'if',
        when: { op: 'eq', ref: 'deliveries', value: 0 },
        then: { op: 'const', value: 0 },
        else: {
          op: 'if',
          when: { op: 'eq', ref: 'deliveries', value: 1 },
          then: { op: 'const', value: -116 },
          else: {
            op: 'if',
            when: { op: 'eq', ref: 'deliveries', value: 2 },
            then: { op: 'const', value: -42 },
            else: { op: 'const', value: -140 },
          },
        },
      },
    },
  ],
  controls: [
    {
      id: 'deliver-btn',
      kind: 'button',
      label: '放飞萤火信使投递',
      primary: true,
      actionId: 'deliver',
      shortcutHint: 'Space / Enter',
    },
    {
      id: 'glow-slider',
      kind: 'slider',
      label: '萤火灯晕亮度',
      stateId: 'glowIntensity',
      minLabel: '微芒',
      maxLabel: '炽暖',
    },
    {
      id: 'reset-btn',
      kind: 'button',
      label: '收灯整理邮袋',
      actionId: 'reset-shift',
    },
  ],
  rules: [
    {
      id: 'fourth-delivery-resets',
      on: 'deliver',
      when: { op: 'gte', ref: 'deliveries', value: 3 },
      effects: [
        { op: 'set', target: 'deliveries', value: 0 },
        { op: 'add', target: 'nightsCompleted', amount: 1 },
      ],
      stop: true,
    },
    {
      id: 'increment-delivery',
      on: 'deliver',
      when: { op: 'lt', ref: 'deliveries', value: 3 },
      effects: [{ op: 'add', target: 'deliveries', amount: 1 }],
      stop: true,
    },
    {
      id: 'manual-reset-shift',
      on: 'reset-shift',
      effects: [{ op: 'set', target: 'deliveries', value: 0 }],
      stop: true,
    },
  ],
  narratives: [
    {
      id: 'all-three-lit',
      when: { op: 'gte', ref: 'deliveries', value: 3 },
      title: '三窗满灯 · 萤火邮局夜班全亮 (3/3)',
      detail: '第三封信抵达钟楼圆窗，三扇窗灯齐亮并飘起烟囱金芒；再按一次将收灯归零并计入完成夜班。',
      tone: 'highlight',
    },
    {
      id: 'two-lit',
      when: { op: 'eq', ref: 'deliveries', value: 2 },
      title: '双窗映暖 · 驿站主窗点亮 (2/3)',
      detail: '第二封萤火信落在松木门廊，驿站主窗洒下蜂蜜色光影，只剩钟楼圆窗静待来信。',
      tone: 'active',
    },
    {
      id: 'one-lit',
      when: { op: 'eq', ref: 'deliveries', value: 1 },
      title: '初灯微启 · 阁楼拱窗点亮 (1/3)',
      detail: '第一封萤火信飞抵山墙阁楼，拱形小窗亮起暖黄灯光，林间萤虫循光聚拢。',
      tone: 'active',
    },
    {
      id: 'after-reset',
      when: { op: 'gt', ref: 'nightsCompleted', value: 0 },
      title: '收灯归零 · 新一轮夜班待命 (0/3)',
      detail: '第四次投递已完成收灯归零，三扇窗灯暂歇，萤火信使回到石邮筒旁等候下一轮投递。',
      tone: 'calm',
    },
    {
      id: 'idle-midnight',
      title: '林间静夜 · 邮筒等候第一封萤火信 (0/3)',
      detail: '三扇窗灯尚未点亮，按下「放飞萤火信使投递」或点击石邮筒开始今夜派送。',
      tone: 'calm',
    },
  ],
  metrics: [
    { id: 'm-windows', label: '亮窗数', ref: 'deliveries', maxDisplay: 3 },
    { id: 'm-nights', label: '完成夜班', ref: 'nightsCompleted', unit: '轮' },
    { id: 'm-glow', label: '灯晕', ref: 'glowIntensity', unit: '%' },
  ],
  nodes: [
    // Night forest sky
    {
      id: 'night-sky',
      kind: 'rect',
      x: 0,
      y: 0,
      width: 640,
      height: 390,
      fill: 'url(#grad-sky)',
    },
    // Stars & crescent moon
    {
      id: 'night-stars',
      kind: 'group',
      motion: 'twinkle',
      children: [
        { id: 'n-star-1', kind: 'circle', cx: 74, cy: 48, r: 1.6, fill: '#fff1cc', opacity: 0.85 },
        { id: 'n-star-2', kind: 'circle', cx: 192, cy: 36, r: 1.4, fill: '#d6e4ff', opacity: 0.72 },
        { id: 'n-star-3', kind: 'circle', cx: 342, cy: 42, r: 1.8, fill: '#fff1cc', opacity: 0.8 },
        { id: 'n-star-4', kind: 'circle', cx: 562, cy: 52, r: 1.6, fill: '#d6e4ff', opacity: 0.75 },
      ],
    },
    {
      id: 'crescent-moon',
      kind: 'group',
      children: [
        { id: 'c-moon-body', kind: 'circle', cx: 122, cy: 76, r: 22, fill: '#f8e6ba', glow: 'soft' },
        { id: 'c-moon-cut', kind: 'circle', cx: 131, cy: 70, r: 19, fill: '#0e162b' },
      ],
    },
    // Distant forest hills & pine silhouettes
    {
      id: 'forest-hill-back',
      kind: 'path',
      d: 'M 0 302 Q 160 258 340 284 T 640 278 L 640 390 L 0 390 Z',
      fill: '#111d2f',
    },
    {
      id: 'pines-left',
      kind: 'group',
      children: [
        { id: 'pine-1', kind: 'polygon', points: [[34, 312], [62, 206], [90, 312]], fill: '#122631' },
        { id: 'pine-2', kind: 'polygon', points: [[154, 306], [178, 224], [202, 306]], fill: '#152b37' },
        { id: 'pine-3', kind: 'polygon', points: [[548, 316], [578, 198], [608, 316]], fill: '#122631' },
      ],
    },
    // Foreground meadow & winding stone path
    {
      id: 'meadow-ground',
      kind: 'path',
      d: 'M 0 318 Q 220 300 420 316 T 640 312 L 640 390 L 0 390 Z',
      fill: '#182b30',
    },
    {
      id: 'cobble-path',
      kind: 'path',
      d: 'M 118 352 Q 214 334 316 346 T 420 330',
      fill: 'none',
      stroke: '#3a4c57',
      strokeWidth: 16,
      strokeDasharray: '12 8',
      opacity: 0.72,
    },
    // Firefly Post Office Cottage Architecture
    {
      id: 'post-cottage-structure',
      kind: 'group',
      children: [
        // Chimney
        { id: 'cottage-chimney', kind: 'rect', x: 258, y: 122, width: 24, height: 52, rx: 2, fill: '#2c3547' },
        // Main house body
        { id: 'cottage-body', kind: 'rect', x: 238, y: 186, width: 212, height: 138, rx: 6, fill: '#263144', stroke: '#45546e', strokeWidth: 1.5 },
        // Main pitched roof
        { id: 'cottage-roof', kind: 'polygon', points: [[220, 190], [344, 118], [468, 190]], fill: '#1c2436', stroke: '#5a6c8a', strokeWidth: 2 },
        // Right Belfry Tower
        { id: 'belfry-wall', kind: 'rect', x: 448, y: 146, width: 82, height: 178, rx: 5, fill: '#2c384e', stroke: '#4b5b78', strokeWidth: 1.5 },
        { id: 'belfry-roof', kind: 'polygon', points: [[438, 150], [489, 98], [540, 150]], fill: '#1a2233', stroke: '#607394', strokeWidth: 2 },
        // Timber door & porch sign
        { id: 'cottage-door', kind: 'rect', x: 266, y: 262, width: 42, height: 62, rx: 18, fill: '#3f2e29', stroke: '#6d5044', strokeWidth: 1.5 },
        { id: 'post-sign-board', kind: 'rect', x: 244, y: 214, width: 66, height: 18, rx: 4, fill: '#1b2434', stroke: '#a9854c', strokeWidth: 1.2 },
        { id: 'post-sign-text', kind: 'text', x: 277, y: 226, text: '萤火邮局', size: 10, anchor: 'middle', fill: '#f6d591', weight: 'bold' },
      ],
    },
    // WINDOW 1: Attic Arch Window (lights on deliveries >= 1)
    {
      id: 'window-1-group',
      kind: 'group',
      children: [
        {
          id: 'window-1-halo',
          kind: 'circle',
          cx: 344,
          cy: 162,
          r: 34,
          fill: 'url(#grad-glow)',
          bind: {
            visibleWhen: { op: 'gte', ref: 'deliveries', value: 1 },
            opacity: { op: 'var', ref: 'glowAlpha' },
            scale: { op: 'var', ref: 'haloScale' },
            scaleOrigin: [344, 162],
          },
        },
        {
          id: 'window-1-pane',
          kind: 'rect',
          x: 326,
          y: 144,
          width: 36,
          height: 36,
          rx: 18,
          fill: '#182234',
          stroke: '#6c7c96',
          strokeWidth: 2,
          bind: {
            fillWhen: [
              {
                when: { op: 'gte', ref: 'deliveries', value: 1 },
                fill: '#ffd166',
                stroke: '#fff0bd',
                glow: 'warm',
              },
            ],
          },
        },
        { id: 'window-1-bar-v', kind: 'line', x1: 344, y1: 145, x2: 344, y2: 180, stroke: '#2c3648', strokeWidth: 2 },
        { id: 'window-1-bar-h', kind: 'line', x1: 327, y1: 164, x2: 361, y2: 164, stroke: '#2c3648', strokeWidth: 2 },
      ],
    },
    // WINDOW 2: Main Parlor Window (lights on deliveries >= 2)
    {
      id: 'window-2-group',
      kind: 'group',
      children: [
        {
          id: 'window-2-spill',
          kind: 'polygon',
          points: [[342, 274], [428, 274], [454, 344], [320, 344]],
          fill: '#ffd166',
          bind: {
            visibleWhen: { op: 'gte', ref: 'deliveries', value: 2 },
            opacity: { op: 'mul', args: [{ op: 'var', ref: 'glowAlpha' }, { op: 'const', value: 0.24 }] },
          },
        },
        {
          id: 'window-2-pane',
          kind: 'rect',
          x: 344,
          y: 222,
          width: 82,
          height: 52,
          rx: 6,
          fill: '#182234',
          stroke: '#6c7c96',
          strokeWidth: 2,
          bind: {
            fillWhen: [
              {
                when: { op: 'gte', ref: 'deliveries', value: 2 },
                fill: '#ffcf5c',
                stroke: '#fff0bd',
                glow: 'warm',
              },
            ],
          },
        },
        { id: 'window-2-bar-v', kind: 'line', x1: 385, y1: 222, x2: 385, y2: 274, stroke: '#2c3648', strokeWidth: 2.2 },
        { id: 'window-2-bar-h', kind: 'line', x1: 344, y1: 248, x2: 426, y2: 248, stroke: '#2c3648', strokeWidth: 2.2 },
      ],
    },
    // WINDOW 3: Belfry Round Oculus Window (lights on deliveries >= 3)
    {
      id: 'window-3-group',
      kind: 'group',
      children: [
        {
          id: 'window-3-halo',
          kind: 'circle',
          cx: 489,
          cy: 184,
          r: 40,
          fill: 'url(#grad-glow)',
          bind: {
            visibleWhen: { op: 'gte', ref: 'deliveries', value: 3 },
            opacity: { op: 'var', ref: 'glowAlpha' },
            scale: { op: 'var', ref: 'haloScale' },
            scaleOrigin: [489, 184],
          },
        },
        {
          id: 'window-3-pane',
          kind: 'circle',
          cx: 489,
          cy: 184,
          r: 22,
          fill: '#182234',
          stroke: '#6c7c96',
          strokeWidth: 2.2,
          bind: {
            fillWhen: [
              {
                when: { op: 'gte', ref: 'deliveries', value: 3 },
                fill: '#ffe184',
                stroke: '#fff7d1',
                glow: 'gold',
              },
            ],
          },
        },
        { id: 'window-3-cross-v', kind: 'line', x1: 489, y1: 162, x2: 489, y2: 206, stroke: '#2c3648', strokeWidth: 2 },
        { id: 'window-3-cross-h', kind: 'line', x1: 467, y1: 184, x2: 511, y2: 184, stroke: '#2c3648', strokeWidth: 2 },
      ],
    },
    // Celebratory Chimney Firefly Sparks when all 3 windows are lit
    {
      id: 'chimney-sparks',
      kind: 'group',
      motion: 'float',
      bind: {
        visibleWhen: { op: 'gte', ref: 'deliveries', value: 3 },
        opacity: { op: 'var', ref: 'glowAlpha' },
      },
      children: [
        { id: 'spark-1', kind: 'circle', cx: 268, cy: 108, r: 4, fill: '#ffe58f', glow: 'gold' },
        { id: 'spark-2', kind: 'circle', cx: 282, cy: 88, r: 3.2, fill: '#ffd166', glow: 'warm' },
        { id: 'spark-3', kind: 'circle', cx: 262, cy: 70, r: 2.8, fill: '#fff1b8', glow: 'gold' },
      ],
    },
    // Mossy Stone Mailbox (Interactive Hotspot!)
    {
      id: 'mailbox-hotspot',
      kind: 'group',
      actionId: 'deliver',
      roleLabel: '点击林间石邮筒放飞萤火信使',
      children: [
        { id: 'mb-post', kind: 'rect', x: 112, y: 298, width: 12, height: 48, rx: 3, fill: '#475666' },
        { id: 'mb-box', kind: 'rect', x: 96, y: 274, width: 44, height: 28, rx: 10, fill: '#2c5e63', stroke: '#89c4be', strokeWidth: 1.5 },
        { id: 'mb-slot', kind: 'rect', x: 104, y: 284, width: 22, height: 4, rx: 2, fill: '#0f1c24' },
        { id: 'mb-flag', kind: 'rect', x: 132, y: 268, width: 5, height: 14, rx: 2, fill: '#f6bd60' },
      ],
    },
    // Animated Firefly Courier flying from mailbox -> window 1 -> window 2 -> window 3 -> reset
    {
      id: 'firefly-courier',
      kind: 'group',
      motion: 'float',
      bind: {
        translateX: { op: 'var', ref: 'courierX' },
        translateY: { op: 'var', ref: 'courierY' },
      },
      children: [
        {
          id: 'courier-aura',
          kind: 'circle',
          cx: 122,
          cy: 262,
          r: 22,
          fill: 'url(#grad-glow)',
          bind: {
            opacity: { op: 'var', ref: 'glowAlpha' },
            scale: { op: 'var', ref: 'haloScale' },
            scaleOrigin: [122, 262],
          },
        },
        { id: 'courier-core', kind: 'circle', cx: 122, cy: 262, r: 6.5, fill: '#fff3b0', glow: 'gold' },
        { id: 'courier-wing-l', kind: 'ellipse', cx: 114, cy: 256, rx: 6, ry: 3, fill: '#d8f3ff', opacity: 0.72 },
        { id: 'courier-wing-r', kind: 'ellipse', cx: 130, cy: 256, rx: 6, ry: 3, fill: '#d8f3ff', opacity: 0.72 },
      ],
    },
  ],
  probes: [
    {
      id: 'probe-delivery-1',
      label: '第 1 次投递点亮 1 号阁楼窗灯',
      steps: [{ type: 'button', controlId: 'deliver-btn' }],
      expect: {
        op: 'and',
        args: [
          { op: 'eq', ref: 'deliveries', value: 1 },
          { op: 'eq', ref: 'nightsCompleted', value: 0 },
        ],
      },
    },
    {
      id: 'probe-delivery-2',
      label: '第 2 次投递累计点亮前两扇窗灯',
      steps: [
        { type: 'button', controlId: 'deliver-btn' },
        { type: 'button', controlId: 'deliver-btn' },
      ],
      expect: { op: 'eq', ref: 'deliveries', value: 2 },
    },
    {
      id: 'probe-delivery-3',
      label: '第 3 次投递三扇窗灯全部亮起',
      steps: [
        { type: 'button', controlId: 'deliver-btn' },
        { type: 'button', controlId: 'deliver-btn' },
        { type: 'button', controlId: 'deliver-btn' },
      ],
      expect: {
        op: 'and',
        args: [
          { op: 'eq', ref: 'deliveries', value: 3 },
          { op: 'eq', ref: 'nightsCompleted', value: 0 },
        ],
      },
    },
    {
      id: 'probe-delivery-4-reset',
      label: '第 4 次投递收灯归零并完成 1 轮夜班',
      steps: [
        { type: 'button', controlId: 'deliver-btn' },
        { type: 'button', controlId: 'deliver-btn' },
        { type: 'button', controlId: 'deliver-btn' },
        { type: 'button', controlId: 'deliver-btn' },
      ],
      expect: {
        op: 'and',
        args: [
          { op: 'eq', ref: 'deliveries', value: 0 },
          { op: 'eq', ref: 'nightsCompleted', value: 1 },
        ],
      },
    },
  ],
}

export const exhibitSpecs: readonly WorldSpec[] = [tideClockSpec, fireflyPostSpec]

function buildVerifiedExhibit(spec: WorldSpec, prompt: string): Exhibit {
  const verified = verifyWorld(spec)
  if (!verified.ok || !verified.html) {
    throw new Error(`内置展品 ${spec.id} 未通过引擎自检：${verified.summary}`)
  }
  return {
    id: spec.id,
    title: spec.title,
    summary: spec.summary,
    prompt,
    accent: spec.palette.accent,
    html: verified.html,
    checks: verified.checks,
  }
}

export const exhibits: Exhibit[] = [
  buildVerifiedExhibit(
    tideClockSpec,
    '一座海岸潮汐钟：拖动月相滑块让三层海水涨落，退潮后逐层露出的海带、潮池海星、蓝眼泪与沉船黄铜罗盘。',
  ),
  buildVerifiedExhibit(
    fireflyPostSpec,
    '深夜森林里的萤火邮局：放飞萤火信使投递三次依次点亮三扇窗灯，第四次收灯归零开启新一轮夜班。',
  ),
]
