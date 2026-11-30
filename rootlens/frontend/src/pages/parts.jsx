import { visibleRuns } from "../lib/derive";
import { formatDate } from "../lib/format";
import { aiMethods, methods, phases, presets, runLabel, serviceColors, serviceIcons, serviceName, services, variantLabel } from "../lib/labels";
import { useStudy } from "../state/StudyContext";
import { Banner, Chip, Segmented } from "../ui";
import Icon from "../ui/Icon";
import { useModal } from "../ui/Modal";

export function ModelPicker() {
  const { model, setModel } = useStudy();
  return (
    <Segmented label="Model" value={aiMethods.includes(model) ? model : "OneClassSVM"} onChange={setModel}
      options={aiMethods.map((key) => ({ value: key, label: methods[key] }))} />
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
        <Banner tone="mid">Modeller bu deneyde puan üretemedi: her servis için en az {run.result.model?.minimum_reference_windows ?? run.result.minimum_reference_windows ?? 6} normal dakika ve en az iki veri türü gerekir. Bu yüzden değerler “—” görünür.</Banner>
      )}
      {!run.fault_marked_at && run.service !== "normal" && (
        <Banner tone="mid">Bu deneyde henüz arıza ölçülmedi. Gördüğün sonuç yalnız normal kontrol dakikalarına ait; kaynağı bulma başarısını göstermez.</Banner>
      )}
      {late === "pending" && <Banner tone="mid" icon="clock">İlk sonuç: geç gelen çağrı izleri hâlâ kontrol ediliyor. Sonuç değişebilir.</Banner>}
      {late === "partial" && <Banner tone="bad">Geç kayıt kontrolü eksik kaldı. Bu deney toplu karşılaştırmaya alınmadı.</Banner>}
    </>
  );
}

export function serviceList(names) {
  return names.map(serviceName).join(", ");
}

export const serviceLabel = (key) => services[key] || serviceName(key);

const chanceFaults = {
  payment: { flag: "paymentFailure", what: "ödeme isteğinde", fail: "ödeme reddedilir", error: "Payment request failed. Invalid token" },
  cart: { flag: "cartFailure", what: "sepet boşaltma isteğinde", fail: "boşaltma başarısız olur", error: null },
};

/**
 * Explains what a fault setting does. For "n%" settings it draws 20 requests, n% of them red,
 * because the shop really does roll a die for every single request.
 */
export function FaultExplainer({ service, variant, compact = false }) {
  const info = chanceFaults[service];
  const percent = /^(\d+)%$/.exec(variant || "");
  if (!info || !percent) {
    return (
      <div className="fault-explain">
        <p className="lead">{variantLabel(service, variant)}</p>
        <p className="muted">{presets[service]?.note}</p>
      </div>
    );
  }
  const chance = Number(percent[1]);
  const red = Math.round((chance / 100) * 20);
  const always = chance >= 100;
  return (
    <div className="fault-explain">
      {always
        ? <p className="lead">Her {info.what} {info.fail}. <strong>İstisna yok</strong>: servis tamamen bozulmuş gibi davranır.</p>
        : <p className="lead">Her {info.what} sunucu <strong>zar atar</strong>: %{chance} ihtimalle {info.fail}, kalan %{100 - chance} ihtimalle her şey normal çalışır.</p>}
      <ul className="points">
        {!always && <li><Icon name="info" size={16} /><span>Hangi isteğin hata alacağı <strong>rastgeledir</strong>; %{chance} ortalamadır. Bir dakikada biraz az, başka dakikada biraz çok hata çıkabilir.</span></li>}
        {!compact && <li><Icon name="info" size={16} /><span>Kayıtlar bozulmaz. Servis çalışırken hata verir; hatalar sonra loglara ve çağrı izlerine yazılır, RootLens onları okur.</span></li>}
        {!compact && <li><Icon name="tune" size={16} /><span>Sunucuda <code>{info.flag}</code> ayarı <code>{chance / 100}</code> yapılır; servis her istekte bu sayıya bakar.</span></li>}
        {!compact && info.error && <li><Icon name="x" size={16} /><span>Hata mesajı: <code>{info.error}</code> (geçersiz kart anahtarı gibi bir müşteri hatası, sunucu çökmesi değil).</span></li>}
      </ul>
    </div>
  );
}


/** One short line: what the fault does. */
export function faultSentence(service, variant) {
  const info = chanceFaults[service];
  const match = /^(\d+)%$/.exec(variant || "");
  if (info && match) {
    const chance = Number(match[1]);
    return chance >= 100 ? `her ${info.what} ${info.fail}` : `her ${info.what} rastgele %${chance} ihtimalle ${info.fail}`;
  }
  return (presets[service]?.variants?.[variant] || variant || "").replace(/^./, (c) => c.toLowerCase());
}
