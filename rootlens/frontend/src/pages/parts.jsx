import { visibleRuns } from "../lib/derive";
import { formatDate } from "../lib/format";
import { aiMethods, defaultModel, methodKeys, methodTitles, modelKey, phases, runLabel, serviceColors, serviceIcons, serviceName, services, sourceKeys, sourceTitles } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Chip } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";

export function ModelPicker() {
  const { model, setModel } = useStudy();
  return (
    <label className="model-picker">
      <span className="faint">Yöntem · veri</span>
      <select className="select" aria-label="Model" value={aiMethods.includes(model) ? model : defaultModel} onChange={(e) => setModel(e.target.value)}>
        {methodKeys.map((m) => (
          <optgroup key={m} label={methodTitles[m]}>
            {sourceKeys.map((src) => <option key={src} value={modelKey(m, src)}>{methodTitles[m]} · {sourceTitles[src]}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

const verdictChips = {
  right: ["good", "Doğru bildi"],
  wrong: ["bad", "Yanlış servis"],
  tied: ["mid", "Kararsız: adaylar eşit"],
};
export function VerdictChip({ verdict, size }) {
  if (!verdict) return null;
  const [tone, text] = verdictChips[verdict];
  return <Chip tone={tone} size={size}>{text}</Chip>;
}

export function ServiceBadge({ service, size = 40 }) {
  return (
    <span className="svc-badge" style={{ "--c": serviceColors[service] || "var(--accent)", width: size, height: size }}>
      <Icon name={serviceIcons[service] || "box"} size={Math.round(size * 0.5)} />
    </span>
  );
}

/** "‹ Ödeme · Hiçbiri geçmez · 17.11 ›" plus a full list in a popup. */
export function RunPicker({ value, onPick }) {
  const { runs } = useStudy();
  const { openModal, closeModal } = useModal();
  const list = visibleRuns(runs || []);
  const index = list.findIndex((run) => run.id === value);
  const current = list[index];
  if (!list.length) return null;
  const pick = (id) => { if (id) onPick(id); };
  return (
    <div className="run-picker">
      <button type="button" className="run-picker__arrow" aria-label="Daha yeni deney" disabled={index <= 0}
        onClick={() => pick(list[index - 1]?.id)}><Icon name="chevron-left" /></button>
      <button type="button" className="run-picker__current" onClick={() => openModal({
        title: "Deney seç", icon: "calendar",
        content: <RunList onPick={(id) => closeModal(() => onPick(id))} selected={value} />,
      })}>
        {current && <ServiceBadge service={current.service} size={30} />}
        <span>
          <strong>{current ? runLabel(current, true) : "Deney seç"}</strong>
          <small>{current ? formatDate(current.started_at) : `${list.length} deney`}</small>
        </span>
        <Icon name="chevron-right" size={16} className="run-picker__more" />
      </button>
      <button type="button" className="run-picker__arrow" aria-label="Daha eski deney" disabled={index < 0 || index >= list.length - 1}
        onClick={() => pick(list[index + 1]?.id)}><Icon name="chevron-right" /></button>
    </div>
  );
}

export function RunList({ onPick, selected, service }) {
  const { runs } = useStudy();
  const list = visibleRuns(runs || []).filter((run) => !service || run.service === service);
  if (!list.length) return <p className="muted">Bu grupta deney yok.</p>;
  return (
    <ul className="run-list">
      {list.map((run) => (
        <li key={run.id}>
          <button type="button" className={"run-list__item" + (run.id === selected ? " is-selected" : "")} onClick={() => onPick(run.id)}>
            <ServiceBadge service={run.service} size={34} />
            <span className="grow">
              <strong>{runLabel(run, true)}</strong>
              <small>{formatDate(run.started_at)}</small>
            </span>
            {run.phase === "complete"
              ? <Chip tone="good">Bitti</Chip>
              : <Chip tone="mid" icon="pulse">{phases[run.phase] || run.phase}</Chip>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The honesty banners every result view starts with. */
export function RunNotices({ run }) {
  if (!run) return null;
  const late = run.late_arrivals?.state;
  const scored = (run.result?.windows || []).some((w) => aiMethods.some((key) => w.scores?.[key] != null));
  return (
    <>
      {run.result && !scored && (
        <Banner tone="mid">Bu deney model çalışmasında yok: modeller yalnız hesaba giren arıza deneylerinde, o deneyi hiç görmemiş modellerle ölçüldü. Yeni bir deneyin model sonucunu görmek için model çalışması yeniden çalıştırılır (rootlens/tools/modelleri_guncelle.sh).</Banner>
      )}
      {!run.fault_marked_at && run.service !== "normal" && (
        <Banner tone="mid">Bu deneyde henüz arıza ölçülmedi. Gördüğün sonuç yalnız normal kontrol dakikalarına ait; kaynağı bulma başarısını göstermez.</Banner>
      )}
      {late === "pending" && <Banner tone="mid" icon="clock">İlk sonuç: geç gelen trace'ler hâlâ kontrol ediliyor. Sonuç değişebilir.</Banner>}
      {late === "partial" && <Banner tone="bad">Geç kayıt kontrolü eksik kaldı. Bu deney toplu karşılaştırmaya alınmadı.</Banner>}
    </>
  );
}

export function serviceList(names) {
  return names.map(serviceName).join(", ");
}

export const serviceLabel = (key) => services[key] || serviceName(key);
