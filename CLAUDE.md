# EatMaxing – podklady pre Claude Code

Claude Code tento súbor načíta na začiatku každej session.

## Kto som a ako so mnou komunikovať
- Píšem po slovensky, odpovedaj po slovensky. **Texty v appke sú v češtine** (appka je pre Brno, ceny v Kč). Komentáre v Python skriptoch sú po česky bez diakritiky.
- Nie som programátor. Vysvetľuj stručne, čo si zmenil a čo mám skontrolovať. Pri dizajne mi vždy daj **viac návrhov na výber**.
- Doteraz som súbory nahrával ručne cez GitHub web („Add file → Upload files“). V Claude Code môžeš commitovať priamo.
- Po každej zmene appky zvýš verziu `APPV` v `index.html` (zobrazuje sa dole v Profile, podľa nej viem, že mám novú verziu). Keď sa mení obsah offline cache, zvýš aj `CACHE` v `sw.js`.

## Čo appka je
Webová appka (PWA) **EatMaxing** pre Brno: akcie z letákov Albert, Lidl, Billa + kalorické tabuľky + tvorba jedálnička podľa kalórií a rozpočtu + nákupný zoznam.
- Živá stránka: https://ukubko-lab.github.io/eatmaxing/ (GitHub Pages z vetvy **`main`**, koreň repozitára). Čo je v `main`, je hneď naživo.
- Hlavný cieľ appky: **dobrý jedálniček podľa kalórií (priorita 1), čo najlacnejší (priorita 2), z toho nákupný zoznam.**
- Návrhy nového dizajnu: https://claude.ai/artifact/CgX2oQgLgqB5DF9586JHwJ (Claude Design canvas)

## Súbory v repozitári
| Súbor | Čo robí |
|---|---|
| `index.html` | celá appka (~200 kB, vanilla JS, HTML + CSS + JS v jednom súbore), aktuálne **v4.26** |
| `deals.json` | akcie z letákov + história bežných cien (generuje workflow, ručne neupravovať) |
| `foods.json` | databáza ~15 400 českých potravín z Open Food Facts (generuje workflow), voliteľne `q` balenie a `sv` porcia v g |
| `scrape.py` | scraper letákov (Playwright) |
| `albert_pdf.py` | parser PDF letáku Albertu (pdfplumber + scipy) |
| `leaflet_pdf.py` | parser PDF letákov Lidl a Billa (`parse_pdf(cesta, "lidl"/"billa")`) |
| `build_foods_dump.py` | stiahne oficiálny CSV export Open Food Facts, vyfiltruje ČR → `foods.json` |
| `leaflet_watch.py` | strážca letákov: keď sa obchod nestiahne (status ≠ ok, dáta staršie ako 3 dni, < 5 akcií alebo chyba behu), `update.yml` založí GitHub issue „Letáky se nestahují“ (štítok `letaky`) a keď je všetko OK, zavrie ho |
| `i18n/sk.js`, `i18n/en.js` | preklady appky (slovník česky text → preklad, pravidlá, `un`/`gn`/`lb` pre suroviny); načítajú sa len pri zvolenom jazyku |
| `sw.js`, `icon-192.png`, `icon-512.png` | PWA (inštalácia na plochu, offline; sw je network-first, `foods.json` ide z cache `eatmaxing-data` a na pozadí sa overí ETag) |
| `fonts/` | písma Inter a Space Grotesk (woff2, SIL OFL) – appka nenačítava nič z Google Fonts |
| `og.png` | náhľad odkazu pri zdieľaní (1200×630, meta `og:*`) |
| `manifest.webmanifest` | PWA manifest (názov, ikony, farby); je aj v offline cache `sw.js` |
| `.github/workflows/update.yml` | „Update leaflets“ |
| `.github/workflows/foods.yml` | „Update food database“ |
| `.github/workflows/test.yml` | „Testy“ – pri každom pushe a PR |
| `tests/` | `app.spec.js` (Playwright, appka v prehliadači), `test_scraper.py` (pytest: filter potravín, ceny, výber letákov, dáta, manifest) |
| `package.json`, `package-lock.json`, `playwright.config.js` | len pre testy (appka npm nepotrebuje) |
| `README.md` | starší popis |

Appka nemá build. Testy:
- `python -m pytest tests` (bez internetu a prehliadača),
- `npm ci && npx playwright install chromium && npx playwright test` – súbory appky sa servírujú priamo z disku cez `context.route` na `https://app.local/` (https kvôli service workeru), cudzie adresy sa blokujú. Testy zlyhajú aj pri akejkoľvek JS chybe na stránke.
- Nová funkcia appky = pridať test do `tests/app.spec.js`.

## Automatizácia (GitHub Actions)
- **update.yml**: cron `0 5 * * *` (denne 05:00 UTC). `scrape.py` reálne obnoví dáta len ak sú staršie ako 40 h (`MAX_AGE`), teda každý 2. deň. Ručné spustenie posiela `--force`. Inštaluje `playwright pdfplumber scipy numpy pytest`, nahráva `debug/` ako artefakt, pred commitom spustí `pytest tests` (pri chybe sa nič neuloží), commituje `deals.json` (user `leaflet-bot`) **priamo do `main`**.
- **foods.yml**: cron `0 3 1 * *` (1. deň v mesiaci) + ručne, spúšťa `python build_foods_dump.py`, commituje `foods.json`.
- **test.yml**: pri každom pushe a PR dva joby – pytest a Playwright (`npx playwright test`, pri chybe nahrá `playwright-report`).
- update.yml má na konci krok **Strážca letákov** (`leaflet_watch.py`, `if: always()`, oprávnenie `issues: write`).
- update.yml robí `git pull --rebase` pred push. Aj pred vlastným pushom do `main` treba najprv stiahnuť commity bota.

## Ako funguje scrape.py
1. Ak je `deals.json.run` mladší ako 40 h a nie je `--force`, skončí.
2. Pre každý obchod v `STORES` otvorí headless Chromium (`cs-CZ`), odklikne cookies, poscrolluje a zbiera produkty:
   - z **DOM** (selektor `CARD` + heuristika `GENERIC_JS`: blok textu s 2–5 cenami → `parse_card()`),
   - zo zachytených **JSON odpovedí** XHR/fetch (`walk()`, `find_price()` – názov + cena + pôvodná cena),
   - prejde nájdené odkazy na akcie (`KEY`, `PRIORITY`, `SKIP`, max `MAX_PAGES`).
   - **Albert** (`pdf: True`): z `GetLeaflets` JSON vyberie PDF aktuálnych letákov (`pdf_urls()`) a prečíta ich cez `albert_pdf.parse_pdf()`. Záloha: `leaflets/albert.pdf` v repe (priečinok zatiaľ neexistuje).
   - **Lidl a Billa** (`leaflet: "lidl"/"billa"`): `leaflet_pdfs()` nájde PDF aktuálnych letákov a prečíta ich cez `leaflet_pdf.parse_pdf()`.
     - Lidl: slug letáku z odkazov `/letak/<slug>` na lidl.cz → API `endpoints.leaflets.schwarz/v4/flyer?flyer_identifier=<slug>&region_id=0` → `pdfUrl` + `relatedFlyers`; berú sa len „akcni-letak-…“ (nie „Spotřební zboží“).
     - Billa: prehliadače `view.publitas.com/billa-cz/<slug>` (z `spreads.json` v sieti alebo odkazov) → v HTML `downloadPdfUrl`; berú sa „…letak…“/„…klub…“, nie `special-*` (iné mestá).
     - Dátumy v slugu: „7-12-9-12-2026“ aj cez Nový rok „28-12-2026-3-1-2027“ (rok aj pri prvom dátume – kvôli tomu sa Lidl od 26. 12. 2026 nesťahoval, opravené).
     - `pick()` vyberie letáky platné dnes alebo začínajúce do 2 dní (dátumy zo slugu, `span()`), platnosť `v` = „do 6.12.“ alebo „od 7.12. do 9.12.“.
     - Záloha: `leaflets/lidl.pdf`, `leaflets/billa.pdf`.
