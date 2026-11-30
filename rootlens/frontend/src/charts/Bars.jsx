import { memo } from "react";
import { percent } from "../lib/format";
import { tone as toneOf } from "../lib/grade";
import Icon, { toneIcon } from "../ui/Icon";

/**
 * Horizontal bars. rows: [{ key, label, value, tone?, color?, note? }]. Values are 0..max.
 * A missing value draws an empty track and "—", never a zero-length "result".
 */
function Bars({ rows, max = 1, format = percent, invert = false, showTone = false, label, onSelect }) {
  return (
    <div className="bars" role={onSelect ? "group" : "list"} aria-label={label}>
      {rows.map((row) => {
        const state = row.tone || toneOf(row.value, invert);
        const width = row.value == null ? 0 : Math.max(row.value > 0 ? 2 : 0, Math.min(100, (row.value / max) * 100));
        const body = (
          <>
            <span className="bars__label">{row.label}{row.note && <small>{row.note}</small>}</span>
            <span className="bars__track">
              <span className={`bars__fill tone-${state}`} style={{ width: `${width}%`, background: row.color }} />
            </span>
            <span className="bars__value num">
              {showTone && row.value != null && <Icon name={toneIcon[state]} size={13} strokeWidth={3} className={`tone-text-${state}`} />}
              {format(row.value)}
            </span>
          </>
        );
        return onSelect
          ? <button type="button" key={row.key} className="bars__row is-button" onClick={() => onSelect(row.key)}>{body}</button>
          : <div key={row.key} role="listitem" className="bars__row" title={`${row.label}: ${format(row.value)}`}>{body}</div>;
      })}
    </div>
  );
}

export default memo(Bars);

/**
 * Grouped horizontal bars: one block per group, one thin bar per series.
 * groups: [{ key, label }]; series: [{ key, label, color }]; value(group, series) -> number|null
 */
export const GroupedBars = memo(function GroupedBars({ groups, series, value, format = percent, max = 1, label }) {
  return (
    <figure className="gbars" aria-label={label}>
      <ul className="legend legend--row">
        {series.map((s) => <li key={s.key}><i className="legend__swatch" style={{ background: s.color }} />{s.label}</li>)}
      </ul>
      <div className="gbars__groups">
        {groups.map((group) => (
          <div className="gbars__group" key={group.key}>
            <span className="gbars__title">{group.label}</span>
            {series.map((s) => {
              const v = value(group, s);
              return (
                <div className="gbars__row" key={s.key} title={`${group.label} · ${s.label}: ${format(v)}`}>
                  <span className="bars__track">
                    <span className="bars__fill" style={{ width: `${v == null ? 0 : Math.max(v > 0 ? 2 : 0, (v / max) * 100)}%`, background: s.color }} />
                  </span>
                  <span className="bars__value num">{format(v)}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </figure>
  );
});
