import { memo } from "react";

const NW = 168, NH = 38, COLW = 230, ROWH = 54, PAD = 16;
const tone = { normal: "var(--good)", "hata var": "var(--bad)", "veri yok": "var(--none)" };

/** Longest-path depth, ignoring edges that would close a loop. Callers sit left of the services they call. */
function place(nodes, edges) {
  const depth = new Map(nodes.map((n) => [n.name, 0]));
  for (let pass = 0; pass < nodes.length; pass += 1) {
    let changed = false;
    for (const e of edges) {
      if (depth.get(e.to) < depth.get(e.from) + 1 && depth.get(e.from) + 1 < nodes.length) { depth.set(e.to, depth.get(e.from) + 1); changed = true; }
    }
    if (!changed) break;
  }
  const columns = [];
  [...nodes].sort((a, b) => a.name.localeCompare(b.name)).forEach((n) => { (columns[depth.get(n.name)] ||= []).push(n.name); });
  const rows = Math.max(1, ...columns.filter(Boolean).map((c) => c.length));
  const pos = {};
  columns.forEach((column, c) => (column || []).forEach((name, r) => {
    pos[name] = { x: PAD + c * COLW, y: PAD + ((rows - column.length) * ROWH) / 2 + r * ROWH };
  }));
  return { pos, width: PAD * 2 + columns.length * COLW - (COLW - NW), height: PAD * 2 + rows * ROWH - (ROWH - NH) };
}

/** The real call graph from Jaeger. Arrow: caller → called service. Click a service to open its data. */
export default memo(function DependencyMap({ nodes, edges, onPick, selected }) {
  const { pos, width, height } = place(nodes, edges);
  const peak = Math.max(1, ...edges.map((e) => e.calls));
  return (
    <div className="depmap" role="img" aria-label="Servis bağımlılık haritası">
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", maxWidth: width, minWidth: 560 }}>
        <defs><marker id="dep-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8z" fill="var(--border-strong)" /></marker></defs>
        {edges.map((e) => {
          const a = pos[e.from], b = pos[e.to];
          if (!a || !b) return null;
          const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2;
          const forward = x2 > x1;
          const mid = forward ? (x1 + x2) / 2 : x1 + 40;
          const d = forward ? `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2 - 2} ${y2}` : `M${x1} ${y1} C${x1 + 60} ${y1 - 30} ${x2 - 60} ${y2 - 30} ${x2 - 2} ${y2}`;
          const hot = selected && (e.from === selected || e.to === selected);
          return <path key={e.from + e.to} d={d} fill="none" stroke={hot ? "var(--accent)" : "var(--border-strong)"} strokeWidth={0.8 + (e.calls / peak) * 2.2} opacity={selected && !hot ? 0.25 : 0.85} markerEnd="url(#dep-arrow)"><title>{`${e.from} → ${e.to}: ${e.calls} çağrı`}</title></path>;
        })}
        {nodes.map((n) => {
          const p = pos[n.name];
          return (
            <g key={n.name} transform={`translate(${p.x} ${p.y})`} className={"depmap__node" + (selected === n.name ? " is-selected" : "")} tabIndex={0} role="button"
              onClick={() => onPick?.(n.name)} onKeyDown={(event) => { if (event.key === "Enter") onPick?.(n.name); }}>
              <rect width={NW} height={NH} rx="8" />
              <circle cx="16" cy={NH / 2} r="5" fill={tone[n.state] || "var(--none)"} />
              <text x="30" y={NH / 2 + 4.5}>{n.name}</text>
              <title>{`${n.name} · ${n.state}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
});
