"""Cteni akcnich letaku Lidl a Billa z PDF.

Oba letaky maji v PDF skutecny text: nazev produktu, popis (gramaz, cena za 100 g), velkou akcni cenu
a malou puvodni (preskrtnutou / "bezna cena"). Parser podle pisma najde ceny a nazvy a spoji je podle polohy.
Vraci seznam {"n": nazev s gramazi, "p": akcni cena, "o": puvodni cena, "v": "do 8.12.", "page": strana}.

Samostatne: python leaflet_pdf.py lidl|billa letak.pdf [cisla stran]"""
import re
import pdfplumber
from albert_pdf import _expected, _consistent, MEAS

PRICE = re.compile(r"^(\d{1,4})[.,](\d{2})/?$")
VALID = re.compile(r"do\s+(?:[a-zúýěčřšžíáé]+\s+)?(\d{1,2})\.\s?(\d{1,2})\.", re.I)


def _p(t):
    m = PRICE.match(t)
    return float(f"{m.group(1)}.{m.group(2)}") if m else None


def _words(page):
    return page.extract_words(extra_attrs=["fontname", "size"])


def _font(w):
    return w["fontname"].split("+")[-1]


def _lines(ws, gap=1.2):
    """Slova na stejnem radku (podobny top) a blizko sebe slouci do radku."""
    out = []
    for w in sorted(ws, key=lambda w: (w["top"], w["x0"])):
        for ln in out:
            if abs(ln["top"] - w["top"]) <= w["size"] * 0.35 and -2 <= w["x0"] - ln["x1"] <= w["size"] * gap:
                ln["text"] += " " + w["text"]
                ln["x1"] = max(ln["x1"], w["x1"])
                ln["bottom"] = max(ln["bottom"], w["bottom"])
                break
        else:
            out.append({"text": w["text"], "x0": w["x0"], "x1": w["x1"], "top": w["top"], "bottom": w["bottom"],
                        "size": w["size"]})
    return out


def _blocks(lines, lead=0.9, xtol=8, centered=False):
    """Radky pod sebou slouci do bloku (viceradkovy nazev). centered=True: radky jsou zarovnane na stred."""
    out = []
    for ln in sorted(lines, key=lambda l: l["top"]):
        for b in out:
            gap = ln["top"] - b["bottom"]
            if centered:
                same = min(ln["x1"], b["x1"]) - max(ln["x0"], b["x0"]) > 0 and \
                    abs((ln["x0"] + ln["x1"]) / 2 - (b["x0"] + b["x1"]) / 2) < 40
            else:
                same = abs(ln["x0"] - b["x0"]) <= xtol
            if same and -2 <= gap <= ln["size"] * lead:
                b["text"] += " " + ln["text"]
                b["bottom"] = ln["bottom"]
                b["x0"], b["x1"] = min(b["x0"], ln["x0"]), max(b["x1"], ln["x1"])
                break
        else:
            out.append(dict(ln))
    return out


def _desc(block, lines, size):
    """Popis (gramaz, cena za 100 g) = radky hned pod nazvem."""
    d, last = [], block["bottom"]
    for ln in sorted((l for l in lines if l["top"] >= block["bottom"] - 2 and
                      min(l["x1"], block["x1"] + 30) - max(l["x0"], block["x0"] - 30) > 0), key=lambda l: l["top"]):
        if ln["top"] - last > size * 1.6:
            break
        d.append(ln["text"])
        last = ln["bottom"]
    return " ".join(d)


def _name(block, desc):
    n = block["text"].replace("(cid:520)", "ff").replace("(cid:524)", "fi")  # ligatury v pisme Billy
    n = re.sub(r"\(cid:\d+\)", "", n)
    n = re.sub(r"\s+", " ", n).strip(" /,")
    n = re.sub(r"\b([A-ZÁ-Ž]) ([a-zá-ž]{2,})", r"\1\2", n)  # "C hicken" -> "Chicken" (inicialka)
    n = re.sub(r"(\w)- (\w)", r"\1-\2", n).replace("/ ", "/")
    m = MEAS.search(desc)
    if m and not MEAS.search(n):
        n = f"{n} {m.group(0)}"
    return n


def _valid(text):
    m = VALID.search(text or "")
    return f"do {int(m.group(1))}.{int(m.group(2))}." if m else None


