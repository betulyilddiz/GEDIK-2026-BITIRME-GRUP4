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

const menu = [
  { path: "", label: "Özet", icon: "home" },
  { path: "deney", label: "Deney", icon: "flask" },
  { path: "sonuc", label: "Sonuç", icon: "target" },
  { path: "karsilastirma", label: "Karşılaştırma", icon: "bars" },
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

  const known = menu.some((item) => item.path === page);
  let content;
  if (page === "" || !known) content = <Home go={go} />;
  else if (page === "deney") content = <Experiment go={go} />;
  else if (page === "sonuc" && parts[2] === "kayitlar") content = <Records go={go} runId={parts[1]} />;
  else if (page === "sonuc" && parts[2] === "ayrinti") content = <ResultsDetail go={go} runId={parts[1]} />;
  else if (page === "sonuc") content = <Results go={go} runId={parts[1]} />;
  else if (page === "karsilastirma" && parts[1] === "ayrinti") content = <CompareDetail go={go} />;
  else if (page === "karsilastirma") content = <Compare go={go} />;
  else if (page === "nasil" && parts[1] === "ayrinti") content = <HowItWorksDetail go={go} />;
  else if (page === "nasil") content = <HowItWorks go={go} />;
  else content = <Assistant go={go} />;

  const live = study.liveEntry;
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="Ana menü">
          {menu.map((item) => (
            <button key={item.path} type="button" className="nav__item" aria-current={(known ? page : "") === item.path ? "page" : undefined}
              onClick={() => go(item.path)}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.path === "deney" && live && <i className="nav__live" title="Deney sürüyor" />}
            </button>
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
