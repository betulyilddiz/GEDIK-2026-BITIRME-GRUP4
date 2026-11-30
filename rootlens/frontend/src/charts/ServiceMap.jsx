import { memo } from "react";
import { signalValue } from "../lib/format";
import { serviceName } from "../lib/labels";

const NW = 210, NH = 104, COL = NW + 48, ROW = NH + 18, PAD = 20;

const sourceTags = { Prometheus: "Sayılar", OpenSearch: "Kayıtlar", Jaeger: "İzler" };
const stateText = { root_candidate: "Arızanın kaynağı", affected: "Etkilenen", anomalous: "Tuhaflık var" };
const plainState = { anomaly: "Tuhaf", normal: "Normal", missing: "Veri yetersiz", absent: "Ölçüm yok" };

function visual(node) {
  if (node.role === "root_candidate") return { tone: "bad", text: stateText.root_candidate };
  if (node.role === "affected") return { tone: "serious", text: stateText.affected };
  if (node.state === "anomaly") return { tone: "mid", text: stateText.anomalous };
  if (node.state === "normal") return { tone: "good", text: plainState.normal };
  return { tone: "none", text: plainState[node.state] || "Ölçüm yok" };
}

/** One short line: the strongest strange signal, or why there is none. */
function finding(node) {
  if (node.top) {
    const text = `${node.top.signal} ${signalValue(node.top.signal, node.top.value)}`;
    return { text: text.length > 30 ? text.slice(0, 29) + "…" : text, strange: true,
      full: `${node.top.signal}: ${signalValue(node.top.signal, node.top.value)} (normal sınırı ${signalValue(node.top.signal, node.top.threshold)})` };
  }
  if (node.state === "normal") return { text: "Ölçümler normal", strange: false };
  if (node.state === "anomaly") return { text: "Ölçümlerin birleşimi saptı", strange: true };
  return { text: node.sources?.some((s) => s.present) ? "Karar için veri az" : "Bu dakika veri yok", strange: false };
}

/** Callers on the left, the services they call to the right; services with no calls sit in the last column. */
function layout(nodes, edges) {
  const ids = nodes.map((n) => n.id);
  const linked = new Set(edges.flatMap((e) => [e.caller, e.callee]));
  const incoming = new Map(ids.map((id) => [id, 0]));
  edges.forEach((e) => incoming.set(e.callee, (incoming.get(e.callee) || 0) + 1));
  const depth = new Map();
  const queue = ids.filter((id) => linked.has(id) && incoming.get(id) === 0);
  queue.forEach((id) => depth.set(id, 0));
  while (queue.length) {
    const id = queue.shift();
    for (const edge of edges) {
      if (edge.caller !== id) continue;
      const next = depth.get(id) + 1;
      if (next < ids.length && (!depth.has(edge.callee) || depth.get(edge.callee) < next)) {
        depth.set(edge.callee, next);
        queue.push(edge.callee);
      }
    }
  }
  ids.forEach((id) => { if (linked.has(id) && !depth.has(id)) depth.set(id, 0); });
  const deepest = Math.max(-1, ...depth.values());
  ids.forEach((id) => { if (!linked.has(id)) depth.set(id, deepest + 1); });
  const columns = [];
  ids.forEach((id) => { (columns[depth.get(id)] ||= []).push(id); });
  const filled = columns.filter(Boolean);
  const rows = Math.max(...filled.map((c) => c.length));
  const pos = {};
  filled.forEach((column, c) => column.forEach((id, r) => {
    pos[id] = { x: PAD + c * COL + NW / 2, y: PAD + ((rows - column.length) * ROW) / 2 + r * ROW + NH / 2 };
  }));
  return { pos, width: PAD * 2 + (filled.length - 1) * COL + NW, height: PAD * 2 + (rows - 1) * ROW + NH };
}

