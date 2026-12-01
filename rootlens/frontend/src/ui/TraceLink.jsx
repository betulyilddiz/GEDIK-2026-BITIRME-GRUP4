import { useEffect, useState } from "react";
import { api } from "../api";
import { Waterfall } from "../pages/LivePanel";
import { useModal } from "./Modal";

function TraceView({ id }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    api.trace(id).then((trace) => alive && setState({ trace })).catch((error) => alive && setState({ error }));
    return () => { alive = false; };
  }, [id]);
  if (state.loading) return <p className="faint">Okunuyor…</p>;
  if (state.error) {
    return (
      <div className="stack">
        <p className="plain-sentence">{state.error.status === 404 ? "Bu iz artık Jaeger'da yok ve RootLens da saklamamış. Jaeger izleri yalnız bellekte tutar, yeni izler gelince eskilerini siler; RootLens yeni deneylerde izleri saklıyor." : state.error.message}</p>
        <p className="faint num">İz no: {id}</p>
      </div>
    );
  }
  if (state.trace.found === false) return <div className="stack"><p className="plain-sentence">{state.trace.message}</p><p className="faint num">İz no: {id}</p></div>;
  return <>{state.trace.source === "saved" && <p className="faint">Asıl iz kaydı silinmiş; RootLens’in deney sırasında sakladığı kopya gösteriliyor.</p>}
    {state.trace.source === "recorded" && <p className="faint">Asıl iz kaydı silinmiş. RootLens’in deney sırasında kaydettiği adımlar gösteriliyor; kaydedilmemiş adımlar eksik olabilir.</p>}<Waterfall trace={state.trace} /></>;
}

/** Opens the real trace in the side panel; if neither Jaeger nor RootLens still has it, the panel says so instead of a dead page. */
export function useOpenTrace() {
  const { openModal } = useModal();
  return (id) => openModal({ title: `Çağrı izi ${id.slice(0, 8)}`, icon: "route", side: true, content: <TraceView id={id} /> });
}

export default function TraceLink({ id, children }) {
  const open = useOpenTrace();
  return <button type="button" className="link-btn" onClick={() => open(id)}>{children || id}</button>;
}
