# CLAUDE.md – EatMaxing

Tento súbor popisuje projekt pre Claude Code (a ľudí), aby sa dal rýchlo upravovať bez čítania celého repozitára.

## Čo appka robí

EatMaxing je mobilná webová appka (PWA) v **češtine** pre nakupovanie a stravovanie podľa akciových letákov obchodov **Albert, Lidl a Billa** (Brno). Funkcie (sekcie v `index.html`, prepínajú sa funkciou `go(id)`, menu je pole `T` vo funkcii `draw()`):

| Sekcia (`<section id>`) | Menu | Čo robí |
|---|---|---|
| `home` | Domů | dnešné kalórie, hlavný jedálniček, nahratie účtenky (AI vytiahne ceny) |
| `deals` | Potraviny | akciové a bežné ceny z `deals.json`, filtre (diéta, kategória, výživa), „Kde je to nejlevnější?“ |
| `recipes` | Recepty | recepty, ktorých suroviny sú práve v akcii (recepty sú natvrdo v poli `R`) |
| `budget` | Tvorba jídelníčku | plánovač jedálnička podľa rozpočtu, dní, počtu jedál a kalorického cieľa; „Moje jídla“, „Suroviny – co mám doma“, rýchly nákup podľa sumy |
| `plans` | Jídelníček | uložené jedálničky |
| `kcal` | Kalorie | kalorické tabuľky: zápis jedla (vyhľadávanie vo `foods.json`, čiarový kód cez Open Food Facts API, AI rozpoznanie z fotky/popisu), aktivity (MET), týždenný prehľad |
| `leaflets` | Letáky | stav sťahovania letákov za každý obchod |
| `cart` | Seznam | nákupný zoznam rozdelený podľa obchodov, „Nakoupeno“ započíta úsporu |
| `profile` | (tlačidlo 👤) | osobné údaje a denný cieľ, váha, rozpočet, alergie, obľúbené, vzhľad, záloha dát, prihlásenie |

AI funkcie (fotka jedla, účtenka) volajú priamo z prehliadača `https://api.anthropic.com/v1/messages` s **vlastným kľúčom používateľa** uloženým v `localStorage` (`em_ai_key`). Na serveri nie je žiadny backend.

## Štruktúra súborov

```
index.html              celá appka: HTML + CSS (<style>) + JS (<script>) v jednom súbore (~180 kB, minifikovaný štýl)
sw.js                   service worker: network-first, pri výpadku siete cache (offline režim)
deals.json              dáta z letákov – generuje scrape.py, commituje bot, NEUPRAVOVAŤ ručne
foods.json              databáza potravín (~15 tis. CZ produktov z Open Food Facts) – generuje build_foods_dump.py
scrape.py               scraper letákov (Playwright) → deals.json
albert_pdf.py           parser PDF letáku Albert (pdfplumber + scipy) – volá ho scrape.py
build_foods_dump.py     doplní foods.json z CSV exportu Open Food Facts (používa ho workflow)
build_foods.py          staršia varianta cez OFF API (pomalá, limity dotazov) – workflow ju nepoužíva
icon-192.png, icon-512.png   ikony PWA
README.md               návod na nasadenie (česky)
update.yml              STARÁ kópia workflowu v koreni repa – GitHub ju nespúšťa, platí .github/workflows/update.yml
.github/workflows/
  update.yml            „Update leaflets“ – každý deň 5:00 UTC, scrape.py → commit deals.json
  foods.yml             „Update food database“ – 1. deň v mesiaci 3:00 UTC, build_foods_dump.py → commit foods.json
```

Nie je tu žiadny build, bundler, npm ani testy. Čo je v `main`, to beží na webe.

## Odkiaľ index.html berie dáta

1. **Zabudované ukážkové dáta** – na začiatku `<script>`: `S` (zoznam obchodov), `D` (ukážkové akcie), `R` (recepty), `MS` (typy jedál). Slúžia ako záloha, kým sa nenačíta `deals.json`.
2. **`deals.json`** – funkcia `ldd()` ho stiahne (`fetch("deals.json?"+Date.now())`) pri štarte a pri návrate do appky. Pre každý obchod v `L` nahradí položky v `D` dátami z `stores[obchod].deals`, z `prices` naplní históriu bežných cien `PH` (`learnRP()`).
3. **`foods.json`** – funkcia `ldf()` ho stiahne a namapuje do `FJ` (vyhľadávanie v kalorických tabuľkách).
4. **Open Food Facts API** – dohľadanie produktu podľa čiarového kódu, ktorý nie je vo `foods.json`.
5. **`localStorage`** – všetky používateľské dáta: `em_prof` (profil, nastavenia, obľúbené, plány…), `bh_log` (denník jedál a aktivít), `em_theme`, `em_ai_key`.
6. **Supabase** (voliteľné, zatiaľ nezapnuté) – pozri nižšie.

