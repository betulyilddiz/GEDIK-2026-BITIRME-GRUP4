import { Fragment, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateSec, formatTime, integer } from "../lib/format";
import Icon from "../ui/Icon";
import { explainLog, friendlyLevel } from "../lib/plain";
import { Detail } from "./LogExplorer";

const FIRST = 8;
const MORE = 50;
const MAX = 200;

/**
 * One list of real log lines for a service and time range.
 * If the range has no lines (e.g. OpenSearch no longer holds that day) and a fallback range is given, the fallback is shown and said so.
 */
export default function LogPanel({ title, hint, tone, service, range, fallback, onlyProblems, empty, missing }) {
  const [limit, setLimit] = useState(FIRST);
  const [state, setState] = useState({ loading: true });
  const [open, setOpen] = useState(null);
  const signature = JSON.stringify([service, range, fallback, onlyProblems, !!missing]);
  useEffect(() => { setLimit(FIRST); setOpen(null); }, [signature]);

  useEffect(() => {
    if (!service) return undefined;
    // The experiment recorded no minutes for this side (the service sent nothing): say so instead of waiting forever.
    if (missing && !range) { setState({ data: { total: 0, items: [], histogram: [] } }); return undefined; }
    let alive = true;
    setState((current) => ({ ...current, loading: true }));
    const level = onlyProblems ? "problems" : "";
    const ask = (window) => api.searchLogs({ ...window, service, level, limit, offset: 0 });
    (async () => {
      try {
        let usedFallback = false;
        let data = range ? await ask(range) : null;
        if ((!data || data.total === 0) && fallback) { data = await ask(fallback); usedFallback = true; }
        if (alive) setState({ data, usedFallback });
      } catch (error) { if (alive) setState({ error }); }
    })();
    return () => { alive = false; };
  }, [signature, limit]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, usedFallback, error, loading } = state;
  const problems = (data?.histogram || []).reduce((sum, bucket) => sum + bucket.problems, 0);
  const longRange = !!(usedFallback ? fallback?.start : range?.start);
  const stamp = (iso) => (longRange ? formatDateSec(iso) : formatTime(iso));

  return (
    <section className={`logpanel${tone ? " logpanel--" + tone : ""}`} aria-busy={loading}>
      <header className="logpanel__head">
        <div>
          <h2>{title}</h2>
          {usedFallback && <p className="faint">{fallback.label}</p>}
        </div>
        {data && (
          <div className="logpanel__counts">
            <strong className="num">{integer(data.total)}</strong><span>kayıt</span>
            {problems > 0 && <><b className="num is-bad">{integer(problems)}</b><span>hata</span></>}
          </div>
        )}
      </header>

      {error && <p className="logpanel__note is-bad">Loglar alınamadı: {error.message}</p>}
      {!data && !error && <p className="logpanel__note">Yükleniyor…</p>}
      {data && data.total === 0 && <div className="logpanel__empty">{empty || "Bu aralıkta kayıt yok."}</div>}
      {data && data.items.length > 0 && (
        <ul className="loglines">
          {data.items.map((item, index) => {
            const key = (item.id || "") + index;
            const expanded = open === key;
            return (
              <Fragment key={key}>
                <li>
                  <button type="button" className={`logline logline--${item.level}${expanded ? " is-open" : ""}`} onClick={() => setOpen(expanded ? null : key)} aria-expanded={expanded}>
                    <span className="logline__time num">{stamp(item.time)}</span>
                    <span className={`lvl lvl--${item.level}`}>{friendlyLevel[item.level]}</span>
                    <span className="logline__body">{item.body || <span className="faint">(mesaj yok)</span>}{explainLog(item.body).original && <small className="logline__orig">{explainLog(item.body).text}</small>}</span>
                    <Icon name="chevron-right" size={14} className="logline__chev" />
                  </button>
                </li>
                {expanded && <li className="logline__detail"><Detail item={item} /></li>}
              </Fragment>
            );
          })}
        </ul>
      )}
      {data && data.total > data.items.length && limit < MAX && (
        <button type="button" className="logpanel__more" onClick={() => setLimit(Math.min(MAX, limit + MORE))}>
          Daha fazla göster ({integer(data.items.length)} / {integer(data.total)})
        </button>
      )}
    </section>
  );
}
