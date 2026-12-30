"""Testy scraperu letaku a dat (spusteni: python -m pytest tests).
Nepotrebuji internet ani prohlizec."""
import datetime as dt
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import scrape  # noqa: E402
import leaflet_pdf  # noqa: E402


# ---------- filtr potravin ----------
def is_food(name, pdf=False):
    return not scrape.NONFOOD.search(name) and (pdf or bool(scrape.FOOD.search(name)))


def test_potraviny_projdou():
    for n in ["Kuřecí prsní řízek 500 g", "Polotučné mléko 1 l", "Hořká čokoláda 70 %", "Rajčata cherry 250 g",
              "Minerální voda 1,5 l", "Rýže jasmínová 1 kg", "Kokosové mléko", "Sýr na pánev 100 g"]:
        assert is_food(n), n


def test_nepotraviny_neprojdou():
    # "rukávy" obsahuje "kávy" -> drive proslo jako potravina
    for n in ["Dámské triko s dlouhými rukávy", "SILVERCREST Sendvičovač XXL 900 W", "PARKSIDE 20V Akumulátor 4 Ah",
              "LIVARNO Kuchyňská páková baterie", "Granule pro psy 1 kg", "Ajax Univerzální čistič 1 l",
              "Pánské boxerky KAPPA", "Puzzle 4D Pokémon"]:
        assert not is_food(n, pdf=True), n


# ---------- kontrola cen ----------
def test_nesmyslna_puvodni_cena_se_zahodi():
    deals, seen = [], set()
    assert scrape.add_item(deals, seen, {"n": "Merci 250 g", "p": 89.9, "o": 2999.0, "src": "pdf"}, "") == 0
    assert scrape.add_item(deals, seen, {"n": "Merci 250 g", "p": 89.9, "o": 159.0, "src": "pdf"}, "") == 1
    assert scrape.add_item(deals, seen, {"n": "Máslo 250 g", "p": 59.9, "o": 49.9, "src": "pdf"}, "") == 0
    assert [d["o"] for d in deals] == [159.0]


def test_parse_card():
    d = scrape.parse_card("Pilos Jogurt bílý 150 g\n-30 %\n19,90 Kč\n13,90 Kč\nPlatí do 8. 12.")
    assert d and d["p"] == 13.9 and d["o"] == 19.9 and d["v"] == "do 8.12."


# ---------- vyber letaku podle data ----------
def test_platnost_letaku():
    assert scrape.span("akcni-letak-od-pondeli-7-12-9-12-2026") == (dt.date(2026, 12, 7), dt.date(2026, 12, 9))
    assert scrape.span("letak-29-12-4-1-2027") == (dt.date(2026, 12, 29), dt.date(2027, 1, 4))
    # Lidl pres novy rok: rok i u prvniho data (od 26. 12. 2026 se kvuli tomu letak nestahoval)
    assert scrape.span("akcni-letak-od-pondeli-28-12-2026-3-1-2027") == (dt.date(2026, 12, 28), dt.date(2027, 1, 3))
    assert scrape.span("hity-tydne-se-slevou-az-1000-kc-28-12-2026-3-1-2027") == (dt.date(2026, 12, 28), dt.date(2027, 1, 3))
    assert dict(scrape.pick(["akcni-letak-od-pondeli-28-12-2026-3-1-2027"], dt.date(2026, 12, 30))) == {
        "akcni-letak-od-pondeli-28-12-2026-3-1-2027": "do 3.1."}
    today = dt.date(2026, 12, 5)
    got = dict(scrape.pick(["akcni-letak-od-pondeli-7-12-9-12-2026", "akcni-letak-od-ctvrtka-3-12-6-12-2026",
                            "akcni-letak-od-pondeli-30-11-2-12-2026", "akcni-letak-od-ctvrtka-10-12-13-12-2026"], today))
    assert got == {"akcni-letak-od-pondeli-7-12-9-12-2026": "od 7.12. do 9.12.",
                   "akcni-letak-od-ctvrtka-3-12-6-12-2026": "do 6.12."}


# ---------- PDF parser Lidl/Billa ----------
def test_ceny_z_pdf():
    assert leaflet_pdf._p("24.90") == 24.9
    assert leaflet_pdf._p("22,90/") == 22.9
    assert leaflet_pdf._p("-24%") is None


def test_nazev_z_pdf():
    blk = {"text": "BILLA C hicken nuggets"}
    assert leaflet_pdf._name(blk, "balení, 400 g") == "BILLA Chicken nuggets 400 g"
    assert leaflet_pdf._name({"text": "Ra(cid:520)aello"}, "150 g") == "Raffaello 150 g"
    assert leaflet_pdf._name({"text": "Hami Maso- zeleninový příkrm 250 g"}, "") == "Hami Maso-zeleninový příkrm 250 g"


