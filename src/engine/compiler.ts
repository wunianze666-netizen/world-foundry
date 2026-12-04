import { RUNTIME_REPORT_TYPE } from '../contract'
import { ENGINE_LIMITS, type WorldSpec } from './schema'

export const WORLD_CSP_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'none'; font-src 'none'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function serializeSpecSafely(spec: WorldSpec): string {
  return JSON.stringify(spec)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

const FIXED_RUNTIME_CSS = `
:root {
  color-scheme: dark;
  --wf-sky-top: #0c1720;
  --wf-sky-bottom: #182b3a;
  --wf-surface: #13212c;
  --wf-accent: #e9b96e;
  --wf-accent-soft: #f7d9a0;
  --wf-ink: #eef4f7;
  --wf-panel: #101b24;
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  min-height: 100%;
  background: var(--wf-panel);
  color: var(--wf-ink);
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.wf-shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px 14px;
  background: radial-gradient(circle at 18% 8%, color-mix(in srgb, var(--wf-accent) 12%, transparent), transparent 48%),
    linear-gradient(180deg, color-mix(in srgb, var(--wf-sky-top) 70%, var(--wf-panel)) 0%, var(--wf-panel) 100%);
}
.wf-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.wf-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.wf-title {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--wf-ink);
}
.wf-caption {
  margin: 0;
  font-size: 12px;
  color: color-mix(in srgb, var(--wf-ink) 68%, transparent);
}
.wf-metrics {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.wf-metric {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 4px 9px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--wf-surface) 78%, transparent);
  border: 1px solid color-mix(in srgb, var(--wf-ink) 14%, transparent);
  font-size: 11px;
}
.wf-metric-label {
  color: color-mix(in srgb, var(--wf-ink) 68%, transparent);
}
.wf-metric-val {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: var(--wf-accent-soft);
}
.wf-stage-frame {
  position: relative;
  width: 100%;
  flex: 1 1 auto;
  min-height: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--wf-ink) 14%, transparent);
  background: var(--wf-sky-top);
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--wf-ink) 10%, transparent),
    0 12px 28px rgba(0, 0, 0, 0.34);
}
.wf-stage-svg {
  width: 100%;
  height: 100%;
  max-height: 54vh;
  display: block;
  user-select: none;
  touch-action: manipulation;
}
.wf-node {
  transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease, fill 260ms ease, stroke 260ms ease;
}
.wf-hotspot {
  cursor: pointer;
  outline: none;
}
.wf-hotspot:hover {
  filter: brightness(1.12);
}
.wf-hotspot:focus-visible {
  outline: 2px solid var(--wf-accent-soft);
  outline-offset: 2px;
}
.wf-narrative {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--wf-surface) 84%, transparent);
  border: 1px solid color-mix(in srgb, var(--wf-ink) 12%, transparent);
  transition: border-color 220ms ease, background-color 220ms ease;
}
.wf-narrative[data-tone="highlight"] {
  border-color: color-mix(in srgb, var(--wf-accent) 55%, transparent);
  background: color-mix(in srgb, var(--wf-accent) 12%, var(--wf-surface));
}
.wf-narrative[data-tone="active"] {
  border-color: color-mix(in srgb, var(--wf-accent-soft) 38%, transparent);
}
.wf-narrative-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-top: 5px;
  flex-shrink: 0;
  background: var(--wf-accent);
  box-shadow: 0 0 10px color-mix(in srgb, var(--wf-accent) 75%, transparent);
}
.wf-narrative-body {
  min-width: 0;
}
.wf-narrative-title {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
  color: var(--wf-ink);
}
.wf-narrative-detail {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.45;
  color: color-mix(in srgb, var(--wf-ink) 76%, transparent);
}
.wf-dock {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 10px;
}
.wf-control {
  flex: 1 1 200px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--wf-surface) 88%, transparent);
  border: 1px solid color-mix(in srgb, var(--wf-ink) 14%, transparent);
}
.wf-control[data-primary="true"] {
  flex: 2 1 280px;
  border-color: color-mix(in srgb, var(--wf-accent) 52%, transparent);
  background: color-mix(in srgb, var(--wf-accent) 10%, var(--wf-surface));
}
.wf-control-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
}
.wf-control-label {
  font-weight: 600;
  color: var(--wf-ink);
}
.wf-control-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-variant-numeric: tabular-nums;
  font-size: 11px;
  color: var(--wf-accent-soft);
}
.wf-kbd {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px solid color-mix(in srgb, var(--wf-ink) 22%, transparent);
  background: color-mix(in srgb, var(--wf-panel) 72%, transparent);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  color: color-mix(in srgb, var(--wf-ink) 78%, transparent);
}
.wf-slider-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.wf-slider-end {
  font-size: 11px;
  color: color-mix(in srgb, var(--wf-ink) 64%, transparent);
  white-space: nowrap;
}
.wf-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 36px;
  background: transparent;
  cursor: pointer;
  touch-action: pan-y;
}
.wf-range:focus-visible {
  outline: 2px solid var(--wf-accent-soft);
  outline-offset: 2px;
  border-radius: 8px;
}
.wf-range::-webkit-slider-runnable-track {
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    var(--wf-accent) 0%,
    var(--wf-accent) var(--wf-fill, 50%),
    color-mix(in srgb, var(--wf-ink) 18%, transparent) var(--wf-fill, 50%),
    color-mix(in srgb, var(--wf-ink) 18%, transparent) 100%
  );
}
.wf-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 24px;
  height: 24px;
  margin-top: -8px;
  border-radius: 50%;
  background: var(--wf-accent-soft);
  border: 2px solid var(--wf-panel);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
  transition: transform 140ms ease;
}
.wf-range:active::-webkit-slider-thumb {
  transform: scale(1.12);
}
.wf-range::-moz-range-track {
  height: 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--wf-ink) 18%, transparent);
}
.wf-range::-moz-range-progress {
  height: 8px;
  border-radius: 999px;
  background: var(--wf-accent);
}
.wf-range::-moz-range-thumb {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--wf-accent-soft);
  border: 2px solid var(--wf-panel);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
}
.wf-btn {
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--wf-ink) 18%, transparent);
  background: color-mix(in srgb, var(--wf-panel) 65%, var(--wf-surface));
  color: var(--wf-ink);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.02em;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  touch-action: manipulation;
  transition: transform 110ms ease, background-color 180ms ease, border-color 180ms ease;
}
.wf-btn:hover {
  border-color: color-mix(in srgb, var(--wf-accent) 60%, transparent);
}
.wf-btn:active {
  transform: translateY(1px) scale(0.99);
}
.wf-btn:focus-visible {
  outline: 2px solid var(--wf-accent-soft);
  outline-offset: 2px;
}
.wf-btn[data-primary="true"] {
  background: linear-gradient(180deg, var(--wf-accent-soft) 0%, var(--wf-accent) 100%);
  color: #11161c;
  border-color: transparent;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--wf-accent) 32%, transparent);
}
.wf-btn[data-primary="true"] .wf-kbd {
  color: #11161c;
  background: rgba(17, 22, 28, 0.14);
  border-color: rgba(17, 22, 28, 0.24);
}
.wf-btn[aria-checked="true"] {
  border-color: var(--wf-accent);
  background: color-mix(in srgb, var(--wf-accent) 22%, var(--wf-surface));
}
.wf-switch-pill {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: color-mix(in srgb, var(--wf-ink) 12%, transparent);
}
.wf-btn[aria-checked="true"] .wf-switch-pill {
  background: var(--wf-accent);
  color: #11161c;
}
@keyframes wf-bob {
  0%, 100% { transform: translateY(0px); }
  50% { transform: translateY(-4px); }
}
@keyframes wf-sway {
  0%, 100% { transform: rotate(-2.5deg); }
  50% { transform: rotate(2.5deg); }
}
@keyframes wf-twinkle {
  0%, 100% { opacity: 0.45; }
  50% { opacity: 1; }
}
@keyframes wf-float {
  0%, 100% { transform: translate(0px, 0px); }
  33% { transform: translate(3px, -5px); }
  66% { transform: translate(-3px, -2px); }
}
@keyframes wf-pulse {
  0%, 100% { opacity: 0.72; }
  50% { opacity: 1; }
}
@keyframes wf-drift {
  0%, 100% { transform: translateX(-6px); }
  50% { transform: translateX(6px); }
}
.wf-motion-bob { animation: wf-bob 3.6s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
.wf-motion-sway { animation: wf-sway 4.4s ease-in-out infinite; transform-box: fill-box; transform-origin: bottom center; }
.wf-motion-twinkle { animation: wf-twinkle 2.8s ease-in-out infinite; }
.wf-motion-float { animation: wf-float 4.2s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
.wf-motion-pulse { animation: wf-pulse 2.4s ease-in-out infinite; }
.wf-motion-drift { animation: wf-drift 6.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .wf-node, .wf-motion-bob, .wf-motion-sway, .wf-motion-twinkle, .wf-motion-float, .wf-motion-pulse, .wf-motion-drift {
    animation: none !important;
    transition: none !important;
  }
}
@media (max-width: 520px) {
  .wf-shell { padding: 10px; gap: 8px; }
  .wf-title { font-size: 15px; }
  .wf-control { padding: 9px 10px; }
}
`.trim()

const FIXED_RUNTIME_JS = `
(function () {
  "use strict";
  var SVG_NS = "http://www.w3.org/2000/svg";
  var EPS = 1e-6;
  function reportRuntime(state) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "${RUNTIME_REPORT_TYPE}", state: state }, "*");
    }
  }
  window.addEventListener("error", function () { reportRuntime("error"); });
  window.addEventListener("unhandledrejection", function () { reportRuntime("error"); });
  var specEl = document.getElementById("wf-spec");
  if (!specEl || !specEl.textContent) {
    reportRuntime("error");
    return;
  }
  var spec = JSON.parse(specEl.textContent);

  var root = document.documentElement;
  if (spec.palette) {
    root.style.setProperty("--wf-sky-top", spec.palette.skyTop);
    root.style.setProperty("--wf-sky-bottom", spec.palette.skyBottom);
    root.style.setProperty("--wf-surface", spec.palette.surface);
    root.style.setProperty("--wf-accent", spec.palette.accent);
    root.style.setProperty("--wf-accent-soft", spec.palette.accentSoft);
    root.style.setProperty("--wf-ink", spec.palette.ink);
    root.style.setProperty("--wf-panel", spec.palette.panel);
  }

  function sanitize(v, fallback) {
    return typeof v === "number" && isFinite(v) ? v : (fallback || 0);
  }
  function roundN(v, decimals) {
    var d = decimals || 0;
    var f = Math.pow(10, d);
    return Math.round((v + Number.EPSILON) * f) / f;
  }
  function clampNumber(def, raw) {
    var safe = sanitize(raw, def.initial);
    var clamped = Math.min(def.max, Math.max(def.min, safe));
    var steps = Math.round((clamped - def.min) / def.step);
    var snapped = def.min + steps * def.step;
    if (Math.abs(snapped - clamped) <= def.step * 0.5 + EPS) {
      return roundN(Math.min(def.max, Math.max(def.min, snapped)), 4);
    }
    return roundN(clamped, 4);
  }
  function readNum(scope, ref) {
    var v = scope[ref];
    if (typeof v === "number") return sanitize(v, 0);
    if (typeof v === "boolean") return v ? 1 : 0;
    return 0;
  }
  function evalCond(cond, scope) {
    if (!cond) return true;
    switch (cond.op) {
      case "eq":
        if (typeof cond.value === "boolean") return Boolean(scope[cond.ref]) === cond.value;
        return Math.abs(readNum(scope, cond.ref) - cond.value) <= EPS;
      case "neq":
        if (typeof cond.value === "boolean") return Boolean(scope[cond.ref]) !== cond.value;
        return Math.abs(readNum(scope, cond.ref) - cond.value) > EPS;
      case "gt": return readNum(scope, cond.ref) > cond.value + EPS;
      case "gte": return readNum(scope, cond.ref) >= cond.value - EPS;
      case "lt": return readNum(scope, cond.ref) < cond.value - EPS;
      case "lte": return readNum(scope, cond.ref) <= cond.value + EPS;
      case "between": {
        var b = readNum(scope, cond.ref);
        return b >= cond.min - EPS && b <= cond.max + EPS;
      }
      case "and":
        for (var i = 0; i < cond.args.length; i++) if (!evalCond(cond.args[i], scope)) return false;
        return true;
      case "or":
        for (var j = 0; j < cond.args.length; j++) if (evalCond(cond.args[j], scope)) return true;
        return false;
      case "not":
        return !evalCond(cond.arg, scope);
      default:
        return false;
    }
  }
  function evalExpr(expr, scope) {
    var out = 0;
    switch (expr.op) {
      case "const": out = expr.value; break;
      case "var": out = readNum(scope, expr.ref); break;
      case "add":
        out = 0;
        for (var i = 0; i < expr.args.length; i++) out += evalExpr(expr.args[i], scope);
        break;
      case "sub": out = evalExpr(expr.left, scope) - evalExpr(expr.right, scope); break;
      case "mul":
        out = 1;
        for (var j = 0; j < expr.args.length; j++) out *= evalExpr(expr.args[j], scope);
        break;
      case "div": {
        var denom = evalExpr(expr.right, scope);
        out = Math.abs(denom) < 1e-9 ? (expr.fallback || 0) : evalExpr(expr.left, scope) / denom;
        break;
      }
      case "mod": {
        var d2 = evalExpr(expr.right, scope);
        if (Math.abs(d2) < 1e-9) { out = 0; }
        else {
          var l2 = evalExpr(expr.left, scope);
          var absD = Math.abs(d2);
          out = ((l2 % absD) + absD) % absD;
        }
        break;
      }
      case "clamp": {
        var cv = evalExpr(expr.value, scope);
        out = Math.min(expr.max, Math.max(expr.min, cv));
        break;
      }
      case "lerp": {
        var t = Math.min(1, Math.max(0, evalExpr(expr.t, scope)));
        out = expr.from + (expr.to - expr.from) * t;
        break;
      }
      case "norm": {
        var nv = evalExpr(expr.value, scope);
        var span = expr.max - expr.min;
        out = span <= 1e-9 ? 0 : Math.min(1, Math.max(0, (nv - expr.min) / span));
        break;
      }
      case "abs": out = Math.abs(evalExpr(expr.value, scope)); break;
      case "round": out = roundN(evalExpr(expr.value, scope), expr.decimals || 0); break;
      case "wave": {
        var wv = evalExpr(expr.value, scope);
        var amp = expr.amplitude !== undefined ? expr.amplitude : 1;
        var ph = expr.phase !== undefined ? expr.phase : 0;
        out = Math.sin(2 * Math.PI * (wv / expr.period + ph)) * amp;
        break;
      }
      case "if":
        out = evalCond(expr.when, scope) ? evalExpr(expr.then, scope) : evalExpr(expr.else, scope);
        break;
    }
    return roundN(sanitize(out, 0), 6);
  }

  var stateDefs = {};
  var state = {};
  for (var si = 0; si < spec.states.length; si++) {
    var sd = spec.states[si];
    stateDefs[sd.id] = sd;
    state[sd.id] = sd.initial;
  }

  function computeScope() {
    var scope = {};
    for (var k in state) if (Object.prototype.hasOwnProperty.call(state, k)) scope[k] = state[k];
    if (spec.derived) {
      for (var di = 0; di < spec.derived.length; di++) {
        var dd = spec.derived[di];
        scope[dd.id] = evalExpr(dd.expr, scope);
      }
    }
    return scope;
  }

  function runRules(trigger) {
    for (var ri = 0; ri < spec.rules.length; ri++) {
      var rule = spec.rules[ri];
      if (rule.on !== trigger) continue;
      var scope = computeScope();
      if (rule.when && !evalCond(rule.when, scope)) continue;
      for (var ei = 0; ei < rule.effects.length; ei++) {
        var eff = rule.effects[ei];
        if (eff.op === "reset") {
          if (eff.target && stateDefs[eff.target]) {
            state[eff.target] = stateDefs[eff.target].initial;
          } else {
            for (var rk in stateDefs) if (Object.prototype.hasOwnProperty.call(stateDefs, rk)) {
              state[rk] = stateDefs[rk].initial;
            }
          }
          continue;
        }
        var def = stateDefs[eff.target];
        if (!def) continue;
        if (eff.op === "set") {
          state[def.id] = def.type === "number" ? clampNumber(def, eff.value) : Boolean(eff.value);
        } else if (eff.op === "setExpr" && def.type === "number") {
          state[def.id] = clampNumber(def, evalExpr(eff.expr, computeScope()));
        } else if (eff.op === "add" && def.type === "number") {
          var cur = typeof state[def.id] === "number" ? state[def.id] : def.initial;
          var raw = cur + eff.amount;
          if (eff.wrap) {
            var span = def.max - def.min + def.step;
            var offset = (((raw - def.min) % span) + span) % span;
            state[def.id] = clampNumber(def, def.min + offset);
          } else {
            state[def.id] = clampNumber(def, raw);
          }
        } else if (eff.op === "toggle" && def.type === "boolean") {
          state[def.id] = !Boolean(state[def.id]);
        }
      }
      if (rule.stop) break;
    }
  }

  function setStateVal(id, value) {
    var def = stateDefs[id];
    if (!def) return;
    if (def.type === "number") state[id] = clampNumber(def, Number(value));
    else state[id] = Boolean(value);
    runRules("change:" + id);
    render();
  }

  function triggerAction(actionId) {
    runRules(actionId);
    render();
  }

  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== undefined) {
          el.setAttribute(k, String(attrs[k]));
        }
      }
    }
    return el;
  }

  var app = document.getElementById("wf-app");
  var shell = document.createElement("main");
  shell.className = "wf-shell";

  var topBar = document.createElement("header");
  topBar.className = "wf-top";
  var titleWrap = document.createElement("div");
  titleWrap.className = "wf-title-wrap";
  var h1 = document.createElement("h1");
  h1.className = "wf-title";
  h1.textContent = spec.title;
  titleWrap.appendChild(h1);
  if (spec.stage && spec.stage.caption) {
    var cap = document.createElement("p");
    cap.className = "wf-caption";
    cap.textContent = spec.stage.caption;
    titleWrap.appendChild(cap);
  }
  topBar.appendChild(titleWrap);

  var metricsEl = document.createElement("div");
  metricsEl.className = "wf-metrics";
  var metricValEls = {};
  if (spec.metrics) {
    for (var mi = 0; mi < spec.metrics.length; mi++) {
      var m = spec.metrics[mi];
      var pill = document.createElement("div");
      pill.className = "wf-metric";
      var ml = document.createElement("span");
      ml.className = "wf-metric-label";
      ml.textContent = m.label;
      var mv = document.createElement("span");
      mv.className = "wf-metric-val";
      mv.setAttribute("data-metric-id", m.id);
      pill.appendChild(ml);
      pill.appendChild(mv);
      metricsEl.appendChild(pill);
      metricValEls[m.id] = mv;
    }
  }
  topBar.appendChild(metricsEl);
  shell.appendChild(topBar);

  var stageFrame = document.createElement("section");
  stageFrame.className = "wf-stage-frame";
  var svg = svgEl("svg", {
    class: "wf-stage-svg",
    viewBox: "0 0 " + spec.stage.width + " " + spec.stage.height,
    preserveAspectRatio: "xMidYMid meet",
    role: "img",
    "aria-label": spec.title + "：" + spec.summary
  });

  var defs = svgEl("defs");
  function makeLinearGrad(id, c1, c2) {
    var g = svgEl("linearGradient", { id: id, x1: "0%", y1: "0%", x2: "0%", y2: "100%" });
    g.appendChild(svgEl("stop", { offset: "0%", "stop-color": c1 }));
    g.appendChild(svgEl("stop", { offset: "100%", "stop-color": c2 }));
    return g;
  }
  defs.appendChild(makeLinearGrad("grad-sky", spec.palette.skyTop, spec.palette.skyBottom));
  defs.appendChild(makeLinearGrad("grad-surface", spec.palette.surface, spec.palette.panel));
  defs.appendChild(makeLinearGrad("grad-accent", spec.palette.accentSoft, spec.palette.accent));
  var rGrad = svgEl("radialGradient", { id: "grad-glow", cx: "50%", cy: "50%", r: "50%" });
  rGrad.appendChild(svgEl("stop", { offset: "0%", "stop-color": spec.palette.accentSoft, "stop-opacity": "0.9" }));
  rGrad.appendChild(svgEl("stop", { offset: "100%", "stop-color": spec.palette.accent, "stop-opacity": "0" }));
  defs.appendChild(rGrad);

  function makeGlowFilter(id, stdDev) {
    var f = svgEl("filter", { id: id, x: "-45%", y: "-45%", width: "190%", height: "190%" });
    f.appendChild(svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: String(stdDev), result: "blur" }));
    var merge = svgEl("feMerge");
    merge.appendChild(svgEl("feMergeNode", { in: "blur" }));
    merge.appendChild(svgEl("feMergeNode", { in: "SourceGraphic" }));
    f.appendChild(merge);
    return f;
  }
  defs.appendChild(makeGlowFilter("glow-soft", 2.5));
  defs.appendChild(makeGlowFilter("glow-warm", 5.5));
  defs.appendChild(makeGlowFilter("glow-cyan", 4.5));
  defs.appendChild(makeGlowFilter("glow-gold", 6.5));
  svg.appendChild(defs);

  var nodeBindings = [];
  function buildSceneNode(node) {
    var outer = svgEl("g", { class: "wf-node", "data-node-id": node.id });
    var host = outer;
    if (node.motion && node.motion !== "none") {
      var motionWrap = svgEl("g", { class: "wf-motion-" + node.motion });
      outer.appendChild(motionWrap);
      host = motionWrap;
    }

    var shape;
    if (node.kind === "group") {
      shape = svgEl("g");
      for (var ci = 0; ci < node.children.length; ci++) {
        shape.appendChild(buildSceneNode(node.children[ci]));
      }
    } else if (node.kind === "rect") {
      shape = svgEl("rect", {
        x: node.x, y: node.y, width: node.width, height: node.height, rx: node.rx, ry: node.ry
      });
    } else if (node.kind === "circle") {
      shape = svgEl("circle", { cx: node.cx, cy: node.cy, r: node.r });
    } else if (node.kind === "ellipse") {
      shape = svgEl("ellipse", { cx: node.cx, cy: node.cy, rx: node.rx, ry: node.ry });
    } else if (node.kind === "line") {
      shape = svgEl("line", { x1: node.x1, y1: node.y1, x2: node.x2, y2: node.y2 });
    } else if (node.kind === "polygon") {
      var pts = [];
      for (var pi = 0; pi < node.points.length; pi++) pts.push(node.points[pi][0] + "," + node.points[pi][1]);
      shape = svgEl("polygon", { points: pts.join(" ") });
    } else if (node.kind === "path") {
      shape = svgEl("path", { d: node.d });
    } else if (node.kind === "text") {
      shape = svgEl("text", {
        x: node.x, y: node.y,
        "font-size": node.size,
        "text-anchor": node.anchor || "start",
        "font-weight": node.weight || "normal"
      });
      shape.textContent = node.text;
    }

    if (shape) {
      if (node.fill !== undefined) shape.setAttribute("fill", node.fill);
      if (node.stroke !== undefined) shape.setAttribute("stroke", node.stroke);
      if (node.strokeWidth !== undefined) shape.setAttribute("stroke-width", String(node.strokeWidth));
      if (node.strokeDasharray !== undefined) shape.setAttribute("stroke-dasharray", node.strokeDasharray);
      if (node.glow && node.glow !== "none") shape.setAttribute("filter", "url(#glow-" + node.glow + ")");
      host.appendChild(shape);
    }

    if (node.actionId) {
      outer.setAttribute("class", "wf-node wf-hotspot");
      outer.setAttribute("tabindex", "0");
      outer.setAttribute("role", "button");
      outer.setAttribute("aria-label", node.roleLabel || ("交互区域 " + node.id));
      (function (actId) {
        outer.addEventListener("click", function () { triggerAction(actId); });
        outer.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            triggerAction(actId);
          }
        });
      })(node.actionId);
    }

    nodeBindings.push({ node: node, outer: outer, shape: shape });
    return outer;
  }

  for (var ni = 0; ni < spec.nodes.length; ni++) {
    svg.appendChild(buildSceneNode(spec.nodes[ni]));
  }
  stageFrame.appendChild(svg);
  shell.appendChild(stageFrame);

  var narrativeBox = document.createElement("section");
  narrativeBox.className = "wf-narrative";
  narrativeBox.setAttribute("role", "status");
  narrativeBox.setAttribute("aria-live", "polite");
  var nDot = document.createElement("span");
  nDot.className = "wf-narrative-dot";
  nDot.setAttribute("aria-hidden", "true");
  var nBody = document.createElement("div");
  nBody.className = "wf-narrative-body";
  var nTitle = document.createElement("div");
  nTitle.className = "wf-narrative-title";
  var nDetail = document.createElement("div");
  nDetail.className = "wf-narrative-detail";
  nBody.appendChild(nTitle);
  nBody.appendChild(nDetail);
  narrativeBox.appendChild(nDot);
  narrativeBox.appendChild(nBody);
  shell.appendChild(narrativeBox);

  var dock = document.createElement("section");
  dock.className = "wf-dock";
  dock.setAttribute("aria-label", "世界交互控制区");

  var primaryControl = null;
  var primaryInputEl = null;
  var controlRefs = [];

  for (var ci2 = 0; ci2 < spec.controls.length; ci2++) {
    var ctrl = spec.controls[ci2];
    if (ctrl.primary) primaryControl = ctrl;
    var box = document.createElement("div");
    box.className = "wf-control";
    if (ctrl.primary) box.setAttribute("data-primary", "true");

    if (ctrl.kind === "slider") {
      var sDef = stateDefs[ctrl.stateId];
      var head = document.createElement("div");
      head.className = "wf-control-head";
      var label = document.createElement("label");
      label.className = "wf-control-label";
      label.setAttribute("for", "wf-ctrl-" + ctrl.id);
      label.textContent = ctrl.label;
      var meta = document.createElement("span");
      meta.className = "wf-control-meta";
      var valSpan = document.createElement("span");
      meta.appendChild(valSpan);
      if (ctrl.shortcutHint) {
        var kbd = document.createElement("kbd");
        kbd.className = "wf-kbd";
        kbd.textContent = ctrl.shortcutHint;
        meta.appendChild(kbd);
      }
      head.appendChild(label);
      head.appendChild(meta);
      box.appendChild(head);

      var row = document.createElement("div");
      row.className = "wf-slider-row";
      if (ctrl.minLabel) {
        var minL = document.createElement("span");
        minL.className = "wf-slider-end";
        minL.textContent = ctrl.minLabel;
        row.appendChild(minL);
      }
      var input = document.createElement("input");
      input.type = "range";
      input.id = "wf-ctrl-" + ctrl.id;
      input.className = "wf-range";
      input.min = String(sDef.min);
      input.max = String(sDef.max);
      input.step = String(sDef.step);
      input.value = String(state[ctrl.stateId]);
      input.setAttribute("aria-label", ctrl.label);
      if (ctrl.primary) {
        input.setAttribute("data-primary-control", "true");
        primaryInputEl = input;
      }
      (function (stateId) {
        input.addEventListener("input", function (ev) {
          setStateVal(stateId, Number(ev.target.value));
        });
      })(ctrl.stateId);
      row.appendChild(input);
      if (ctrl.maxLabel) {
        var maxL = document.createElement("span");
        maxL.className = "wf-slider-end";
        maxL.textContent = ctrl.maxLabel;
        row.appendChild(maxL);
      }
      box.appendChild(row);
      controlRefs.push({ ctrl: ctrl, input: input, valSpan: valSpan, def: sDef });
    } else if (ctrl.kind === "button") {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.id = "wf-ctrl-" + ctrl.id;
      btn.className = "wf-btn";
      if (ctrl.primary) {
        btn.setAttribute("data-primary", "true");
        btn.setAttribute("data-primary-control", "true");
        primaryInputEl = btn;
      }
      var bText = document.createElement("span");
      bText.textContent = ctrl.label;
      btn.appendChild(bText);
      if (ctrl.shortcutHint) {
        var bKbd = document.createElement("kbd");
        bKbd.className = "wf-kbd";
        bKbd.textContent = ctrl.shortcutHint;
        btn.appendChild(bKbd);
      }
      (function (actId) {
        btn.addEventListener("click", function () { triggerAction(actId); });
      })(ctrl.actionId);
      box.appendChild(btn);
      controlRefs.push({ ctrl: ctrl, btn: btn });
    } else if (ctrl.kind === "toggle") {
      var tBtn = document.createElement("button");
      tBtn.type = "button";
      tBtn.id = "wf-ctrl-" + ctrl.id;
      tBtn.className = "wf-btn";
      tBtn.setAttribute("role", "switch");
      tBtn.setAttribute("aria-checked", String(Boolean(state[ctrl.stateId])));
      if (ctrl.primary) {
        tBtn.setAttribute("data-primary", "true");
        tBtn.setAttribute("data-primary-control", "true");
        primaryInputEl = tBtn;
      }
      var tText = document.createElement("span");
      tText.textContent = ctrl.label;
      var tPill = document.createElement("span");
      tPill.className = "wf-switch-pill";
      tBtn.appendChild(tText);
      tBtn.appendChild(tPill);
      (function (stateId) {
        tBtn.addEventListener("click", function () {
          setStateVal(stateId, !Boolean(state[stateId]));
        });
      })(ctrl.stateId);
      box.appendChild(tBtn);
      controlRefs.push({ ctrl: ctrl, btn: tBtn, pill: tPill });
    }

    dock.appendChild(box);
  }

  shell.appendChild(dock);
  app.appendChild(shell);

  window.addEventListener("keydown", function (ev) {
    if (!primaryControl) return;
    var active = document.activeElement;
    var isInteractive = active && (
      active.tagName === "INPUT" ||
      active.tagName === "BUTTON" ||
      active.getAttribute("role") === "button" ||
      active.getAttribute("role") === "switch"
    );
    if (isInteractive && active !== primaryInputEl) return;

    if (primaryControl.kind === "slider") {
      var def = stateDefs[primaryControl.stateId];
      if (!def || active === primaryInputEl) return;
      var cur = Number(state[primaryControl.stateId]);
      if (ev.key === "ArrowRight" || ev.key === "ArrowUp") {
        ev.preventDefault();
        setStateVal(primaryControl.stateId, cur + def.step);
      } else if (ev.key === "ArrowLeft" || ev.key === "ArrowDown") {
        ev.preventDefault();
        setStateVal(primaryControl.stateId, cur - def.step);
      } else if (ev.key === "Home") {
        ev.preventDefault();
        setStateVal(primaryControl.stateId, def.min);
      } else if (ev.key === "End") {
        ev.preventDefault();
        setStateVal(primaryControl.stateId, def.max);
      }
    } else if (primaryControl.kind === "button" && !isInteractive) {
      if (ev.key === " " || ev.key === "Enter") {
        ev.preventDefault();
        triggerAction(primaryControl.actionId);
      }
    } else if (primaryControl.kind === "toggle" && !isInteractive) {
      if (ev.key === " " || ev.key === "Enter") {
        ev.preventDefault();
        setStateVal(primaryControl.stateId, !Boolean(state[primaryControl.stateId]));
      }
    }
  });

  function render() {
    var scope = computeScope();

    for (var i = 0; i < nodeBindings.length; i++) {
      var item = nodeBindings[i];
      var node = item.node;
      var bind = node.bind;
      var visible = bind && bind.visibleWhen ? evalCond(bind.visibleWhen, scope) : true;
      var opacity = node.opacity !== undefined ? node.opacity : 1;
      if (bind && bind.opacity) {
        opacity = Math.min(1, Math.max(0, evalExpr(bind.opacity, scope)));
      }
      item.outer.style.opacity = visible ? String(roundN(opacity, 4)) : "0";
      item.outer.style.pointerEvents = visible ? "" : "none";

      var transforms = [];
      var tx = bind && bind.translateX ? Math.min(600, Math.max(-600, evalExpr(bind.translateX, scope))) : 0;
      var ty = bind && bind.translateY ? Math.min(600, Math.max(-600, evalExpr(bind.translateY, scope))) : 0;
      if (tx !== 0 || ty !== 0) {
        transforms.push("translate(" + roundN(tx, 2) + " " + roundN(ty, 2) + ")");
      }
      if (bind && bind.rotate) {
        var deg = Math.min(720, Math.max(-720, evalExpr(bind.rotate, scope)));
        if (bind.rotateOrigin) {
          transforms.push("rotate(" + roundN(deg, 2) + " " + bind.rotateOrigin[0] + " " + bind.rotateOrigin[1] + ")");
        } else {
          transforms.push("rotate(" + roundN(deg, 2) + ")");
        }
      }
      if (bind && bind.scale) {
        var sc = Math.min(3, Math.max(0.1, evalExpr(bind.scale, scope)));
        if (bind.scaleOrigin) {
          var ox = bind.scaleOrigin[0];
          var oy = bind.scaleOrigin[1];
          transforms.push("translate(" + ox + " " + oy + ") scale(" + roundN(sc, 3) + ") translate(" + (-ox) + " " + (-oy) + ")");
        } else {
          transforms.push("scale(" + roundN(sc, 3) + ")");
        }
      }
      if (transforms.length > 0) {
        item.outer.setAttribute("transform", transforms.join(" "));
      } else {
        item.outer.removeAttribute("transform");
      }

      if (item.shape && bind && bind.fillWhen) {
        var fill = node.fill !== undefined ? node.fill : "none";
        var stroke = node.stroke;
        var glow = node.glow || "none";
        for (var fi = 0; fi < bind.fillWhen.length; fi++) {
          var fw = bind.fillWhen[fi];
          if (evalCond(fw.when, scope)) {
            fill = fw.fill;
            if (fw.stroke !== undefined) stroke = fw.stroke;
            if (fw.glow !== undefined) glow = fw.glow;
            break;
          }
        }
        item.shape.setAttribute("fill", fill);
        if (stroke !== undefined) item.shape.setAttribute("stroke", stroke);
        if (glow && glow !== "none") item.shape.setAttribute("filter", "url(#glow-" + glow + ")");
        else item.shape.removeAttribute("filter");
      }
    }

    var chosen = spec.narratives[spec.narratives.length - 1];
    for (var ni2 = 0; ni2 < spec.narratives.length; ni2++) {
      var nr = spec.narratives[ni2];
      if (!nr.when || evalCond(nr.when, scope)) {
        chosen = nr;
        break;
      }
    }
    if (chosen) {
      narrativeBox.setAttribute("data-tone", chosen.tone || "calm");
      nTitle.textContent = chosen.title;
      nDetail.textContent = chosen.detail;
    }

    if (spec.metrics) {
      for (var mi2 = 0; mi2 < spec.metrics.length; mi2++) {
        var mt = spec.metrics[mi2];
        var el = metricValEls[mt.id];
        if (!el) continue;
        var mv2 = scope[mt.ref];
        var txt = typeof mv2 === "boolean" ? (mv2 ? "开启" : "关闭") : String(roundN(Number(mv2), 2));
        if (mt.maxDisplay !== undefined) txt += " / " + mt.maxDisplay;
        if (mt.unit) txt += " " + mt.unit;
        el.textContent = txt;
      }
    }

    for (var ci3 = 0; ci3 < controlRefs.length; ci3++) {
      var ref = controlRefs[ci3];
      if (ref.ctrl.kind === "slider") {
        var v = Number(state[ref.ctrl.stateId]);
        ref.input.value = String(v);
        var pct = ref.def.max > ref.def.min ? ((v - ref.def.min) / (ref.def.max - ref.def.min)) * 100 : 0;
        ref.input.style.setProperty("--wf-fill", roundN(pct, 1) + "%");
        var text = String(roundN(v, 2)) + (ref.def.unit ? " " + ref.def.unit : "");
        ref.valSpan.textContent = text;
        ref.input.setAttribute("aria-valuetext", text);
      } else if (ref.ctrl.kind === "toggle") {
        var on = Boolean(state[ref.ctrl.stateId]);
        ref.btn.setAttribute("aria-checked", String(on));
        ref.pill.textContent = on ? (ref.ctrl.onLabel || "已开启") : (ref.ctrl.offLabel || "未开启");
      }
    }
  }

  render();
  reportRuntime("ready");
})();
`.trim()

export function compileWorldHtml(spec: WorldSpec): string {
  const safeTitle = escapeHtml(spec.title)
  const safeSummary = escapeHtml(spec.summary)
  const serializedSpec = serializeSpecSafely(spec)

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '  <meta charset="UTF-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    `  <meta http-equiv="Content-Security-Policy" content="${WORLD_CSP_POLICY}" />`,
    `  <title>${safeTitle}</title>`,
    `  <meta name="description" content="${safeSummary}" />`,
    '  <style>',
    FIXED_RUNTIME_CSS,
    '  </style>',
    '</head>',
    '<body>',
    '  <div id="wf-app"></div>',
    `  <script id="wf-spec" type="application/json">${serializedSpec}</script>`,
    '  <script>',
    FIXED_RUNTIME_JS,
    '  </script>',
    '</body>',
    '</html>',
  ].join('\n')
}

