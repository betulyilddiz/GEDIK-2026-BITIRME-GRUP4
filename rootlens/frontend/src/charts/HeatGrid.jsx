import { memo } from "react";
import Icon from "../ui/Icon";

/**
 * A grid of coloured cells (rows x columns) built from buttons, so every cell is reachable by keyboard.
 * cols: [{ key, label, fault?, selected? }]
 * rows: [{ key, label, note? }]
 * cell(row, col) -> { tone, text?, icon?, mark?, best?, title } ; tone: good | mid | bad | serious | none | empty
 */
function HeatGrid({ rows, cols, cell, onCol, onCell, rowHead = "", compact = false, label, labelWidth }) {
  return (
    <div className={"heat" + (compact ? " heat--compact" : "")} role="table" aria-label={label}
      style={{ "--heat-cols": cols.length, "--heat-label": labelWidth }}>
      <div className="heat__row heat__row--head" role="row">
        <span className="heat__corner" role="columnheader">{rowHead}</span>
        {cols.map((col) => {
          const content = <>{col.fault && <i className="heat__fault" aria-label="arıza dakikası" />}{col.label}</>;
          return (
            <span role="columnheader" key={col.key} className={"heat__col" + (col.selected ? " is-selected" : "")}>
              {onCol ? <button type="button" onClick={() => onCol(col.key)} aria-pressed={!!col.selected}>{content}</button> : content}
            </span>
          );
        })}
      </div>
      {rows.map((row, r) => (
        <div className="heat__row" role="row" key={row.key} style={{ "--row": r }}>
          <span className="heat__label" role="rowheader">{row.label}{row.note && <small>{row.note}</small>}</span>
          {cols.map((col) => {
            const c = cell(row, col);
            const body = (
              <>
                {c.icon && <Icon name={c.icon} size={14} strokeWidth={3} />}
                {c.text && <span className="num">{c.text}</span>}
                {c.mark && <i className="heat__mark" title={c.mark} />}
              </>
            );
            return (
              <span role="cell" key={col.key} className={"heat__cell-wrap" + (col.selected ? " is-selected" : "")}>
                {onCell
                  ? <button type="button" className={`heat__cell tone-${c.tone}${c.best ? " is-best" : ""}`} title={c.title} aria-label={c.title} onClick={() => onCell(row, col)}>{body}</button>
                  : <span className={`heat__cell tone-${c.tone}${c.best ? " is-best" : ""}`} title={c.title}>{body}</span>}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export default memo(HeatGrid);
