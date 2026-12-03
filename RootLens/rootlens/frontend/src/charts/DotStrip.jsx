import { memo } from "react";
import { formatClock } from "../lib/format";
import { stages } from "../lib/labels";

/** One dot per measured minute: grey = learning normal, blue = control, orange = fault; hollow = not collected yet. */
function DotStrip({ windows = [], legend = true, size = "md" }) {
  const used = [...new Set(windows.map((w) => w.stage))];
  return (
    <div className={`dots dots--${size}`}>
      <ol className="dots__list" aria-label="Ölçülen dakikalar">
        {windows.map((w, i) => (
          <li key={w.start} className={`dot stage-${w.stage}${w.collection ? " is-filled" : ""}`} style={{ "--i": i }}
            title={`${formatClock(w.start)} · ${stages[w.stage]?.label || w.stage} · ${w.collection ? "toplandı" : "bekleniyor"}`} />
        ))}
      </ol>
      {legend && (
        <ul className="legend legend--row">
          {used.map((stage) => <li key={stage}><i className={`dot stage-${stage} is-filled`} />{stages[stage]?.label || stage}</li>)}
          {windows.some((w) => !w.collection) && <li><i className="dot" />Bekleniyor</li>}
        </ul>
      )}
    </div>
  );
}

export default memo(DotStrip);