3. Filter potravín: `NONFOOD` (nepotraviny, aj značky Lidlu ako Parkside, Silvercrest…) vyradí vždy; DOM/JSON položky navyše musia zodpovedať `FOOD` (kmeň musí byť na **začiatku slova**, inak „rukávy“ obsahuje „kávy“). `add_item()` zahodí akciu, ak `o > 4 × p` alebo `o ≤ p` (zle spárovaná pôvodná cena).
4. Ochrana: < 5 položiek alebo < 50 % predošlého počtu (pri ≥ 20) → nechajú sa staré dáta, `status: "error"`.
5. `update_prices()` doplní históriu bežných cien. `run` sa zapíše len ak aspoň jeden obchod uspel.
6. Diagnostika ide do `debug/` (screenshoty, HTML, prehľad JSON odpovedí).

Lokálne: `pip install playwright pdfplumber scipy numpy && playwright install chromium && python scrape.py --force`. PDF parser samostatne: `python albert_pdf.py letak.pdf [čísla strán]`, `python leaflet_pdf.py lidl|billa letak.pdf [čísla strán]`. Lokálne s iným Chromiom: premenná `CHROMIUM_PATH`.

## Dáta
### deals.json
`{"run": ISO, "stores": {"Albert": {"status": "ok", "updated": ISO, "valid": "aktuální", "deals": [...]}, "Lidl": {...}, "Billa": {...}}, "prices": [...]}`
- deal: `n` názov (s gramážou, ak je), `p` akciová cena, `o` pôvodná cena, `e` emoji, `v` platnosť napr. `"do 17.11."`, `img` (nepovinné)
- `prices`: história bežných cien `{s, n, p, t}` (cena pred zľavou z letákov, drží sa 150 dní, max 4000)
- **Albert**: z `GetLeaflets` JSON sa nájde Publitas PDF → `albert_pdf.py` (ceny font `Draft22…`, názvy `…BoldCondensed`; párovanie cien a názvov Hungarian algoritmom). Funguje, ~600–900 akcií. Cena je cena s appkou Můj Albert. Opravené: vedľajšia cena musí mať aspoň 20 % veľkosti hlavnej (`MIN_ALT`) – drobné čísla z náhľadov iných letákov („Merci 250 g“ z 2 999 Kč) sa už nepárujú.
- **Lidl** (od v4.10): akcie z PDF letákov (`leaflet_pdf.lidl_page`): názov `LidlFontCondPro-Bold`, popis `CondPro-Book` (gramáž), akciová cena `LidlFontPrice` (veľká), pôvodná `LidlFontPro-Book` vpravo od nej; názov je v rovnakom stĺpci nad cenou. ~140 potravín z 2 letákov (5. 12.). DOM/JSON z lidl.cz dáva hlavne nepotraviny.
- **Billa** (od v4.10): PDF z Publitas (`leaflet_pdf.billa_page`): akciová cena `PoliticaCrossed` ≥ 18 pt, pôvodná malým `PoliticaCrossed` pod/vpravo od nej („22,90/“), názvy `Axiforma-Black` (centrované, viacriadkové), popis `Axiforma-Medium`; párovanie Hungarian algoritmom + kontrola ceny za 100 g. Viackusové akcie („při koupi 1 ks“) a „NAŠE CENA“ bez pôvodnej ceny sa preskočia. ~130 potravín.
Billa aj Albert zrušili e-shopy (bežné ceny online nie sú).

### foods.json
`[{"n","b","k","p","t","s","f","c"}]` = názov, značka, kcal, bielkoviny, tuky, sacharidy, vláknina na 100 g, čiarový kód. Licencia ODbL (Open Food Facts) – v appke musí byť uvedený zdroj.

## Architektúra index.html (dôležité globály a funkcie)
- Načítanie dát: `ldd()` stiahne `deals.json` (nahradí akcie v `D` podľa obchodov v `L`, históriu do `PH`), `ldf()` stiahne `foods.json` do `FJ`. Pred načítaním platia zabudované ukážkové akcie v `D`.
- Navigácia: sekcie `<section id>`, prepína `go(id)`, menu je pole `T` v `draw()`.
- `localStorage`: `em_prof` (= objekt `P`, profil a takmer všetky nastavenia), `bh_log` (= `DL`, denník kalórií po dňoch), `em_theme`, `em_ai_key` (vlastný Anthropic API kľúč používateľa).
- `P` obsahuje okrem iného: `sex, age, h, w, act, goal, bud, al` (alergie), `fv` (obľúbené), `sv` (úspory), `wh` (váha), `rc` (nedávne), `qm` (rýchle jedlá), `own` (vlastné jedlá), `plans` + `planA` (uložené jedálničky), `mp`/`mpl` (aktuálny plán), `pan` (zásoby doma), `rp` (vlastné ceny), `rph` (naučené bežné ceny), `rcp` (účtenky), `bl` (vylúčené produkty), `xl`/`ck` (položky zoznamu mimo letákov, odškrtnuté), `ap`/`ad` (plán aktivít), `gclk` (kliknuté ciele).
- `D` = aktuálne akcie, `cart` = nákupný zoznam (index do `D` → počet).
- Recepty (v4.11, ~45, všetky na **1 porciu**): zapisujú sa krátko `{m, m2?, ck, tm, n, e, i:[["kľúč", gramy, "vlastný názov v 2. páde"?]], s:[kroky]}`, ovocie `{m:3, f:1}`; `mkR()` ich prevedie na plný tvar (`nw:1`) → `R0`, + vlastné jedlá → `R` (`rbR()`). `m` = 0 raňajky|1 obed|2 večera|3 svačina, `m2` = aj iný typ jedla, `ck` = 0 bez varenia, 1 rýchle/čerstvé, **2 varenie do zásoby (len obedy, vydrží 3 dni)**, `tm` minúty. Starý formát (`p: "N porce"`, `i:[{k,a,t}]`) ostáva pre vlastné jedlá.
- **Množstvá pre ľudí**: `UN[kľúč] = [g na kus, krok, gramy v zátvorke?, 1, 2–4, 5+, zlomok]` (vajcia, krajíce chleba, lyžice vločiek/oleja, plátky šunky, banány…), `GN` názvy v 2. páde pre gramy, `ingT()` text („2 vejce“, „3 krajíce chleba (150 g)“, „150 g kuřecích prsou“), `mpAm(r,x)` zaokrúhlené množstvá porcie (kcal sa počítajú z nich – `mpKc`).
- Suroviny: `N[kľúč] = [kcal,b,t,s]` na 100 g, `LB` názvy, `FB` vláknina, `FBD` záložné bežné ceny (odhady), `NEG[kľúč]` regex vylúčení (aby „smetana“ nenašla smotanový jogurt), `CT` kategórie a diéta.
- Ceny receptu: `rc(r)` = najlacnejší produkt na surovinu podľa ceny za gram (akcia → vlastná cena → účtenka → história → odhad), `rn(r)` = výživa na porciu.
- Kalórie: `cg()` cieľ (Mifflin–St Jeor × aktivita, −500 / +300 podľa cieľa), `G` = cieľ, `protT()` cieľ bielkovín (1,4 / 1,8 g/kg), `bn()` spálené aktivity, `dayBurn()` vrátane plánovaných aktivít, `AT` = 103 aktivít (MET).
- **Plánovač jedálnička** (`mp*`):
  - Počet jedál denne je v Profile (`P.mn`, `pMn()`, sloty `msl(M)` / `MPS`: 4 = raňajky, obed, svačina, večera). Průvodce krok 3 ho len zobrazí.
  - **Úprava jedál v Průvodcovi (v4.12, krok 4)**: `wzEd(sn)` = pás dní + karta dňa `#wzed`; každé jedlo ⇄ vymeniť (`wzSwO` → ponuka `wzOp`, výber `wzPk`) alebo ✕ odobrať (`wzRm` = `MP.skip`, späť `wzRs`). Čerstvé jedlo sa zmení len v ten deň (`MP.dv`), obed varený do zásoby pre celé varenie (riadok bloku + `dv`); vynechaný obed v bloku dostane `MP.ov` („Uvař dnes“). Ovocie, paradajky a mozzarella sú v `UN` len celé kusy (krok 1), zelenina vo „Vaříš do zásoby“ sa zaokrúhli na celé kusy.
  - `mpBuild(I)`: dni sa rozdelia na bloky podľa varenia (1× / 2–3× / každý deň). **Obed** v bloku ≥ 2 dni je varenie do zásoby (`ck 2`), pri bloku ≥ 4 dni striedavo 2 jedlá (druhé v `MP.dv`). **Raňajky, svačiny, večere** sú každý deň čerstvé (nie `ck 2`) a vyberajú sa po dňoch (`MP.dv["deň_slot"]`). Pravidlá pestrosti `ok()`: rovnaké jedlo nie 2 dni po sebe (pri ≥ 5 dňoch ani ob deň), max `MX`× za plán, obedy vedľa seba nie z rovnakej hlavnej suroviny (prvá surovina receptu). Skóre: cena, zdieľanie surovín v balení, pestrosť, vlastné jedlá s bonusom; potom zmenšovanie pod rozpočet (`shrink`, rešpektuje `ok()`). `mpE(M,K,e)` = jedlo dňa (`ov` > `dv` > riadok bloku).
  - `mpFit(M)`: **dopočet porcií na každý deň** (0,5–2,5 porcie po 0,05, ovocie celé kusy, kcal zo zaokrúhlených množstiev) → každý deň ±1 % cieľa kcal (test povolí 3 %).
  - `mpSnap`: texty varenia „Uvař dnes“ / „Vaříš do zásoby na dny 1–3“ (+ `bat` = koľko surovín uvariť celkom, `mpBat`) / „Uvařeno v den 1, jen ohřát“; Jídelníček (`plr`) to ukazuje v rámčeku „Dnes vaříš do zásoby“.
  - `mpPack(M)`: nákup v celých baleniach. `mpChk` = karta „Kontrola jídelníčku“. `mpRec`/`mpEst` = odporúčaný rozpočet.
  - Úpravy: `MP.skip` (vynechané), `MP.cus` (vlastné potraviny na mieste jedla), `MP.ov` (ručne vybraný recept na jeden deň), `MP.px` (vypočítané porcie).
  - `mpSnap`/`mpStore` → uložené jedálničky (`P.plans`), stránka „Jídelníček“ (`plr`), náhľad na Domov (`hpr`).
