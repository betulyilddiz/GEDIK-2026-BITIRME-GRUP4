import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { formatDateSec, formatTime, integer } from "../lib/format";
import { runLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Button, PageHead } from "../ui";
import Icon from "../ui/Icon";

const PAGE = 100;
const presets = [
  ["m:15", "Son 15 dakika"], ["m:60", "Son 1 saat"], ["m:360", "Son 6 saat"], ["m:1440", "Son 24 saat"], ["m:10080", "Son 7 gün"],
];
export const levelNames = { error: "HATA", warn: "UYARI", info: "BİLGİ" };
const JAEGER = "http://localhost:8080/jaeger/ui/trace/";

/** The time range of one experiment's healthy minutes (normal) or fault minutes. */
export function experimentRange(run, kind) {
  const width = (run.window_seconds || 60) * 1000;
  const starts = (run.windows || [])
    .filter((w) => (kind === "fault" ? w.stage === "fault" : w.stage !== "fault"))
    .map((w) => new Date(w.start).getTime());
  if (!starts.length) return null;
  return { start: new Date(Math.min(...starts)).toISOString(), end: new Date(Math.max(...starts) + width).toISOString() };
}

export default function LogExplorer({ go }) {
  const { runs } = useStudy();
  const [service, setService] = useState("");
  const [level, setLevel] = useState("all");
  const [rangeKey, setRangeKey] = useState("m:15");
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [live, setLive] = useState(false);
  const [tick, setTick] = useState(0);
  const [experimentWindow, setExperimentWindow] = useState(null);
  const [rangeError, setRangeError] = useState("");
  const [result, setResult] = useState({ loading: true });
  const [facets, setFacets] = useState(null);
  const [open, setOpen] = useState(null);

  const experiments = useMemo(
    () => (runs || []).filter((run) => run.phase === "complete").slice(0, 12), [runs],
  );

  // Debounce the search box.
  useEffect(() => { const id = setTimeout(() => setQuery(text), 350); return () => clearTimeout(id); }, [text]);
  useEffect(() => { setOffset(0); setOpen(null); }, [service, level, rangeKey, query]);

  // An experiment range needs the experiment's minutes, which come from its detail.
  useEffect(() => {
    setRangeError("");
    if (!rangeKey.startsWith("r:")) { setExperimentWindow(null); return undefined; }
    const [, id, kind] = rangeKey.split(":");
    let alive = true;
    setExperimentWindow(null);
    api.run(id).then((run) => {
      if (!alive) return;
      const range = experimentRange(run, kind);
      if (range) setExperimentWindow(range); else setRangeError("Bu deneyde bu dönem için ölçülmüş dakika yok.");
    }).catch((error) => alive && setRangeError(error.message));
    return () => { alive = false; };
  }, [rangeKey]);

  const range = useMemo(() => {
    if (rangeKey.startsWith("m:")) return { minutes: Number(rangeKey.slice(2)) };
    return experimentWindow;
  }, [rangeKey, experimentWindow]);

  const refresh = useCallback(() => setTick((value) => value + 1), []);
  useEffect(() => {
    if (!live || !rangeKey.startsWith("m:")) return undefined;
    const id = setInterval(refresh, 5000);
    return () => clearInterval(id);
  }, [live, rangeKey, refresh]);

  const rangeSignature = JSON.stringify(range || null);
  useEffect(() => {
    if (!range) return undefined;
    let alive = true;
    api.logServices(range).then((data) => alive && setFacets(data.services)).catch(() => alive && setFacets({}));
    return () => { alive = false; };
  }, [rangeSignature, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!range) return undefined;
    let alive = true;
    setResult((current) => ({ ...current, loading: true, error: null }));
    api.searchLogs({ ...range, service, level: level === "all" ? "" : level, q: query, limit: PAGE, offset })
      .then((data) => alive && setResult({ data }))
      .catch((error) => alive && setResult({ error }));
    return () => { alive = false; };
  }, [rangeSignature, service, level, query, offset, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const data = result.data;
  const longRange = (range?.minutes || 0) > 1440 || !!range?.start;
  const names = Object.keys(facets || {}).sort();
  const totals = Object.values(facets || {}).reduce((sum, v) => ({ total: sum.total + v.total, problems: sum.problems + v.problems }), { total: 0, problems: 0 });
  const stamp = (iso) => (longRange ? formatDateSec(iso) : formatTime(iso));

  return (
    <>
      <PageHead title="Loglar" text="Tüm servislerin kayıtları. Bir servis ve zaman aralığı seç, bir satıra tıklayıp ayrıntısını gör." />

      <div className="explorer">
        <aside className="facets" aria-label="Servisler">
          <p className="facets__title">Servisler</p>
          <button type="button" className={"facet" + (service === "" ? " is-selected" : "")} onClick={() => setService("")}>
            <span className="facet__name">Tüm servisler</span>
            <span className="facet__count num">{integer(totals.total)}</span>
            {totals.problems > 0 && <span className="facet__bad num" title="Uyarı veya hata">{integer(totals.problems)}</span>}
          </button>
          {names.map((name) => (
            <button type="button" key={name} className={"facet" + (service === name ? " is-selected" : "")} onClick={() => setService(name)}>
              <span className="facet__name">{name}</span>
              <span className="facet__count num">{integer(facets[name].total)}</span>
              {facets[name].problems > 0 && <span className="facet__bad num" title="Uyarı veya hata">{integer(facets[name].problems)}</span>}
            </button>
          ))}
          {facets && !names.length && <p className="faint">Bu aralıkta kayıt yok.</p>}
        </aside>

        <div className="explorer__main">
          <div className="toolbar">
            <label className="toolbar__field">
              <span>Zaman</span>
              <select value={rangeKey} onChange={(event) => setRangeKey(event.target.value)}>
                <optgroup label="Son">
                  {presets.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </optgroup>
                {experiments.length > 0 && (
                  <optgroup label="Deney dönemi">
                    {experiments.flatMap((run) => [
                      <option key={run.id + "h"} value={`r:${run.id}:healthy`}>{runLabel(run, true)} · normal dönem</option>,
                      <option key={run.id + "f"} value={`r:${run.id}:fault`}>{runLabel(run, true)} · arıza dönemi</option>,
                    ])}
                  </optgroup>
                )}
              </select>
            </label>
            <div className="toolbar__field">
              <span>Seviye</span>
              <div className="seg" role="group" aria-label="Seviye">
                <button type="button" aria-pressed={level === "all"} onClick={() => setLevel("all")}>Hepsi</button>
                <button type="button" aria-pressed={level === "problems"} onClick={() => setLevel("problems")}>Uyarı ve hata</button>
              </div>
            </div>
            <label className="toolbar__field toolbar__search">
              <span>Ara</span>
              <input type="search" value={text} placeholder="Mesajda ara (ör. failed)" onChange={(event) => setText(event.target.value)} />
            </label>
            <div className="toolbar__actions">
              {rangeKey.startsWith("m:") && (
                <label className="check"><input type="checkbox" checked={live} onChange={(event) => setLive(event.target.checked)} />Canlı (5 sn)</label>
              )}
              <Button size="sm" icon="refresh" onClick={refresh}>Yenile</Button>
            </div>
          </div>

          {rangeError && <Banner tone="mid">{rangeError}</Banner>}
          {result.error && <Banner tone="bad">Loglar alınamadı: {result.error.message}</Banner>}

          {data && <Histogram buckets={data.histogram} step={data.interval_seconds} longRange={longRange} />}

          <section className="card card--flat log-card" aria-busy={result.loading}>
            {data && (
              <div className="log-card__head">
                <strong className="num">{integer(data.total)} kayıt</strong>
                {service && <span className="chip-lite">{service}</span>}
                <span className="faint">{integer(data.offset + 1 > data.total ? 0 : data.offset + 1)}–{integer(Math.min(data.offset + data.limit, data.total))} gösteriliyor</span>
              </div>
            )}
            {data && !data.items.length && !result.loading && (
              <div className="log-empty">
                <Icon name="doc" size={28} />
                <p>Bu filtreye uyan kayıt yok.</p>
                {rangeKey.startsWith("r:") && <p className="faint">OpenSearch eski günleri saklamaz; bu deneyin logları artık orada olmayabilir. Yeni deneylerde loglar bu aralıkta görünür.</p>}
              </div>
            )}
            {data && data.items.length > 0 && (
              <div className="log-table-wrap">
                <table className="log-table">
                  <thead><tr><th>Zaman</th><th>Seviye</th>{!service && <th>Servis</th>}<th>Mesaj</th></tr></thead>
                  <tbody>
                    {data.items.map((item, index) => {
                      const key = (item.id || "") + index;
                      const expanded = open === key;
                      return (
                        <Fragment key={key}>
                          <tr className={`log-row lvl-row--${item.level}${expanded ? " is-open" : ""}`} onClick={() => setOpen(expanded ? null : key)}
                            tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpen(expanded ? null : key); } }}
                            aria-expanded={expanded}>
                            <td className="num log-time">{stamp(item.time)}</td>
                            <td><span className={`lvl lvl--${item.level}`}>{levelNames[item.level]}</span></td>
                            {!service && <td className="log-service">{item.service}</td>}
                            <td className="log-body">{item.body || <span className="faint">(mesaj yok)</span>}</td>
                          </tr>
                          {expanded && <tr className="log-detail-row"><td colSpan={service ? 3 : 4}><Detail item={item} /></td></tr>}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {data && (data.offset > 0 || data.has_more) && (
              <div className="log-pager">
                <Button size="sm" disabled={data.offset === 0 || result.loading} onClick={() => setOffset(Math.max(0, data.offset - PAGE))}>Önceki</Button>
                <Button size="sm" disabled={!data.has_more || result.loading} onClick={() => setOffset(data.offset + PAGE)}>Sonraki</Button>
              </div>
            )}
            {!data && result.loading && <p className="faint">Yükleniyor…</p>}
          </section>

          <p className="faint">
            Kayıtların kaynağı OpenSearch. Eski deneylerin yalnız log sayılarına{" "}
            <button type="button" className="link-btn" onClick={() => go("servisler")}>buradan</button> bakabilirsin.
          </p>
        </div>
      </div>
    </>
  );
}

const operationKeys = ["code.function", "rpc.method", "http.route", "http.target", "operation", "span.name", "app.operation"];
const causeKeys = ["exception.message", "exception.type", "error.message", "error.type", "exception.stacktrace"];
const pick = (attributes, keys) => keys.map((key) => [key, attributes?.[key]]).filter(([, value]) => value != null && value !== "");

/** One log record, answered in the order a newcomer asks: where, when, which step, what it says, why, which trace. Raw data stays one click away. */
export function Detail({ item }) {
  const attributes = item.attributes || {};
  const rows = Object.entries(attributes);
  const operation = pick(attributes, operationKeys)[0];
  const cause = pick(attributes, causeKeys);
  const json = JSON.stringify(item, null, 2);
  return (
    <div className="log-detail">
      <p className="log-detail__message">{item.body || "(mesaj yok)"}</p>
      <dl className="log-detail__grid">
        <dt>Nerede</dt><dd>{item.service}</dd>
        <dt>Ne zaman</dt><dd className="num">{formatDateSec(item.time)}</dd>
        <dt>Hangi işlem</dt><dd>{operation ? String(operation[1]) : "Kayıtta işlem bilgisi yok"}</dd>
        <dt>Seviye</dt><dd>{item.level_text || "—"} ({levelNames[item.level]})</dd>
        <dt>Nedeni</dt><dd>{cause.length ? cause.map(([key, value]) => <div key={key}><b>{key}:</b> {String(value).slice(0, 300)}</div>) : "Kayıtta nedeni yazmıyor"}</dd>
        <dt>İlgili iz</dt><dd>{item.trace_id ? <a href={JAEGER + item.trace_id} target="_blank" rel="noreferrer">{item.trace_id} ↗</a> : "Bu kayıtta iz numarası yok"}</dd>
      </dl>
      <details className="more"><summary>Tüm alanlar ve ham JSON</summary>
        {rows.length > 0 && (
          <dl className="log-detail__grid">
            {rows.map(([key, value]) => (
              <Fragment key={key}><dt>{key}</dt><dd>{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd></Fragment>
            ))}
          </dl>
        )}
        <p className="faint">Kayıt no: <code>{item.id}</code> · {item.index}</p>
        <pre className="log-json">{json}</pre>
        <Button size="sm" icon="doc" onClick={() => navigator.clipboard?.writeText(json)}>Kopyala</Button>
      </details>
    </div>
  );
}

/** Bars per time bucket: total lines in grey-blue, warnings/errors in red on top. */
function Histogram({ buckets, step, longRange }) {
  if (!buckets?.length) return null;
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const label = (iso) => (longRange ? formatDateSec(iso).slice(0, 11) : formatTime(iso).slice(0, 5));
  return (
    <figure className="histogram" aria-label="Zamana göre kayıt sayısı">
      <div className="histogram__bars">
        {buckets.map((bucket) => (
          <span key={bucket.t} className="histogram__col" title={`${formatDateSec(bucket.t)} · ${bucket.total} kayıt${bucket.problems ? `, ${bucket.problems} uyarı/hata` : ""}`}>
            <i className="histogram__total" style={{ height: `${(bucket.total / max) * 100}%` }} />
            {bucket.problems > 0 && <i className="histogram__problems" style={{ height: `${(bucket.problems / max) * 100}%` }} />}
          </span>
        ))}
      </div>
      <figcaption>
        <span>{label(buckets[0].t)}</span>
        <span className="faint">her çubuk {step >= 3600 ? `${step / 3600} saat` : `${step / 60} dakika`} · en yüksek {integer(max)} kayıt</span>
        <span>{label(buckets.at(-1).t)}</span>
      </figcaption>
    </figure>
  );
}
