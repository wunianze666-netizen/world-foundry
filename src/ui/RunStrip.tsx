import type { MouseEvent } from 'react'
import type { Project } from '../contract'
import { STAGES, STAGE_LABEL, STATUS_LABEL, activeVersion, currentRunEvents } from './format'

interface RunStripProps {
  project: Project
  busy: boolean
  stalled: boolean
  inspectorOpen: boolean
  onResume(): void
  onToggleInspector(event: MouseEvent<HTMLButtonElement>): void
}

/** Compact, server-truthful progress for the latest run, kept next to the composer that started it. */
export function RunStrip({ project, busy, stalled, inspectorOpen, onResume, onToggleInspector }: RunStripProps) {
  const runEvents = currentRunEvents(project.events)
  const reached = new Set(runEvents.map((event) => event.stage))
  const latest = runEvents.at(-1) ?? null
  const running = project.status === 'running'
  const prepared = !running && Boolean(activeVersion(project)?.preparedSampleId)
  const visibleStages = prepared ? (['verify', 'save'] as const) : STAGES

  return (
    <section className={`run run--${project.status}`} aria-labelledby="run-title">
      <div className="run__head">
        <h2 id="run-title" className="run__title">
          {prepared ? '馆藏示例' : '最近一次生成'}
        </h2>
        <span className={`status status--${project.status}`}>{stalled ? '等待继续' : STATUS_LABEL[project.status]}</span>
      </div>

      <ol className="track" aria-label="本轮阶段">
        {visibleStages.map((stage) => {
          const isCurrent = running && project.nextStage === stage
          const state = isCurrent ? 'is-current' : reached.has(stage) ? 'is-done' : ''
          return (
            <li key={stage} className={`track__step ${state}`} aria-current={isCurrent ? 'step' : undefined}>
              <span className="track__dot" aria-hidden="true" />
              {STAGE_LABEL[stage]}
            </li>
          )
        })}
      </ol>

      {prepared ? <p className="run__latest">已保存预制展品。可以直接操作、刷新恢复或下载 HTML。</p> : null}
      {/* Single live region for run progress (the inspector copy is not announced). */}
      <p className="run__latest" aria-live="polite">
        {latest ? `${STAGE_LABEL[latest.stage]}：${latest.label}` : '等待服务器开始处理…'}
      </p>

      {project.error ? (
        <p className="run__error">
          <strong>失败原因：</strong>
          {project.error}
        </p>
      ) : null}

      <div className="run__actions">
        {stalled ? (
          <button type="button" className="btn btn--small btn--primary" onClick={onResume} disabled={busy}>
            继续生成
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn--small btn--quiet"
          aria-expanded={inspectorOpen}
          aria-controls="inspector"
          onClick={onToggleInspector}
        >
          {inspectorOpen ? '收起检验记录' : '工作日志与版本'}
        </button>
      </div>
    </section>
  )
}