- Ďalšie: porovnanie cien (`cmp`), čiarový kód (`bc*`, BarcodeDetector alebo ZXing z unpkg, potom OFF API), AI zápis jedla z textu alebo fotky (`ai*`, volá Anthropic API priamo z prehliadača s kľúčom používateľa, model `claude-sonnet-5-5`), účtenky cez AI (`rc*` → `P.rcp`), animácie (`fx*`), ciele so zlatými grafmi (`gCheck`, `fxGoal`), záloha (`bkExp`/`bkImp`), pripomienky (`rmdr`).
- Prihlásenie: `var AC={url:"",key:""}` – nečinné, UI aj Supabase skript odstránené (v4.8).

## Pravidlá pre úpravy
- Kým nie je hotové rozdelenie na moduly (krok 2 nižšie), **všetko ostáva v jednom `index.html`**. Zachovaj jeho hustý štýl (`var`, `function`, krátke názvy), edituj cielene, nerob plošný refaktoring bez dohody.
- GitHub Pages musí ostať jednoduché: žiadny build krok, ktorý by vyžadoval niečo iné než statické súbory v `main` (pokiaľ sa nedohodneme inak).
- Zachovaj kompatibilitu s uloženými dátami v `localStorage` (`em_prof`, `bh_log`) – používatelia nesmú prísť o profil ani denník.
- Formát `deals.json` / `foods.json` meň len spolu s `ldd()`/`ldf()` a generujúcimi skriptmi.
- Žiadne tajomstvá do repa. Anthropic kľúč patrí len do `localStorage` používateľa.
- Disclaimery (ceny orientačné, nejde o zdravotné poradenstvo) a uvedenie zdroja Open Food Facts nemazať.
- Zmeny over pred zlúčením do `main` (lokálne cez `python -m http.server`, kvôli `fetch` JSON súborov).

## Známe problémy a obmedzenia
- **Kód je jeden veľký súbor**, do ktorého sa funkcie pridávali záplatami. Treba ho rozdeliť na moduly.
- Recepty (v4.11) majú reálne porcie na 1 osobu, ale nikto ich zatiaľ nevaril. Nutričné hodnoty sú hrubé priemery. Malé suroviny (med, orechy) sa kupujú v celom balení, takže nákup môže vyzerať drahší, než je spotreba.
- Párovanie produktov podľa názvu sa občas mýli (na to je `NEG` a tlačidlo „vyloučit“).
- `FBD` bežné ceny sú odhady. Presnejšie ceny prídu z `prices` histórie a z účteniek.
- Prihlásenie bolo odstránené (v4.8). Funkcie `au`/`auInit` a `var AC` ostali v kóde nečinné, kým nebude skutočný backend.
- AI funkcie fungujú len s vlastným API kľúčom používateľa (pre bežných ľudí nepoužiteľné bez backendu).
- Parsery letákov závisia od písma v PDF – keď obchod zmení grafiku, počet akcií klesne (ochrana nechá staré dáta, `status: "error"`); vtedy pozri `debug/` a uprav `leaflet_pdf.py` / `albert_pdf.py`.
- Právne: skontrolovať podmienky obchodov, uviesť ODbL zdroj, disclaimer „nejde o zdravotné poradenstvo“.

## Dohodnutý nový dizajn (zatiaľ len návrh na canvase, v kóde ešte nie je)
- **Štýl: „Spojený 1“** = mäkký mono + pôvodný čiernobiely (artboard `H1_Spojeny` na canvase).
  - pozadie `#F1F1EF`, karty `#FFFFFF`, zaoblenie 20–28 px, tieň `0 1px 3px rgba(0,0,0,.06)`
  - text `#111`, sekundárny `#6B6B6B`, dráha pruhov `#EDEDEA`
  - makrá: bielkoviny `#2F6FEB`, sacharidy `#E8833A`, tuky `#111`
  - písmo **Inter** (text) + **Space Grotesk** (čísla)
  - čierna plávajúca navigácia (pill) dole s **5 záložkami: Domů, Jídelníček, Kalorie, Nákup, Profil**
  - Domov: veľké číslo **„Snědeno dnes 1 240“** (nie zostávajúce), vpravo „z 2 340 kcal · zbývá 1 100“, jeden farebný pruh makier s popiskami, plán dňa s odškrtnutím, „Zapsat jídlo“ + skener, „Ušetřeno“.
  - tmavý režim podľa artboardu `H3_Tmavy`.
