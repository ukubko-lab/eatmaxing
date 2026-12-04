# EatMaxing – podklady pre Claude Code

Claude Code tento súbor načíta na začiatku každej session.

## Kto som a ako so mnou komunikovať
- Píšem po slovensky, odpovedaj po slovensky. **Texty v appke sú v češtine** (appka je pre Brno, ceny v Kč). Komentáre v Python skriptoch sú po česky bez diakritiky.
- Nie som programátor. Vysvetľuj stručne, čo si zmenil a čo mám skontrolovať. Pri dizajne mi vždy daj **viac návrhov na výber**.
- Doteraz som súbory nahrával ručne cez GitHub web („Add file → Upload files“). V Claude Code môžeš commitovať priamo.
- Po každej zmene appky zvýš verziu `APPV` v `index.html` (zobrazuje sa pri logu, podľa nej viem, že mám novú verziu). Keď sa mení obsah offline cache, zvýš aj `CACHE` v `sw.js`.

## Čo appka je
Webová appka (PWA) **EatMaxing** pre Brno: akcie z letákov Albert, Lidl, Billa + kalorické tabuľky + tvorba jedálnička podľa kalórií a rozpočtu + nákupný zoznam.
- Živá stránka: https://ukubko-lab.github.io/eatmaxing/ (GitHub Pages z vetvy **`main`**, koreň repozitára). Čo je v `main`, je hneď naživo.
- Hlavný cieľ appky: **dobrý jedálniček podľa kalórií (priorita 1), čo najlacnejší (priorita 2), z toho nákupný zoznam.**
- Návrhy nového dizajnu: https://claude.ai/artifact/CgX2oQgLgqB5DF9586JHwJ (Claude Design canvas)

## Súbory v repozitári
| Súbor | Čo robí |
|---|---|
| `index.html` | celá appka (~200 kB, vanilla JS, HTML + CSS + JS v jednom súbore), aktuálne **v4.9** |
| `deals.json` | akcie z letákov + história bežných cien (generuje workflow, ručne neupravovať) |
| `foods.json` | databáza ~15 400 českých potravín z Open Food Facts (generuje workflow) |
| `scrape.py` | scraper letákov (Playwright) |
| `albert_pdf.py` | parser PDF letáku Albertu (pdfplumber + scipy) |
| `build_foods_dump.py` | stiahne oficiálny CSV export Open Food Facts, vyfiltruje ČR → `foods.json` |
| `build_foods.py` | starý builder cez OFF API – **nepoužíva sa** (OFF blokuje IP GitHub runnerov: HTTP 401/503), dá sa zmazať |
| `sw.js`, `icon-192.png`, `icon-512.png` | PWA (inštalácia na plochu, offline; sw je network-first) |
| `manifest.webmanifest` | **v repe chýba**, hoci naň odkazuje `index.html` aj `sw.js` → 404 a `cache.addAll()` v sw zlyhá, offline cache sa nenainštaluje. Treba doplniť. |
| `update.yml` (v koreni) | stará kópia workflowu, GitHub ju nespúšťa – dá sa zmazať |
| `.github/workflows/update.yml` | „Update leaflets“ |
| `.github/workflows/foods.yml` | „Update food database“ |
| `README.md` | starší popis |

Nie je tu build, npm ani testy.

## Automatizácia (GitHub Actions)
- **update.yml**: cron `0 5 * * *` (denne 05:00 UTC). `scrape.py` reálne obnoví dáta len ak sú staršie ako 40 h (`MAX_AGE`), teda každý 2. deň. Ručné spustenie posiela `--force`. Inštaluje `playwright pdfplumber scipy numpy`, nahráva `debug/` ako artefakt, commituje `deals.json` (user `leaflet-bot`) **priamo do `main`**.
- **foods.yml**: cron `0 3 1 * *` (1. deň v mesiaci) + ručne, spúšťa `python build_foods_dump.py`, commituje `foods.json`.
- Pozor: keď workflow beží a zároveň sa commituje do `main`, `git push` vo workflow môže zlyhať. Odporúčané pridať `git pull --rebase` pred push. Aj pred vlastným pushom do `main` treba najprv stiahnuť commity bota.