### Formát `deals.json`

```jsonc
{
  "run": "2026-12-03T04:47:19+00:00",          // čas posledného úspešného behu (riadi 2-denný interval)
  "stores": {
    "Albert": {
      "updated": "…ISO čas…", "valid": "aktuální", "status": "ok" | "error",
      "deals": [ { "n": "Banány 1 kg", "e": "🍌", "p": 19.9, "o": 44.9, "v": "do 8.12.", "img": "https://…" } ]
    }, "Lidl": {…}, "Billa": {…}
  },
  "prices": [ { "s": "Albert", "n": "…", "p": 49.9, "t": "2026-12-03" } ]  // bežné ceny (o) za posledných 150 dní, max 4000
}
```
`n` názov, `e` emoji, `p` akciová cena, `o` pôvodná cena, `v` platnosť, `img` obrázok (nepovinné).

### Formát `foods.json`
`[{"n": názov, "b": značka, "k": kcal, "p": bielkoviny, "t": tuky, "s": sacharidy, "f": vláknina, "c": čiarový kód}]`, všetko na 100 g. Zdroj Open Food Facts (licencia ODbL – zdroj treba uvádzať).

## Ako funguje scrape.py

Spúšťa sa v GitHub Actions (`python scrape.py`, pri ručnom spustení `--force`).

1. **Kontrola čerstvosti** – ak `deals.json.run` je mladší než 40 h (`MAX_AGE`) a nie je `--force`, skončí. Denný cron + 40 h = reálna aktualizácia každý druhý deň.
2. Pre každý obchod v `STORES` spustí headless Chromium (Playwright, `cs-CZ`) a v `scrape()`:
   - otvorí štartovacie URL, odklikne cookies, poscrolluje (lazy-load),
   - **z DOM** vytiahne karty produktov (selektor `CARD` + heuristika `GENERIC_JS`: blok textu s 2–5 rôznymi cenami) a rozparsuje ich `parse_card()`,
   - **z JSON odpovedí** (XHR/fetch), ktoré stránka sťahuje na pozadí, rekurzívne hľadá objekty s názvom + cenou + pôvodnou cenou (`walk()`, `find_price()`),
   - nájde odkazy na akcie/letáky (`KEY`, `PRIORITY`, `SKIP`) a prejde ich max `MAX_PAGES`,
   - **Albert (`pdf: True`)**: z JSON odpovedí vyberie URL aktuálnych PDF letákov (`pdf_urls()`), stiahne ich a prečíta cez `albert_pdf.parse_pdf()` (cenovky podľa fontu `Draft22`, názvy `BoldCondensed`, párovanie cenovka↔názov cez `linear_sum_assignment`). Záloha: `leaflets/albert.pdf` v repe (priečinok zatiaľ neexistuje).
   - **Billa (`viewer: True`)**: hľadá PDF v prehliadači letákov Publitas – zatiaľ len **loguje** nájdené odkazy, nič z nich neparsuje.
3. **Filter potravín** (`FOOD_ONLY`): pri DOM/JSON položkách musí názov zodpovedať regexu `FOOD`; pri PDF (Albert) sa naopak vyradia len zjavné nepotraviny regexom `NONFOOD`.
4. **Ochrana dát**: ak obchod nájde < 5 položiek alebo menej ako polovicu predchádzajúceho počtu (pri ≥ 20), ponechajú sa staré dáta a `status` sa nastaví na `error`.
5. `update_prices()` doplní históriu bežných cien do `prices`. `run` sa zapíše len ak aspoň jeden obchod uspel – inak sa to skúsi znova ďalší deň.
6. Pri problémoch ukladá do `debug/` screenshoty, HTML a prehľad JSON odpovedí (v Actions ako artefakt `debug`).

Lokálne spustenie: `pip install playwright pdfplumber scipy numpy && playwright install chromium && python scrape.py --force`. Parser PDF samostatne: `python albert_pdf.py letak.pdf [čísla strán]`.

## GitHub Actions