export interface HtmlAuditResult {
  passed: boolean
  detail: string
  bytes: number
}

const FORBIDDEN_HTML_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: '外部 http/https 链接', regex: /https?:\/\//i },
  { label: '外部 link/img/iframe/audio/video 标签', regex: /<\s*(?:link|img|iframe|audio|video|object|embed)\b/i },
  { label: '动态 eval / new Function', regex: /\beval\s*\(|\bnew\s+Function\b/i },
  { label: '网络请求 API (fetch/XHR/WebSocket)', regex: /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b/i },
  { label: '动态脚本外链属性 src=', regex: /<\s*script[^>]*\bsrc\s*=/i },
  { label: '内联事件处理器属性', regex: /\son(?:click|load|error|mouseover|focus)\s*=/i },
  { label: 'innerHTML / document.write 写入', regex: /\.innerHTML\b|\bdocument\.write\b/i },
]

const W3C_SVG_NS_LITERAL = '"http://www.w3.org/2000/svg"'

export function auditCompiledHtml(html: string, spec: WorldSpec): HtmlAuditResult {
  const bytes = new TextEncoder().encode(html).length
  if (bytes > ENGINE_LIMITS.maxHtmlBytes) {
    return {
      passed: false,
      bytes,
      detail: `编译产物 ${bytes} 字节超过上限 ${ENGINE_LIMITS.maxHtmlBytes} 字节`,
    }
  }
  if (!html.includes(`content="${WORLD_CSP_POLICY}"`)) {
    return {
      passed: false,
      bytes,
      detail: '编译产物缺少严格 CSP 元标签（default-src none）',
    }
  }
  // Allow only the mandatory DOM SVG namespace literal in the fixed runtime script; forbid all URLs everywhere else.
  const withoutSvgNs = html.replace(W3C_SVG_NS_LITERAL, '""')
  for (const rule of FORBIDDEN_HTML_PATTERNS) {
    if (rule.regex.test(withoutSvgNs)) {
      return {
        passed: false,
        bytes,
        detail: `编译产物静态审计命中禁用项：${rule.label}`,
      }
    }
  }
  if (!html.includes('id="wf-spec"') || !html.includes('data-primary-control')) {
    return {
      passed: false,
      bytes,
      detail: '编译产物缺少内置规范数据块或主键盘交互控件',
    }
  }
  const hasPrimary = spec.controls.some((c) => c.primary)
  if (!hasPrimary) {
    return {
      passed: false,
      bytes,
      detail: '规范未声明主交互控件',
    }
  }
  return {
    passed: true,
    bytes,
    detail: `服务端静态安全扫描通过：严格 CSP（default-src 'none'）、零外链资源、固定运行时无模型代码注入、内置键盘/触控主控件（${(bytes / 1024).toFixed(1)} KB）`,
  }
}