## Ako funguje scrape.py
1. Ak je `deals.json.run` mladší ako 40 h a nie je `--force`, skončí.
2. Pre každý obchod v `STORES` otvorí headless Chromium (`cs-CZ`), odklikne cookies, poscrolluje a zbiera produkty:
   - z **DOM** (selektor `CARD` + heuristika `GENERIC_JS`: blok textu s 2–5 cenami → `parse_card()`),
   - zo zachytených **JSON odpovedí** XHR/fetch (`walk()`, `find_price()` – názov + cena + pôvodná cena),
   - prejde nájdené odkazy na akcie (`KEY`, `PRIORITY`, `SKIP`, max `MAX_PAGES`).
   - **Albert** (`pdf: True`): z `GetLeaflets` JSON vyberie PDF aktuálnych letákov (`pdf_urls()`) a prečíta ich cez `albert_pdf.parse_pdf()`. Záloha: `leaflets/albert.pdf` v repe (priečinok zatiaľ neexistuje).
   - **Billa** (`viewer: True`): v prehliadači Publitas len **loguje** nájdené PDF odkazy, nič neparsuje.
3. Filter potravín: DOM/JSON položky musia zodpovedať regexu `FOOD`; pri PDF sa naopak vyradia len zjavné nepotraviny (`NONFOOD`).
4. Ochrana: < 5 položiek alebo < 50 % predošlého počtu (pri ≥ 20) → nechajú sa staré dáta, `status: "error"`.
5. `update_prices()` doplní históriu bežných cien. `run` sa zapíše len ak aspoň jeden obchod uspel.
6. Diagnostika ide do `debug/` (screenshoty, HTML, prehľad JSON odpovedí).

Lokálne: `pip install playwright pdfplumber scipy numpy && playwright install chromium && python scrape.py --force`. PDF parser samostatne: `python albert_pdf.py letak.pdf [čísla strán]`.

## Dáta
### deals.json
`{"run": ISO, "stores": {"Albert": {"status": "ok", "updated": ISO, "valid": "aktuální", "deals": [...]}, "Lidl": {...}, "Billa": {...}}, "prices": [...]}`
- deal: `n` názov (s gramážou, ak je), `p` akciová cena, `o` pôvodná cena, `e` emoji, `v` platnosť napr. `"do 17.11."`, `img` (nepovinné)
- `prices`: história bežných cien `{s, n, p, t}` (cena pred zľavou z letákov, drží sa 150 dní, max 4000)
- **Albert**: z `GetLeaflets` JSON sa nájde Publitas PDF → `albert_pdf.py` (ceny font `Draft22…`, názvy `…BoldCondensed`; párovanie cien a názvov Hungarian algoritmom). Funguje, ~600–740 akcií. Cena je cena s appkou Můj Albert. Občas zle spáruje pôvodnú cenu (napr. „Merci 250 g“ 89,9 Kč z 2 999 Kč) – appka to od v4.7 odfiltruje, ale parser treba opraviť.
- **Lidl**: zachytávanie JSON XHR + DOM kariet, bežne ~70–80 potravín. **Posledný beh (3. 12.) dal len 6 položiek, väčšinou nepotraviny** – napr. „Dámské triko s dlouhými rukávy“ prešlo regexom `FOOD`, lebo „ruk*ávy*“ obsahuje „kávy“. Treba sprísniť filter (hranice slov) a zistiť, prečo počet klesol.
- **Billa**: leták je Publitas s obrázkami, zatiaľ len ~7–13 produktov a pôvodné ceny sú zle spárované (napr. viac produktov s `o: 197.29`). **Nevyriešené** – treba PDF alebo inú cestu. Billa aj Albert zrušili e-shopy (bežné ceny online nie sú).

### foods.json
`[{"n","b","k","p","t","s","f","c"}]` = názov, značka, kcal, bielkoviny, tuky, sacharidy, vláknina na 100 g, čiarový kód. Licencia ODbL (Open Food Facts) – v appke musí byť uvedený zdroj.

