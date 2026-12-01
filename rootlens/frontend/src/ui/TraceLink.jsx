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
        <p className="plain-sentence">{state.error.status === 404 ? "Bu iz artık Jaeger'da yok. Jaeger izleri yalnız bellekte tutar, yeni izler gelince eskilerini siler." : state.error.message}</p>
        <p className="faint num">İz no: {id}</p>
      </div>
    );
  }
  return <Waterfall trace={state.trace} />;
}

/** A trace number that opens the real trace inside RootLens; if Jaeger has already dropped it, it says so instead of a dead page. */
export default function TraceLink({ id, children }) {
  const { openModal } = useModal();
  return (
    <button type="button" className="link-btn" onClick={() => openModal({ title: `İz ${id.slice(0, 8)}`, icon: "route", wide: true, content: <TraceView id={id} /> })}>
      {children || id}
    </button>
  );
}
