import { useEffect, useState } from "react";
import { api } from "../api";
import { formatTime, integer, number, percent } from "../lib/format";
import { serviceName } from "../lib/labels";
import { Banner, Chip, LoadingCard } from "../ui";
import Icon from "../ui/Icon";

const levels = { error: ["bad", "Hata"], warn: ["mid", "Uyarı"], info: ["good", "Bilgi"] };
const attributeNames = { transactionId: "işlem no", cardType: "kart", loyalty_level: "üyelik" };
const PAGE = 200;

/** The real log lines of one experiment for one service: healthy minutes beside fault minutes, then the lines. */
export default function LogsView({ runId, service, group, minute, onlyProblems }) {
  const [state, setState] = useState({ loading: true });
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => { setLimit(PAGE); }, [service, group, minute, onlyProblems]);
  useEffect(() => {
    let alive = true;
    setState((current) => ({ ...current, loading: true }));
    api.logs(runId, { service, group: group === "all" ? "" : group, minute, problems: onlyProblems, limit })
      .then((data) => alive && setState({ data }))
      .catch((error) => alive && setState({ error }));
    return () => { alive = false; };
  }, [runId, service, group, minute, onlyProblems, limit]);

  if (state.error) return <Banner tone="bad">Loglar alınamadı: {state.error.message}</Banner>;
  if (!state.data) return <LoadingCard lines={4} />;
  const { data } = state;
  if (!data.available) {
    return (
      <Banner tone="mid" icon="info">
        <strong>Bu deneyin log metni yok.</strong> {data.reason}
      </Banner>
    );
  }
  return (
    <>
      {!data.has_text && <Banner tone="mid" icon="info">Bu eski deneyde log <strong>mesajı</strong> kaydedilmemiş; yalnız saat, dönem ve seviye var. Yeni deneylerde mesajlar da görünür.</Banner>}
      <Summary summary={data.summary} service={service} />
      <section className="card card--flat stack">
        <div className="row-between">
          <h2 className="card__title">{integer(data.total)} log satırı{service ? ` · ${serviceName(service)}` : ""}</h2>
          <span className="faint">{data.source === "stored" ? "Deneyle birlikte kaydedilmiş gerçek loglar" : "OpenSearch'ten canlı okunan gerçek loglar"}</span>
        </div>
        {!data.has_text && !onlyProblems ? (
          <p className="muted">Bu deneyde mesaj yazıları kayıtlı olmadığı için satırlar boş görünürdü. Hatalı ve uyarı satırlarının zamanını görmek için yukarıdan <strong>“Yalnız sorunlular”</strong>ı işaretle.</p>
        ) : !data.items.length ? <p className="muted">Bu filtreye uyan log yok.</p> : (
          <div className="table-wrap"><table className="table records">
            <thead><tr><th>Saat</th><th>Dönem</th><th>Seviye</th><th>Mesaj</th><th>Ek bilgi</th></tr></thead>
            <tbody>{data.items.map((item, index) => {
              const [tone, word] = levels[item.level] || levels.info;
              return (
                <tr key={(item.id || "") + index} className={item.level !== "info" ? "is-problem" : ""}>
                  <td className="num">{formatTime(item.time)}</td>
                  <td><Chip tone={item.group === "fault" ? "bad" : "good"}>{item.group === "fault" ? "Arıza" : "Sağlıklı"}</Chip></td>
                  <td><Chip tone={tone}>{word}</Chip></td>
                  <td className="records__body">{item.body || <span className="note">(kaydedilmedi)</span>}</td>
                  <td className="note">{Object.entries(item.attributes || {}).map(([key, value]) => `${attributeNames[key] || key}: ${String(value).slice(0, 12)}`).join(" · ") || "—"}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
        {data.truncated && <button type="button" className="btn" onClick={() => setLimit(limit + PAGE)}>{PAGE} satır daha göster</button>}
      </section>
    </>
  );
}

function Summary({ summary, service }) {
  const columns = [["healthy", "Sağlıklıyken", "good"], ["fault", "Bozukken", "bad"]];
  return (
    <section className="card card--flat stack">
      <h2 className="card__title">{service ? serviceName(service) : "Tüm servisler"}: sağlıklı ve bozuk yan yana</h2>
      <div className="stage-compare">
        {columns.map(([key, title, tone]) => {
          const d = summary[key];
          const problems = d.error + d.warn;
          return (
            <section key={key} className={`stage-compare__col tone-${tone}`}>
              <header><Chip tone={tone}>{title}</Chip><small>{d.minutes} dakika</small></header>
              <ul className="stage-compare__rows">
                <li><span>Toplam log</span><b className="num">{integer(d.total)}</b><small>satır</small></li>
                <li><span>Dakikada ortalama</span><b className="num">{d.minutes ? number(d.total / d.minutes) : "—"}</b><small>satır</small></li>
                <li><span>Uyarı veya hata</span><b className="num">{integer(problems)}</b><small>{d.total ? percent(problems / d.total) : "—"}</small></li>
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
