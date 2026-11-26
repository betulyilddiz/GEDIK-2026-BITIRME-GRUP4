"""Read-only browser smoke test of the running RootLens dashboard.

It never starts, stops or changes an experiment and never touches fault flags.
Requirements (once):  python -m pip install playwright==1.48.0 && python -m playwright install chromium
Run (RootLens open on :5173 and :8002):  python rootlens/tests/ui_smoke.py [screenshot-folder]
Exit code 0 = all checks passed.
"""
import json
import re
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "ui-smoke")
OUT.mkdir(parents=True, exist_ok=True)
API, UI = "http://localhost:8002", "http://localhost:5173"
failures, errors, failed_requests = [], [], []


def check(name, condition, detail=""):
    print(("OK   " if condition else "FAIL ") + name + (f" · {detail}" if detail else ""))
    if not condition:
        failures.append(name)


runs = json.load(urllib.request.urlopen(API + "/study/runs"))
finished = [run for run in runs if run["phase"] == "complete" and run["service"] != "normal"]
check("en az bir tamamlanmış arıza deneyi var", bool(finished))

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("requestfailed", lambda r: failed_requests.append(f"{r.method} {r.url}"))
    page.goto(UI, wait_until="networkidle")
    check("sayfa başlığı", "RootLens" in page.title(), page.title())
    page.wait_for_timeout(2000)
    for label in ("Deney", "Sonuçlar", "Analiz asistanı", "Kaynak durumu"):
        check(f"menüde '{label}'", page.get_by_role("button", name=label, exact=True).count() == 1)
    check("teknik 'Bağlantı ayarları' menüde yok", page.get_by_role("button", name="Bağlantı ayarları").count() == 0)
    options = page.locator(".platform-history-list button").count()
    check("iptal edilmiş deneyler listede yok", "Deney durduruldu" not in page.locator(".platform-history-list").inner_text() if options else True)
    page.screenshot(path=str(OUT / "1_deney.png"), full_page=True)

    if finished:
        run = finished[0]
        page.get_by_role("button", name="Sonuçlar", exact=True).click()
        page.locator(".platform-context select").select_option(run["id"])
        page.get_by_text(re.compile("İlk incelenecek servis|kök neden adayı üretilemedi")).first.wait_for(timeout=20000)
        check("sonuç başlığı", True, page.locator(".study-verdict h3").inner_text())
        check("başarı kartları", page.locator(".success-cards summary").count() == 5)
        check("anomali skor grafiği", page.locator("figure.score-chart svg").count() == 1)
        check("rol rozeti", page.locator(".study-role").count() >= 1)
        check("karşılaştırma tablosu açık ve üstte", page.locator("details.study-comparison[open]").count() == 1)
        check("açıklayıcı etiket sözlüğü", page.get_by_text("Kök neden adayı:").count() >= 1)
        check("kaldırılan teknik bölümler yok", page.get_by_text("Servis ölçümleri ·").count() == 0 and page.locator("summary", has_text="Ölçüm kayıtları").count() == 0)
        page.locator("label:has-text('Analiz yöntemi') select").select_option("Fused")
        page.screenshot(path=str(OUT / "2_sonuc.png"), full_page=True)

        page.get_by_role("button", name="Kaynak durumu", exact=True).click()
        page.wait_for_timeout(1000)
        check("kaynak durumu sayfası", page.get_by_text("Telemetriyi tek ekranda izle").count() == 1)

        page.get_by_role("button", name="Analiz asistanı", exact=True).click()
        page.wait_for_timeout(1000)
        footnote = page.locator(".chat-footnote").inner_text()
        check("asistan seçimi korudu (Birleşik)", "Birleşik" in footnote, footnote)
        page.screenshot(path=str(OUT / "3_asistan.png"), full_page=True)

    page.set_viewport_size({"width": 390, "height": 844})
    page.get_by_role("button", name="Deney", exact=True).click()
    page.wait_for_timeout(800)
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check("390 px mobilde yatay taşma yok", overflow <= 0, f"{overflow} px")
    page.screenshot(path=str(OUT / "4_mobil.png"), full_page=True)

    # Error state: block the analyzer API in this browser only (the real service keeps running).
    broken = browser.new_page(viewport={"width": 1280, "height": 900})
    broken.route("http://localhost:8002/**", lambda route: route.abort())
    broken.goto(UI, wait_until="domcontentloaded")
    try:
        broken.get_by_text("Analiz servisine ulaşılamıyor").first.wait_for(timeout=20000)
        check("API kesilince anlaşılır hata mesajı", True)
    except Exception:
        check("API kesilince anlaşılır hata mesajı", False)
    broken.screenshot(path=str(OUT / "5_hata_durumu.png"), full_page=True)
    browser.close()

check("tarayıcı konsol hatası yok", not errors, "; ".join(errors[:3]))
check("başarısız ağ isteği yok", not failed_requests, "; ".join(failed_requests[:3]))
print(f"\n{len(failures)} başarısız kontrol" if failures else "\nTüm arayüz kontrolleri geçti.")
sys.exit(1 if failures else 0)
