import type { CSSProperties } from 'react'
import type { Exhibit, Project } from '../contract'
import { STATUS_LABEL, activeVersion, passCount } from './format'

interface SpecimenTrayProps {
  exhibits: readonly Exhibit[]
  project: Project | null
  /** `null` = the visitor's own work is on stage. */
  viewingExhibitId: string | null
  onViewExhibit(id: string): void
  onViewProject(): void
  /** No project yet: the "my work" slide sends focus to the composer instead. */
  onStartProject(): void
}

/**
 * The cover atlas (1536×1024, two scenes side by side) is used as a loupe-sized object detail per exhibit.
 * cx / cy are atlas pixel coordinates of the detail to magnify.
 */
const LOUPE: Record<string, { cx: number; cy: number }> = {
  'tide-clock': { cx: 318, cy: 196 }, // observatory dome
  'firefly-post': { cx: 1018, cy: 520 }, // red post box under the lantern
}
const FALLBACK_LOUPE = [LOUPE['tide-clock'], LOUPE['firefly-post']]

export function SpecimenTray({
  exhibits,
  project,
  viewingExhibitId,
  onViewExhibit,
  onViewProject,
  onStartProject,
}: SpecimenTrayProps) {
  const active = activeVersion(project)
  const viewingProject = viewingExhibitId === null
  const projectTitle = active?.title ?? (project ? (project.activePrompt ?? project.prompt) : null)

  return (
    <section className="tray" aria-labelledby="tray-title">
      <h2 id="tray-title" className="tray__title">
        展品
      </h2>
      <ul className="tray__list">
        {exhibits.map((exhibit, index) => {
          const loupe = LOUPE[exhibit.id] ?? FALLBACK_LOUPE[index % 2]
          const { passed, total } = passCount(exhibit.checks)
          const pressed = viewingExhibitId === exhibit.id
          const style = {
            '--accent': exhibit.accent,
            '--cx': `${loupe.cx}px`,
            '--cy': `${loupe.cy}px`,
          } as CSSProperties
          return (
            <li key={exhibit.id}>
              <button
                type="button"
                className="slide"
                style={style}
                aria-pressed={pressed}
                onClick={() => onViewExhibit(exhibit.id)}
              >
                {/* Object detail only: the button name stays "馆藏 01 潮汐钟 检验 n/n 通过". */}
                <span className="slide__loupe" aria-hidden="true" />
                <span className="slide__text">
                  <span className="slide__no">馆藏 {String(index + 1).padStart(2, '0')}</span>
                  <span className="slide__name">{exhibit.title}</span>
                  <span className="slide__meta">
                    检验 {passed}/{total} 通过
                  </span>
                </span>
              </button>
            </li>
          )
        })}
        <li>
          {project ? (
            <button
              type="button"
              className={`slide slide--mine is-${project.status}`}
              aria-pressed={viewingProject}
              onClick={onViewProject}
            >
              <span className="slide__loupe slide__loupe--mine" aria-hidden="true">
                {active ? `v${active.number}` : '—'}
              </span>
              <span className="slide__text">
                <span className="slide__no">我的作品</span>
                <span className="slide__name">{projectTitle}</span>
                <span className="slide__meta">
                  {STATUS_LABEL[project.status]}
                  {active ? ` · 第 ${active.number} 版上展` : ' · 尚无上展版本'}
                </span>
              </span>
            </button>
          ) : (
            <button type="button" className="slide slide--mine slide--empty" onClick={onStartProject}>
              <span className="slide__loupe slide__loupe--mine" aria-hidden="true">
                +
              </span>
              <span className="slide__text">
                <span className="slide__no">我的作品</span>
                <span className="slide__name">尚未创建</span>
                <span className="slide__meta">去写一句描述</span>
              </span>
            </button>
          )}
        </li>
      </ul>
    </section>
  )
}
