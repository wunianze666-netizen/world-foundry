import { useEffect, useMemo, useState } from 'react'
import { exhibits } from '../engine/exhibits'
import { Collection } from './Collection'
import { Composer } from './Composer'
import { Record } from './Record'
import { Stage, type Display } from './Stage'
import { activeVersion, currentRunEvents } from './format'
import { useFoundry } from './useFoundry'

type View = { kind: 'project' } | { kind: 'exhibit'; id: string }

const FALLBACK_ACCENT = '#c9a45c'

export function App() {
  const foundry = useFoundry()
  const { project } = foundry

  const [prompt, setPrompt] = useState('')
  const [view, setView] = useState<View>(() =>
    exhibits[0] ? { kind: 'exhibit', id: exhibits[0].id } : { kind: 'project' },
  )
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null)
  const [retainedDisplay, setRetainedDisplay] = useState<Display | null>(null)

  const active = activeVersion(project)
  const activeId = active?.id ?? null
  const versionCount = project?.versions.length ?? 0

  // A newly activated (or restored) version takes the stage and the inspection focus.
  useEffect(() => {
    if (activeId) {
      setView({ kind: 'project' })
      setSelectedVersionId(activeId)
    }
  }, [activeId])

  // While a run is live or has failed, inspect the newest attempt (failed ones are evidence);
  // once the project is ready, inspect the active version.
  useEffect(() => {
    if (!project || versionCount === 0) return
    const latest = project.versions.reduce((a, b) => (b.number > a.number ? b : a))
    setSelectedVersionId(project.status === 'ready' ? (activeId ?? latest.id) : latest.id)
  }, [versionCount]) // only when new versions arrive

  const chosen = useMemo<Display | null>(() => {
    if (view.kind === 'exhibit') {
      const index = exhibits.findIndex((exhibit) => exhibit.id === view.id)
      const exhibit = exhibits[index]
      if (!exhibit) return null
      return {
        key: `exhibit:${exhibit.id}`,
        origin: 'exhibit',
        title: exhibit.title,
        summary: exhibit.summary,
        html: exhibit.html,
        checks: exhibit.checks,
        accent: exhibit.accent,
        plate: `馆藏 · ${String(index + 1).padStart(2, '0')}`,
      }
    }
    if (!active) return null
    return {
      key: `version:${active.id}`,
      origin: 'project',
      title: active.title,
      summary: active.summary,
      html: active.html,
      checks: active.checks,
      accent: FALLBACK_ACCENT,
      plate: `第 ${active.number} 版`,
    }
  }, [view, active])

  // Keep the last verified artifact on stage while a new run has nothing verified yet.
  useEffect(() => {
    if (chosen && chosen.key !== retainedDisplay?.key) setRetainedDisplay(chosen)
  }, [chosen, retainedDisplay])

  const display = chosen ?? retainedDisplay
  const retained = chosen === null && retainedDisplay !== null

  const running = project?.status === 'running'
  const latestStage = project ? currentRunEvents(project.events).at(-1)?.stage ?? null : null
  const canRevise = Boolean(project) && !running

  const startCreate = () => {
    const text = prompt.trim()
    if (!text) return
    setView({ kind: 'project' })
    foundry.create(text)
  }

  const startRevise = () => {
    const text = prompt.trim()
    if (!text || !project) return
    setView({ kind: 'project' })
    foundry.revise(text)
  }

  const healthLabel =
    foundry.generation === true
      ? '可提交生成'
      : foundry.generation === false
        ? '生成服务未开放'
        : foundry.healthChecked
          ? '服务状态未知'
          : '正在检查服务'

  return (
    <div className="page">
      <a className="skip-link" href="#stage">
        跳到展台
      </a>

      <header className="masthead">
        <div className="masthead__rule">
          <span className={`health health--${String(foundry.generation)}`}>
            <span className="health__dot" aria-hidden="true" />
            {healthLabel}
          </span>
        </div>
        <h1 className="wordmark">
          <span className="wordmark__cn">世界铸造台</span>
          <span className="wordmark__en">World Foundry</span>
        </h1>
        <p className="masthead__lede">
          一句话，铸成一个可以亲手拨弄的微型世界。每一版都先过检验，才进入展柜。
        </p>
      </header>

      <main className="workshop">
        <section className="workshop__compose" aria-label="铸造委托">
          <Composer
            value={prompt}
            onChange={setPrompt}
            onCreate={startCreate}
            onRevise={startRevise}
            canRevise={canRevise}
            busy={foundry.busy}
            generation={foundry.generation}
            healthChecked={foundry.healthChecked}
            activeTitle={active?.title ?? (project ? (project.activePrompt ?? project.prompt).slice(0, 24) : null)}
          />

          {foundry.error ? (
            <div className="banner banner--error" role="alert">
              <p>{foundry.error.message}</p>
              <div className="banner__actions">
                {foundry.error.retry ? (
                  <button type="button" className="btn btn--small" onClick={foundry.retry} disabled={foundry.busy}>
                    重试
                  </button>
                ) : null}
                <button type="button" className="btn btn--small btn--ghost" onClick={foundry.dismissError}>
                  关闭
                </button>
              </div>
            </div>
          ) : null}

          {foundry.notice ? (
            <div className="banner banner--notice" role="status">
              <p>{foundry.notice}</p>
              <div className="banner__actions">
                {foundry.stalled ? (
                  <button type="button" className="btn btn--small" onClick={foundry.resume}>
                    继续铸造
                  </button>
                ) : null}
                <button type="button" className="btn btn--small btn--ghost" onClick={foundry.dismissNotice}>
                  知道了
                </button>
              </div>
            </div>
          ) : null}
        </section>

        <div className="workshop__grid">
          <div id="stage" className="workshop__stage" tabIndex={-1}>
            <div className="section-head section-head--inline">
              <p className="eyebrow">On Stage</p>
              <div className="stage-switch" role="group" aria-label="展台内容">
                <button
                  type="button"
                  className="chip"
                  aria-pressed={view.kind === 'project'}
                  disabled={!project}
                  onClick={() => setView({ kind: 'project' })}
                >
                  我的作品
                </button>
                {exhibits.map((exhibit, index) => (
                  <button
                    key={exhibit.id}
                    type="button"
                    className="chip"
                    aria-pressed={view.kind === 'exhibit' && view.id === exhibit.id}
                    onClick={() => setView({ kind: 'exhibit', id: exhibit.id })}
                  >
                    馆藏 {String(index + 1).padStart(2, '0')} · {exhibit.title}
                  </button>
                ))}
              </div>
            </div>
            <Stage
              display={display}
              retained={retained}
              running={running && view.kind === 'project'}
              currentStage={latestStage}
              booting={foundry.booting}
            />
          </div>

          <Record
            project={project}
            display={display}
            busy={foundry.busy}
            stalled={foundry.stalled}
            selectedVersionId={selectedVersionId}
            onSelectVersion={setSelectedVersionId}
            onResume={foundry.resume}
            onRestore={foundry.restore}
          />
        </div>

        <Collection
          exhibits={exhibits}
          viewingId={view.kind === 'exhibit' ? view.id : null}
          onView={(id) => {
            setView({ kind: 'exhibit', id })
            document.getElementById('stage')?.focus({ preventScroll: false })
          }}
          onBorrow={(text) => {
            setPrompt(text)
            document.querySelector<HTMLTextAreaElement>('.composer__input')?.focus()
          }}
        />
      </main>

      <footer className="colophon">
        <p>世界铸造台 · World Foundry</p>
        <p>所有作品均为自包含 HTML，在无同源权限的隔离沙箱中运行，不加载任何外部资源。</p>
      </footer>
    </div>
  )
}
