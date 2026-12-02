import { useEffect } from "react";
import { useHashRoute } from "./hooks/useHashRoute";
import { services } from "./lib/labels";
import { StudyProvider, useStudy } from "./state/StudyContext";
import { Banner } from "./ui";
import Icon from "./ui/Icon";
import { ModalProvider, useModal } from "./ui/Modal";
import Home from "./pages/Home";
import HowItWorks from "./pages/HowItWorks";
import HowItWorksDetail from "./pages/HowItWorksDetail";
import Experiment from "./pages/Experiment";
import Results from "./pages/Results";
import ResultsDetail from "./pages/ResultsDetail";
import Records from "./pages/Records";
import Compare from "./pages/Compare";
import CompareDetail from "./pages/CompareDetail";
import Assistant from "./pages/Assistant";
import LogFiles from "./pages/LogFiles";

// Main sections; `subs` are direct shortcuts inside a section (hidden on phones, where the pages link to them).
const menu = [
  { path: "", label: "Özet", icon: "home" },
  { path: "deney", label: "Deney", icon: "flask" },
  { path: "sonuc", label: "Sonuç", icon: "target", subs: [
    { key: "kayitlar", label: "Ham kayıtlar", to: (id) => (id ? `sonuc/${id}/kayitlar` : "sonuc") },
    { key: "ayrinti", label: "Teknik ayrıntılar", to: (id) => (id ? `sonuc/${id}/ayrinti` : "sonuc") },
  ] },
  { path: "karsilastirma", label: "Karşılaştırma", icon: "bars", subs: [
    { key: "model", label: "Model raporu", to: () => "karsilastirma/model" },
    { key: "senaryo", label: "Senaryo sonuçları", to: () => "karsilastirma/senaryo" },
    { key: "veri", label: "Veri kaynakları", to: () => "karsilastirma/veri" },
    { key: "ayrinti", label: "Tüm tablolar", to: () => "karsilastirma/ayrinti" },
  ] },
  { path: "loglar", label: "Log dosyaları", icon: "doc" },
  { group: "Yardım" },
  { path: "nasil", label: "Nasıl çalışır?", icon: "flow" },
  { path: "asistan", label: "Asistan", icon: "chat" },
];

export default function App() {
  return (
    <StudyProvider>
      <ModalProvider>
        <Shell />
      </ModalProvider>
    </StudyProvider>
  );
}

function Shell() {
  const { parts, page, go } = useHashRoute();
  const study = useStudy();
  const { closeModal, modal } = useModal();
  // Leaving a page closes any popup that belonged to it.
  useEffect(() => { if (modal) closeModal(); }, [parts.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps

  const known = menu.some((item) => item.path === page && !item.group);
  let content;
  if (page === "" || !known) content = <Home go={go} />;
  else if (page === "deney") content = <Experiment go={go} />;
  else if (page === "sonuc" && parts[2] === "kayitlar") content = <Records go={go} runId={parts[1]} />;
  else if (page === "sonuc" && parts[2] === "ayrinti") content = <ResultsDetail go={go} runId={parts[1]} />;
  else if (page === "sonuc") content = <Results go={go} runId={parts[1]} />;
  else if (page === "karsilastirma" && parts[1] === "ayrinti") content = <CompareDetail go={go} />;
  else if (page === "karsilastirma") content = <Compare go={go} section={parts[1] || "model"} />;
  else if (page === "loglar") content = <LogFiles />;
  else if (page === "nasil" && parts[1] === "ayrinti") content = <HowItWorksDetail go={go} />;
  else if (page === "nasil") content = <HowItWorks go={go} />;
  else content = <Assistant go={go} />;

  const live = study.liveEntry;
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="Ana menü">
          {menu.map((item) => item.group ? <p key={item.group} className="nav__group">{item.group}</p> : (
            <div key={item.path} className="nav__block">
              <button type="button" className="nav__item" aria-current={(known ? page : "") === item.path ? "page" : undefined}
                onClick={() => go(item.path)}>
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {item.path === "deney" && live && <i className="nav__live" title="Deney sürüyor" />}
              </button>
              {(item.subs || []).map((sub) => {
                const active = parts[0] === item.path && (item.path === "karsilastirma" ? (parts[1] || "model") === sub.key : parts[2] === sub.key);
                return <button type="button" key={sub.key} className="nav__sub" aria-current={active ? "page" : undefined} onClick={() => go(sub.to(study.resultId))}>{sub.label}</button>;
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar__foot">
          <SourcePill onClick={() => go("nasil")} />
        </div>
      </aside>
      <main className="main">
        <div className="main__inner">
          <div className="mobile-top"><Brand /><SourcePill onClick={() => go("nasil")} compact /></div>
          {study.connectionIssue && <Banner tone="bad">{study.connectionIssue}</Banner>}
          {live && page !== "deney" && page !== "" && (
            <Banner tone="accent" icon="pulse" action={<button type="button" className="link-btn" onClick={() => go("deney")}>Deneye dön <Icon name="arrow-right" size={14} /></button>}>
              {services[live.service] || live.service} deneyi arka planda sürüyor.
            </Banner>
          )}
          <div className="page stack" key={parts.join("/")}>{content}</div>
        </div>
      </main>
    </div>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand__mark">R</span>
      <div><strong>RootLens</strong><small>Arıza dedektifi</small></div>
    </div>
  );
}

function SourcePill({ onClick, compact }) {
  const { dashboard, dashboardError } = useStudy();
  const sources = dashboard?.sources || [];
  const connected = sources.filter((s) => s.status === "connected").length;
  const total = sources.length || 3;
  const tone = dashboardError ? "bad" : !dashboard ? "none" : connected === total ? "good" : connected ? "mid" : "bad";
  const text = dashboardError ? "Bağlantı yok" : !dashboard ? "Kontrol ediliyor" : `${connected}/${total} kaynak bağlı`;
  return (
    <button type="button" className="status-pill" onClick={onClick} title="Veri kaynakları">
      <span className={`status-dot ${tone}`} />
      <span>{text}{!compact && dashboard && <small>{dashboard.poll_seconds || 30} sn'de bir kontrol</small>}</span>
    </button>
  );
}