- **Tvorba jedálnička: Průvodce v 4 krokoch** (artboardy `P1`–`P5`): 1) Cíl a dny (kalórie z profilu, cieľ hubnúť/udržať/nabrať, dni, rozpočet je druhoradý: predvolene „co nejlevněji, ať sedí kalorie“) → 2) Vaření (1× / 2–3× / každý deň) → 3) Chutě a zásoby (jedál denne, moje jedlá, nejím, mám doma) → 4) **Shrnutí** ako v návrhu „Autopilot“ (kalórie každý deň ako graf, nákup, úspora, prehľad týždňa, „Uložit a nakoupit“) → **Nákupní seznam** podľa obchodov.
- Letáky a porovnanie cien patria pod „Nákup“, recepty pod „Jídelníček“.
- **Vybrané varianty ostatných záložiek** (canvas, riadok „Ostatní záložky…“): Jídelníček **A** (`JA_Jidelnicek` – týždeň po dňoch), Kalorie **A** (`KA_Kalorie` – denník dňa), Profil **A** (`RA_Profil` – nastavenia v zozname), Nákup **A aj B** ako podzáložky (`NA_Nakup` = Seznam, `NB_Nakup` = Akce + porovnanie). Průvodce `P1`–`P5` je už prekreslený do štýlu „Spojený 1“.

### Stav implementácie dizajnu
**v4.9 – celá appka je v novom dizajne „Spojený 1“** (svetlý aj tmavý režim):
- **Domov** (v4.3): `hkc()`, `hsvR()`, `hpr()`; veľké číslo „Snědeno dnes“ má id `dn` (zlatý cieľ `gMark`).
- **Vytvořit = Průvodce** (v4.4): `#wz`, objekt `WZ` a funkcie `wz*` (`wzR` kreslí kroky 1–4, `wzGen` zostaví plán cez `mpGen`, `wzSave` uloží a pošle nákup do zoznamu). Pôvodné polia plánovača ostali skryté v `#mpf`, celý plán a úpravy jedál v `#wzd`.
- **Jídelníček A** (v4.5): `plr()` – pás dní (`PLD`), karta dňa, výmena jedla (`plSw` → `plPick`, porcia sa dopočíta na rovnaké kcal), detail (`plOp`), karta nákupu, uložené plány. `plShop` pridá nákup len raz (`pl.inc`). Snapshot nákupu má aj `o` (pôvodná cena) kvôli úspore.
- **Kalorie A** (v4.6): prepínač dňa, karta „Snědeno“ (`dbig`, `kbar`), hľadanie je stále viditeľné (`#ap`, trieda `on` zobrazí výsledky `#krs`; `op(m)`, `kOpen`, `cp`), záznamy po jedlách (`kent` → `#ke`), aktivity `#kac`. Stará tabuľka `#tb` je skrytá.
- **Nákup** (v4.7): Seznam (`#csum` súhrn, karty po obchodoch v `#cl`, `xlAdd`, `xlRm`), Akce (2 stĺpce, `card()`, hľadanie `#q` zároveň spúšťa porovnanie cien `cmp`), Letáky (`renderL`). Nezmyselné pôvodné ceny (`o > 4× p`) appka pri načítaní zahodí.
- **Profil A** (v4.8): čierna karta cieľa (`#pgc`), osobné údaje `#pdo` („Upravit“ → `pEd`), nastavenia ako riadky `.prl`, vybrané obchody sa ukladajú do `P.sel`, vzhľad ako segment. **Atrapa prihlásenia (Supabase) je odstránená** z UI aj CDN skript.
- **Recepty** (v4.9): kompaktné karty v 2 stĺpcoch, detail sa rozbalí ťuknutím.
**v4.13 – presne podľa predlohy, „čistá“ appka:**
- Hlavička EatMaxing je skrytá, každá záložka má nadpis `.pht` (malý podnadpis `.phs` + veľký `.phh`); podzáložky `#snav` sa presúvajú do `.snp` aktuálnej sekcie. Jídelníček: Týden / Recepty / Uložené (`#saved`, `svr()`), Nákup: Seznam / Akce / Porovnat (`#compare`, `cmpQ`).
- Průvodce je na celú obrazovku (`body.wzon`, bez navigácie), otvára ho `wzNew()`. Krok 1 má ✕, tlačidlo dole je „sticky“ (`WZSP` medzera). Predvolene 7 dní a varenie 2–3×. Krok 3: jedál denne (`pMn`), moje jedlá so zaškrtnutím (`o.off` → `r.off`, `mpOpt` ich preskočí, `wzOwn`), „Mám doma“ 4 + „+ další“ (`WZ.pm`). Krok 4: prehľad obedov po blokoch + odkaz „Zobrazit celý týden a upravit jídla“ (`WZ.ed` → `wzEd`). **Krok 5** „Nákup na týden“ (`WZ.s=5`, po `wzSave`; `plShop(id,1)` pridá nákup bez prechodu do Seznamu).
- Funkcie navyše sú v Profile → „Další funkce“ (`#pxf`): obľúbené v akcii a pripomienky, účtenky, plán aktivít, týždenný prehľad, suroviny/ceny/párovanie, rýchly nákup podľa sumy, letáky.
- Kalorie: bez vlákniny; ťuknutie na záznam = zmeniť gramy (0 = zmazať), ťuknutie na hlavičku jedla = pridať; aktivita sa maže ťuknutím.
- Seznam: `cartM()`, režim úprav `CE` („Upravit seznam“). Akce: čipy obchodov + „Jen potraviny“ (`JP`, vyradí kategóriu Domácnost a zahrada), karta bez srdiečka/ceny za kg, cena `pn()` bez „Kč“; radenie a filtre sú skryté (`#srt`, `#ft`).
- `mI(k)` = hlavná surovina receptu (vlastné jedlo bez rozpoznanej suroviny už neshodí plánovač).
**v4.14 – pohyb a vibrácie (štýl iOS, striedmo):**
- `mo(el,k,d)` = krátka animácia cez Web Animations API (`in` zdola, `r`/`l` zboku, `fd`, `up`, `pop`), krivka `EZ` = `cubic-bezier(.32,.72,0,1)`. `goA` pri `go()`: podzáložky sa posúvajú podľa smeru, hlavné záložky jemne vyjdú zdola, Průvodce vyjde zdola. `moBar` = pruhy makier narastú. `moRm` = položka zoznamu sa zroluje pri odobratí.
- Spodná navigácia sa už neprekresľuje (`navR` mení len triedy), aktívna „pilulka“ sa plynulo rozšíri. Podzáložky `#snav` majú posuvný ukazovateľ `.sgi` (`SGI`). `draw()` volá `navR()` až po zobrazení sekcie (inak by prechod nebežal).
- Stlačenie tlačidiel `:active` = zmenšenie na 0,96 (`:where(button)`, karty s `onclick` 0,98).
- Vibrácie `hap("l"|"s")`: Android `navigator.vibrate`, iPhone (iOS 18+) trik so skrytým `<input type=checkbox switch>`. Len pri: odškrtnutí v nákupnom zozname, pridaní jedla/do zoznamu, hotovom jedálničku, „Nakoupeno“, splnenom cieli (`fxVib` → `hap`).
- Profil → Vzhled: „Animace“ Výrazné / Jemné (predvolené) / Vypnuté (`P.mo` 2/1/0, `moSet`, trieda `body.mo0`) a prepínač „Vibrace“ (`P.hp`, 0 = vypnuté). Rešpektuje sa aj systémové „obmedziť pohyb“ (`FXR`).
- CSS nových obrazoviek je v `<style>` pred `.seg{display:grid;` (prefixy `wz*`, `ja*`, `k*`, `n*`, `p*`, `rc*`).