## Architektúra index.html (dôležité globály a funkcie)
- Načítanie dát: `ldd()` stiahne `deals.json` (nahradí akcie v `D` podľa obchodov v `L`, históriu do `PH`), `ldf()` stiahne `foods.json` do `FJ`. Pred načítaním platia zabudované ukážkové akcie v `D`.
- Navigácia: sekcie `<section id>`, prepína `go(id)`, menu je pole `T` v `draw()`.
- `localStorage`: `em_prof` (= objekt `P`, profil a takmer všetky nastavenia), `bh_log` (= `DL`, denník kalórií po dňoch), `em_theme`, `em_ai_key` (vlastný Anthropic API kľúč používateľa).
- `P` obsahuje okrem iného: `sex, age, h, w, act, goal, bud, al` (alergie), `fv` (obľúbené), `sv` (úspory), `wh` (váha), `rc` (nedávne), `qm` (rýchle jedlá), `own` (vlastné jedlá), `plans` + `planA` (uložené jedálničky), `mp`/`mpl` (aktuálny plán), `pan` (zásoby doma), `rp` (vlastné ceny), `rph` (naučené bežné ceny), `rcp` (účtenky), `bl` (vylúčené produkty), `xl`/`ck` (položky zoznamu mimo letákov, odškrtnuté), `ap`/`ad` (plán aktivít), `gclk` (kliknuté ciele).
- `D` = aktuálne akcie, `cart` = nákupný zoznam (index do `D` → počet).
- Recepty: `R0` (43 základných) + vlastné jedlá → `R` (`rbR()`). Recept: `{m: 0 raňajky|1 obed|2 večera|3 svačina, n, e, p: "N porce · …", i: [{k:[kľúč], a: gramy, ks?, t: text}], s: kroky, f?: kus/ovocie, fix?, own?, nut?, xc?}`.
- Suroviny: `N[kľúč] = [kcal,b,t,s]` na 100 g, `LB` názvy, `FB` vláknina, `FBD` záložné bežné ceny (odhady), `NEG[kľúč]` regex vylúčení (aby „smetana“ nenašla smotanový jogurt), `CT` kategórie a diéta.
- Ceny receptu: `rc(r)` = najlacnejší produkt na surovinu podľa ceny za gram (akcia → vlastná cena → účtenka → história → odhad), `rn(r)` = výživa na porciu.
- Kalórie: `cg()` cieľ (Mifflin–St Jeor × aktivita, −500 / +300 podľa cieľa), `G` = cieľ, `protT()` cieľ bielkovín (1,4 / 1,8 g/kg), `bn()` spálené aktivity, `dayBurn()` vrátane plánovaných aktivít, `AT` = 103 aktivít (MET).
- **Plánovač jedálnička** (`mp*`):
  - `mpBuild(I)`: výber receptov podľa skóre (cena, zdieľanie surovín v balení, pestrosť, vlastné jedlá s bonusom), potom zmenšovanie pod rozpočet.
  - `mpFit(M)`: **dopočet porcií na každý deň** (uvarené jedlá 0,5–2,5 porcie podľa podielu jedla dňa, ovocie celé kusy) → každý deň ±3 % cieľa kcal.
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
- **Testy nie sú v repozitári.** Predtým sa testovalo cez Playwright skripty mimo repa – treba spraviť testy v `tests/` a GitHub Action.
- Recepty (43) nikto nevaril, porcie sú malé (plánovač preto dáva „2,5 porce“). Nutričné hodnoty sú hrubé priemery.
- Párovanie produktov podľa názvu sa občas mýli (na to je `NEG` a tlačidlo „vyloučit“).
- `FBD` bežné ceny sú odhady. Presnejšie ceny prídu z `prices` histórie a z účteniek.
- Prihlásenie bolo odstránené (v4.8). Funkcie `au`/`auInit` a `var AC` ostali v kóde nečinné, kým nebude skutočný backend.
- AI funkcie fungujú len s vlastným API kľúčom používateľa (pre bežných ľudí nepoužiteľné bez backendu).
- Lidl je momentálne pokazený (pozri vyššie), Billa takmer chýba, chýba `manifest.webmanifest`.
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
- CSS nových obrazoviek je v `<style>` pred `.seg{display:grid;` (prefixy `wz*`, `ja*`, `k*`, `n*`, `p*`, `rc*`).

## Navrhovaný postup
1. ~~Pridať `CLAUDE.md`~~ (hotové), nastaviť testy (Playwright) a GitHub Action na testy.
2. Rozdeliť `index.html` na moduly (čisté ES moduly bez buildu, alebo Vite s buildom do Pages – GitHub Pages musí ostať jednoduché).
3. ~~Odstrániť atrapu prihlásenia~~ (hotové v4.8), zmazať nepoužívaný `build_foods.py`; doplniť `manifest.webmanifest`, zmazať starý `update.yml` v koreni.
4. Implementovať nový dizajn a 5 záložiek, Průvodce → Shrnutí → Nákup. Prenášať funkcie postupne, zachovať dáta v `localStorage`.
5. Recepty s reálnymi porciami, prípadne fotkami.
6. Opraviť Lidl, vyriešiť Billu.
7. Test s 5–10 ľuďmi, až potom backend (účty, synchronizácia, AI bez vlastného kľúča).
