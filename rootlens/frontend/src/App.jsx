import { useEffect } from "react";
import { useHashRoute } from "./hooks/useHashRoute";
import { services } from "./lib/labels";
import { StudyProvider, useStudy } from "./state/StudyContext";
import { Banner } from "./ui";
import Icon from "./ui/Icon";
import { sections, sectionOf, isMainPage } from "./lib/nav";
import { Breadcrumb, NextStep, PageHelp, QuickSearch } from "./ui/Wayfinding";
import { ModalProvider, useModal } from "./ui/Modal";
import Compare from "./pages/Compare";
import Analiz from "./pages/Analiz";
import Basari from "./pages/Basari";
import Home from "./pages/Home";
import Sistem from "./pages/Sistem";
import LogExplorer from "./pages/LogExplorer";
import CompareDetail from "./pages/CompareDetail";
import Experiment from "./pages/Experiment";
import Deneyler from "./pages/Deneyler";
import Records from "./pages/Records";
import Results from "./pages/Results";
import ResultsDetail from "./pages/ResultsDetail";
import Services from "./pages/Services";


export default function App() {
  return (
    <StudyProvider>
      <ModalProvider>
        <Shell />
      </ModalProvider>
    </StudyProvider>
  );
}

// Four places, in the order a developer uses them: the system, a fault experiment, the analysis, the success numbers.
const menu = sections;

function Shell() {
  const { parts, page, go, hash } = useHashRoute();
  const study = useStudy();
  const { closeModal, modal } = useModal();
  // Leaving a page closes any popup that belonged to it.
  useEffect(() => { if (modal) closeModal(); }, [parts.join("/")]); // eslint-disable-line react-hooks/exhaustive-deps

  let content;
  if (page === "sonuc" && parts[2] === "kayitlar") content = <Records go={go} runId={parts[1]} />;
  else if (page === "sonuc" && parts[2] === "ayrinti") content = <ResultsDetail go={go} runId={parts[1]} />;
  else if (page === "sonuc") content = <Results go={go} runId={parts[1]} />;
  else if (page === "karsilastirma" && parts[1] === "ayrinti") content = <CompareDetail go={go} />;
  else if (page === "karsilastirma") content = <Compare go={go} />;
  else if (page === "servisler") content = <Services go={go} />;
  else if (page === "deney" && parts[1] === "yeni") content = <Experiment go={go} />;
  else if (page === "deney") content = <Deneyler go={go} runId={parts[1]} />;
  else if (page === "loglar") content = <LogExplorer go={go} />;
  else if (page === "servis") content = <Home go={go} />;
  else if (page === "analiz") content = <Analiz go={go} runId={parts[1]} />;
  else if (page === "basari") content = <Basari go={go} />;
  else content = <Sistem go={go} />;

  const active = sectionOf(page).path;
  const live = study.liveEntry;
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="Ana menü">
          {menu.map((item) => (
            <button key={item.path} type="button" className="nav__item" aria-current={active === item.path ? "page" : undefined} onClick={() => go(item.path)}>
              <Icon name={item.icon} />
              <span className="nav__num" aria-hidden="true">{item.step}</span><span className="nav__text"><span className="nav__full">{item.label}</span><span className="nav__short">{item.short}</span></span>
              {item.path === "deney" && live && <i className="nav__live" title="Deney sürüyor" />}
            </button>
          ))}
        </nav>
        <div className="sidebar__foot"><SourcePill /></div>
      </aside>
      <main className="main">
        <div className="main__inner">
          <div className="mobile-top"><Brand /><SourcePill /></div>
          {study.connectionIssue && <Banner tone="bad">{study.connectionIssue}</Banner>}
          {live && !(page === "deney" && parts[1] === "yeni") && (
            <Banner tone="accent" icon="pulse" action={<button type="button" className="link-btn" onClick={() => go("deney/yeni")}>Deneye dön <Icon name="arrow-right" size={14} /></button>}>
              “{services[live.service] || live.service}” deneniyor
            </Banner>
          )}
          <div className="topbar"><Breadcrumb parts={parts} go={go} /><QuickSearch go={go} /></div>
          {isMainPage(page) && <PageHelp page={page} />}
          <div className="page stack" key={hash || "/"}>{content}</div>
          {isMainPage(page) && <NextStep page={page} go={go} />}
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

function SourcePill() {
  const { dashboard, dashboardError } = useStudy();
  const sources = dashboard?.sources || [];
  const connected = sources.filter((s) => s.status === "connected").length;
  const total = sources.length || 3;
  const tone = dashboardError ? "bad" : !dashboard ? "none" : connected === total ? "good" : connected ? "mid" : "bad";
  const text = dashboardError ? "Bağlantı yok" : !dashboard ? "Kontrol ediliyor" : `${connected}/${total} kaynak bağlı`;
  return (
    <div className="status-pill" title="Veri kaynakları (Prometheus, OpenSearch, Jaeger)">
      <span className={`status-dot ${tone}`} />
      <span>{text}</span>
    </div>
  );
}
