import { useState } from 'react'
import type { Check, Project, WorldVersion } from '../contract'
import type { Display } from './Stage'
import {
  STAGES,
  STAGE_LABEL,
  STATUS_LABEL,
  currentRunEvents,
  downloadVersionHtml,
  formatDateTime,
  formatTime,
  isApproved,
  passCount,
} from './format'

interface RecordProps {
  project: Project | null
  display: Display | null
  busy: boolean
  stalled: boolean
  selectedVersionId: string | null
  onSelectVersion(id: string): void
  onResume(): void
  onRestore(versionId: string): void
}

function CheckList({ checks, emptyText }: { checks: Check[]; emptyText: string }) {
  if (checks.length === 0) return <p className="record__empty">{emptyText}</p>
  return (
    <ul className="checks">
      {checks.map((check) => (
        <li key={check.id} className={check.passed ? 'check is-pass' : 'check is-fail'}>
          <span className="check__mark" aria-hidden="true">
            {check.passed ? '✓' : '✕'}
          </span>
          <span className="check__body">
            <span className="check__label">
              {check.label}
              <span className="visually-hidden">{check.passed ? '：通过' : '：未通过'}</span>
            </span>
            {check.detail ? <span className="check__detail">{check.detail}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Tally({ checks }: { checks: Check[] }) {
  const { passed, total } = passCount(checks)
  if (total === 0) return null
  const ok = passed === total
  return (
    <span className={ok ? 'tally is-pass' : 'tally is-fail'}>
      {passed}/{total} 通过
    </span>
  )
}

function RunSection({ project, busy, stalled, onResume }: Pick<RecordProps, 'project' | 'busy' | 'stalled' | 'onResume'>) {
  if (!project) {
    return (
      <section className="record__section" aria-labelledby="rec-run">
        <h3 id="rec-run" className="record__h">
          工作日志
        </h3>
        <p className="record__empty">尚无生成记录。提交描述后，这里逐条记录服务器实际执行的阶段。</p>
      </section>
    )
  }

  const runEvents = currentRunEvents(project.events)
  const reached = new Set(runEvents.map((event) => event.stage))
  const latest = runEvents.at(-1) ?? null
  const log = [...project.events].reverse().slice(0, 14)

  return (
    <section className="record__section" aria-labelledby="rec-run">
      <h3 id="rec-run" className="record__h">
        工作日志
        <span className={`status status--${project.status}`}>{STATUS_LABEL[project.status]}</span>
      </h3>
      <p className="record__prompt">“{project.activePrompt ?? project.prompt}”</p>

      <ol className="track" aria-label="本轮阶段">
        {STAGES.map((stage) => {
          const isCurrent = project.status === 'running' && latest?.stage === stage
          const state = isCurrent ? 'is-current' : reached.has(stage) ? 'is-done' : ''
          return (
            <li key={stage} className={`track__step ${state}`} aria-current={isCurrent ? 'step' : undefined}>
              <span className="track__dot" aria-hidden="true" />
              {STAGE_LABEL[stage]}
            </li>
          )
        })}
      </ol>

      {project.error ? (
        <p className="record__error">
          <strong>失败原因：</strong>
          {project.error}
        </p>
      ) : null}

      {stalled ? (
        <div className="record__stalled">
          <p>本轮仍在服务器端进行，但推进已暂停。</p>
          <button type="button" className="btn btn--small" onClick={onResume} disabled={busy}>
            继续生成
          </button>
        </div>
      ) : null}

      {log.length > 0 ? (
        <details className="log" open={project.status === 'running'}>
          <summary>全部事件（{project.events.length} 条，显示最近 {log.length} 条）</summary>
          <ol className="log__list">
            {log.map((event, index) => (
              <li key={`${event.at}-${index}`}>
                <time dateTime={event.at}>{formatTime(event.at)}</time>
                <span className="log__stage">{STAGE_LABEL[event.stage]}</span>
                <span>{event.label}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  )
}

function VersionDiagnostics({
  project,
  version,
  busy,
  onRestore,
}: {
  project: Project
  version: WorldVersion
  busy: boolean
  onRestore(id: string): void
}) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const isActive = version.id === project.activeVersionId
  const approved = isApproved(version)

  return (
    <div className="diag">
      <dl className="diag__grid">
        <dt>版本</dt>
        <dd>
          第 {version.number} 版 · {version.title}
        </dd>
        <dt>建档</dt>
        <dd>
          <time dateTime={version.createdAt}>{formatDateTime(version.createdAt)}</time>
        </dd>
        {version.preparedSampleId ? (
          <>
            <dt>来源</dt>
            <dd>预制馆藏示例</dd>
          </>
        ) : null}
        {version.model ? (
          <>
            <dt>模型</dt>
            <dd className="mono">{version.model}</dd>
          </>
        ) : null}
        {version.repairReason ? (
          <>
            <dt>修复原因</dt>
            <dd>{version.repairReason}</dd>
          </>
        ) : null}
        <dt>编号</dt>
        <dd className="mono">{version.id}</dd>
      </dl>
      {version.summary ? <p className="diag__summary">{version.summary}</p> : null}

      <CheckList checks={version.checks} emptyText="该版本没有检验记录。" />

      <div className="diag__actions">
        {isActive && approved ? (
          <button type="button" className="btn btn--small" onClick={() => downloadVersionHtml(version)}>
            下载第 {version.number} 版 HTML
          </button>
        ) : null}
        {!isActive && approved ? (
          confirming === version.id ? (
            <>
              <button
                type="button"
                className="btn btn--small btn--primary"
                disabled={busy}
                onClick={() => {
                  setConfirming(null)
                  onRestore(version.id)
                }}
              >
                确认恢复第 {version.number} 版
              </button>
              <button type="button" className="btn btn--small btn--quiet" onClick={() => setConfirming(null)}>
                取消
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn--small btn--outline"
              disabled={busy || project.status === 'running'}
              onClick={() => setConfirming(version.id)}
            >
              恢复为上展版本
            </button>
          )
        ) : null}
        {!approved ? <span className="diag__flag">未通过检验 · 仅作证据保留，不会上展</span> : null}
      </div>
    </div>
  )
}

function VersionSection({
  project,
  busy,
  selectedVersionId,
  onSelectVersion,
  onRestore,
}: Pick<RecordProps, 'project' | 'busy' | 'selectedVersionId' | 'onSelectVersion' | 'onRestore'>) {
  if (!project || project.versions.length === 0) {
    return (
      <section className="record__section" aria-labelledby="rec-versions">
        <h3 id="rec-versions" className="record__h">
          版本档案
        </h3>
        <p className="record__empty">尚无版本。</p>
      </section>
    )
  }

  const versions = [...project.versions].sort((a, b) => b.number - a.number)
  const selected = versions.find((version) => version.id === selectedVersionId) ?? versions[0]

  return (
    <section className="record__section" aria-labelledby="rec-versions">
      <h3 id="rec-versions" className="record__h">
        版本档案
      </h3>
      <ul className="versions">
        {versions.map((version) => {
          const isActive = version.id === project.activeVersionId
          const approved = isApproved(version)
          return (
            <li key={version.id}>
              <button
                type="button"
                className={version.id === selected.id ? 'version is-selected' : 'version'}
                aria-pressed={version.id === selected.id}
                onClick={() => onSelectVersion(version.id)}
              >
                <span className="version__no">v{version.number}</span>
                <span className="version__title">{version.title}</span>
                {isActive ? <span className="tag tag--active">上展中</span> : null}
                {!approved ? <span className="tag tag--fail">未通过</span> : null}
                <Tally checks={version.checks} />
              </button>
            </li>
          )
        })}
      </ul>
      <VersionDiagnostics key={selected.id} project={project} version={selected} busy={busy} onRestore={onRestore} />
    </section>
  )
}

/** Inspector body: checks for what is on stage, the run log, and the auditable version archive. */
export function Record(props: RecordProps) {
  const { display } = props
  return (
    <div className="record">
      <section className="record__section" aria-labelledby="rec-checks">
        <h3 id="rec-checks" className="record__h">
          展台检验
          {display ? <Tally checks={display.checks} /> : null}
        </h3>
        {display ? (
          <>
            <p className="record__meta">
              {display.plate} · {display.title}
            </p>
            <CheckList checks={display.checks} emptyText="该作品没有检验记录。" />
          </>
        ) : (
          <p className="record__empty">展台空置。</p>
        )}
      </section>

      <RunSection project={props.project} busy={props.busy} stalled={props.stalled} onResume={props.onResume} />
      <VersionSection
        project={props.project}
        busy={props.busy}
        selectedVersionId={props.selectedVersionId}
        onSelectVersion={props.onSelectVersion}
        onRestore={props.onRestore}
      />
    </div>
  )
}