function ServiceMap({ nodes, edges, onNode, label = "Servis haritası" }) {
  if (!nodes.length) return null;
  const { pos, width, height } = layout(nodes, edges);
  return (
    <figure className="smap">
      <div className="smap__scroll">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}
          style={{ width: "100%", maxWidth: width, minWidth: Math.min(width, 720), height: "auto" }}>
          <defs>
            <marker id="smap-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="var(--axis)" />
            </marker>
          </defs>
          {edges.map((edge) => {
            const a = pos[edge.caller], b = pos[edge.callee];
            if (!a || !b) return null;
            const forward = b.x > a.x;
            const x1 = forward ? a.x + NW / 2 : a.x, y1 = forward ? a.y : a.y - NH / 2;
            const x2 = forward ? b.x - NW / 2 - 2 : b.x, y2 = forward ? b.y : b.y - NH / 2 - 2;
            const d = forward
              ? `M${x1},${y1} C${x1 + 30},${y1} ${x2 - 30},${y2} ${x2},${y2}`
              : `M${x1},${y1} C${x1},${y1 - 44} ${x2},${y2 - 44} ${x2},${y2}`;
            // Label near the callee end so labels of calls fanning out from one service do not stack up.
            const t = 0.72, u = 1 - t;
            const mx = forward ? u ** 3 * x1 + 3 * u * u * t * (x1 + 30) + 3 * u * t * t * (x2 - 30) + t ** 3 * x2 : (x1 + x2) / 2;
            const my = forward ? u ** 3 * y1 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y2 : Math.min(y1, y2) - 33;
            const tag = `${edge.traces} iz`;
            return (
              <g key={edge.caller + ">" + edge.callee}>
                <title>{`${serviceName(edge.caller)} → ${serviceName(edge.callee)}: bu dakikada ${edge.traces} çağrı izi`}</title>
                <path d={d} className="smap__edge" markerEnd="url(#smap-arrow)" />
                <path d={d} className="smap__flow" />
                <rect x={mx - tag.length * 3.3 - 5} y={my - 8} width={tag.length * 6.6 + 10} height="16" rx="8" className="smap__edge-tag" />
                <text x={mx} y={my + 4} textAnchor="middle" className="smap__edge-text">{tag}</text>
              </g>
            );
          })}
          {nodes.map((node, i) => {
            const p = pos[node.id];
            const v = visual(node);
            const f = finding(node);
            const open = () => onNode?.(node.id);
            return (
              <g key={node.id} className={`smap__node tone-${v.tone}`} transform={`translate(${p.x - NW / 2},${p.y - NH / 2})`}
                style={{ "--i": i }} role={onNode ? "button" : undefined} tabIndex={onNode ? 0 : undefined}
                aria-label={`${serviceName(node.id)}: ${v.text}. ${f.full || f.text}`} onClick={open}
                onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } }}>
                <title>{`${serviceName(node.id)} · ${v.text}${f.full ? "\n" + f.full : ""}`}</title>
                {v.tone === "bad" && <rect className="smap__pulse" width={NW} height={NH} rx="14" />}
                <rect className="smap__box" width={NW} height={NH} rx="14" />
                <circle cx="16" cy="18" r="5" className="smap__dot" />
                <text x="28" y="23" className="smap__name">{serviceName(node.id).slice(0, 22)}</text>
                <text x="28" y="40" className={`smap__state tone-text-${v.tone}`}>{v.text}</text>
                {(node.sources || []).map((s, k) => (
                  <g key={s.key} transform={`translate(${12 + k * 64},52)`} className={`smap__src ${!s.present ? "is-missing" : s.strange ? "is-strange" : "is-ok"}`}>
                    <rect width="60" height="20" rx="10" />
                    <text x="30" y="14" textAnchor="middle">{sourceTags[s.key]}</text>
                  </g>
                ))}
                <text x="12" y="92" className={"smap__finding" + (f.strange ? " is-strange" : "")}>{f.strange ? "▲ " : ""}{f.text}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="smap__legend">
        <ul className="legend legend--row">
          <li><i className="legend__dot tone-bad" />Arızanın kaynağı</li>
          <li><i className="legend__dot tone-serious" />Etkilenen</li>
          <li><i className="legend__dot tone-mid" />Tuhaflık var</li>
          <li><i className="legend__dot tone-good" />Normal</li>
          <li><i className="legend__arrow" />Çağırır (iz sayısı)</li>
        </ul>
        <ul className="legend legend--row">
          <li>Gelen veri:</li>
          <li><i className="smap__pill is-ok" />normal</li>
          <li><i className="smap__pill is-strange" />tuhaflık gösterdi</li>
          <li><i className="smap__pill is-missing" />gelmedi</li>
        </ul>
      </div>
    </figure>
  );
}

export default memo(ServiceMap);
