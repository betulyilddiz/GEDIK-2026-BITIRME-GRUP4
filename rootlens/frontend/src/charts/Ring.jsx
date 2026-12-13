import { memo } from "react";
import { useCountUp, useDrawn } from "../hooks/motion";
import { percent } from "../lib/format";
import { tone as toneOf, toneWord } from "../lib/grade";
import Icon, { toneIcon } from "../ui/Icon";

/**
 * A single percentage drawn as a ring. The ring colour is a status (good/mid/bad), so the word and icon
 * under the number carry the same meaning for anyone who cannot rely on colour.
 */
function Ring({ value, invert = false, size = 112, stroke = 11, label, sub, tone, showTone = true, colour }) {
  const drawn = useDrawn();
  const shown = useCountUp(value == null ? null : value * 100);
  const state = tone || toneOf(value, invert);
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const v = value == null ? 0 : Math.max(0, Math.min(1, value));
  const text = value == null ? "—" : `%${Math.round(shown ?? 0)}`;
  return (
    <figure className="ring" style={{ "--ring-size": `${size}px` }}>
      <div className="ring__plot">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
          aria-label={`${label || "Değer"}: ${value == null ? "hesaplanamadı" : percent(value)}`}>
          <circle className="ring__track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} />
          {v > 0 && (
            <circle className={`ring__value tone-${state}`} cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke}
              style={colour ? { stroke: colour } : undefined}
              strokeDasharray={circumference} strokeDashoffset={drawn ? circumference * (1 - v) : circumference}
              transform={`rotate(-90 ${size / 2} ${size / 2})`} />
          )}
        </svg>
        <strong className="ring__value-text num" aria-hidden="true">{text}</strong>
      </div>
      {(label || sub) && (
        <figcaption>
          {label && <span className="ring__label">{label}</span>}
          {showTone && value != null && (
            <span className={`ring__tone ${state}`}><Icon name={toneIcon[state]} size={13} strokeWidth={3} />{toneWord[state]}</span>
          )}
          {sub && <small>{sub}</small>}
        </figcaption>
      )}
    </figure>
  );
}

export default memo(Ring);
