import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { exhibits } from '../engine/exhibits'
import { COMPOSER_INPUT_ID, Composer } from './Composer'
import { Record, Tally } from './Record'
import { RunStrip } from './RunStrip'
import { SpecimenTray } from './SpecimenTray'
import { Stage, type Display } from './Stage'
import { activeVersion, downloadVersionHtml, downloadWorldHtml, isApproved } from './format'
import { useFoundry } from './useFoundry'
import './styles.css'

type View = { kind: 'project' } | { kind: 'exhibit'; id: string }

const FALLBACK_ACCENT = '#c9a45c'

function focusComposer() {
  document.getElementById(COMPOSER_INPUT_ID)?.focus()
}

interface AppProps {
  initialPrompt?: string
  missionPrompt?: string
  focusOnOpen?: boolean
  onPlay?(): void
}

export function App({ initialPrompt = '', missionPrompt, focusOnOpen, onPlay }: AppProps) {
  const foundry = useFoundry()
  const { project } = foundry

  useEffect(() => {
    if (focusOnOpen) document.getElementById(COMPOSER_INPUT_ID)?.focus({ preventScroll: true })
  }, [focusOnOpen])

  const [prompt, setPrompt] = useState(initialPrompt)
  const [view, setView] = useState<View>(() =>
    exhibits[0] ? { kind: 'exhibit', id: exhibits[0].id } : { kind: 'project' },
  )
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null)
  const [retainedDisplay, setRetainedDisplay] = useState<Display | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  // Artwork transitions play only after the visitor has acted, never on first paint or silent boot resume.
  const [acted, setActed] = useState(false)

  const inspectorHeadingRef = useRef<HTMLHeadingElement>(null)
  const inspectorOpenerRef = useRef<HTMLElement | null>(null)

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
        plate: `馆藏 ${String(index + 1).padStart(2, '0')}`,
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
      plate: `${active.preparedSampleId ? '预制示例' : '我的作品'} · 第 ${active.number} 版`,
    }
  }, [view, active])

  // Keep the last verified artifact on stage while a new run has nothing verified yet.
  useEffect(() => {
    if (chosen && chosen.key !== retainedDisplay?.key) setRetainedDisplay(chosen)
  }, [chosen, retainedDisplay])

  const display = chosen ?? retainedDisplay
  const retained = chosen === null && retainedDisplay !== null

  const running = project?.status === 'running'
  const latestStage = project?.nextStage ?? null
  const canRevise = Boolean(project) && !running
  const viewedExhibit = view.kind === 'exhibit' ? exhibits.find((exhibit) => exhibit.id === view.id) : undefined

  const sample = viewedExhibit ?? exhibits[0]
  const canSaveSample = Boolean(sample && active?.preparedSampleId !== sample.id)
  const usePreparedFirst = foundry.generation === false || Boolean(foundry.newRunBlocked)

  // Inspector focus management: move focus in on open, return it to the opener on close.
  useEffect(() => {
    if (inspectorOpen) inspectorHeadingRef.current?.focus()
  }, [inspectorOpen])

  const toggleInspector = (event: MouseEvent<HTMLButtonElement>) => {
    inspectorOpenerRef.current = event.currentTarget
    setInspectorOpen((open) => !open)
  }

  const closeInspector = () => {
    setInspectorOpen(false)
    const opener = inspectorOpenerRef.current
    if (opener?.isConnected) opener.focus()
    else document.querySelector<HTMLButtonElement>('#stage button[aria-controls="inspector"]')?.focus()
  }

  const onInspectorKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      closeInspector()
    }
  }

  const act = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    setActed(true)
    fn(...args)
  }

  const startCreate = act(() => {
    const text = prompt.trim()
    if (!text) return
    setView({ kind: 'project' })
    foundry.create(text)
  })

  const startRevise = act(() => {
    const text = prompt.trim()
    if (!text || !project) return
    setView({ kind: 'project' })
    foundry.revise(text)
  })

  const saveSample = canSaveSample ? act(() => foundry.saveSample(sample.id)) : undefined
  const mobileJump = usePreparedFirst
    ? saveSample ?? (() => document.getElementById('stage')?.focus())
    : focusComposer

  const healthLabel =
    foundry.newRunBlocked
      ? '等待额度刷新'
      : foundry.generation === true
      ? '可提交生成'
      : foundry.generation === false
        ? '生成服务未开放'
        : foundry.healthChecked
          ? '生成服务状态未知'
          : '正在检查生成服务'

  const labelActions = display ? (
    <>
      <button
        type="button"
        className="btn btn--small btn--outline"
        aria-expanded={inspectorOpen}
        aria-controls="inspector"
        onClick={toggleInspector}
      >
        检验记录 <Tally checks={display.checks} />
      </button>
      {display.origin === 'project' && active && display.key === `version:${active.id}` && isApproved(active) ? (
        <button type="button" className="btn btn--small btn--outline" onClick={() => downloadVersionHtml(active)}>
          下载 HTML
        </button>
      ) : null}
      {viewedExhibit ? (
        <button type="button" className="btn btn--small btn--outline" onClick={() =>
          downloadWorldHtml(viewedExhibit.html, `${viewedExhibit.id}.html`)
        }>
          下载馆藏 HTML
        </button>
      ) : null}
      {viewedExhibit && foundry.generation !== false && !foundry.newRunBlocked ? (
        <button
          type="button"
          className="btn btn--small btn--quiet"
          onClick={() => {
            setPrompt(viewedExhibit.prompt)
            focusComposer()
          }}
        >
          把这段描述填入输入框
        </button>
      ) : null}
    </>
  ) : null

  return (
    <div className="page">
      <a className="skip-link" href="#stage">
        跳到展台
      </a>
      <a className="skip-link" href={`#${COMPOSER_INPUT_ID}`}>
        跳到描述输入框
      </a>

      <header className="topbar">
        <h1 className="brand">
          <span className="brand__lens" aria-hidden="true" />
          世界铸造台
        </h1>
        {onPlay ? (
          <button type="button" className="btn btn--small btn--quiet" onClick={onPlay}>返回潮汐任务</button>
        ) : null}
        <button
          type="button"
          className="topbar__jump btn btn--small btn--primary"
          onClick={mobileJump}
          disabled={foundry.busy && usePreparedFirst}
        >
          {usePreparedFirst ? (saveSample ? '保存示例' : '跳到展台') : '新建作品'}
        </button>
        <p className={`health health--${String(foundry.generation)}`}>
          <span className="health__dot" aria-hidden="true" />
          {healthLabel}
        </p>
      </header>

      <main className={inspectorOpen ? 'spread has-inspector' : 'spread'}>
        <SpecimenTray
          exhibits={exhibits}
          project={project}
          viewingExhibitId={view.kind === 'exhibit' ? view.id : null}
          onViewExhibit={(id) => {
            setActed(true)
            setView({ kind: 'exhibit', id })
          }}
          onViewProject={() => {
            setActed(true)
            setView({ kind: 'project' })
          }}
          onStartProject={focusComposer}
        />

        <div id="stage" className="spread__stage" tabIndex={-1}>
          <Stage
            display={display}
            retained={retained}
            running={running && foundry.busy && view.kind === 'project'}
            currentStage={latestStage}
            booting={foundry.booting}
            animate={acted}
            actions={labelActions}
          />
        </div>

        <section className="spread__desk" aria-label="生成或修改作品">
          {foundry.error ? (
            <div className="banner banner--error" role="alert">
              <p>{foundry.error.message}</p>
              <div className="banner__actions">
                {foundry.error.retry ? (
                  <button type="button" className="btn btn--small" onClick={act(foundry.retry)} disabled={foundry.busy}>
                    重试
                  </button>
                ) : null}
                <button type="button" className="btn btn--small btn--quiet" onClick={foundry.dismissError}>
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
                  <button type="button" className="btn btn--small" onClick={act(foundry.resume)}>
                    继续生成
                  </button>
                ) : null}
                <button type="button" className="btn btn--small btn--quiet" onClick={foundry.dismissNotice}>
                  知道了
                </button>
              </div>
            </div>
          ) : null}

          {missionPrompt && missionPrompt !== prompt ? (
            <button type="button" className="btn btn--small btn--quiet" onClick={() => {
              setPrompt(missionPrompt)
              focusComposer()
            }}>
              用潮汐任务的描述
            </button>
          ) : null}
          {project?.versions[0]?.preparedSampleId && foundry.previousProjectId &&
            foundry.previousProjectId !== project.id ? (
            <button
              type="button"
              className="btn btn--small btn--quiet"
              onClick={act(foundry.returnToPrevious)}
              disabled={foundry.busy}
            >
              返回上一件创作
            </button>
          ) : null}
          <Composer
            value={prompt}
            onChange={setPrompt}
            onCreate={startCreate}
            onRevise={startRevise}
            sampleTitle={sample?.title}
            onSample={saveSample}
            canRevise={canRevise}
            busy={foundry.busy}
            generation={foundry.generation}
            healthChecked={foundry.healthChecked}
            newRunBlocked={foundry.newRunBlocked}
            activeTitle={active?.title ?? (project ? (project.activePrompt ?? project.prompt).slice(0, 24) : null)}
          />

          {project ? (
            <RunStrip
              project={project}
              busy={foundry.busy}
              stalled={foundry.stalled}
              inspectorOpen={inspectorOpen}
              onResume={act(foundry.resume)}
              onToggleInspector={toggleInspector}
            />
          ) : null}
        </section>

        <aside
          id="inspector"
          className="inspector"
          hidden={!inspectorOpen}
          aria-labelledby="inspector-title"
          onKeyDown={onInspectorKeyDown}
        >
          <header className="inspector__head">
            <h2 id="inspector-title" className="inspector__title" ref={inspectorHeadingRef} tabIndex={-1}>
              检验记录
            </h2>
            <button type="button" className="btn btn--small btn--quiet" onClick={closeInspector}>
              关闭<span className="visually-hidden">检验记录</span>
            </button>
          </header>
          <Record
            project={project}
            display={display}
            busy={foundry.busy}
            stalled={foundry.stalled}
            selectedVersionId={selectedVersionId}
            onSelectVersion={setSelectedVersionId}
            onResume={act(foundry.resume)}
            onRestore={act(foundry.restore)}
          />
        </aside>
      </main>

      <footer className="colophon">
        <p>所有作品均为自包含 HTML，在仅允许脚本、无同源权限的沙箱中运行，不加载任何外部资源。</p>
      </footer>
    </div>
  )
}
