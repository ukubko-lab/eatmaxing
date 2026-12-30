"""Strazce letaku: zjisti, ktery obchod se nestahuje, a pripravi text GitHub issue.

python leaflet_watch.py [vysledek_kroku_scrape]
- vypise text issue (Markdown), kdyz je nejaky problem; jinak nevypise nic
- workflow update.yml pak issue zalozi, nebo ho zavre, kdyz je vse v poradku
"""
import datetime as dt
import json
import pathlib
import sys

MAX_DAYS = 3          # data starsi nez 3 dny = problem (scraper bezi kazdy 2. den)


def problems(data, now=None, scrape_ok=True):
    """Vrati seznam problemu (text pro cloveka)."""
    now = now or dt.datetime.now(dt.timezone.utc)
    out = []
    if not scrape_ok:
        out.append("Krok stahovani letaku (scrape.py) nebo kontrola dat skoncil chybou – nove akce se neulozily.")
    for name, st in (data.get("stores") or {}).items():
        n = len(st.get("deals") or [])
        try:
            age = (now - dt.datetime.fromisoformat(st.get("updated"))).total_seconds() / 86400
        except (TypeError, ValueError):
            age = None
        if st.get("status") != "ok":
            out.append(f"**{name}**: posledni stazeni se nepovedlo, appka ukazuje stara data"
                       + (f" ({age:.0f} dni, {n} akci)" if age is not None else "") + ".")
        elif age is not None and age > MAX_DAYS:
            out.append(f"**{name}**: data jsou stara {age:.0f} dni.")
        elif n < 5:
            out.append(f"**{name}**: jen {n} akci.")
    return out


def report(items):
    return ("Strazce letaku nasel problem:\n\n" + "\n".join(f"- {x}" for x in items) +
            "\n\nCo delat: v Actions otevri posledni beh **Update leaflets**, stahni artefakt `debug` "
            "(screenshoty, HTML, prehled JSON) a podle nej uprav `scrape.py`, `leaflet_pdf.py` nebo `albert_pdf.py`. "
            "Issue se samo zavre, az se letaky zase stahnou.\n")


if __name__ == "__main__":
    ok = (sys.argv[1] if len(sys.argv) > 1 else "success") == "success"
    p = pathlib.Path("deals.json")
    data = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    items = problems(data, scrape_ok=ok)
    if items:
        print(report(items))