- **Update leaflets** (`.github/workflows/update.yml`): denne 5:00 UTC + ručne (Run workflow = `--force`). Nainštaluje Playwright, pdfplumber, scipy, numpy, spustí `scrape.py`, nahrá `debug/` ako artefakt a ak sa `deals.json` zmenil, commitne ho ako `leaflet-bot` („Update leaflets“) **priamo do `main`**.
- **Update food database** (`.github/workflows/foods.yml`): 1. dňa v mesiaci 3:00 UTC + ručne. Prúdovo stiahne ~1 GB CSV export Open Food Facts, vyfiltruje Českú republiku a doplní (nie prepíše) `foods.json`; commit „Update food database“.
- Oba workflowy potrebujú `permissions: contents: write`. Keďže bot pushuje do `main`, pred vlastným pushom treba `git pull`, inak vznikne konflikt hlavne v `deals.json`.

## Čo je nedokončené / známe problémy

- **Supabase (prihlásenie a synchronizácia)** – kód je hotový (`var AC={url:"",key:""}` v `index.html`, Supabase JS z CDN, Google/Apple/e-mail, profil sa ukladá cez `SB.auth.updateUser({data:{profile:P}})`), ale **`AC` je prázdne**, takže prihlásenie nefunguje a tlačidlá len hlásia, že služba nie je pripojená. Treba vytvoriť Supabase projekt, doplniť URL + anon key a nastaviť providerov/redirect URL (postup v README). Denník jedál (`bh_log`) sa nesynchronizuje ani potom.
- **Lidl scraping** – nefunguje spoľahlivo: v aktuálnom `deals.json` je len 6 položiek, z toho väčšina nepotraviny (napr. „Dámské triko s dlouhými rukávy“ prešlo filtrom, lebo „ruk**ávy**“ obsahuje „kávy“ z regexu `FOOD`; podobne lepiaca pištoľ či hračky). Treba nájsť zdroj dát (JSON API, PDF letáku) a sprísniť filter.
- **Billa scraping** – len 8 položiek a podozrivé pôvodné ceny (napr. pomaranče aj bravčová pliecka majú `o: 197.29`), teda zle spárované ceny. Prehliadač Publitas sa iba prieskumne loguje, PDF sa zatiaľ neparsuje.
- **Albert** funguje (cez PDF leták, stovky položiek).
- `sw.js` a `index.html` odkazujú na `manifest.webmanifest`, ktorý **v repe chýba** → 404 a `cache.addAll()` v service workeri zlyhá, takže offline cache sa neinštaluje. Treba manifest doplniť (alebo ho vyradiť zo `SHELL`).
- `update.yml` v koreni je zastaraná duplicita workflowu (bez pdfplumber/scipy) – dá sa zmazať.
- URL a selektory v `scrape.py` sú heuristiky; pri zmene webov obchodov sa rozbijú – pozri log v Actions a artefakt `debug`.

## Pravidlá pre úpravy

- **Appka je v češtine.** Všetky texty v UI píš po česky (nie slovensky), vrátane chybových hlášok a placeholderov. Komentáre v Python skriptoch sú po česky bez diakritiky – drž ten štýl.
- **Všetko je v jednom `index.html`** (HTML, CSS aj JS). Nevytváraj samostatné `.js`/`.css` súbory, frameworky, build kroky ani npm závislosti. Externé knižnice len cez CDN `<script>`, ak je to nevyhnutné.
- Kód v `index.html` je hustý, minifikovaný štýl (krátke názvy ako `D`, `R`, `P`, `$()`, `draw()`, `go()`), `var` a `function` – kvôli kompatibilite s mobilmi. Pri úpravách zachovaj tento štýl, nerob refaktoring celého súboru a meň len potrebné miesta (súbor je veľký, edituj cielene).
- Pri vydaní zmeny zvýš `APPV` v `index.html` (zobrazuje sa v hlavičke) a ak sa mení obsah cache, aj `CACHE` v `sw.js`, aby sa používateľom načítala nová verzia.
- Nemeň formát `deals.json` / `foods.json` bez súčasnej úpravy `ldd()`/`ldf()` v `index.html` aj generujúcich skriptov. Tieto súbory needituj ručne – generujú ich workflowy.
- Používateľské dáta sú v `localStorage` (`em_prof`, `bh_log`, …); pri zmene ich štruktúry zachovaj spätnú kompatibilitu so starými uloženými dátami.
- Žiadne API kľúče ani tajomstvá do repa (Supabase anon key je verejný a smie byť v `AC`; Anthropic kľúč patrí len do `localStorage` používateľa).
- **Nasadenie**: GitHub Pages z vetvy **`main`**, koreň repa. Čo sa zmerguje do `main`, je hneď naživo. Overuj zmeny pred zlúčením (otvor `index.html` cez lokálny server, napr. `python -m http.server`, kvôli `fetch` JSON súborov).
- Ceny sú orientačné a appka nie je zdravotné poradenstvo – tieto upozornenia (footer, texty) nemazať.
