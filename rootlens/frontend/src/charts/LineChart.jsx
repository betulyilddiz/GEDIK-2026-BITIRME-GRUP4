import { memo, useRef, useState } from "react";
import { number } from "../lib/format";

const W = 680, H = 240, L = 36, R = 110, T = 14, B = 30;

/**
 * Lines over time with a dashed threshold, a shaded fault band, a hover crosshair + tooltip and
 * direct labels at the line ends (<= 4 series). Clicking a column calls onSelect(index).
 * series: [{ key, label, color, values: (number|null)[], strong? }]
 */
function LineChart({ xLabels, series, max = 4, threshold = 1, thresholdLabel = "Eşik", bandFrom = -1, selected = -1, onSelect, label }) {
  const [hover, setHover] = useState(-1);
  const box = useRef(null);
  const n = xLabels.length;
  if (n < 2 || !series.length) return null;
  const x = (i) => L + (i * (W - L - R)) / (n - 1);
  const y = (v) => T + (1 - Math.min(v, max) / max) * (H - T - B);
  const ticks = Array.from({ length: max + 1 }, (_, i) => i);
  const every = Math.ceil(n / 8);

  const ends = series.map((s) => {
    const last = [...s.values].reverse().findIndex((v) => v != null);
    const index = last < 0 ? -1 : n - 1 - last;
    return { key: s.key, label: s.label, color: s.color, y: index < 0 ? null : y(s.values[index]) };
  }).filter((end) => end.y != null).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i += 1) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);

  const pick = (event) => {
    const rect = box.current.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * W;
    const index = Math.round(((px - L) / (W - L - R)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, index)));
  };
  const tipLeft = hover >= 0 ? `${(x(hover) / W) * 100}%` : 0;

  return (
    <figure className="line-chart">
      <div className="line-chart__plot" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
          {bandFrom >= 0 && bandFrom < n && (
            <rect x={x(bandFrom) - 6} y={T} width={W - R - x(bandFrom) + 6} height={H - T - B} className="line-chart__band" />
          )}
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v === threshold ? "line-chart__threshold" : "line-chart__grid"} />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" className="line-chart__axis">{v}</text>
            </g>
          ))}
          <text x={L + 6} y={y(threshold) - 6} className="line-chart__axis">{thresholdLabel} (1)</text>
          {xLabels.map((text, i) => (i % every === 0 || i === n - 1) && (
            <text key={i} x={x(i)} y={H - 9} textAnchor="middle" className={"line-chart__axis" + (i === selected ? " is-selected" : "")}>{text}</text>
          ))}
          {selected >= 0 && <line x1={x(selected)} x2={x(selected)} y1={T} y2={H - B} className="line-chart__selected" />}
          {[...series].reverse().map((s) => {
            const points = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
            return (
              <g key={s.key}>
                <polyline points={points.map((p) => p.join(",")).join(" ")} fill="none" stroke={s.color}
                  strokeWidth={s.strong ? 3 : 2} strokeDasharray={s.strong ? undefined : "6 4"} pathLength={s.strong ? 1 : undefined}
                  className={s.strong ? "line-chart__line is-drawn" : "line-chart__line"} strokeLinejoin="round" strokeLinecap="round" />
                {points.map(([px, py], i) => <circle key={i} cx={px} cy={py} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />)}
              </g>
            );
          })}
          {ends.map((end) => (
            <text key={end.key} x={W - R + 8} y={end.y + 4} className="line-chart__end">
              <tspan fill={end.color}>●</tspan> {end.label.length > 16 ? end.label.slice(0, 15) + "…" : end.label}
            </text>
          ))}
          {hover >= 0 && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="line-chart__cross" />}
          <rect x={L - 10} y={T} width={W - L - R + 20} height={H - T - B} fill="transparent"
            onPointerMove={pick} onPointerLeave={() => setHover(-1)}
            onClick={onSelect ? () => hover >= 0 && onSelect(hover) : undefined} style={onSelect ? { cursor: "pointer" } : undefined} />
        </svg>
        {hover >= 0 && (
          <div className="tooltip" style={{ left: tipLeft, top: 8, transform: hover > n / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}>
            <strong>{xLabels[hover]}</strong>
            {series.map((s) => (
              <div key={s.key}><i className="legend__swatch" style={{ background: s.color }} />{s.label}<b>{number(s.values[hover])}</b></div>
            ))}
          </div>
        )}
      </div>
      <ul className="legend legend--row">
        {series.map((s) => (
          <li key={s.key}><i className={"legend__line" + (s.strong ? "" : " is-dashed")} style={{ "--c": s.color }} />{s.label}</li>
        ))}
        <li><i className="legend__line is-threshold" />{thresholdLabel}</li>
        {bandFrom >= 0 && <li><i className="legend__swatch is-band" />Arıza zamanı</li>}
      </ul>
    </figure>
  );
}

export default memo(LineChart);
