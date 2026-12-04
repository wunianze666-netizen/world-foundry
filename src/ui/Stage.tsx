import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { RUNTIME_REPORT_TYPE, type Check, type Stage as StageName } from '../contract'
import { STAGE_LABEL } from './format'
import { nextReveal, type RevealState } from './reveal'

/** One verified, self-contained artifact that may be shown in the viewing chamber. */
export interface Display {
  key: string
  origin: 'project' | 'exhibit'
  title: string
  summary: string
  html: string
  checks: Check[]
  accent: string
  /** e.g. "第 3 版" or "馆藏 01" */
  plate: string
}

interface StageProps {
  display: Display | null
  /** True when the shown artifact is retained from before the current run started. */
  retained: boolean
  running: boolean
  currentStage: StageName | null
  booting: boolean
  /** Transitions only play after the visitor has acted; boot-time resume stays still. */
  animate: boolean
  /** Label actions (inspector toggle, download, borrow…) rendered by the parent. */
  actions?: ReactNode
}

export function Stage({ display, retained, running, currentStage, booting, animate, actions }: StageProps) {
  const style = { '--accent': display?.accent ?? '#c9a45c' } as CSSProperties

  // Derived state: decided once per artifact key, so polling re-renders never restart a transition.
  const [reveal, setReveal] = useState<RevealState>(() => ({ key: display?.key ?? null, kind: 'none' }))
  const next = nextReveal(reveal, display, animate)
  if (next !== reveal) setReveal(next)
  const kind = next.kind
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [runtime, setRuntime] = useState<{ key: string; state: 'ready' | 'error' } | null>(null)
  const displayKey = display?.key ?? null
  const runtimeState = runtime?.key === displayKey ? runtime?.state : undefined

  useEffect(() => {
    if (!displayKey) return
    function onRuntime(event: MessageEvent) {
      if (event.origin !== 'null' || event.source !== iframeRef.current?.contentWindow) return
      const data = event.data
      if (data?.type !== RUNTIME_REPORT_TYPE || (data.state !== 'ready' && data.state !== 'error')) return
      setRuntime({ key: displayKey!, state: data.state })
    }
    window.addEventListener('message', onRuntime)
    return () => window.removeEventListener('message', onRuntime)
  }, [displayKey])

  return (
    <figure className="chamber" style={style} data-reveal={kind}>
      <div className="chamber__frame">
        {display ? (
          <iframe
            key={display.key}
            ref={iframeRef}
            className="chamber__iframe"
            title={`${display.title} · 可交互微型世界`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={display.html}
          />
        ) : (
          <div className="chamber__empty">
            <p className="chamber__empty-title">{booting ? '正在恢复上次的作品…' : '展台空置'}</p>
            <p>{booting ? '使用本浏览器保存的匿名凭证恢复。' : '从左侧选择一件展品，或写下描述生成新作品。'}</p>
          </div>
        )}

        {/* Decorative transition layers: keyed per artifact, pointer-events none, never block the scene. */}
        {display && kind !== 'none' ? (
          <div key={`fx:${display.key}`} className={`chamber__fx chamber__fx--${kind}`} aria-hidden="true">
            <span className="fx-ring" />
            <span className="fx-line" />
          </div>
        ) : null}

        {running ? (
          <div className="chamber__readout" role="status">
            <span className="readout__dot" aria-hidden="true" />
            {currentStage ? `生成中 · ${STAGE_LABEL[currentStage]}` : '生成中'}
          </div>
        ) : null}
      </div>

      {display ? (
        <figcaption className="label" key={`label:${display.key}`}>
          <div className="label__text">
            <p className="label__no">{display.plate}</p>
            <h2 className="label__title">{display.title}</h2>
            <p className="label__summary">{display.summary}</p>
            {runtimeState && display.origin === 'project' ? (
              <small role="status">{runtimeState === 'ready' ? '已在浏览器中运行' : '预览运行出错'}</small>
            ) : null}
            {retained ? (
              <p className="label__retained">新版本尚在生成或未通过检验，展台保留上一件已验证作品。</p>
            ) : null}
          </div>
          {actions ? <div className="label__actions">{actions}</div> : null}
        </figcaption>
      ) : null}
    </figure>
  )
}
