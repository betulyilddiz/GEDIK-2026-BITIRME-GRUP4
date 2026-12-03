"""Read-only browser check of the running RootLens panel, with the real system (no mock data).

It never starts, stops or changes an experiment, never touches fault flags and never asks the assistant:
every non-GET request from the page is refused inside the test browser.
Requirements (once):  python -m pip install playwright && python -m playwright install chromium
Run (RootLens open on :5173 and :8002):  python rootlens/tests/ui_smoke.py [screenshot-folder]
Without the bundled Chromium, use an installed browser:  set ROOTLENS_BROWSER=msedge  (or chrome)
Exit code 0 = all checks passed.
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "ui-smoke")
OUT.mkdir(parents=True, exist_ok=True)
API = os.environ.get("ROOTLENS_API", "http://localhost:8002")
UI = os.environ.get("ROOTLENS_UI", "http://localhost:5173")
CHANNEL = os.environ.get("ROOTLENS_BROWSER") or None
failures, errors, blocked = [], [], []


OLD_MODELS = ("One-Class SVM", "LOF", "Autoencoder", "KNN", "Isolation Forest", "Hibrit", "RoBERTa")
METHODS = ("SVM", "Random Forest", "XGBoost", "LSTM", "Ensemble")
SOURCES = ("Metrik", "Log", "Trace", "Üçü birlikte")

def check(name, ok, detail=""):
    print(("OK   " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""))
    if not ok:
        failures.append(name)


def refuse_writes(route):
    if route.request.method != "GET":
        blocked.append(route.request.url)
        return route.fulfill(status=409, json={"detail": "ui_smoke: yazma isteği engellendi"})
    return route.continue_()


runs = json.load(urllib.request.urlopen(API + "/study/runs", timeout=60))
done = [r for r in runs if r["phase"] == "complete" and r["service"] != "normal"]
payment = next((r for r in done if r["service"] == "payment" and r.get("fault_variant") == "100%"), None)
live_now = any(r["phase"] in ("baseline", "ready", "fault") for r in runs)
check("en az bir tamamlanmış arıza deneyi var", bool(done))

with sync_playwright() as p:
    browser = p.chromium.launch(channel=CHANNEL)
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.route("**/*", refuse_writes)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("response", lambda r: errors.append(f"HTTP {r.status} {r.url[:100]}") if r.status >= 500 else None)

    def modal_opens(name):
        page.wait_for_selector("dialog.modal[open] .modal__body", timeout=15000)
        ok = page.locator("dialog.modal[open] .modal__body").inner_text().strip() != ""
        page.keyboard.press("Escape")
        page.wait_for_selector("dialog.modal[open]", state="detached", timeout=5000)
        check(name, ok)

    # ---------- Özet
    page.goto(UI + "/")
    page.wait_for_selector("text=Son geçerli deney", timeout=30000)
    page.wait_for_selector(".overview-chart", timeout=60000)
    overview = page.locator(".overview-charts").inner_text()
    check("özet · dört ölçü grafiği, her birinde 5 yöntem x 4 veri türü; eski modeller yok", page.locator(".overview-chart").count() == 4
          and all(page.locator(".overview-chart").nth(k).locator(".gbars__group").count() == 5 and page.locator(".overview-chart").nth(k).locator(".gbars__row").count() == 20 for k in range(4))
          and all(t in overview for t in METHODS + SOURCES) and not any(t in overview for t in OLD_MODELS))
    check("menü · 6 ana sayfa (Log dosyaları Sonuç → Kayıtlar içinde)", page.locator(".nav__item").count() == 6)
    check("menü · alt sekmeler (Sonuç: Ham veriler; Karşılaştırma: Senaryo, Veri kaynakları) ve Yardım grubu",
          page.locator(".nav__sub").count() == 3 and page.locator(".nav__group", has_text="Yardım").count() == 1)
    page.wait_for_selector(".status-pill >> text=kaynak bağlı", timeout=30000)
    page.locator(".nav__sub", has_text="Ham veriler").click()
    page.wait_for_selector("h1:has-text('Ham veriler')", timeout=20000)
    check("menü · 'Ham veriler' alt sekmesi seçili deneyin kayıtlarını açıyor", "/kayitlar" in page.url)
    page.goto(UI + "/")
    page.wait_for_selector("text=Son geçerli deney", timeout=30000)
    check("menü · 3/3 kaynak bağlı", "3/3" in page.locator(".status-pill").first.inner_text())
    check("özet · başlık 'Proje özeti'", page.get_by_role("heading", name="Proje özeti").count() == 1)
    check("özet · model karnesi yok (Karşılaştırma'da)", page.get_by_text("Model karnesi").count() == 0)
    check("özet · veri yolculuğu yok (Nasıl çalışır?'da)", page.get_by_text("Veri yolculuğu").count() == 0)
    buttons = page.get_by_role("button", name="Yeni deney başlat").count() + page.get_by_role("button", name="Çalışan deneyi aç").count()
    check("özet · deney için tek ana düğme", buttons == 1, str(buttons))
    check("özet · aynı işi yapan bildirim yok", page.get_by_text("arka planda sürüyor").count() == 0)
    page.screenshot(path=str(OUT / "1_ozet.png"))

    # Özet -> "Sonucu aç" once: answer and evidence together
    page.get_by_text("Sonucu aç").first.click()
    page.wait_for_selector("text=Sonuç ve kanıt", timeout=30000)
    page.wait_for_function("!document.body.innerText.includes('Okunuyor…')", timeout=30000)
    card = page.locator(".card", has_text="Sonuç ve kanıt").first
    text = card.inner_text()
    check("sonuç · tek tıkla 'Sonuç ve kanıt' kartı", "/sonuc/" in page.url)
    check("sonuç · model hangi servisi işaretledi", "MODEL ŞU SERVİSİ İŞARETLEDİ" in text.upper() or "EŞİT PUANLI" in text.upper(), text[:80])
    check("sonuç · doğru mu yanlış mı", any(w in text for w in ("Doğru bildi", "Yanlış servis", "Kararsız", "Belirsiz", "Eşit")), text[:120])
    check("sonuç · destekleyen gerçek ölçüm satırı", "DESTEKLEYEN GERÇEK ÖLÇÜM" in text.upper())
    card.get_by_role("button", name="Puan hesabı").click()
    page.wait_for_selector("dialog.modal[open] .modal__body", timeout=15000)
    check("sonuç · servis penceresinde 'servisinin logları' düğmesi", page.locator("dialog.modal[open]").get_by_role("button", name="servisinin logları").count() == 1)
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.modal[open]", state="detached", timeout=5000)

    if payment:
        page.goto(f"{UI}/#/sonuc/{payment['id']}")
        page.wait_for_selector("text=Sonuç ve kanıt", timeout=30000)
        page.wait_for_function("document.body.innerText.includes('hatalı çağrı oranı') || document.body.innerText.includes('güçlü ölçüm')", timeout=30000)
        check("sonuç · %100 ödeme: hatalı çağrı oranı normal ve arıza değerleriyle", page.get_by_text("hatalı çağrı oranı normalde").count() == 1)
    reports = page.locator("table.model-report")
    report = reports.first
    check("sonuç · tek model raporu: Precision, Recall, F1, karmaşıklık matrisi", reports.count() == 1 and all(t in report.inner_text() for t in ("Precision", "Recall", "F1", "TP", "FN", "FP", "TN")), str(reports.count()))
    check("sonuç · model raporunda 5 yöntem, her biri veri türlerine göre; eski modeller yok", report.locator("tr.model-report__group").count() == 5 and all(t.upper() in report.inner_text().upper() for t in METHODS + ("Metrik", "Trace", "Üçü birlikte")) and not any(t in report.inner_text() for t in OLD_MODELS))
    check("sonuç · model seçici 5 yöntem x 4 veri türü, varsayılan XGBoost · Üçü birlikte", page.locator(".model-picker select").count() == 1 and page.locator(".model-picker select").input_value() == "xgb_all"
          and page.locator(".model-picker select optgroup").count() == 5 and page.locator(".model-picker select option").count() == 20)
    report.locator("tr.is-click").first.click()
    page.wait_for_selector("dialog.modal[open] table.cm", timeout=15000)
    check("sonuç · model satırı karmaşıklık matrisini açıyor", page.locator("dialog.modal[open] table.cm").count() == 1)
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.modal[open]", state="detached", timeout=5000)
    body = page.locator("main").inner_text()
    check("sonuç · servis haritası ve zaman çizelgesi; tekrar eden şema ve alarm halkası yok", all(t in body for t in ("Servis haritası", "Zaman çizelgesi")) and "Bu sonuç nereden geldi?" not in body and "Alarmlar nasıldı?" not in body)
    page.screenshot(path=str(OUT / "2_sonuc.png"))
    page.locator(".card", has_text="Sonuç ve kanıt").first.get_by_role("button", name="Ham veriler").click()
    page.wait_for_selector("h1:has-text('Ham veriler')", timeout=20000)
    check("sonuç · ham kayıtlar sayfası açılıyor", "kayitlar" in page.url)

    # ---------- Deney (nothing is started)
    page.goto(UI + "/#/deney")
    page.wait_for_timeout(1500)
    if live_now:
        check("deney · çalışan deney ekranı", page.get_by_text("dakika").count() >= 1)
    else:
        check("deney · 5 servis seçeneği", page.locator(".tile").count() == 5)
        page.locator(".tile", has_text="Ödeme").click()
        page.locator(".pick", has_text="4'te 1").click()
        page.wait_for_timeout(800)
        check("deney · seçilen arızanın açıklaması yazıyor", page.get_by_text("4 ödemeden 1'i reddedilir").count() >= 1 or page.locator(".card", has_text="Nasıl bozalım?").locator(".faint").count() >= 1)
        page.get_by_role("button", name="Kontrol et", exact=True).click()   # a GET: it only reads the last minute of data
        page.wait_for_function("document.body.innerText.includes('Geliyor') || document.body.innerText.includes('Gelmiyor')", timeout=90000)
        check("deney · 'Kontrol et' ile veri kontrolü sonuç verdi", page.locator(".light.is-good, .light.is-bad").count() == 3)
        check("deney · başlat düğmesi var (basılmadı)", page.get_by_role("button", name="Deneyi başlat").count() == 1)
    page.screenshot(path=str(OUT / "3_deney.png"))

    # ---------- Karşılaştırma: every sub tab opens its own section
    page.goto(UI + "/#/karsilastirma")
    page.wait_for_selector("table.model-report", timeout=60000)
    check("karşılaştırma · 'Kazanan' yok", page.get_by_text("Kazanan").count() == 0 and page.locator("table.model-report svg").count() == 0)
    table = page.locator("table.model-report").first
    check("karşılaştırma · tek tablo: 5 yöntem grubu x 4 veri türü (20 satır), Top-1 sütunu, eski modeller yok",
          page.locator("table.model-report").count() == 1 and table.locator("table.cm").count() == 20 and table.locator("tr.model-report__group").count() == 5 and "Top-1" in table.inner_text()
          and all(t.upper() in table.inner_text().upper() for t in METHODS + SOURCES) and not any(t in page.locator("main").inner_text() for t in OLD_MODELS))
    check("karşılaştırma · özet tablo: 5 yöntem x 4 veri türü", page.locator(".heat").count() == 1 and page.locator(".heat__row:not(.heat__row--head)").count() == 5 and page.locator(".heat__row--head .heat__col").count() == 4)
    check("karşılaştırma · 'Model raporu' ayrı alt sekme değil (ana sekmeyle aynı sayfa olmasın)", page.locator(".nav__sub", has_text="Model raporu").count() == 0)
    check("karşılaştırma · JSON indirme ve hesaba katılmayan deneyler burada", page.get_by_role("link", name="Model sonuçları (JSON)").count() == 1 and page.get_by_text("Hesaba katılmayan").count() == 1)
    page.screenshot(path=str(OUT / "4_karsilastirma.png"))
    page.locator(".nav__sub", has_text="Senaryo sonuçları").click()
    page.wait_for_selector(".heat__row", timeout=30000)
    check("karşılaştırma · 'Senaryo sonuçları' alt sekmesi yalnız senaryo tablosunu açıyor", "karsilastirma/senaryo" in page.url and page.locator("table.model-report").count() == 0)
    check("karşılaştırma · senaryo tablosunda yeni modeller, eski modeller ve 'Ekstra' seçimi yok", page.get_by_role("button", name="Ekstra modeller").count() == 0 and "XGBoost" in page.locator(".heat").inner_text() and page.get_by_role("button", name="Üçü birlikte").count() == 1 and not any(t in page.locator(".heat").inner_text() for t in OLD_MODELS))
    check("karşılaştırma · yakalama ve F1 ayrı adlarla", page.get_by_role("button", name="Arızayı yakalama").count() == 1 and page.get_by_role("button", name="Denge puanı (F1)").count() == 1)
    page.get_by_role("button", name="Denge puanı (F1)").click()
    page.wait_for_timeout(600)
    page.locator(".heat__row:not(.heat__row--head) button").first.click()
    modal_opens("karşılaştırma · senaryo hücresi ayrıntıyı açıyor")
    page.screenshot(path=str(OUT / "4b_senaryo.png"))
    page.locator(".nav__sub", has_text="Veri kaynakları").click()
    page.wait_for_selector("h1:has-text('Veri kaynakları')", timeout=30000)
    page.wait_for_selector("main table", timeout=30000)
    check("karşılaştırma · 'Veri kaynakları': aynı deneylerde 5 yöntem x 4 veri türü, eski modeller yok", "karsilastirma/veri" in page.url and page.locator(".heat").count() == 1 and page.locator("table.model-report table.cm").count() == 20 and not any(t in page.locator("main").inner_text() for t in OLD_MODELS))

    # ---------- Kayıtlar: logs of one experiment (from the log files), metrics, traces and the daily logs on one page
    if payment:
        page.goto(f"{UI}/#/sonuc/{payment['id']}/kayitlar")
        page.wait_for_selector("h1:has-text('Ham veriler')", timeout=30000)
        check("ham veriler · tek sayfa, üç sekme (Loglar, Metrikler, Trace); günlük log yok",
              all(page.get_by_role("button", name=n, exact=True).count() == 1 for n in ("Loglar", "Metrikler", "Trace")) and page.get_by_role("button", name="Günlük loglar").count() == 0)
        page.wait_for_selector("table.log-grid", timeout=30000)
        grid = page.locator("table.log-grid")
        check("ham veriler · tek tablo: servisler x normal/arıza dönemi x sağlıklı/hatalı", grid.locator("thead").inner_text().count("Hatalı") == 2 and grid.locator("thead").inner_text().count("Sağlıklı") == 2)
        payment_row = grid.locator("tbody tr", has_text="Ödeme")
        check("ham veriler · %100 ödeme: normal dönemde 0, arıza döneminde 29 hatalı log", payment_row.locator("td").nth(1).inner_text().strip() == "0" and payment_row.locator("td").nth(3).inner_text().strip() == "29")
        check("ham veriler · ilk açılışta bozulan servisin arıza dönemi hatalı logları seçili", page.locator(".count-btn[aria-pressed='true']").inner_text().strip() == "29")
        page.wait_for_selector(".logfile-view .logline-raw", timeout=20000)
        view = page.locator(".logfile-view").inner_text()
        check("ham veriler · özet tablo yok, orijinal satırlar doğrudan açık (29 satır 'Payment request failed. Invalid token.')",
              page.locator("table.log-messages").count() == 0 and view.count("Payment request failed. Invalid token.") == 29)
        check("kayıtlar · .log ve orijinal .jsonl indirme", page.get_by_role("link", name=".log indir").count() == 1 and page.get_by_role("link", name="Orijinal (.jsonl)").count() == 1)
        page.screenshot(path=str(OUT / "5c_deney_loglari.png"))
        page.get_by_role("button", name="Trace", exact=True).click()
        page.wait_for_selector("table.log-grid", timeout=30000)
        page.wait_for_function("document.body.innerText.includes('Arızanın uygulandığı işlem')", timeout=30000)
        check("ham veriler · trace tablosu ve hedef işlem satırı (Charge: arıza döneminde hatalı istekler)", "Charge" in page.locator("main").inner_text() and page.locator("table.log-grid tbody tr").count() >= 5)
        page.get_by_role("button", name="Metrikler", exact=True).click()
        page.wait_for_selector("text=Servislerin metrikleri", timeout=30000)
        check("ham veriler · metrik tablosu: normal → arıza", "→" in page.locator("table.log-grid").first.inner_text())
        # opened for one service (the service popup's "logs" button): that service's file is selected
        page.goto(f"{UI}/#/sonuc/{payment['id']}")
        page.wait_for_selector("text=Sonuç ve kanıt", timeout=30000)
        page.goto(f"{UI}/#/sonuc/{payment['id']}/kayitlar?servis=checkout")
        page.wait_for_selector(".count-btn[aria-pressed='true']", timeout=30000)
        check("ham veriler · servis seçili açılıyor (checkout)", "checkout" in page.locator("tr:has(.count-btn[aria-pressed='true'])").inner_text())


    # ---------- Nasıl çalışır?
    page.goto(UI + "/#/nasil")
    page.wait_for_selector("h1:has-text('Nasıl çalışır?')", timeout=30000)
    page.wait_for_timeout(1500)
    page.locator("main button.flow-node").first.click()
    modal_opens("nasıl çalışır · kutu ayrıntısı açılıyor")
    page.screenshot(path=str(OUT / "5_nasil.png"))

    # ---------- Asistan (no question is sent: it would go to an outside service)
    page.goto(UI + "/#/asistan")
    page.wait_for_selector("h1:has-text('Asistana sor')", timeout=30000)
    check("asistan · soru kutusu ve hazır sorular", page.locator("textarea").count() == 1 and page.get_by_role("button", name="Bu deneyde ne oldu?").count() == 1)
    page.screenshot(path=str(OUT / "6_asistan.png"))

    # ---------- phone width: nothing spills sideways
    page.set_viewport_size({"width": 390, "height": 844})
    for route in ("", "deney", "sonuc", f"sonuc/{done[0]['id']}/kayitlar", "karsilastirma", "nasil", "asistan"):
        page.goto(f"{UI}/#/{route}")
        page.wait_for_timeout(3000)
        overflow = page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check(f"390 px · yatay taşma yok · #{route or 'ozet'}", overflow <= 0, f"{overflow} px")
    page.screenshot(path=str(OUT / "7_mobil.png"))

    real_errors = [e for e in errors if "409" not in e and "yazma isteği engellendi" not in e]
    check("tarayıcı konsolunda hata yok", not real_errors, "; ".join(real_errors[:3]))
    browser.close()

print(f"\nEngellenen yazma isteği: {len(blocked)}")
if failures:
    print(f"{len(failures)} kontrol başarısız.")
    sys.exit(1)
print("Tüm arayüz kontrolleri geçti.")
