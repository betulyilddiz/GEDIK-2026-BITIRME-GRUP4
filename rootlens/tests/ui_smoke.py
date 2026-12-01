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
    # Polls are cancelled on purpose when the selection changes; only real failures count.
    page.on("requestfailed", lambda r: failed_requests.append(f"{r.method} {r.url} {r.failure}")
            if "ERR_ABORTED" not in (r.failure or "") else None)

    page.goto(UI, wait_until="networkidle")
    page.wait_for_timeout(2500)
    check("sayfa başlığı", "RootLens" in page.title(), page.title())
    for label in ("Genel Bakış", "Servisler ve Telemetri", "Deney Laboratuvarı", "Anomali ve Kök Neden", "Başarı ve Karşılaştırma"):
        check(f"sol menüde '{label}'", page.locator(".nav__item", has_text=label).count() == 1)
    check("sol menüde yalnız 5 öğe var", page.locator(".nav__item").count() == 5)

    check("üstte konum (breadcrumb) ve arama kutusu", page.locator(".crumbs").count() == 1 and page.locator(".qsearch input").count() == 1)
    check("sıradaki adım düğmesi (sayfa başında açıklama satırı yok)", page.locator(".page-help").count() == 0 and page.locator(".next-step button").count() == 1)
    page.locator(".qsearch input").fill("ödeme")
    page.wait_for_selector(".qsearch__list li", timeout=5000)
    check("arama · servis ve deney bulunuyor", page.locator(".qsearch__list li").count() >= 2)
    page.keyboard.press("Enter")
    page.wait_for_selector(".logpanel, .svc-list", timeout=20000)
    check("arama · Enter ile ilgili sayfaya gidiyor", "servis" in page.url or "analiz" in page.url)
    check("breadcrumb · alt sayfada konum görünüyor", page.locator(".crumbs__item").count() >= 2)
    page.goto(UI + "/")
    page.wait_for_selector(".sys-table tbody tr", timeout=30000)
    # 1) System: where the data comes from and every service
    page.wait_for_selector(".sys-table tbody tr", timeout=30000)
    check("sistem · bütün servisler listeleniyor", page.locator(".sys-table tbody tr").count() >= 14)
    check("sistem · dört sayı (toplam, sağlıklı, sorunlu, veri alınamayan)", page.locator(".kpi").count() == 4)
    check("sistem · uygulanabilir arızalar sütunu ve İncele düğmeleri", page.get_by_text("Uygulanabilir arızalar").count() == 1 and page.get_by_role("button", name="İncele").count() >= 14)
    page.screenshot(path=str(OUT / "1_sistem.png"), full_page=True)
    page.locator("summary", has_text="Son 15 dakikadaki hata kayıtları").click()
    page.wait_for_timeout(2500)
    if page.locator("details:has(summary:text-is('Son 15 dakikadaki hata kayıtları')) tr.is-click").count():
        page.locator("details:has(summary:text-is('Son 15 dakikadaki hata kayıtları')) tr.is-click").first.click()
        page.wait_for_selector(".log-detail", timeout=10000)
        check("sistem · hataya tıklayınca gerçek kayıt ayrıntısı", page.locator(".log-detail__message").count() == 1 and page.locator(".log-detail").get_by_text("Tüm alanlar ve ham JSON").count() == 1)
        page.screenshot(path=str(OUT / "1b_hata_ayrinti.png"))
        page.keyboard.press("Escape")
        page.wait_for_selector(".log-detail", state="detached", timeout=5000)

    # 2) A service: healthy | broken, with the log text
    page.locator(".sys-table tbody tr", has_text="Ödeme").first.get_by_role("button", name="İncele").click()
    page.wait_for_selector(".logline", timeout=30000)
    check("servis · solda servis listesi", page.locator(".svc-list button").count() >= 10)
    check("servis · sağlıklı ve bozuk olmak üzere iki liste", page.locator(".two-up .logpanel").count() == 2)
    check("servis · sağlıklı gerçek log satırları", page.locator(".two-up .logpanel").first.locator(".logline").count() >= 1)
    page.wait_for_timeout(2000)
    page.locator(".two-up .logpanel").first.locator(".logline").first.click()
    page.wait_for_timeout(700)
    check("servis · satıra tıklayınca ayrıntı açılıyor", page.locator(".log-detail").count() == 1)
    check("servis · ayrıntıda nerede/ne zaman/işlem/neden/iz", all(page.locator(".log-detail").get_by_text(t, exact=True).count() == 1 for t in ("Nerede", "Ne zaman", "Hangi işlem", "Nedeni", "İlgili iz")))
    check("servis · yalnız üç sekme", page.locator(".kind-tabs").first.locator("button").count() == 3)
    # a "service unreachable" run has no traces of that service by design; use a run where the service still answered
    page.evaluate("""() => { const s = document.querySelector('select[aria-label="Deney"]'); if (!s) return; const o = [...s.options].find((x) => /Hiçbiri geçmez/.test(x.text) && !/yüksek/.test(x.text)); if (o) { const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); } }""")
    page.wait_for_timeout(1500)
    page.locator(".kind-tabs button", has_text="Trace kayıtları").click()
    page.wait_for_selector(".two-up .logpanel:nth-child(2) .logline", timeout=20000)
    page.wait_for_timeout(800)
    check("servis · bozukken hatalı çağrılar işaretli", page.locator(".two-up .logpanel").nth(1).locator(".lvl--error").count() >= 1)
    check("servis · sağlıklıyken hatalı çağrı yok", page.locator(".two-up .logpanel").first.locator(".lvl--error").count() == 0)
    page.screenshot(path=str(OUT / "2_servis.png"), full_page=True)

    # 3) Analysis: where the fault started, root cause ranking
    page.goto(UI + "/#/analiz")
    page.wait_for_selector(".hero", timeout=30000)
    check("analiz · büyük sonuç: en olası kaynak, etkilenenler, sonuç, süre", page.locator(".hero__title").count() == 1 and all(page.locator(".hero").get_by_text(t, exact=True).count() == 1 for t in ("Arıza uygulanan servis", "Etkilenen servisler", "Sonuç", "Tespit süresi")))
    page.locator("summary", has_text="Kanıtları incele").click()
    page.wait_for_selector(".rank li", timeout=30000)
    check("analiz · kök neden sıralaması", page.locator(".rank li").count() >= 1)
    check("analiz · çağrı yolu", page.locator(".path li").count() >= 1)
    check("analiz · arıza skoru çizelgesi", page.locator(".line-chart svg").count() == 1)
    page.locator(".rank li").first.click()
    page.wait_for_selector(".score-detail table tbody tr", timeout=10000)
    check("analiz · puan dökümü ve modelin gördüğü ölçümler", page.locator(".score-detail table tbody tr").count() >= 1)
    page.screenshot(path=str(OUT / "3b_puan.png"), full_page=True)
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    page.screenshot(path=str(OUT / "3_analiz.png"), full_page=True)

    # 4) Success: how the numbers are counted
    page.goto(UI + "/#/basari")
    page.wait_for_selector(".hero", timeout=30000)
    page.wait_for_selector("table.compare", timeout=30000)
    check("başarı · en başarılı model cümleleri", page.locator(".hero .plain-sentence").count() >= 2)
    page.locator(".fold > summary").first.click()
    page.wait_for_selector(".confusion", timeout=10000)
    check("başarı · alarm sayımı (4 hücre)", page.locator(".confusion tbody td").count() == 4)
    check("başarı · precision, recall, F1, yanlış alarm, accuracy", page.locator(".formulas li").count() == 5)
    check("başarı · F1 genel doğruluk diye adlandırılmıyor", page.locator(".formulas", has_text="Genel başarı").count() == 0)
    page.locator(".formula-btn").nth(2).click()
    page.wait_for_selector(".measure-detail table tbody tr", timeout=10000)
    check("başarı · sayıya tıklayınca formül ve deney listesi", page.locator(".measure-detail table tbody tr").count() >= 1)
    page.keyboard.press("Escape")
    page.wait_for_timeout(500)
    check("başarı · yapay zekâ modelleri tablosu (4 satır)", page.locator("table.compare").first.locator("tbody tr").count() == 4)
    check("başarı · veri türleri tablosu (4 satır)", page.locator("table.compare").nth(1).locator("tbody tr").count() == 4)
    page.screenshot(path=str(OUT / "4_basari.png"), full_page=True)

    # 5) Experiment page opens (nothing is started)
    page.goto(UI + "/#/deney/yeni")
    page.wait_for_timeout(1500)
    check("deney · servis seçimi" if not live_now else "deney · sürüyor görünümü", page.locator(".choice-list button").count() >= 4 if not live_now else page.get_by_role("button", name="Durdur").count() >= 1)
    check("deney · tek büyük başlat düğmesi", page.get_by_role("button", name="Deneyi başlat").count() == 1 if not live_now else True)
    check("deney · otomatik kuyruk paneli (kapalı bölümde)", page.get_by_text("Otomatik deney kuyruğu").count() >= 1)
    # the live tabs need a service that always has traffic (an order service gets none while the cart is being broken)
    page.goto(UI + "/#/servis?servis=frontend")
    page.locator(".kind-tabs button", has_text="Metrikler").click()
    page.locator(".kind-tabs button", has_text="Şu an").click()
    page.wait_for_selector("code.promql", timeout=30000)
    check("telemetri · canlı metrik PromQL ile", page.locator("code.promql").count() >= 3)
    page.locator(".kind-tabs button", has_text="Trace kayıtları").click()
    page.locator(".kind-tabs button", has_text="Şu an").click()
    page.wait_for_selector("tr.is-click", timeout=30000)
    page.locator("tr.is-click").first.click()
    page.wait_for_selector(".waterfall__row", timeout=10000)
    check("telemetri · iz ayrıntısı üst-alt adımlarla", page.locator(".waterfall__row").count() >= 3)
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
    for route in ("", "servis", "analiz", "basari", "deney", "deney/yeni"):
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
