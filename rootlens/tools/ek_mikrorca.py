"""Kök neden için MicroRCA'dan [Wu ve ark., NOMS 2020] esinlenen SADELEŞTİRİLMİŞ temel yöntem (orijinal değildir).

Fikir: arıza dakikasında çağrı grafiği çıkarılır (arayan -> aranan, trace sayısı kenar ağırlığı); her servisin
sapma puanı (12 sinyalin en büyük |z| değeri / 20) kişiselleştirilmiş PageRank'in başlangıç dağılımıdır; rastgele
yürüyüş arayandan arananın yönüne gider (belirtiyi gösteren arayanlardan kaynağa doğru). Servisler PageRank
değerine göre sıralanır. Eğitim gerektirmez, hiçbir parametre test sonuçlarına göre ayarlanmamıştır
(sönüm 0,85, 100 yineleme; MicroRCA'nın kullandığı değerle aynı). Orijinal MicroRCA'daki yanıt süresi
korelasyonuna dayalı kenar ağırlıkları ve ayrı belirti süzgeci YOKTUR; bu yüzden makalede "sadeleştirilmiş
uyarlama" diye anılır.

    rootlens/tools/.venv-modeller/Scripts/python rootlens/tools/ek_mikrorca.py
"""
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import model_karsilastirma as mk  # noqa: E402

CALISMA = HERE / ".modeller_calisma"


def pagerank(services, anomaly, edges, damping=0.85, iters=100):
    idx = {s: i for i, s in enumerate(services)}
    n = len(services)
    p = np.array([anomaly[s] + 1e-6 for s in services], dtype=float)
    p /= p.sum()
    w = np.zeros((n, n))
    for e in edges:
        if e["caller"] in idx and e["callee"] in idx:
            w[idx[e["caller"]], idx[e["callee"]]] += e["traces"]
    out = w.sum(1, keepdims=True)
    trans = np.where(out > 0, w / np.where(out > 0, out, 1), p[None, :])  # sonu olan düğüm: kişiselleştirme dağılımına dön
    r = p.copy()
    for _ in range(iters):
        r = (1 - damping) * p + damping * (r @ trans)
    return dict(zip(services, r))


def main():
    runs = json.load(open(CALISMA / "model_veri.json", encoding="utf-8"))["runs"]
    mk.deviation_features(runs)
    mk.graph_features(runs)
    z_names = [n + "|z" for n in mk.SIGNALS]
    preds = {r["id"]: {} for r in runs}
    ranks = {r["id"]: {} for r in runs}
    for run in runs:
        for w in run["references"] + run["observed"]:
            w["_common"] = all(w["scores"].get(m) is not None for m in mk.EXISTING) if "scores" in w else False
        p, q = {}, {}
        by_min = {}
        for w in run["observed"]:
            by_min.setdefault(w["window_start"], []).append(w)
            p[id(w)] = 0.0
        edges_of = {b["window_start"]: b["edges"] for b in run["buckets"]}
        for ws, windows in by_min.items():
            services = [w["service"] for w in windows]
            anomaly = {w["service"]: max(abs(w["_f"][n]) for n in z_names) / 20.0 for w in windows}
            pr = pagerank(services, anomaly, edges_of.get(ws, []))
            for w in windows:
                q[id(w)] = float(pr[w["service"]])
        preds[run["id"]]["mrca"] = p
        ranks[run["id"]]["mrca"] = q
    res, per_run = mk.evaluate(runs, preds, ranks, "mrca")
    out = {"pooled": {"mrca": {k: res[k] for k in ("root_minutes", "top1", "top3")}},
           "per_run": {rid: {"mrca": {k: v[k] for k in ("top1", "root_minutes", "top1_hits", "top3_hits", "minutes")}} for rid, v in per_run.items()}}
    json.dump(out, open(CALISMA / "ek_mikrorca_sonuclari.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"MicroRCA-esinli (sadeleştirilmiş): Top-1 {res['top1'] * 100:.1f}  Top-3 {res['top3'] * 100:.1f}  ({res['root_minutes']} kök dakika)")


if __name__ == "__main__":
    main()
