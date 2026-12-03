import type { CSSProperties } from 'react'
import type { Exhibit } from '../contract'
import { passCount } from './format'

interface CollectionProps {
  exhibits: readonly Exhibit[]
  viewingId: string | null
  onView(id: string): void
  onBorrow(prompt: string): void
}

/** Left half of the cover sheet = tide observatory, right half = firefly mail station. */
const COVER_ALT = ['月夜潮汐观测站：青绿海湾中的礁岸天文台', '萤火邮局：暖琥珀灯光下的林间驿站']

export function Collection({ exhibits, viewingId, onView, onBorrow }: CollectionProps) {
  return (
    <section className="collection" aria-labelledby="collection-title">
      <header className="section-head">
        <p className="eyebrow">Permanent Collection</p>
        <h2 id="collection-title" className="section-head__title">馆藏展品</h2>
        <p className="section-head__lede">两件已通过引擎全部检验的样板世界，生成服务不可用时也能随时上展。</p>
      </header>
      <ol className="collection__grid">
        {exhibits.map((exhibit, index) => {
          const { passed, total } = passCount(exhibit.checks)
          const viewing = viewingId === exhibit.id
          const style = { '--accent': exhibit.accent } as CSSProperties
          return (
            <li key={exhibit.id} className={viewing ? 'exhibit is-viewing' : 'exhibit'} style={style}>
              <div className="exhibit__cover">
                <img
                  src="/exhibit-covers.webp"
                  alt={COVER_ALT[index] ?? exhibit.title}
                  width={1536}
                  height={1024}
                  decoding="async"
                  style={{ left: index % 2 === 0 ? '0' : '-100%' }}
                />
              </div>
              <div className="exhibit__body">
                <p className="exhibit__no">馆藏 · {String(index + 1).padStart(2, '0')}</p>
                <h3 className="exhibit__title">{exhibit.title}</h3>
                <p className="exhibit__summary">{exhibit.summary}</p>
                <p className="exhibit__checks">
                  引擎检验 {passed}/{total} 通过
                </p>
                <div className="exhibit__actions">
                  <button
                    type="button"
                    className="btn btn--small btn--primary"
                    aria-pressed={viewing}
                    onClick={() => onView(exhibit.id)}
                  >
                    {viewing ? '正在展台' : '请上展台'}
                  </button>
                  <button type="button" className="btn btn--small btn--ghost" onClick={() => onBorrow(exhibit.prompt)}>
                    借用这段描述
                  </button>
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
