"""Log metni bulunan 20 deneyde metrik / log / trace / üçü birlikte AYNI pencereler üzerinde karşılaştırma (Gemini eleştirisi).
Girdi: model_sonuclari_genis.json (pencere puanları; puan > 0.5 = alarm), model_veri.json (etiketler).
Ana çalışmada kaynaklara göre pencere sayısı farklıydı (metrik 328, log 312, trace 248); burada yalnız dördünde de
puanı olan pencereler kullanılır. Hiçbir model yeniden eğitilmez. Çıktı: ek_ayni_pencere_sonuclari.json"""
import json, os
import numpy as np
H = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".modeller_calisma")
g = json.load(open(os.path.join(H, "model_sonuclari_genis.json"), encoding="utf-8"))
v = json.load(open(os.path.join(H, "model_veri.json"), encoding="utf-8"))["runs"]
label = {}
for r in v:
    for w in r["observed"]:
        if w["expected"] in ("normal", "anomaly"):
            label[(r["id"], w["service"], w["window_start"])] = w["expected"] == "anomaly"
text_ids = {r["id"] for r in v if r["has_log_text"]}
SRC = ["metric", "log", "trace", "all"]
out, check = {}, {}
for m in ["svm", "rf", "xgb", "lstm", "ens"]:
    sc = {s: {} for s in SRC}
    for rid in text_ids:
        pr = g["per_run"][rid]
        for s in SRC:
            for svc, ws, p, _ in pr.get(f"{m}_{s}", {}).get("scores", []):
                if (rid, svc, ws) in label:
                    sc[s][(rid, svc, ws)] = p
    common = set.intersection(*[set(sc[s]) for s in SRC])
    out[m] = {"pencere": len(common), "ariza": int(sum(label[k] for k in common))}
    for s in SRC:
        tp = sum(1 for k in common if label[k] and sc[s][k] > 0.5)
        fp = sum(1 for k in common if not label[k] and sc[s][k] > 0.5)
        fn = sum(1 for k in common if label[k] and sc[s][k] <= 0.5)
        tn = len(common) - tp - fp - fn
        d = 2 * tp + fp + fn
        out[m][s] = {"f1": 2 * tp / d if d else 0.0, "recall": tp / (tp + fn) if tp + fn else 0.0,
                     "far": fp / (fp + tn) if fp + tn else 0.0, "tp": tp, "fp": fp, "fn": fn, "tn": tn}
    # yeniden üretim kontrolü: tüm 'all' pencereleri için F1 (kaydedilen text_subset ile aynı olmalı)
    k = set(sc["all"]); tp = sum(1 for x in k if label[x] and sc["all"][x] > 0.5); fp = sum(1 for x in k if not label[x] and sc["all"][x] > 0.5)
    fn = sum(1 for x in k if label[x] and sc["all"][x] <= 0.5)
    check[m] = (round(2 * tp / (2 * tp + fp + fn) * 100, 1), round(g["text_subset"][f"{m}_all"]["f1"] * 100, 1))
json.dump({"sonuc": out, "kontrol": check}, open(os.path.join(H, "ek_ayni_pencere_sonuclari.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("kontrol (hesaplanan, kayitli):", check)
for m, r in out.items():
    print(m, r["pencere"], r["ariza"], {s: round(r[s]["f1"] * 100, 1) for s in SRC})
