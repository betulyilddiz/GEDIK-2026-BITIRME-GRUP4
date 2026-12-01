"""Read-only browser smoke test of the running RootLens dashboard.

It never starts, stops or changes an experiment and never touches fault flags: every POST
from the page is intercepted and refused inside the test browser.
Requirements (once):  python -m pip install playwright && python -m playwright install chromium
Run (RootLens open on :5173 and :8002):  python rootlens/tests/ui_smoke.py [screenshot-folder]
Without the bundled Chromium, use an installed browser:  set ROOTLENS_BROWSER=msedge  (or chrome)
Other addresses:  set ROOTLENS_UI=http://localhost:5174  and/or  ROOTLENS_API=http://localhost:8002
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
failures, errors, failed_requests, blocked_posts = [], [], [], []


def check(name, condition, detail=""):
    print(("OK   " if condition else "FAIL ") + name + (f" · {detail}" if detail else ""))
    if not condition:
        failures.append(name)


def refuse_writes(route):
    if route.request.method != "GET":
        blocked_posts.append(route.request.url)
        return route.fulfill(status=409, json={"detail": "ui_smoke: yazma isteği engellendi"})
    return route.continue_()


def open_popup_and_close(page, opener, label):
    opener()
    page.wait_for_timeout(700)
    opened = page.locator("dialog.modal[open]").count() == 1
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    check(f"popup açılıp kapanıyor · {label}", opened and page.locator("dialog.modal[open]").count() == 0)


runs = json.load(urllib.request.urlopen(API + "/study/runs"))
finished = [run for run in runs if run["phase"] == "complete" and run["service"] != "normal"]
check("en az bir tamamlanmış arıza deneyi var", bool(finished))
live_now = any(run["phase"] in ("baseline", "ready", "fault") for run in runs)

with sync_playwright() as p:
    browser = p.chromium.launch(channel=CHANNEL)
    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    page.route("**/*", refuse_writes)
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("response", lambda r: errors.append(f"HTTP {r.status} {r.url[:120]}") if r.status >= 500 else None)
    # Polls are cancelled on purpose when the selection changes; only real failures count.
    page.on("requestfailed", lambda r: failed_requests.append(f"{r.method} {r.url} {r.failure}")
            if "ERR_ABORTED" not in (r.failure or "") else None)

    page.goto(UI, wait_until="networkidle")
    page.wait_for_selector(".svc-card", timeout=30000)
    check("sayfa başlığı", "RootLens" in page.title(), page.title())
    for label in ("Genel Bakış", "Servisler", "Deney Laboratuvarı", "Yapay Zekâ Analizi", "Başarı Karşılaştırması"):
        check(f"sol menüde '{label}'", page.locator(".nav__item", has_text=label).count() == 1)
    check("sol menüde yalnız 5 öğe var", page.locator(".nav__item").count() == 5)
    check("ana sayfada aynı başlık iki kez yok (yol çubuğu gizli)", page.locator(".crumbs").count() == 0 and page.locator("h1").count() == 1)
    check("arama kutusu var, sayfa altında 'sıradaki adım' kutusu yok", page.locator(".qsearch input").count() == 1 and page.locator(".next-step").count() == 0)
    page.locator(".qsearch input").fill("ödeme")
    page.wait_for_selector(".qsearch__list li", timeout=5000)
    check("arama · servis ve deney bulunuyor", page.locator(".qsearch__list li").count() >= 2)
    page.keyboard.press("Enter")
    page.wait_for_selector(".logpanel, select[aria-label='Servis']", timeout=20000)
    check("arama · Enter ile ilgili sayfaya gidiyor", "servis" in page.url or "analiz" in page.url)

    # 1) Overview: four counts, cards of the services a fault can be applied to, the others as chips
    page.goto(UI + "/")
    page.wait_for_selector(".svc-card", timeout=30000)
    check("genel · dört sayı (toplam, sağlıklı, sorunlu, veri alınamayan)", page.locator(".kpi").count() == 4)
    check("genel · arıza uygulanabilen 4 servis kartı", page.locator(".svc-card").count() == 4)
    check("genel · diğer servisler 10+ düğme", page.locator(".chip-btn").count() >= 10)
    page.wait_for_selector(".result-card", timeout=30000)
    check("genel · ilk kart 'Son deney' ve 'Analizi aç' düğmesi var", page.locator(".result-card").first.get_by_text("Son deney").count() == 1 and page.locator(".result-card").first.get_by_role("button", name="Analizi aç").count() == 1)
    page.get_by_role("button", name="Servis listesini aç").click()
    page.wait_for_selector(".modal--side", timeout=10000)
    check("genel · servis listesi sağ panelde açılıyor", page.locator(".modal--side").count() == 1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    check("genel · toplam = kartlar + diğerleri", int(page.locator(".kpi strong").first.inner_text()) == page.locator(".svc-card").count() + page.locator(".chip-btn").count())
    page.screenshot(path=str(OUT / "1_genel.png"), full_page=True)
    page.locator("summary", has_text="Servisler birbirini").click()
    page.wait_for_selector(".depmap__node", timeout=15000)
    check("genel · bağlantı haritası kapalı bölümde açılıyor", page.locator(".depmap__node").count() >= 10)
    page.locator("summary", has_text="Son 15 dakikadaki hata kayıtları").click()
    page.wait_for_timeout(2500)
    errs_selector = "details:has(summary:text-is('Son 15 dakikadaki hata kayıtları')) tr.is-click"
    if page.locator(errs_selector).count():
        page.locator(errs_selector).first.click()
        page.wait_for_selector(".modal--side .log-detail", timeout=10000)
        check("genel · hataya tıklayınca sağda gerçek kayıt paneli", page.locator(".log-detail__message").count() == 1 and page.locator(".log-detail").get_by_text("Tüm alanlar ve ham JSON").count() == 1)
        page.keyboard.press("Escape")
        page.wait_for_selector("dialog.modal[open]", state="detached", timeout=5000)

    # 2) A service: one picker, past experiment picker, three tabs, healthy period next to the faulty one
    page.locator(".svc-card", has_text="Ödeme").get_by_role("button", name="Arıza türleri").click()
    page.wait_for_selector(".modal--side", timeout=10000)
    check("genel · servis kartı arıza türlerini sağ panelde açıyor", page.locator(".modal--side li").count() >= 3 and page.get_by_role("button", name="Deney başlat").count() == 1)
    page.get_by_role("button", name="Kayıtları gör").click()
    page.wait_for_selector(".logline", timeout=30000)
    check("servis · tek servis seçimi (19+ servis)", page.locator("select[aria-label='Servis'] option").count() >= 19)
    check("servis · geçmiş deney seçimi", page.locator("select[aria-label='Geçmiş deney']").count() == 1)
    check("servis · yalnız üç sekme", page.locator(".kind-tabs").first.locator("button").count() == 3)
    check("servis · sağlıklı ve arızalı dönem yan yana", page.locator(".two-up .logpanel").count() == 2 and page.get_by_text("Normal dönem").count() >= 1 and page.get_by_text("Arıza dönemi").count() >= 1)
    check("servis · ilk aşamada en fazla 5 kayıt", all(page.locator(".two-up .logpanel").nth(k).locator(".logline").count() <= 5 for k in (0, 1)))
    page.wait_for_timeout(2000)
    page.locator(".two-up .logpanel").first.locator(".logline").first.click()
    page.wait_for_selector(".modal--side .log-detail", timeout=10000)
    check("servis · kayda tıklayınca sağda detay paneli", page.locator(".modal--side .log-detail").count() == 1)
    check("servis · panelde nerede/ne zaman/işlem/neden/iz", all(page.locator(".log-detail").get_by_text(t, exact=True).count() == 1 for t in ("Nerede", "Ne zaman", "Nedeni", "İlgili iz")))
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.modal[open]", state="detached", timeout=5000)
    # a "service unreachable" run has no traces of that service by design; use a run where the service still answered
    page.locator("select[aria-label='Geçmiş deney']").select_option(label=[o for o in page.locator("select[aria-label='Geçmiş deney'] option").all_inner_texts() if "%100 ödeme hatası" in o][0])
    page.wait_for_timeout(1500)
    page.locator(".kind-tabs button", has_text="Çağrı izleri").click()
    page.wait_for_selector(".two-up .logpanel:nth-child(2) .logline", timeout=20000)
    page.wait_for_timeout(800)
    check("servis · arızalı dönemde hatalı çağrılar işaretli", page.locator(".two-up .logpanel").nth(1).locator(".lvl--error").count() >= 1)
    check("servis · sağlıklı dönemde hatalı çağrı yok", page.locator(".two-up .logpanel").first.locator(".lvl--error").count() == 0)
    page.locator(".two-up .logpanel").nth(1).locator(".logline").first.click()
    page.wait_for_selector(".modal--side", timeout=10000)
    page.wait_for_timeout(2500)
    check("servis · çağrı izi kayıt içinde açılıyor (ölü bağlantı yok)", page.locator(".modal--side .waterfall__row").count() >= 1 or page.locator(".modal--side").get_by_text("Jaeger'da artık yok").count() == 1)
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog.modal[open]", state="detached", timeout=5000)
    page.screenshot(path=str(OUT / "2_servis.png"), full_page=True)
    page.locator("button", has_text="Canlı").click()
    page.wait_for_selector("dl[aria-label='Canlı durum']", timeout=15000)
    check("servis · canlı görünüm ayrı ve etiketli", page.get_by_text("Canlı", exact=True).count() >= 1 and page.locator("select[aria-label='Geçmiş deney']").count() == 0)

    # 3) Experiment lab: running/new form first; history and queue one click away in the side menu
    page.goto(UI + "/#/deney")
    page.wait_for_timeout(4000)
    check("deney · geçmiş ve kuyruk sol menüden tek tıkla", page.locator(".nav__sub").count() == 2 and page.locator(".nav__item").count() == 5)
    if live_now:
        check("deney · çalışan deneyin aşaması ve kalan süre doğrudan görünüyor", page.get_by_text("kalan süre").count() >= 1 or page.get_by_text("Kalan süre").count() >= 1)
    page.goto(UI + "/#/deney/yeni")
    page.wait_for_timeout(800)
    if not live_now:
        check("deney · üç adım (servis, arıza, başlat)", page.locator(".step-col").count() == 3 and page.get_by_role("button", name="Deneyi başlat").count() == 1)
    else:
        check("deney · çalışırken yeni deney yerine yönlendirme", page.get_by_text("çalışan bir deney var").count() == 1)
    page.locator(".nav__sub", has_text="Geçmiş deneyler").click()
    page.wait_for_selector("table tbody tr", timeout=10000)
    check("deney · geçmiş deneyler tablosu, kayıt listesi yok", page.locator("table tbody tr").count() >= 1 and page.locator(".logline").count() == 0)
    page.locator("table tbody tr").first.click()
    page.wait_for_selector(".modal--side", timeout=10000)
    page.wait_for_timeout(3000)
    check("deney · satıra tıklayınca deneyin gerçek ayrıntıları sağ panelde", page.locator(".modal--side").get_by_text("Gerçekleşen hata oranı").count() == 1)
    page.get_by_role("button", name="Servis kayıtlarını aç").click()
    page.wait_for_selector("select[aria-label='Geçmiş deney'], select[aria-label='Servis']", timeout=20000)
    check("deney · geçmiş deneyden servis kayıtlarına yönlendiriyor", "servis" in page.url and "deney=" in page.url)
    page.locator(".nav__sub", has_text="Kuyruk").click()
    page.wait_for_timeout(4000)
    check("deney · otomatik kuyruk sol menüden açılıyor", page.get_by_text("Otomatik deney kuyruğu").count() >= 1)
    page.screenshot(path=str(OUT / "3_deney.png"), full_page=True)

    # 4) AI analysis: result first, evidence closed
    page.goto(UI + "/#/analiz")
    page.wait_for_selector(".result-card", timeout=30000)
    card = page.locator(".result-card")
    check("analiz · tek 'Sonuç ve kanıt' kartı: ne oldu, modelin cevabı, kanıt, başka alarm", card.count() == 1 and all(card.get_by_text(t, exact=True).count() == 1 for t in ("Ne oldu", "Modelin cevabı", "En güçlü kanıt", "Başka alarm")))
    check("analiz · puan hesabı ve ham kayıtlar ayrı düğmelerle", card.get_by_role("button", name="Hesabı göster").count() == 1 and card.get_by_role("button", name="Ham kayıtları gör").count() == 1)
    check("analiz · puanlar kapalı bölümde, varsayılan kapalı", page.locator("details.fold[open]").count() == 0)
    page.locator("summary", has_text="Puanlar ve alarm veren servisler").click()
    page.wait_for_selector(".rank li", timeout=30000)
    check("analiz · anomali skoru ve kök neden puanı ayrı bölümler", page.get_by_role("heading", name="Anomali skoru").count() == 1 and page.get_by_role("heading", name="Kök neden puanı").count() == 1)
    check("analiz · alarm veren servisler şeması", page.locator("svg.impact").count() == 1)
    check("analiz · kök neden sıralaması ve skor çizelgesi", page.locator(".rank li").count() >= 1 and page.locator(".line-chart svg").count() == 1)
    for button, marker in (("Hesabı göster", "Öğrenme."), ("Tespit süresi hesabı", "Başlangıç:"), ("Deney bilgisi", "Gerçekleşen hata oranı")):
        card.get_by_role("button", name=button).click()
        page.wait_for_selector(".modal--side", timeout=10000)
        page.wait_for_timeout(1500)
        check(f"analiz · '{button}' gerçek hesabı sağ panelde açıyor", page.locator(".modal--side").get_by_text(marker).count() >= 1)
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
    page.locator(".rank li").first.click()
    page.wait_for_selector(".modal--side .score-detail table tbody tr", timeout=10000)
    check("analiz · puan dökümü sağ panelde", page.locator(".score-detail table tbody tr").count() >= 1)
    page.screenshot(path=str(OUT / "4_analiz_puan.png"), full_page=True)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    page.screenshot(path=str(OUT / "4_analiz.png"), full_page=True)
    # the selected experiment is kept between the analysis and the service records
    card.get_by_role("button", name="Ham kayıtları gör").click()
    page.wait_for_selector("select[aria-label='Geçmiş deney']", timeout=20000)
    keep_id = page.url.split("deney=")[-1] if "deney=" in page.url else ""
    page.locator(".nav__item", has_text="Yapay Zekâ Analizi").click()
    page.wait_for_selector(".result-card", timeout=30000)
    page.locator(".nav__item", has_text="Servisler").click()
    page.wait_for_selector("select[aria-label='Geçmiş deney']", timeout=20000)
    page.wait_for_timeout(1500)
    selected_text = page.locator("select[aria-label='Geçmiş deney'] option:checked").inner_text()
    check("analiz ↔ servisler · seçili deney korunuyor", bool(keep_id) and selected_text.strip() != "")

    # 5) Success: cards, two separate comparisons, calculations on demand
    page.goto(UI + "/#/basari")
    page.wait_for_selector(".cards4 .card-stat:nth-child(3)", timeout=90000)
    check("başarı · üç sonuç: yakalama, yanlış alarm, doğru kaynağı ilk sırada bulma", page.locator(".cards4 .card-stat").count() == 3 and all(page.locator(".cards4").get_by_text(t).count() == 1 for t in ("Arızayı yakalama", "Yanlış alarm", "Doğru kaynağı ilk sırada bulma")))
    check("başarı · oranın yanında sayım görünüyor (x / y)", page.locator(".cards4 small", has_text=" / ").count() == 3)
    check("başarı · F1 genel doğruluk diye adlandırılmıyor", page.get_by_text("Genel başarı").count() == 0)
    page.locator(".cards4 .card-stat").first.get_by_role("button", name="Hesabı göster").click()
    page.wait_for_selector(".measure-detail table tbody tr", timeout=10000)
    check("başarı · 'Hesabı göster' formülü, sayıları ve deney listesini açıyor", page.locator(".measure-detail").get_by_text("TP / (TP + FN)").count() == 1 and page.locator(".measure-detail table tbody tr").count() >= 1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    page.locator(".cards4 .card-stat").nth(2).get_by_role("button", name="Hesabı göster").click()
    page.wait_for_selector(".modal--side", timeout=10000)
    check("başarı · kök neden hesabı (Top-1/Top-3) sağ panelde", page.locator(".modal--side").get_by_text("Top-1").count() >= 1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    page.get_by_role("tab", name="Modeller").click()
    page.wait_for_selector("table.compare", timeout=30000)
    check("başarı · model karşılaştırması tek tıkla (4 satır), ölçüt yazıyor", page.locator("table.compare").first.locator("tbody tr").count() == 4 and page.get_by_text("Ölçüt: en yüksek denge puanı (F1)").count() == 1)
    page.get_by_role("button", name="Seçim hesabını göster").click()
    page.wait_for_selector(".modal--side", timeout=10000)
    check("başarı · en iyi model seçim hesabı sağ panelde", page.locator(".modal--side").get_by_text("2·TP / (2·TP + FP + FN)").count() >= 1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    page.get_by_role("tab", name="Veri kaynakları").click()
    page.wait_for_selector("table.compare", timeout=30000)
    check("başarı · veri kaynağı karşılaştırması tek tıkla (4 satır)", page.locator("table.compare").first.locator("tbody tr").count() == 4)
    page.locator("table.compare button.cell-btn").first.click()
    page.wait_for_selector(".measure-detail table tbody tr", timeout=10000)
    check("başarı · tablodaki orana tıklayınca formül ve deney listesi", page.locator(".measure-detail table tbody tr").count() >= 1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    page.get_by_role("tab", name="Özet").click()
    page.screenshot(path=str(OUT / "5_basari.png"), full_page=True)

    # Live tabs need a service that always has traffic (an order service gets none while the cart is being broken)
    page.goto(UI + "/#/servis?servis=frontend")
    page.locator("button", has_text="Canlı").click()
    page.locator(".kind-tabs button", has_text="Metrikler").click()
    page.wait_for_selector("code.promql", timeout=30000)
    check("telemetri · canlı metrik PromQL ile", page.locator("code.promql").count() >= 3)
    page.locator(".kind-tabs button", has_text="Çağrı izleri").click()
    page.wait_for_selector("tr.is-click", timeout=30000)
    page.locator("tr.is-click").first.click()
    page.wait_for_selector(".modal--side .waterfall__row", timeout=10000)
    check("telemetri · iz ayrıntısı üst-alt adımlarla, sağ panelde", page.locator(".waterfall__row").count() >= 3)
    page.screenshot(path=str(OUT / "6_iz.png"), full_page=True)
    page.keyboard.press("Escape")

    # Developer log explorer stays reachable by address
    page.goto(UI + "/#/loglar")
    page.wait_for_selector(".log-row", timeout=30000)
    check("gelişmiş · tüm loglar gezgini", page.locator(".facet").count() >= 10)

    if finished:
        page.goto(f"{UI}/#/sonuc/{finished[0]['id']}/ayrinti")
        page.locator("table").first.wait_for(timeout=20000)
        check("ayrıntı · teknik tablolar", page.locator("table").count() >= 4)

    page.set_viewport_size({"width": 390, "height": 844})
    for route in ("", "servis", "analiz", "basari", "deney/yeni", "deney/gecmis"):
        page.goto(f"{UI}/#/{route}")
        page.wait_for_timeout(2500)
        overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check(f"390 px mobilde yatay taşma yok · #{route or 'ozet'}", overflow <= 0, f"{overflow} px")
    page.screenshot(path=str(OUT / "5_mobil.png"), full_page=True)

    # Error state: block the analyzer API in this browser only (the real service keeps running).
    broken = browser.new_page(viewport={"width": 1280, "height": 900})
    broken.route(API + "/**", lambda route: route.abort())
    broken.route("**/api/**", lambda route: route.abort())
    broken.goto(UI, wait_until="domcontentloaded")
    try:
        broken.get_by_text("Analiz servisine ulaşılamıyor").first.wait_for(timeout=20000)
        check("API kesilince anlaşılır hata mesajı", True)
    except Exception:
        check("API kesilince anlaşılır hata mesajı", False)
    broken.screenshot(path=str(OUT / "6_hata_durumu.png"), full_page=True)
    browser.close()

check("tarayıcı konsol hatası yok", not errors, "; ".join(errors[:3]))
check("başarısız ağ isteği yok", not failed_requests, "; ".join(failed_requests[:3]))
check("hiçbir yazma isteği gönderilmedi", not blocked_posts, "; ".join(blocked_posts[:3]))
print(f"\n{len(failures)} başarısız kontrol" if failures else "\nTüm arayüz kontrolleri geçti.")
sys.exit(1 if failures else 0)
