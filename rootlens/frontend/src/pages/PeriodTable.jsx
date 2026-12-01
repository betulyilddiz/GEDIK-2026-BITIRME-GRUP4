import { useEffect, useState } from "react";
import { api } from "../api";
import { integer, number, percent } from "../lib/format";

const metrics = [["request_rate", "İstek hızı", "istek/sn"], ["error_rate", "Hata hızı", "hata/sn"], ["request_latency_ms", "Yanıt süresi", "ms"]];
const mean = (items, metric) => {
  const values = items.filter((item) => item.metric === metric && item.value != null).map((item) => item.value);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
};

/** Same measurements, same order, normal period next to the fault period: the difference is visible without opening anything. */
export default function PeriodTable({ runId, service, healthy, fault }) {
  const [data, setData] = useState(null);
  const signature = JSON.stringify([runId, service, healthy, fault]);
  useEffect(() => {
    setData(null);
    if (!runId || !service) return undefined;
    let alive = true;
    const logs = (range) => (range ? api.searchLogs({ ...range, service, level: "", limit: 1, offset: 0 }).catch(() => null) : Promise.resolve(null));
    const samples = (source, group) => api.samples(runId, { source, service, group, limit: 500 }).catch(() => null);
    Promise.all([logs(healthy), logs(fault), samples("Jaeger", "healthy"), samples("Jaeger", "fault"), samples("Prometheus", "healthy"), samples("Prometheus", "fault")])
      .then(([lh, lf, th, tf, mh, mf]) => alive && setData({ lh, lf, th, tf, mh, mf }));
    return () => { alive = false; };
  }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <p className="faint">Karşılaştırma okunuyor…</p>;
  const problems = (l) => (l?.histogram || []).reduce((sum, b) => sum + b.problems, 0);
  const calls = (t, group) => (t?.available ? t.summary[group] : null);
  const ch = calls(data.th, "healthy"), cf = calls(data.tf, "fault");
  const ratio = (c) => (c && c.total ? c.failed / c.total : null);
  const diff = (a, b, unit) => (a == null || b == null ? "—" : `${b - a > 0 ? "+" : ""}${number(Math.round((b - a) * 100) / 100)}${unit ? " " + unit : ""}`);
  const minutes = (r) => (r?.start && r?.end ? Math.round((new Date(r.end) - new Date(r.start)) / 60000) : null);
  const rows = [
    ["Süre (dk)", minutes(healthy), minutes(fault), integer, ""],
    ["Log kaydı", data.lh?.total, data.lf?.total, integer, ""],
    ["Hata logu", data.lh ? problems(data.lh) : null, data.lf ? problems(data.lf) : null, integer, ""],
    ["Çağrı sayısı", ch?.total, cf?.total, integer, ""],
    ["Hatalı çağrı", ch?.failed, cf?.failed, integer, ""],
    ["Hatalı çağrı oranı", ratio(ch), ratio(cf), (v) => percent(v), "puan"],
    ...metrics.map(([key, label, unit]) => [label + ` (${unit})`, data.mh?.available ? mean(data.mh.items.filter((i) => i.service === service), key) : null, data.mf?.available ? mean(data.mf.items.filter((i) => i.service === service), key) : null, number, ""]),
  ];
  const shown = rows.filter(([, a, b]) => a != null || b != null);
  if (!shown.length) return <p className="faint">Bu servis için iki dönemde de ölçüm kaydı yok.</p>;
  return (
    <div className="table-wrap"><table className="table period-table" aria-label="Normal dönem ile arıza dönemi">
      <thead><tr><th>Ölçüm</th><th className="num">Normal dönem</th><th className="num">Arıza dönemi</th><th className="num" title="Yalnız oran ve ortalamalar için; sayılar dönem süresine bağlıdır">Fark</th></tr></thead>
      <tbody>{shown.map(([label, a, b, fmt, unit]) => {
        const worse = a != null && b != null && b > a;
        return (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td className="num">{a == null ? "—" : fmt(a)}</td>
            <td className={"num" + (worse ? " is-bad" : "")}>{b == null ? "—" : fmt(b)}</td>
            <td className="num">{fmt === integer ? <span className="faint" title="Dönemlerin süresi farklı olduğu için sayılar doğrudan kıyaslanmaz">—</span> : unit === "puan" && a != null && b != null ? `${b - a > 0 ? "+" : ""}${number(Math.round((b - a) * 1000) / 10)} puan` : diff(a, b, unit)}</td>
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}
