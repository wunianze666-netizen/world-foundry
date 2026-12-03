import type { CSSProperties } from 'react'
import type { Check, Stage as StageName } from '../contract'
import { STAGE_LABEL } from './format'

/** One verified, self-contained artifact that may be shown in the vitrine. */
export interface Display {
  key: string
  origin: 'project' | 'exhibit'
  title: string
  summary: string
  html: string
  checks: Check[]
  accent: string
  /** e.g. "第 3 版" or "馆藏 · 01" */
  plate: string
}

interface StageProps {
  display: Display | null
  /** True when the shown artifact is retained from before the current run started. */
  retained: boolean
  running: boolean
  currentStage: StageName | null
  booting: boolean
}

export function Stage({ display, retained, running, currentStage, booting }: StageProps) {
  const style = { '--accent': display?.accent ?? '#c9a45c' } as CSSProperties

  return (
    <figure className="vitrine" style={style}>
      <div className="vitrine__frame">
        {display ? (
          <iframe
            key={display.key}
            className="vitrine__iframe"
            title={`${display.title} · 可交互微型世界`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={display.html}
          />
        ) : (
          <div className="vitrine__empty">
            <p className="vitrine__empty-title">{booting ? '正在调取上次的作品…' : '展台空置'}</p>
            <p>{booting ? '凭浏览器中的匿名凭证恢复。' : '从下方馆藏挑一件，或写下一句话铸造新世界。'}</p>
          </div>
        )}
        {running ? (
          <div className="vitrine__badge" role="status">
            <span className="pulse" aria-hidden="true" />
            {currentStage ? `铸造中 · ${STAGE_LABEL[currentStage]}` : '铸造中'}
          </div>
        ) : null}
      </div>
      {display ? (
        <figcaption className="plate">
          <div className="plate__head">
            <span className="plate__no">{display.plate}</span>
            <h2 className="plate__title">{display.title}</h2>
          </div>
          <p className="plate__summary">{display.summary}</p>
          {retained ? (
            <p className="plate__retained">新作品尚在铸造或未通过检验，展台保留上一件已验证作品。</p>
          ) : null}
        </figcaption>
      ) : null}
    </figure>
  )
}