**v4.15 – športový režim plánovača:**
- `P.sp` (`spD()` predvolené, `spOn()` zapnuté): `t` druh (s silový / v vytrvalostný / k kolektívny, `SPT` s MET podľa intenzity), `d` tréningové dni (0 = Po), `mn` minúty, `i` intenzita 1–3, `tm` čas (r/o/v), `ne` aktivita mimo tréningu (1,3/1,45/1,6), `wh` proteín, `cr` kreatín, `bf` % tuku (0 = nezadané).
- Energia: `cg()` = BMR (Mifflin–St Jeor, s % tuku Katch-McArdle) × `ne`, cieľ −15 % / +10 %; tréning `spTr(k)` = (MET−1) × kg × h, `spTrK` ho pripočíta k dňu (len keď nie je zapísaná aktivita), `dayBurn` ho obsahuje.
- Makrá na deň `mT(k)`: bielkoviny `protT()` 1,8 g/kg (vytrvalosť 1,6; pri chudnutí +0,4; s % tuku max 2,6 g/kg čistej hmoty), tuky 23 % (tréning) / 27 % kcal v rozmedzí 0,8–1,3 g/kg, sacharidy zvyšok (min 2,5 g/kg). Voda `spWat`.
- Plánovač: `spRoles` označí jedlo pred/po tréningu, `sc()` v športe preferuje chudé jedlá s bielkovinami (`spq`), `shrink` nevymení jedlo za tučnejšie. `mpFitS` dopočíta porcie aj pomer príloh (`MP.cf`, `CRB`, `mpAm(r,x,cf)`) a proteínový shake (`MP.sh`, 0–2 odmerky, len keď chýbajú bielkoviny). Pseudo-recepty `PSK` (shake), `PKK` (kreatín, do nákupu). Snapshot: `sp`, deň `tg`, `tr`, `wat`, `cr`; shake je posledná položka dňa (`sup`, `lb`, `rl`).
- UI: Průvodce krok 1 prepínač „Pravidelně trénuju“, krok 6 „Jak trénuješ?“ (`spF()`, poradie `wzOr()`), krok 4 „Makra podle dne“ (`spK4`); Profil → „Sport a trénink“ (`spPR`); Jídelníček ukazuje tréningový/voľný deň, pred/po tréningu, makrá vs. cieľ, vodu a kreatín; Domov a Kalorie berú ciele makier z `mT()`.

**v4.16 – viac tréningov za deň, jedlo pred každým tréningom:**
- `P.sp.ss` = zoznam tréningov `{t, d:[dni], mn, i, tm}` (starý jeden tréning sa prevedie v `spD()`), čas `tm` r/d/o/v (`SPTH` = 6:30/10:00/15:00/18:30), prekrývajúce sa idú po sebe (`spSes(k)`). `spTr(k)` = súčet dňa (`ss` zoznam).
- `mH(sl)` približné časy jedál; `spPlan(k,sl)`: pred každým tréningom jedlo najviac 3 h pred ním, inak **svačina navyše** (`MP.ex[deň]`, vyberá `mpBuild` s rolou pred tréningom, porcie `px["x"+d+"_"+i]`, v nákupe aj súčtoch), jedlo po tréningu, shake hneď po hlavnom tréningu.
- Proteín v prášku len ako shake po tréningu, len v tréningový deň: s vodou (`PSK`) alebo s mliekom (`PSM`, `P.sp.wm`), `SHK()`. Recepty s proteínom v jedle odstránené.
- `mpBuild` v športe po dopočte vymení najslabšie jedlo dňa s málo bielkovinami (< 95 %) za bielkovinovejšie (aj obed do zásoby).
- Snapshot: položky majú `j` (slot) a `h` (čas), sú zoradené podľa času; deň má `trl` (tréningy s časom). `wzEd` kreslí podľa času s riadkami tréningov (`trRow`), ťuknutie na jedlo = suroviny a postup (`WZI`, `mDet`). Krok 4 ukazuje hneď celý týždeň (`wzEd`), prehľad obedov „Po–St …“ je zrušený.

**v4.17 – tréningy v Kaloriách:**
- Kalorie → karta „Moje tréninky“ (`#ktr`, `ktrR()`, stav formulára `KT`): aktivita z `AT` (vyhľadávanie `ktQ`), dni, dĺžka, čas → ukladá sa do `P.sp.ss` ako `{a, met, t, d, mn, i, tm}` (`t` podľa kategórie `SPC`), zapne športový režim. `spSes` použije `met` aktivity, názov `spNm()`.
- Dnešný tréning „✓ Odcvičeno“ (`ktDo`) zapíše aktivitu s `sp` = index tréningu; `spTrK` pripočíta len neodcvičené tréningy.
- Jedálniček si pamätá podpis tréningov (`sps` = `spSig()`); keď sa zmenia, Kalorie aj Jídelníček ukážu „Přepočítat jídelníček“ (`ktStale`, → `wzNew`).

**v4.18 – Fáza 1 „pripravené na spustenie“** (používateľ: „teraz budeš ty vývojár“, plán schválil):
- **Úvodné nastavenie** pri prvom spustení (`#ob` overlay, `OB`, `obR`, `obGo`, `obAp`, `obDone`): Vítej → Cíl → Pár údajů (pohlavie, vek, výška, váha, aktivita `OBAC`) → Tvůj denní cíl + obchody → „Sestavit první jídelníček“ (`wzNew`) / „Zatím se jen porozhlédnu“. Zobrazí sa, keď nie je `em_prof` (`OB0`) alebo `P.obd===0`; hotovo = `P.obd=1`. Existujúci používatelia ho nevidia. **Testy** ho preskakujú cez `addInitScript` (zapíše `em_prof={"obd":1}`), test onboardingu si ho zapne `window.name='ob'`.
- **Lišta B**: všetkých 5 záložiek má ikonu aj text (`.nl` vždy viditeľné), Kalorie majú ikonu plameňa. Na Domove už nie je druhá ikona profilu.
- **Funkcie navyše rozhodnuté**: obľúbené v akcii a pripomienky → Domov (`#hfv`, len keď je obsah); týždenný prehľad → Kalorie (`.kwk`); **Plán aktivít zrušený** (nahradili ho tréningy, `dayBurn` už `P.ap` nepočíta, dáta ostali); Letáky → odkaz pri „aktualizováno“ v Nákupe (`#stl a`, letáky patria pod Nákup); Rýchly nákup podľa sumy skrytý; Profil → „Pro pokročilé“ = AI funkce (kľúč), Účtenky (AI), Suroviny/ceny/párovanie. AI tlačidlo fotky v Kaloriách (`#kai`) je vidieť len s kľúčom. Starý editor `#wzd` skrytý.
- **Profil → „O aplikaci“** (`#pab`): Přidat na plochu (`insH`, Android `beforeinstallprompt` → `BIP`, iOS návod), Napsat zpětnou vazbu (`fbSend`; `FBM` = e-mail používateľa od v4.22, prázdny → GitHub issue), Soukromí a podmínky (`lgH`, aj „Smazat všechna data“ `lgDel`). Domov: karta „Přidej si EatMaxing na plochu“ (`insR`, `#hins`, skryje ✕ → `P.ins`).
- Rýchlejší štart: `deals.json`/`foods.json` bez `?Date.now()` (`cache:"no-cache"` = len overenie zmeny), vlastné písma, meta popis + `og:*`.

