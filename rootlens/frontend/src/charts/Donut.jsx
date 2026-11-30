import { memo, useState } from "react";
import { useCountUp, useDrawn } from "../hooks/motion";
import { integer, percent } from "../lib/format";

/**
 * Pie/donut with a 2px surface gap between slices and a direct-labelled legend beside it.
 * data: [{ key, label, value, color, hint? }]. Clicking a slice or legend row calls onSelect(key).
 */
function Donut({ data, size = 190, thickness = 30, centerLabel, centerValue, onSelect, label = "Dağılım", format = integer }) {
  const [active, setActive] = useState(null);
  const drawn = useDrawn();
  const items = data.filter((item) => item.value > 0);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const shownTotal = useCountUp(centerValue ?? total);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const gap = items.length > 1 ? 2.5 : 0;
  let offset = 0;
  const focus = active ? items.find((item) => item.key === active) : null;

  return (
    <div className="donut">
      <div className="donut__plot" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
          aria-label={`${label}: ${items.map((item) => `${item.label} ${format(item.value)}`).join(", ")}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={thickness} />
          {total > 0 && items.map((item) => {
            const length = (item.value / total) * c;
            const dash = Math.max(0, length - gap);
            const segment = (
              <circle key={item.key} className={"donut__slice" + (active && active !== item.key ? " is-dim" : "")}
                cx={size / 2} cy={size / 2} r={r} fill="none" stroke={item.color} strokeWidth={thickness}
                strokeDasharray={drawn ? `${dash} ${c - dash}` : `0 ${c}`} strokeDashoffset={-offset}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
                onMouseEnter={() => setActive(item.key)} onMouseLeave={() => setActive(null)}
                onClick={onSelect ? () => onSelect(item.key) : undefined}
                style={onSelect ? { cursor: "pointer" } : undefined} />
            );
            offset += length;
            return segment;
          })}
        </svg>
        <div className="donut__center" aria-hidden="true">
          <strong className="num">{focus ? format(focus.value) : format(Math.round(shownTotal ?? 0))}</strong>
          <small>{focus ? focus.label : centerLabel}</small>
        </div>
      </div>
      <ul className="legend legend--list">
        {data.map((item) => {
          const content = (
            <>
              <i className="legend__swatch" style={{ background: item.color }} />
              <span className="legend__label">{item.label}</span>
              <b className="num">{format(item.value)}</b>
              {total > 0 && <small className="num">{percent(item.value / total)}</small>}
            </>
          );
          return (
            <li key={item.key} className={active && active !== item.key ? "is-dim" : ""}
              onMouseEnter={() => setActive(item.key)} onMouseLeave={() => setActive(null)}>
              {onSelect
                ? <button type="button" onClick={() => onSelect(item.key)} onFocus={() => setActive(item.key)} onBlur={() => setActive(null)}>{content}</button>
                : <div>{content}</div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default memo(Donut);
