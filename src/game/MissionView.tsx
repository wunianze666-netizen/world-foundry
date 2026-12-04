import { useId, type CSSProperties } from 'react';
import './mission.css';

/**
 * 退潮时分 — mission view.
 *
 * Pure presentational component: no game logic, no timers, no dependencies.
 * Every visual state (night veil, tide water, telescope beam, window glow,
 * sea glints) is derived synchronously from props.
 *
 * Artwork: /exhibit-covers.webp (1536x1024). Only the left half (768x1024,
 * aspect 3:4 — the miniature coast + teal observatory) is shown. Hotspot x/y
 * are percentages of that left half.
 */

export interface MissionViewProps {
  headline: string;
  instruction: string;
  feedback: string;
  chapter: number;
  total: number;
  mode: 'start' | 'tide' | 'bearing' | 'signal' | 'complete';
  value: number;
  min: number;
  max: number;
  step: number;
  valueLabel: string;
  actionLabel: string;
  hotspot?: { x: number; y: number; label: string };
  onValue(value: number): void;
  onAction(): void;
  onHotspot(): void;
  onForge(): void;
  readyToAdvance?: boolean;
}

const ART_SRC = '/exhibit-covers.webp';
const TITLE = '退潮时分';

/** Telescope objective lens, in % of the left-half art. */
const LENS = { x: 56.2, y: 13.2 } as const;
/** Art frame aspect: height / width. */
const FRAME_RATIO = 4 / 3;
/** Beam sweep: CSS degrees (0 = right, 90 = down). Left sea → sky → right sea. */
const BEAM_FROM = 150;
const BEAM_SPAN = 270;
const CATCH_TOLERANCE = 7;

/** Warm light sources in the art (lit windows, door lamp), % of left half. */
const LIGHTS: ReadonlyArray<{ x: number; y: number; r: number }> = [
  { x: 34.8, y: 27.2, r: 7 },
  { x: 42.8, y: 26.8, r: 7 },
  { x: 50.2, y: 27.2, r: 7 },
  { x: 46.4, y: 41.6, r: 9 },
  { x: 61.4, y: 43.4, r: 9 },
  { x: 83.2, y: 7.4, r: 12 },
];

/** Sea / pool glints: `pool` glints surface only as the tide drains. */
const GLINTS: ReadonlyArray<{ x: number; y: number; d: number; pool?: boolean }> = [
  { x: 8, y: 31, d: 0 },
  { x: 17, y: 41, d: 1.3 },
  { x: 6, y: 48, d: 2.1 },
  { x: 90, y: 29, d: 0.6 },
  { x: 81, y: 39, d: 1.8 },
  { x: 93, y: 47, d: 2.7 },
  { x: 72, y: 26, d: 3.1 },
  { x: 36, y: 66, d: 0.4, pool: true },
  { x: 49, y: 71, d: 1.1, pool: true },
  { x: 62.5, y: 75.5, d: 1.9, pool: true },
  { x: 44, y: 79, d: 2.5, pool: true },
  { x: 56, y: 62, d: 3.0, pool: true },
];

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** Angle (CSS deg, normalised into [BEAM_FROM, BEAM_FROM + 360)) from lens to a point. */
function angleTo(x: number, y: number): number {
  const dx = x - LENS.x;
  const dy = (y - LENS.y) * FRAME_RATIO;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  while (deg < BEAM_FROM) deg += 360;
  while (deg >= BEAM_FROM + 360) deg -= 360;
  return deg;
}

const SLIDER_NAME: Record<'tide' | 'bearing' | 'signal', string> = {
  tide: '潮位',
  bearing: '镜筒方位',
  signal: '灯光亮度',
};

const pad2 = (n: number) => String(Math.max(0, Math.round(n))).padStart(2, '0');