**v4.19 – Fáza 2 „pocit natívnej appky“:**
- **Panel zdola** `shO(html, titulok)` / `shX()` (`SHC`, trieda `.bsh` – pozor, `.sh` už používa staré tlačidlo; pozadie `.shb`, úchyt `.shg`, obsah `.shc`), stiahnutie prstom `shDr` (nad 110 px alebo rýchlo), Esc, zatvára sa aj pri `go()`. Použitý pre: detail jedla v Jídelníčku (`plOp` – vyrenderuje `.jax` a presunie ho do panelu) a v Průvodcovi (`wzIO`), recept (`rcO`), úpravu záznamu v Kaloriách (`eg` → `egS` ±, `egU`, `egOk`, „Smazat“), vlastnú položku zoznamu (`xlAdd` → `xlOk`). Okná `prompt` pri týchto miestach sú preč.
- **„Vrátit“ po zmazaní** `toast(text, funkcia_spat)` (`#tst`, 5 s): `dl` (záznam/aktivita), `tg` (odobratie zo zoznamu), `xlRm`, `ktX` (tréning), `qmDel`, `plDel`, `rcDel`. Potvrdzovacie okná ostali len pri zmazaní všetkých dát, nahraní zálohy, `owDel` a uložení receptu bez cien.
- **Potiahnutie riadku doľava = zmazať**: riadky s `data-sw` (`c<index>` položka z akcie, `x<index>` vlastná položka, `d<index>` záznam v Kaloriách), `swAct`, červená vrstva `.swd`, prah 33 % šírky / 110 px; `touch-action:pan-y`. Test používa CDP `Input.dispatchTouchEvent`.
- **Nadpis do hornej lišty** pri posunutí (`#tbar`, `tbR` na scroll), **sivé obrysy** v Akciách kým sa nenačíta `deals.json` (`DLD`, `.skc`), **potiahnutie dolu = obnoviť akcie** v Nákupe (`ptrS`, `ptrGo`, `ldd()` vracia Promise), `overscroll-behavior-y:contain` (Chrome neobnoví stránku).
- Väčšie plochy na ťuknutie (hlavičky a záznamy v Kaloriách, „+ Přidat…“, odkazy „Týden →“, srdiečko, čipy v Profile, ⇄) a o niečo väčšie drobné písmo – blok CSS „v4.19 citelnost“ na konci hlavného `<style>`.

**v4.20 – tréningy, proteín, nákup s výberom** (používateľ: „zadávanie tréningov je divné, dá sa málo nastaviť… akýkoľvek čas, aj dvakrát denne“):
- **Tréning** v `P.sp.ss`: `{a, met, t, d:[dni], mn, i, tm, h, ov?, sk?}` – `h` = presný začiatok (hodiny, 18.25 = 18:15; staré tréningy bez `h` berú `SPTH[tm]`, `spH`), `ov` = iný čas/dĺžka v niektoré dni `{deň:{h,mn}}` (`spDv`), `sk` = vynechané dátumy („Dnes ne“, `trSk`/`trUs`, `spSkd`), intenzita `i` mení MET aktivity ×0,8/1/1,2 (`SPIM`, `spMet`). `tm` sa ukladá z `h` (`spTmOf`) kvôli starému kódu. `spSig` pridá `h`/`ov` len keď sú (staré plány sa neoznačia ako zastarané).
- **Jeden editor** v paneli zdola pre Kalorie, Průvodcu aj Profil: `trEd(i, deň?)` → stav `TE`, `teF`/`teR`; dlaždice aktivít `TRQ` + „Další…“ (hľadanie v `AT`, `teLi`, kcal/h namiesto MET), dni, `<input type=time>` + rýchle časy, dĺžka − / + po 5 min (10–300) + rýchle voľby, intenzita `SPIL`, prepínač „Jiný čas nebo délka v některé dny“, súhrn kcal; `teS` uloží, `teX` zmaže s „Vrátit“. Emoji aktivity `spEm` (`ATN`, `ATE`). Časy `hmT` (6:30), `hmI` (06:30 pre input), `hmP`.
- **Rozvrh (variant C)**: `trWk()` = riadky Po–Ne s tréningami (čas, dĺžka; ťuk = upraviť, + = nový v ten deň) a `trLs()` = zoznam tréningov + „+ Přidat trénink“ (`.spad`). V Kaloriách (`ktrR`) navyše dnešné tréningy s „✓ Odcvičeno“ a „Dnes ne“. Starý editor (`spSC`, `spAdd`, `ktF`, `ktS`, `KT`) je preč, `ktE(i)` = `trEd(i)`.
- **Proteín**: `P.sp.pm` 0 nepoužívam / 1 po tréningu (1 odmerka v každý tréningový deň, 2 len pri viac tréningoch a malo bielkovinách) / 2 len keď chýbajú bielkoviny (staré správanie); `wh` sa odvodzuje (`pm>0`), migrácia v `spD` (wh=1 → pm=1). Voda/mlieko ukazuje kcal a bielkoviny shaku. Kreatín je v pláne len pripomienka.
- **Nákup**: `wzSave` už nič nepridá do zoznamu. Krok 5 a Jídelníček (`plShopO` → panel) ukazujú `shSel(pl, vPaneli)`: položky podľa obchodov so zaškrtnutím (stav `SHS`, `shsT`), súčet, tlačidlo „Přidat do nákupního seznamu“ (`plShopS` – položky dostanú `pl:id`, odškrtnuté sa zapamätajú v `P.uh` a nabudúce sú odškrtnuté); potom „✓ Nákup je v seznamu“ s „Otevřít nákupní seznam“ / „Odebrat ze seznamu“ (`plUnshop`, s „Vrátit“). `plShop(id,st)` ostal kvôli kompatibilite.

**v4.21 – recepty, párovanie, Domov, čistejší dizajn** (používateľ: „vylepši čo najviac… nové overené recepty… dizajn bezchybný, ale nech nevyzerá ako AI“):
- **17 nových receptov** na konci `R` (pridávať len na koniec). Každý je prepočítaný: raňajky 250–750 kcal, obed 400–900, večera 300–850, svačina 80–450, hlavné jedlá ≥ 12 g bielkovín. Kontroluje to test „recepty: …“, ktorý vyžaduje aj ≥ 70 receptov a zakazuje text „0 cibule“.
- **Párovanie surovín**: `NEG` rozšírené, lebo „vejce“ nachádzalo polievku Maggi, „med“ krútie s medom, „brambor“/„cibul“/„másl“ chlieb, „mlet“ mletú papriku, „brokolic“ hotové jedlo, „fazol“ tofu pomazánku a „špaget“ Špagetku.
- **Domov – Plán na dnes** (`hpr`): časy jedál (`m.h`) a tréningy dňa (`.hpt`, ✓ = `hpTr` → `ktDo`), riadok „Snědeno X z Y“ (`.hps`). Ťuknutie na názov otvorí suroviny a postup (`hpO` → `mDet` v paneli). Odškrtnutie zapíše jedlo s `pe` (deň|index) a dá sa zrušiť (`plUneat`, aj cez „Vrátit“).
- **Menej emoji**: `MS` už nemá emoji (štvrtý typ je „Svačina“), karta receptu bez veľkého emoji (`.rce` skryté), výber nákupu bez emoji, pripomienky bez 📝/💾/⚠.
- Upozornenie na staré letáky je pre používateľa („Akce Lidl můžou být starší… ceny ber orientačně“, `.hnt`), bez odkazu na GitHub. Ukazuje sa len pre vybrané obchody. O poruchách informuje strážca letákov (issue).
- **Akce sa kreslia po 40** (`DLM`, `DLS`) + „Zobrazit další akce (N)“ (`.dmore`). Predtým sa naraz kreslilo 735 kariet.
- Karty v `#hfv` už nie sú karta v karte.