# ---------- data, ktera appka nacita ----------
def test_deals_json():
    data = json.loads((ROOT / "deals.json").read_text("utf-8"))
    assert set(data["stores"]) >= {"Albert", "Lidl", "Billa"}
    total = 0
    for name, st in data["stores"].items():
        assert st.get("status") in ("ok", "error"), name
        for d in st.get("deals") or []:
            assert isinstance(d["n"], str) and d["n"].strip(), d
            assert isinstance(d["p"], (int, float)) and d["p"] > 0, d
            assert d.get("o") is None or isinstance(d["o"], (int, float)), d
            total += 1
    assert total > 0
    for x in data.get("prices", []):
        assert {"s", "n", "p", "t"} <= set(x)


def test_foods_json():
    foods = json.loads((ROOT / "foods.json").read_text("utf-8"))
    assert len(foods) > 1000
    for f in foods[:2000]:
        assert f["n"] and 0 <= f["k"] <= 950, f


def test_manifest_a_offline_soubory():
    m = json.loads((ROOT / "manifest.webmanifest").read_text("utf-8"))
    for k in ("name", "short_name", "start_url", "display", "icons"):
        assert m.get(k), k
    for i in m["icons"]:
        assert (ROOT / i["src"]).exists(), i["src"]
    sw = (ROOT / "sw.js").read_text("utf-8")
    shell = re.search(r"SHELL\s*=\s*\[([^\]]*)\]", sw).group(1)
    for f in re.findall(r'"([^"]+)"', shell):
        if f != "./":
            assert (ROOT / f).exists(), f"sw.js chce ulozit {f}, ale soubor chybi"
    html = (ROOT / "index.html").read_text("utf-8")
    assert 'rel="manifest"' in html and "manifest.webmanifest" in html
    # verze appky a cache v sw.js maji jit spolu
    appv = re.search(r'var APPV="([^"]+)"', html).group(1)
    assert f"v{appv}" in re.search(r'const CACHE = "([^"]+)"', sw).group(1)


def test_zdroj_a_upozorneni_v_appce():
    html = (ROOT / "index.html").read_text("utf-8")
    assert "Open Food Facts" in html
    assert re.search(r"orientační", html, re.I)


def test_billa_pdf_z_odkazu_stahnout():
    scrape.HREFS.clear()
    scrape.HREFS.update([
        "https://view.publitas.com/1/2/pdfs/a.pdf?response-content-disposition=attachment%3B+filename%2A%3DUTF-8%27%27"
        "BILLA.cz%2520-%2520Velk%25C3%25BD%2520let%25C3%25A1k%25202.%252012.%2520-%25208.%252012.%25202026.pdf",
        "https://view.publitas.com/1/3/pdfs/b.pdf?response-content-disposition=attachment%3B+filename%2A%3DUTF-8%27%27"
        "BILLA.cz%2520-%2520Speci%25C3%25A1l%2520Klatovy%25202.%252012.%2520-%25208.%252012.%25202026.pdf",
    ])
    real = scrape.pick
    scrape.pick = lambda slugs: real(slugs, dt.date(2026, 12, 5))
    try:
        got = scrape.leaflet_pdfs("billa", [])
    finally:
        scrape.pick = real
        scrape.HREFS.clear()
    assert [(u.split("/pdfs/")[1][:5], v) for u, v in got] == [("a.pdf", "do 8.12.")]


# ---------- strazce letaku ----------
def test_strazce_letaku():
    import leaflet_watch as w
    now = dt.datetime(2026, 12, 30, 12, tzinfo=dt.timezone.utc)
    ok = {"updated": "2026-12-30T10:00:00+00:00", "status": "ok", "deals": [{}] * 50}
    assert w.problems({"stores": {"Albert": ok}}, now) == []
    bad = dict(ok, status="error", updated="2026-12-26T11:00:00+00:00")
    old = dict(ok, updated="2026-12-20T11:00:00+00:00")
    p = w.problems({"stores": {"Albert": ok, "Lidl": bad, "Billa": old}}, now)
    assert len(p) == 2 and "Lidl" in p[0] and "Billa" in p[1]
    assert w.problems({"stores": {"Albert": ok}}, now, scrape_ok=False)
    assert "Issue se samo zavre" in w.report(p)


# ---------- databaze potravin: baleni a porce ----------
def test_baleni_a_porce():
    import build_foods_dump as b
    assert b.grams("500 g") == 500 and b.grams("1,5 l") == 1500 and b.grams("6 x 25 g") == 150
    assert b.grams("33cl") == 330 and b.grams("") == 0 and b.grams("abc") == 0
    o = b.convert({"product_name": "Jogurt", "energy-kcal_100g": "60", "proteins_100g": "4", "fat_100g": "3",
                   "carbohydrates_100g": "5", "quantity": "150 g", "serving_size": "30 g", "code": "1"})
    assert o["q"] == 150 and o["sv"] == 30