# ---------------- Lidl ----------------
def lidl_page(page):
    ws = _words(page)
    names = [w for w in ws if "CondPro-Bold" in _font(w) and 11 <= w["size"] <= 16]
    descs = [w for w in ws if "CondPro" in _font(w) and "Bold" not in _font(w) and 9 <= w["size"] <= 11.5]
    mains = [w for w in ws if "LidlFontPrice" in _font(w) and w["size"] >= 30 and _p(w["text"])]
    olds = [w for w in ws if _font(w).startswith("LidlFontPro-Book") and 10 <= w["size"] <= 20 and _p(w["text"])]
    if not mains or not names:
        return []
    blocks = _blocks(_lines(names), xtol=6)
    dl = _lines(descs)
    used, out = set(), []
    for m in sorted(mains, key=lambda w: w["top"]):
        cand = [b for b in blocks if id(b) not in used and abs(b["x0"] - m["x0"]) <= 14
                and 0 <= m["top"] - b["bottom"] < 260]
        if not cand:
            continue
        b = min(cand, key=lambda b: m["top"] - b["bottom"])
        used.add(id(b))
        o = [w for w in olds if abs(w["top"] - m["top"]) < 40 and m["x0"] < w["x0"] < m["x0"] + 200]
        p = _p(m["text"])
        old = _p(min(o, key=lambda w: abs(w["top"] - m["top"]))["text"]) if o else None
        out.append({"n": _name(b, _desc(b, dl, 10.3)), "p": p, "o": old if old and old > p else None})
    return out


# ---------------- Billa ----------------
def billa_page(page):
    import math
    ws = _words(page)
    names = [w for w in ws if _font(w).startswith("Axiforma-Black") and 6.5 <= w["size"] <= 10]
    descs = [w for w in ws if _font(w).startswith("Axiforma-Medium") and 4.5 <= w["size"] <= 7.5]
    pw = [w for w in ws if "PoliticaCrossed" in _font(w) and _p(w["text"])]
    mains = [w for w in pw if w["size"] >= 18]
    olds = [w for w in pw if w["size"] < 14]
    multi = [w for w in ws if w["text"].lower() in ("koupi", "kupte", "zaplaťte")]
    if not mains or not names:
        return []
    dl = _lines(descs)
    blocks = [b for b in _blocks(_lines(names, gap=0.8), centered=True)
              if re.search(r"[a-zěščřžýáíéúů]", b["text"]) and len(b["text"]) >= 4]
    for b in blocks:
        b["desc"] = _desc(b, dl, 6.5)
    tags = []
    for m in mains:
        p = _p(m["text"])
        cand = [w for w in olds if 5 <= w["top"] - m["top"] <= 50 and -10 <= w["x0"] - m["x0"] <= 130]
        o = None
        if cand:
            w = min(cand, key=lambda w: abs(w["top"] - m["top"]) + abs(w["x0"] - m["x0"]))
            # "pri koupi 1 ks 42,90" (vicekusova akce) neni puvodni cena
            if not any(abs(k["top"] - w["top"]) < 6 and 0 < w["x0"] - k["x1"] < 60 for k in multi):
                o = _p(w["text"])
        tags.append({"p": p, "o": o if o and o > p else None, "alts": [p] + ([o] if o else []),
                     "cx": (m["x0"] + m["x1"]) / 2, "cy": (m["top"] + m["bottom"]) / 2})
    if not blocks:
        return []
    import numpy as np
    from scipy.optimize import linear_sum_assignment
    C = np.full((len(tags), len(blocks)), 1e6)
    for i, t in enumerate(tags):
        for j, b in enumerate(blocks):
            d = math.hypot(t["cx"] - (b["x0"] + b["x1"]) / 2, t["cy"] - (b["top"] + b["bottom"]) / 2)
            exp = _expected(b["desc"])
            if exp:
                d += -80 if _consistent(t, exp) else 60
            C[i, j] = d
    out = []
    rows, cols = linear_sum_assignment(C)
    for i, j in zip(rows, cols):
        if C[i, j] <= 170:
            b = blocks[j]
            out.append({"n": _name(b, b["desc"]), "p": tags[i]["p"], "o": tags[i]["o"]})
    return out


PARSERS = {"lidl": lidl_page, "billa": billa_page}


def parse_pdf(path, store, pages=None, valid=None):
    """Vrati produkty s puvodni cenou (jen ty maji smysl jako akce)."""
    out, seen = [], set()
    fn = PARSERS[store]
    with pdfplumber.open(path) as pdf:
        for i, page in enumerate(pdf.pages):
            if pages and i not in pages:
                continue
            if valid is None and i < 3:
                valid = _valid(page.extract_text())
            for it in fn(page):
                key = it["n"].lower()
                if not it["o"] or key in seen or len(it["n"]) < 3:
                    continue
                seen.add(key)
                it["page"] = i + 1
                out.append(it)
    for it in out:
        it["v"] = valid
    return out


if __name__ == "__main__":
    import sys
    for x in parse_pdf(sys.argv[2], sys.argv[1], {int(a) - 1 for a in sys.argv[3:]} or None):
        print(x)