export function MissionView(props: MissionViewProps) {
  const {
    headline,
    instruction,
    feedback,
    chapter,
    total,
    mode,
    value,
    min,
    max,
    step,
    valueLabel,
    actionLabel,
    hotspot,
    onValue,
    onAction,
    onHotspot,
    onForge,
    readyToAdvance,
  } = props;

  const uid = useId();
  const sliderId = `${uid}-slider`;
  const headlineId = `${uid}-headline`;
  const instructionId = `${uid}-instruction`;

  const isSlider = (mode === 'tide' || mode === 'bearing' || mode === 'signal') && !hotspot && !readyToAdvance;
  const span = max - min;
  const t = clamp01(span === 0 ? 0 : (value - min) / span);

  // --- derived visual state (pure, no delay) -------------------------------
  const beamAngle =
    mode === 'bearing'
      ? BEAM_FROM + t * BEAM_SPAN
      : hotspot
        ? angleTo(hotspot.x, hotspot.y)
        : angleTo(83.2, 7.4); // rest on the moon
  const caught =
    mode === 'bearing' && hotspot
      ? Math.abs(beamAngle - angleTo(hotspot.x, hotspot.y)) <= CATCH_TOLERANCE
      : false;

  const lit =
    mode === 'start'
      ? 0
      : mode === 'tide'
        ? 0.18 + 0.32 * (1 - t)
        : mode === 'bearing'
          ? caught
            ? 0.72
            : 0.52
          : mode === 'signal'
            ? 0.34 + 0.58 * t
            : 1;

  const stageStyle = {
    '--lit': lit.toFixed(3),
    '--tide': (mode === 'tide' ? t : 0).toFixed(3),
    '--beam': `${beamAngle.toFixed(2)}deg`,
    '--lens-x': `${LENS.x}%`,
    '--lens-y': `${LENS.y}%`,
  } as CSSProperties;

  const fillStyle = { '--fill': `${(t * 100).toFixed(2)}%` } as CSSProperties;

  const chapterLabel = total > 0 ? `${pad2(chapter)} / ${pad2(total)}` : '';

  return (
    <main className="mv" data-mode={mode} data-caught={caught || undefined}>
      <div className="mv-top">
        <h1 className="mv-title">{TITLE}</h1>
        {total > 0 && (
          <p className="mv-chapter" aria-label={`第 ${chapter} 幕，共 ${total} 幕`}>
            <span className="mv-chapter-num">{chapterLabel}</span>
            <span className="mv-ticks" aria-hidden="true">
              {Array.from({ length: total }, (_, i) => (
                <i key={i} data-on={i < chapter || undefined} />
              ))}
            </span>
          </p>
        )}
        <button type="button" className="mv-forge" onClick={onForge}>
          造个世界
        </button>
      </div>

      <figure className="mv-stage" style={stageStyle} aria-label={`${TITLE}：海岸天文台`}>
        <div className="mv-art" aria-hidden="true">
          <img
            src={ART_SRC}
            alt=""
            width={1536}
            height={1024}
            decoding="async"
            draggable={false}
          />
        </div>

        {/* elevation 1 — the world's own light, driven by state */}
        <div className="mv-fx" aria-hidden="true">
          <div className="mv-veil" />
          <div className="mv-water">
            <span className="mv-waterline" />
          </div>
          {LIGHTS.map((l, i) => (
            <span
              key={`l${i}`}
              className="mv-light"
              style={{ left: `${l.x}%`, top: `${l.y}%`, '--r': `${l.r}%` } as CSSProperties}
            />
          ))}
          <div className="mv-beam" />
          <span className="mv-lens" />
          {GLINTS.map((g, i) => (
            <span
              key={`g${i}`}
              className={g.pool ? 'mv-glint mv-glint--pool' : 'mv-glint'}
              style={{ left: `${g.x}%`, top: `${g.y}%`, animationDelay: `${g.d}s` }}
            />
          ))}
        </div>

        {hotspot && (
          <button
            type="button"
            className="mv-hotspot"
            style={{ left: `${hotspot.x}%`, top: `${hotspot.y}%` }}
            onClick={onHotspot}
            data-side={hotspot.x > 62 ? 'left' : 'right'}
          >
            <span className="mv-hotspot-ring" aria-hidden="true" />
            <span className="mv-hotspot-label">{hotspot.label}</span>
          </button>
        )}
      </figure>

      {/* elevation 2 — the live control area */}
      <section className="mv-deck" aria-labelledby={headlineId}>
        <h2 className="mv-headline" id={headlineId}>
          {headline}
        </h2>
        {instruction && (
          <p className="mv-instruction" id={instructionId}>
            {instruction}
          </p>
        )}

        <div className="mv-control">
          {isSlider ? (
            <>
              <div className="mv-slider-head">
                <label htmlFor={sliderId} className="mv-slider-name">
                  {SLIDER_NAME[mode]}
                </label>
                <output htmlFor={sliderId} className="mv-slider-value">
                  {valueLabel}
                </output>
              </div>
              <input
                id={sliderId}
                className="mv-slider"
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                style={fillStyle}
                aria-valuetext={valueLabel}
                aria-describedby={instruction ? instructionId : undefined}
                onChange={(e) => onValue(Number(e.currentTarget.value))}
              />
              {actionLabel && mode !== 'tide' && (
                <button type="button" className="mv-confirm" onClick={onAction}>
                  {actionLabel}
                </button>
              )}
            </>
          ) : hotspot ? null : (
            <button
              type="button"
              className="mv-action"
              onClick={onAction}
              aria-describedby={instruction ? instructionId : undefined}
            >
              <span className="mv-action-lamp" aria-hidden="true" />
              <span>{actionLabel}</span>
            </button>
          )}
        </div>

        <p className="mv-feedback" role="status" aria-live="polite" aria-atomic="true">
          {feedback}
        </p>
      </section>
    </main>
  );
}

export default MissionView;