**v4.22 – zapisovanie jedla v paneli** (používateľ: „v Kaloriách je to hrozne neprehľadné… nech sa otvorí bublina… pri balenej potravine navrhni gramy… prirodzene ako v kalorických tabuľkách“):
- Hľadanie v Kaloriách (`#kso`), „+“ pri jedle, skener aj AI otvoria **panel zdola** `flO(jedlo, "bc"|"ai")` so stavom `FLV` `{m, v, q, n, k, f, U, u, a, ed}`, prekreslenie `flR()`. Pohľady `v`: `l` hľadanie (`flL`), `d` detail potraviny (`flDH`, `flA` prepočet), `bc` skener a `ai` (presunú `#bcp`/`#aip` do panelu, `flCl` ich vráti), `c` vlastná potravina (`flCH`, `flCS` → `CF` aj s `q` balenie), `qm` rýchle jedlo (`flQs`).
- Hľadanie: hore výber jedla (`.flm`), prázdne pole = „Z jídelníčku“ (jedlo dňa jedným ťuknutím `plEat`), rýchle jedlá, naposledy a obľúbené (aj recepty, `flRp`), „Zkopírovat včerejší …“ (`flCy`, s „Vrátit“), uložiť ako rýchle jedlo. Výsledky: najprv potraviny, potom recepty. „+“ pri riadku = rýchly zápis navrhnutého množstva (`flQ`).
- **Jednotky** `flU(f)`: g/ml, „porce“ (`sv` z OFF), „balení“ (`q` z OFF alebo gramy v názve `gm`), kus/lžíce/krajíc… (`UN` pri surovinách cez `uk`, inak `PCW` + názvy `PCL`). Predvolené `flDef`: naposledy použité (`P.fu[názov] = {u, a}`, max 300) → porcia → balenie ≤ 300 g → kus (pri malých kusoch ~40 g) → 100 g. Detail: segment jednotiek `.flu`, množstvo − / + (`#egg`, `.egb`; g po 5/10, kusy po ½), návrhy `.flc` (½ balenia, 2×), karta kcal + makrá + % denného cieľa (`.flkc`), výber jedla, „Zapsat do snídaně · 230 kcal“. Po zápise toast s „Vrátit“ a späť na hľadanie, dole lišta „Zapsáno N · kcal · Hotovo“ (`.flbar`).
- Recept = jednotka „porce“ (`f.rp`), záznam má `g:0` a `pq` (počet porcií). Úprava záznamu (`eg` → `flE`) = rovnaký detail s „Uložit“ / „Smazat záznam“ (0 = zmazať), dá sa zmeniť aj jedlo.
- Denník (`kent`): hlavička jedla s kcal a okrúhlym „+“ (`.kep`), záznamy názov + množstvo, nezapísané jedlo z plánu ako `.kpl` „Podle plánu … Zapsat · 810“. Starý panel `#krs` je skrytý (kód ostal kvôli `rs()`).
- **foods.json** má nové nepovinné polia `q` (balenie v g) a `sv` (porcia v g) – `build_foods_dump.py` (`grams()`: „500 g“, „1,5 l“, „6 x 25 g“) ich doplní aj k existujúcim potravinám; skener ich berie z OFF (`product_quantity`, `serving_quantity`).
- Spätná väzba ide na e-mail používateľa (`FBM`, schválil ho v chate).

**v4.23 – farby: tmavá zelená + oranžová** (používateľ: „prehľadnejší dizajn, tmavé odtiene zelenej a oranžovej, nech to nie je moc“):
- Varianty farieb `P.pal` → atribút `data-pal` na `<html>` (nastaví ho aj skript v `<head>` z `em_prof` hneď pri načítaní, `apal()`, `palSet`, `PALS`). Profil → Vzhled → „Barvy“: **Zelená** `les` (predvolená), **Jemná** `jemna` (čierne tlačidlá, zelená/oranžová len v číslach a zľavách), **Černobílá** `mono` (pôvodný vzhľad v4.22).
- Nové premenné: `--hero` (spodná lišta, čierne karty `.pgc`, `.wzk`, `.wz5s`), `--or` (oranžová len na zľavy `.ndt b` a úsporu `.nsr b`), `--trc` (farba tréningov, predtým natvrdo modrá `#2F6FEB`). Zelená: `--ac #1F4E3A` / tmavý `#86C9A0`, bielkoviny `--pb` zelené, sacharidy `--sa` oranžové `#C9631C`. Farby ohňostroja `fx*` ostali natvrdo.

**v4.24 – panel zápisu na mobile, animácie v štýle iOS** (používateľ: „okno sa otvorí zle… pridaj do celej appky animácie na štýl Apple“):
- Panel `shO`: stránka pod ním je zamknutá (`shLk`, `body.shlk` + `top`, po zatvorení sa vráti na pôvodné miesto), pri klávesnici sa panel zmenší nad ňu (`shVV` cez `visualViewport`, trieda `.shkb`), tlačidlo Späť v telefóne panel zavrie (`history.pushState`, `SHH`, `popstate`). Stránka za panelom sa jemne zmenší (`shBg`, sekcia uložená v `SHC.g`/`SHG`). `shX(q, kp)` – `kp` = panel sa len vymieňa za iný (nezamyká/neodomyká). `go()` volá `shX(1)` hneď na začiatku.
- Zápis jedla: klávesnica sa otvorí len po ťuknutí na „Hledat potravinu…“ (`flO()` bez jedla, `focus({preventScroll:true})`), „+“ pri jedle ukáže návrhy bez klávesnice. Prechod hľadanie → detail sprava, späť zľava (`FLV.pv`). Radenie výsledkov: začiatok názvu > slovo v názve > len značka, základné suroviny (`uk`) skôr.
- Animácie: posuvná pilulka v prepínačoch (`SGS` = `.flm,.flu,.pth,.seg,.jas,.wzg`, globálny click listener, prvok `.sgp`), karty hlavnej záložky vyjdú postupne (`moSt` v `goA`), veľké čísla „Snědeno“ dobehnú (`moNum` pre `#dn`, `#dn2`), panel vyjde s jemným odpružením. Všetko rešpektuje `moOn()` (Animace Vypnuté / obmedziť pohyb).

**v4.25 – jazyky, formulár vlastnej potraviny, kamera** (používateľ: „pridaj jazyky slovenčina a angličtina… pri klávesnici sa formulár oreže… náhľad kamery má čierne okraje“):
- **Jazyky** Čeština / Slovenčina / English: Profil → Jazyk (`#plng`, `lngB`, `lngSet` → `P.lang` + reload) a na úvodnej obrazovke onboardingu (`.obln`). Skript v `<head>` podľa `em_prof.lang` cez `document.write` načíta `i18n/<lang>.js` (`window.I18N`), `LNG`, `I8`, dátumy cez `LOC` (sk-SK / en-GB, predtým natvrdo cs-CZ).
- **Ako preklad funguje:** kód appky ostáva po česky. `MutationObserver` v `<head>` prekladá textové uzly a atribúty `placeholder`, `aria-label`, `title` (aj `alert/confirm/prompt`) funkciou `T8(text)`: čísla → `#`, potom presná zhoda v `I18N.d` → pravidlá `I18N.r` (regex, zachytené časti sa prekladajú rekurzívne) → rozdelenie na časti (` · `, `: `, ` – `, vety) → viacslovné fragmenty. Suroviny v receptoch sa skladajú už preložené: `i18O(UN,"un",1)`, `i18O(GN,"gn")`, `i18O(LB,"lb")`. **Názvy produktov z letákov a databázy sa neprekladajú** (`translate="no"` na `.ndn`, `.nin`, názov potraviny v zápise okrem receptov a základných surovín).
- **Nový text v appke = doplniť preklad** do `i18n/sk.js` a `i18n/en.js` (kľúč = český text, čísla nahradené `#`). Kontrola: prejsť appku v angličtine a hľadať české znaky (ě, ř, ů…). Databáza potravín a akcie sú po česky (hľadanie v Kaloriách treba písať po česky).
- **Vlastná potravina** (`flCH`): riadky ako v iOS (`.fcg` skupina, `.fcr` riadok s popiskom vľavo a číslom vpravo, `.fch` „Na 100 g“), Enter skočí na ďalšie pole, tlačidlo „Uložit“ je vždy viditeľné (`.fst` sticky). S klávesnicou (`.bsh.shkb`) sa skryje úvod `.fcx` a hlavička sa zmenší. Pozor: `.flcl` je už zavieracie tlačidlo.
- **Kamera skenera**: video v `#bcw` (`.bcw`, pomer 4:3, `object-fit:cover`, rámik na kód), `bcV(on)` ho ukáže/skryje, požiadavka na 1280×720.
- **Oprava**: `shX()` po `history.back()` nastaví `SHB` a nasledujúci `popstate` ignoruje – predtým okamžite znovu otvorený panel (napr. skener) hneď zavrel. Nový panel počas `SHB` urobí `pushState` až po návrate.

