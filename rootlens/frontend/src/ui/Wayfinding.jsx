import { useEffect, useMemo, useRef, useState } from "react";
import { runLabel } from "../lib/labels";
import { crumbsFor, sectionOf, sections } from "../lib/nav";
import { serviceCards } from "../lib/plain";
import { useStudy } from "../state/StudyContext";
import Icon from "./Icon";

/** "Where am I?" — section › page › item, every part but the last is a link. */
export function Breadcrumb({ parts, go }) {
  const serviceKey = parts[0] === "servis" ? new URLSearchParams(location.hash.split("?")[1] || "").get("servis") : null;
  const title = serviceKey ? serviceCards.find((c) => c.key === serviceKey)?.name || serviceKey : null;
  const trail = crumbsFor(parts, title);
  return (
    <nav className="crumbs" aria-label="Bulunduğun yer">
      {trail.map((item, index) => (
        <span key={item.label + index} className="crumbs__item">
          {index > 0 && <Icon name="chevron-right" size={14} />}
          {item.path !== undefined ? <button type="button" className="link-btn" onClick={() => go(item.path)}>{item.label}</button> : <span aria-current="page">{item.label}</span>}
        </span>
      ))}
    </nav>
  );
}

/** One box to jump to a service, an experiment or a section. Press "/" anywhere to start typing. */
export function QuickSearch({ go }) {
  const { runs } = useStudy();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef(null);

  useEffect(() => {
    const onKey = (event) => {
      const typing = /input|textarea|select/i.test(event.target.tagName);
      if (event.key === "/" && !typing) { event.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const items = useMemo(() => {
    const list = [
      ...sections.map((s) => ({ key: "s" + s.path, title: s.label, note: s.hint, path: s.path, kind: "Bölüm" })),
      ...serviceCards.map((c) => ({ key: "v" + c.key, title: c.name, note: c.key, path: "servis?servis=" + c.key, kind: "Servis" })),
      ...(runs || []).filter((r) => r.phase === "complete").slice(0, 60)
        .map((r) => ({ key: "r" + r.id, title: runLabel(r, true), note: new Date(r.started_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" }), path: "analiz/" + r.id, kind: "Deney" })),
    ];
    const q = text.trim().toLocaleLowerCase("tr");
    return (q ? list.filter((i) => (i.title + " " + i.note + " " + i.kind).toLocaleLowerCase("tr").includes(q)) : list.slice(0, 8)).slice(0, 8);
  }, [text, runs]);

  const choose = (item) => { if (!item) return; setOpen(false); setText(""); input.current?.blur(); go(item.path); };
  const onKeyDown = (event) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((i) => Math.min(i + 1, items.length - 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (event.key === "Enter") choose(items[active]);
    else if (event.key === "Escape") { setOpen(false); input.current?.blur(); }
  };

  return (
    <div className="qsearch" role="search">
      <Icon name="search" size={16} />
      <input ref={input} value={text} placeholder="Servis, deney veya sayfa ara   /" aria-label="Ara"
        onChange={(event) => { setText(event.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKeyDown} />
      {open && items.length > 0 && (
        <ul className="qsearch__list" role="listbox">
          {items.map((item, index) => (
            <li key={item.key} role="option" aria-selected={index === active} className={index === active ? "is-active" : ""}
              onMouseDown={(event) => { event.preventDefault(); choose(item); }} onMouseEnter={() => setActive(index)}>
              <span>{item.title}<small>{item.note}</small></span><em>{item.kind}</em>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What this page is for, in one line. */
export function PageHelp({ page }) {
  const section = sectionOf(page);
  return <p className="page-help"><b>Adım {section.step}/5 · {section.name}</b><br />{section.help}</p>;
}

/** The sensible next step, so nobody has to guess where to go. */
export function NextStep({ page, go }) {
  const section = sections.find((s) => s.path === page);
  if (!section) return null;
  return (
    <aside className="next-step" aria-label="Sıradaki adım">
      <span className="faint">Sıradaki adım</span>
      <button type="button" className="btn btn--primary" onClick={() => go(section.next.path)}>{section.next.text} <Icon name="arrow-right" size={16} /></button>
    </aside>
  );
}