**v4.26 – audit celej appky** (používateľ: „prejdi čo najdetailnejšie celú appku, nájdi čo najviac chýb a oprav ich“):
- **Rýchlosť plánovača**: `rc()` sa počas jednej tvorby jedálnička volal tisíckrát → cache `RCC` (WeakMap) + `PKC` len počas `rcW(f)` (obaľuje `wzGen`, `mpGen`, `mpEst`). Tvorba 4,3 s → 0,4 s. Mimo `rcW` sa necachuje (ceny sa menia).
- **Nákup podľa veľkosti balenia**: `mpPack` po spočítaní potreby vyberie pre každú surovinu produkt s najnižšou **celkovou** cenou (`pkCand(k, ks, fb)` = kandidáti z akcií alebo z histórie cien), nie najlacnejší za gram (predtým 900 g medu na 2 lyžičky). Nákup ~10–25 % lacnejší.
- **Kusové produkty bez gramáže** („Okurka“): `gw(n,g)` vezme hmotnosť kusu z `UN` (predtým 1 kus na každú porciu = 7 uhoriek).
- **Párovanie**: história cien hľadá surovinu na začiatku slova (`wm`, predtým „kuř“ našlo „kukuřice“); `NEG` doplnené (džúsy `\d l`, Haribo medvídci, datle Medjool, snehové vločky, Pribináček tyčinka, nugetky, párky, celé kura, sladké rožteky, cukrovie s maslom, granátové jablko, pečené fazule v omáčke, klobásy, Smetanito…). Kontrola: skript vypíše pre každú surovinu všetky nájdené produkty.
- **5 nových raňajok** na konci `R` (bezlepkové/bez laktózy: jogurt s banánom, omeleta s paprikou, ryžová kaša, chlieb so šunkou a zeleninou, ovsená kaša na vode). Predtým mal bezlepkový plán 7× rovnaké raňajky a plán bez laktózy s 5 jedlami dával ako raňajky jablko.
- **Profil bez NaN**: `pSan()` (volá `lp()` aj `cg()`) – vek 14–100, výška 120–230, váha 30–300, prázdne/nezmysel = predvolené.
- **Zoznam z akcií sa ukladá** (`em_cart` = {„obchod|názov“: počet}, `cLoad`/`cSave` v `draw()`, `CN0` čaká na `deals.json`, je aj v zálohe). Predtým sa po zatvorení appky stratil.
- **Nakoupeno** (`bought`): keď je niečo odškrtnuté, započíta a odoberie len odškrtnuté (zvyšok ostane), úspora v celých Kč.
- **Upozornenie na rozpočet** v kroku 4 (`.wzbu`), keď „Nejvýš X Kč“ nestačí na kalórie.
- **Trend váhy** v Profile a týždennom prehľade je naozaj za týždeň (predtým rozdiel od záznamu staršieho ako 7 dní).
- Drobnosti: tlačidlo ✕ vo vyhľadávaní malo zlú triedu (`flcl`), „Upravit“ na zelenej karte bol čierny na tmavozelenej, prepínače sú vo farbe témy (nie iOS zelená), väčšie plochy na ťuknutie (`.tla`, `.hpo`, `.kdl`, `.phs a`), detail receptu počíta „v akci“ len suroviny z letákov, dátumy v porovnaní cien „30. 12.“, preklady (letáky, nové recepty).

## Otvorené úlohy – vrátiť sa k nim (pripomenúť používateľovi)
0. **Ďalšie fázy z plánu**: ~~Fáza 2~~ (v4.19). **Fáza 3** = rozdelenie `index.html` na moduly bez buildu (~~strážca letákov~~ hotový). **Fáza 4** = doména, anonymná štatistika bez cookies, Google Play (TWA), backend (účty, AI bez kľúča), Kaufland. Používateľ chce, aby som navrhoval aj ďalšie nápady.
- Texty „Soukromí a podmínky“ nekontroloval právnik – pripomenúť.
1. ~~**Funkcie navyše**~~ – rozhodnuté vo v4.18 (pozri vyššie). Pôvodný návrh (A = nenápadne, B = bližšie k použitiu):
   - Účtenky (AI): A Profil / B po „Nakoupeno“ ponúknuť „Vyfotiť účtenku“
   - Obľúbené v akcii a pripomienky: A Profil / B Domov, malá karta len keď je niečo v akcii
   - Plán aktivít: A Profil / B Kalorie pod „+ Zapsat aktivitu“
   - Týždenný prehľad + váha: A Profil → „Váha a pokrok“ / B Kalorie, ťuknutie na „Snědeno“
   - Suroviny, ceny, párovanie: A Profil / B detail jedla v Jídelníčku
   - Rýchly nákup podľa sumy: A zmazať / B Nákup → Akce dole
   - Letáky (stav): A Profil / B odkaz pri „aktualizováno“ v Akciách
   - Radenie/filtre akcií, srdiečko, cena za kg, platnosť: A nechať skryté / B jeden čip „Filtry“
   - Vláknina: A skrytá / B po ťuknutí na makrá v Kaloriách
   - „Všechny dny podrobně“ (starý editor `#wzd`): A zmazať (nahrádza ho krok 4)
   - Odporúčanie Claude: A pri účtenkách, filtroch, starom editore; B pri pripomienkach, pláne aktivít, týždennom prehľade.
2. **Kaufland** – čaká na voľbu používateľa: (a) ručné nahranie PDF letáku, (b) Kaufland bez akcií (len bežné ceny/odhady), (c) požiadať kupi.cz o písomný súhlas. Kaufland.cz blokuje roboty (WAF) – neobchádzať; obsah kupi.cz sa bez súhlasu nesmie preberať. Do prostredia Claude Code boli pridané hosty www.kaufland.cz, leaflets.kaufland.com, kaufland.leaflets.schwarz, www.kupi.cz – ponúknuť ich odstránenie.

## Navrhovaný postup
1. ~~Pridať `CLAUDE.md`, testy a GitHub Action~~ (hotové v4.10).
2. Rozdeliť `index.html` na moduly (čisté ES moduly bez buildu, alebo Vite s buildom do Pages – GitHub Pages musí ostať jednoduché).
3. ~~Odstrániť atrapu prihlásenia~~ (hotové v4.8), ~~doplniť `manifest.webmanifest`~~ (v4.10), ~~zmazať `build_foods.py` a starý `update.yml` v koreni~~ (hotové).
4. Implementovať nový dizajn a 5 záložiek, Průvodce → Shrnutí → Nákup. Prenášať funkcie postupne, zachovať dáta v `localStorage`.
5. ~~Recepty s reálnymi porciami~~ (v4.11), prípadne fotky.
6. ~~Opraviť Lidl, vyriešiť Billu~~ (v4.10, PDF letáky). Ďalej: obrázky produktov, presnejšie kategórie.
7. Test s 5–10 ľuďmi, až potom backend (účty, synchronizácia, AI bez vlastného kľúča).
