// Automaticke testy appky: otevre index.html v mobilnim prohlizeci a proklika hlavni funkce.
// Soubory se servíruji primo z disku (zadny server), cizi adresy (fonty, CDN) se blokuji.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP = 'https://app.local/';   // https, aby se zaregistroval service worker (offline rezim)
const TYPES = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let errors;
test.beforeEach(async ({ page, context }) => {
  errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  // uvodni nastaveni (onboarding) preskocit; test onboardingu si ho zapne pres window.name
  await context.addInitScript(() => { if (window.name !== 'ob' && !localStorage.getItem('em_prof')) localStorage.setItem('em_prof', JSON.stringify({ obd: 1 })); });
  await context.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.host !== 'app.local') return route.abort();   // fonty, CDN, API obchodu
    const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
});
test.afterEach(() => expect(errors, 'chyby JavaScriptu v appce').toEqual([]));

async function open(page) {
  await page.goto(APP + 'index.html');
  await page.waitForFunction(() => window.FJ && FJ.length > 0 && window.D && D.length > 0, null, { timeout: 20000 });
}

test('appka se nacte, ma data z letaku a databazi potravin', async ({ page }) => {
  await open(page);
  const info = await page.evaluate(() => ({ v: APPV, deals: D.length, foods: FJ.length, stores: [...new Set(D.map(d => d.s))] }));
  expect(info.v).toMatch(/^\d+\.\d+$/);
  expect(info.deals).toBeGreaterThan(20);
  expect(info.foods).toBeGreaterThan(1000);
  expect(info.stores.length).toBeGreaterThan(0);
  // akce bez nesmyslne puvodni ceny
  expect(await page.evaluate(() => D.filter(d => d.o && d.o > d.p * 4).length)).toBe(0);
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', 'manifest.webmanifest');
});

test('vsech 5 zalozek dole funguje a nic nepreteka do strany', async ({ page }) => {
  await open(page);
  const buttons = page.locator('#nav button');
  await expect(buttons).toHaveCount(5);
  const seen = [];
  for (let i = 0; i < 5; i++) {
    await buttons.nth(i).click();
    await page.waitForTimeout(150);
    seen.push(await page.evaluate(() => cur));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(over, 'stranka je sirsi nez displej').toBeLessThanOrEqual(1);
  }
  expect(new Set(seen).size).toBe(5);
});

test('pruvodce vytvori jidelnicek, ktery sedi na kalorie, a posle nakup do seznamu', async ({ page }) => {
  await open(page);
  await page.evaluate(() => wzNew());
  await page.getByText('Pokračovat').click();
  await page.getByText('Pokračovat').click();
  await page.locator('#budget button.wzc').click();
  await page.waitForFunction(() => window.MP && MP.px, null, { timeout: 20000 });
  // kazdy den jidelnicku sedi na cil kalorii (planovac miri na +-3 %, test povoli 5 %)
  const fit = await page.evaluate(() => ({ goal: G, days: mpDays2(MP).length, dev: mpDev(MP) }));
  expect(fit.goal).toBeGreaterThan(1000);
  expect(fit.days).toBeGreaterThan(0);
  expect(fit.dev).toBeLessThanOrEqual(0.05);
  await page.getByText('Uložit a nakoupit').click();
  await page.waitForTimeout(800);
  // krok 5: nakup na tyden primo v pruvodci
  await expect(page.locator('#wz h1')).toHaveText('Nákup na týden');
  await expect(page.locator('#wz .wz5s')).toContainText('Zaplatíš');
  await expect(page.locator('#wz .nsc').first()).toBeVisible();
  // nic se neprida samo: vyber polozek, co mam doma odskrtnu, pak tlacitko
  const st = await page.evaluate(() => ({ plans: (P.plans || []).length, xl: (P.xl || []).length, shop: plA().shop.length, first: plA().shop[0].n }));
  expect(st.plans).toBe(1);
  expect(st.xl).toBe(0);
  await page.locator('#wz .nir input').first().uncheck();
  await expect(page.locator('#wz .shsb')).toContainText(String(st.shop - 1));
  await page.locator('#wz .shsb').click();
  await expect(page.locator('#wz .shd')).toContainText('Nákup je v seznamu');
  const st2 = await page.evaluate(() => ({ xl: P.xl.length, uh: P.uh, inc: plA().inc }));
  expect(st2).toEqual({ xl: st.shop - 1, uh: [st.first], inc: 1 });
  // odebrat ze seznamu a znovu pridat z Jidelnicku (panel zdola); odskrtnuta polozka si appka pamatuje
  await page.locator('#wz .shd button', { hasText: 'Odebrat ze seznamu' }).click();
  expect(await page.evaluate(() => [P.xl.length, plA().inc])).toEqual([0, 0]);
  await page.evaluate(() => go('plans'));
  await page.locator('#pll .jab').click();
  await expect(page.locator('.bsh .nir input').first()).not.toBeChecked();
  await page.locator('.bsh .shsb').click();
  await expect(page.locator('.bsh .shd')).toBeVisible();
  expect(await page.evaluate(() => P.xl.length)).toBe(st.shop - 1);
  // po obnoveni stranky plan zustane
  await page.reload();
  await page.waitForFunction(() => window.P && P.plans);
  expect(await page.evaluate(() => P.plans.length)).toBe(1);
});

test('kalorie: zapis jidla z databaze do denniku', async ({ page }) => {
  await page.addInitScript(() => { window.prompt = () => '150'; });
  await open(page);
  await page.evaluate(() => go('kcal'));
  await page.locator('#kso').click();
  await expect(page.locator('.bsh #flq')).toBeVisible();
  await page.fill('#flq', 'ovesné');
  await page.locator('.bsh .flp').first().click();
  await page.locator('.flbar .btn', { hasText: 'Hotovo' }).click();
  await expect(page.locator('.bsh')).toHaveCount(0);
  const e = await page.evaluate(() => day().map(x => ({ n: x.n, kcal: x.kcal })));
  expect(e.length).toBe(1);
  expect(e[0].kcal).toBeGreaterThan(50);
  await expect(page.locator('#dbig, #dn').first()).not.toHaveText('0');
  // zaznam se ulozi do denniku
  expect(await page.evaluate(() => localStorage.getItem('bh_log'))).toContain('kcal');
});

test('akce: pridani do nakupniho seznamu', async ({ page }) => {
  await open(page);
  await page.evaluate(() => go('deals'));
  await page.locator('#dg .nda').first().click();
  await page.locator('#dg .nda').nth(1).click();
  expect(await page.evaluate(() => Object.keys(cart).length)).toBe(2);
  await page.evaluate(() => go('cart'));
  await expect(page.locator('#csum')).toBeVisible();
  await expect(page.locator('#cl')).toContainText('Kč');
});

test('profil: tmavy rezim se pamatuje', async ({ page }) => {
  await open(page);
  await page.evaluate(() => go('profile'));
  await page.locator('.pth button', { hasText: 'Tmavý' }).click();
  await page.reload();
  await page.waitForFunction(() => window.P);
  expect(await page.evaluate(() => localStorage.getItem('em_theme'))).toBe('dark');
});

test('stara data uzivatele (profil a dennik) se nactou bez ztraty', async ({ page }) => {
  await page.addInitScript(() => {
    if ((localStorage.getItem('em_prof') || '').indexOf('"age"') > -1) return;
    const d = new Date(), t = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    localStorage.setItem('em_prof', JSON.stringify({ sex: 'f', age: 31, h: 168, w: 64, act: 1.375, goal: 0, bud: 900, al: [], fv: [], /* poskozena polozka nesmi shodit appku */ wh: [{ d: t, w: 64 }] }));
    const days = {}; days[t] = [{ m: 0, n: 'Ovesné vločky', g: 60, kcal: 222, b: 8, t: 4, s: 36, f: 6 }];
    localStorage.setItem('bh_log', JSON.stringify({ g: 1800, days: days, cf: [] }));
  });
  await open(page);
  const st = await page.evaluate(() => ({ w: P.w, age: P.age, today: day().length, goal: G }));
  expect(st.w).toBe(64);
  expect(st.age).toBe(31);
  expect(st.today).toBe(1);
  expect(st.goal).toBeGreaterThan(1000);
  for (const s of ['home', 'kcal', 'plans', 'cart', 'profile']) await page.evaluate(s => go(s), s);
});

test('offline: manifest je v poradku a service worker ulozi appku do cache', async ({ page, request }) => {
  await open(page);
  const m = await page.evaluate(() => fetch('manifest.webmanifest').then(r => r.json()));
  expect(m.name).toContain('EatMaxing');
  expect(m.start_url).toBeTruthy();
  expect(m.display).toBe('standalone');
  expect(m.icons.map(i => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => {
    const keys = await caches.keys();
    if (!keys.length) return false;
    const c = await caches.open(keys[0]);
    return (await c.keys()).length >= 5;
  }, null, { timeout: 15000 });
  const cached = await page.evaluate(async () => {
    const c = await caches.open((await caches.keys())[0]);
    return (await c.keys()).map(r => new URL(r.url).pathname);
  });
  expect(cached).toEqual(expect.arrayContaining(['/index.html', '/manifest.webmanifest', '/icon-192.png']));
});

test('jidelnicek: porce v kusech, snidane a vecere bez vareni do zasoby, rozumne vareni', async ({ page }) => {
  await open(page);
  // pocet jidel denne se nastavuje v profilu
  await page.evaluate(() => { go('profile'); pMn(3); });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('em_prof')).mn)).toBe(3);
  await page.evaluate(() => pMn(4));
  // srozumitelne mnozstvi: kusy a lzice, gramy v zavorce
  const t = await page.evaluate(() => [ingT('vejce', 110), ingT('chléb', 100), ingT('vloč', 60), ingT('kuř', 150), ingT('banán', 60)]);
  expect(t[0]).toBe('2 vejce');
  expect(t[1]).toBe('2 krajíce chleba (100 g)');
  expect(t[2]).toBe('6 lžic ovesných vloček (60 g)');
  expect(t[3]).toBe('150 g kuřecích prsou');
  expect(t[4]).toBe('½ banánu');
  // snidane ani vecere se nevari do zasoby (ck 2 = jen obedy)
  expect(await page.evaluate(() => R0.filter(r => (r.m == 0 || r.m == 2) && r.ck == 2).map(r => r.n))).toEqual([]);
  // tyden s varenim 2-3x tydne
  await page.evaluate(() => wzNew());
  await page.getByText('Pokračovat').click();
  await page.getByText('2–3× týdně').click();
  await page.getByText('Pokračovat').click();
  await page.locator('#budget button.wzc').click();
  await page.waitForFunction(() => window.MP && MP.px, null, { timeout: 20000 });
  const s = await page.evaluate(() => { const sn = mpSnap('t'); return { dev: mpDev(MP), days: sn.days.map(d => d.ms.map(m => ({ m: m.m, n: m.n, cook: m.cook || '', ing: m.ing, bat: !!m.bat }))) }; });
  expect(s.dev).toBeLessThanOrEqual(0.03);
  for (const d of s.days) {
    expect(d.length).toBe(4);
    for (const m of d) {
      // zadne nesmyslne "100 g vajec" ani "0 g"
      for (const i of m.ing) { expect(i).not.toMatch(/\d+ g vajec|^0 /); }
    }
  }
  const lunches = s.days.map(d => d.find(m => m.m == 1));
  // obed: prvni den bloku se vari do zasoby, dalsi dny jen ohrat
  expect(lunches[0].cook).toMatch(/^Vaříš do zásoby/);
  expect(s.days[0].find(m => m.m == 1).bat).toBe(true);
  expect(lunches.filter(l => /jen ohřát/.test(l.cook)).length).toBeGreaterThan(0);
  // stejna snidane neni dva dny po sobe
  const br = s.days.map(d => d.find(m => m.m == 0).n);
  for (let i = 1; i < br.length; i++) expect(br[i]).not.toBe(br[i - 1]);
});

test('pruvodce: jidlo jde vymenit za jine z nabidky nebo odebrat, ovoce jen cele kusy', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { wzNew(); wzD(7); });
  await page.getByText('Pokračovat').click();
  await page.getByText('2–3× týdně').click();
  await page.getByText('Pokračovat').click();
  await page.locator('#budget button.wzc').click();
  await page.waitForFunction(() => window.MP && MP.px, null, { timeout: 20000 });
  // cely tyden je videt hned, bez prehledu obedu
  await expect(page.getByText('Zobrazit celý týden a upravit jídla')).toHaveCount(0);
  await expect(page.locator('#wz .wzw')).toHaveCount(0);
  const rows = page.locator('#wzed .hpr');
  await expect(rows).toHaveCount(4);
  // klepnuti na jidlo ukaze suroviny a postup
  await rows.nth(0).locator('.jan').click();
  await expect(page.locator('.bsh .jax')).toContainText('Suroviny');
  await expect(page.locator('.bsh .jax')).toContainText('Postup');
  await page.locator('.bsh .shx').click();
  await expect(page.locator('.bsh')).toHaveCount(0);
  await expect(page.locator('#wzed .jax')).toHaveCount(0);
  // vymenit snidani za jinou z nabidky
  const before = await rows.nth(0).locator('.mn').innerText();
  await rows.nth(0).locator('button[aria-label="Vyměnit jídlo"]').click();
  const opt = page.locator('#wzed .jao');
  expect(await opt.count()).toBeGreaterThan(2);
  const chosen = (await opt.nth(1).locator('span').first().innerText()).trim();
  await opt.nth(1).click();
  await expect(rows.nth(0).locator('.mn')).toHaveText(chosen);
  expect(chosen).not.toBe(before);
  // obed vareny do zasoby se vymeni pro cele vareni
  await rows.nth(1).locator('button[aria-label="Vyměnit jídlo"]').click();
  const lunch = (await page.locator('#wzed .jao').first().locator('span').first().innerText()).trim();
  await page.locator('#wzed .jao').first().click();
  await page.locator('#wz .jas button').nth(1).click();
  await expect(page.locator('#wzed .hpr').nth(1).locator('.mn')).toHaveText(lunch);
  // odebrat vecere -> zbytek dne se dopocita na kalorie
  await page.locator('#wzed .hpr').nth(3).locator('button[aria-label="Odebrat jídlo"]').click();
  await expect(page.locator('#wzed .hpr').nth(3)).toContainText('Vynecháno');
  const st = await page.evaluate(() => { const d = mpDays2(MP)[1]; return { k: d.k, g: d.g, dev: mpDev(MP) }; });
  expect(Math.abs(st.k - st.g) / st.g).toBeLessThanOrEqual(0.03);
  // ulozeny plan obsahuje zmeny
  await page.getByText('Uložit a nakoupit').click();
  await page.waitForTimeout(800);
  const pl = await page.evaluate(() => plA().days.map(d => d.ms.map(m => ({ n: m.n, ing: m.ing }))));
  expect(pl[0][0].n).toBe(chosen.replace(/^\S+\s/, ''));
  expect(pl[1].length).toBe(3);
  // zadne pul banany, jablka, pomerance ani rajcata
  for (const d of pl) for (const m of d) for (const i of m.ing) expect(i).not.toMatch(/[¼½¾]\s*(banán|jablk|pomeranč|rajč)/);
});

test('dizajn: pruvodce bez navigace, vypnute vlastni jidlo, cista karta akce, mazani zaznamu klepnutim', async ({ page }) => {
  await page.addInitScript(() => { window.prompt = () => '0'; window.confirm = () => true; });
  await open(page);
  await page.evaluate(() => { P.own = [{ id: 'o1', n: 'Moje testovací jídlo', m: 0, por: 1, items: [{ n: 'tvaroh', g: 250, v: [100, 12, 4, 4, 0] }] }]; sp(); rbR(); wzNew(); });
  // pruvodce je na celou obrazovku: bez spodni navigace, krok 1 ma zavrit
  await expect(page.locator('nav#nav')).toBeHidden();
  await expect(page.locator('#wz button[aria-label="Zavřít"]')).toBeVisible();
  await page.getByText('Pokračovat').click();
  await page.getByText('Pokračovat').click();
  // krok 3: vlastni jidlo jde vypnout -> planovac ho nepouzije
  const cb = page.locator('#wz .wzmi input');
  await expect(cb).toBeChecked();
  await cb.click();
  expect(await page.evaluate(() => P.own[0].off)).toBe(1);
  await page.locator('#budget button.wzc').click();
  await page.waitForFunction(() => window.MP && MP.px, null, { timeout: 20000 });
  const used = await page.evaluate(() => mpSnap('t').days.some(d => d.ms.some(m => m.n == 'Moje testovací jídlo')));
  expect(used).toBe(false);
  await page.locator('#wz button[aria-label="Zpět"]').click();
  await page.evaluate(() => go('home'));
  await expect(page.locator('nav#nav')).toBeVisible();
  // akce: cena bez "Kč", jen potraviny
  await page.evaluate(() => go('deals'));
  await expect(page.locator('#jpc')).toHaveClass(/on/);
  await expect(page.locator('#dg .ndp b').first()).not.toContainText('Kč');
  await expect(page.locator('#dg .ndh')).toHaveCount(0);
  // kalorie: klepnuti na zaznam a 0 g = smazat
  await page.evaluate(() => { day().push({ m: 0, n: 'Test', g: 100, kcal: 100, b: 1, t: 1, s: 1, f: 0 }); sv(); go('kcal'); kd(); });
  await page.locator('#ke .ken').first().click();
  await page.fill('.bsh #egg', '0');
  await page.locator('.bsh #flb').click();
  expect(await page.evaluate(() => day().length)).toBe(0);
  await page.locator('#tst button', { hasText: 'Vrátit' }).click();
  expect(await page.evaluate(() => day().length)).toBe(1);
});

test('pohyb: posuvny prepinac, nastaveni animaci a vibraci v profilu', async ({ page }) => {
  await open(page);
  await page.evaluate(() => go('plans'));
  await expect(page.locator('#snav .sgi')).toHaveCount(1);
  await page.locator('#snav button').nth(1).click();
  await expect(page.locator('#recipes')).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('#snav .sgi').style.transform)).toContain('translateX');
  // spodni navigace se neprekresluje, jen meni stav
  const b0 = await page.evaluate(() => { window.__nb = document.querySelector('nav#nav button'); go('kcal'); return document.querySelector('nav#nav button') === window.__nb; });
  expect(b0).toBe(true);
  // profil: animace vypnout, vibrace vypnout
  await page.evaluate(() => go('profile'));
  await page.locator('#pmo button', { hasText: 'Vypnuté' }).click();
  await expect(page.locator('body')).toHaveClass(/mo0/);
  await page.locator('#phv').uncheck();
  expect(await page.evaluate(() => [P.mo, P.hp])).toEqual([0, 0]);
  await page.evaluate(() => { hap('s'); fxVib(10); });
  await page.reload();
  await page.waitForFunction(() => window.P);
  await page.evaluate(() => go('profile'));
  await expect(page.locator('body')).toHaveClass(/mo0/);
  await expect(page.locator('#phv')).not.toBeChecked();
});

test('sport: vic treninku za den, jidlo pred kazdym treninkem, protein jen po treninku', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { P.w = 80; P.goal = 0; sp(); wzNew(); });
  await page.locator('.wzsp1 .sw').check();
  expect(await page.evaluate(() => spOn())).toBe(true);
  await expect(page.locator('.wzn')).toHaveText('1 / 5');
  await page.locator('#wz .wzc').click();
  await expect(page.locator('.wzh')).toHaveText('Jak trénuješ?');
  // prvni trenink (panel zdola): posilovna rano Po St Pa
  await page.locator('#wz .tli2').first().click();
  await page.locator('.bsh .teq', { hasText: 'Posilovna' }).click();
  await page.locator('.bsh .tet .chip', { hasText: '6:30' }).click();
  await page.locator('#tes').click();
  await expect(page.locator('.bsh')).toHaveCount(0);
  // druhy trenink: fotbal Po Ut Ct v 18:30 na 90 min
  await page.locator('#wz .spad').click();
  await page.locator('.bsh .teq', { hasText: 'Fotbal' }).click();
  for (const d of ['Po', 'Út', 'Čt']) await page.locator('.bsh .wzr7 .wzo', { hasText: d }).click();
  await page.locator('.bsh .ter .chip', { hasText: '90' }).click();
  await page.fill('#teh', '18:30');
  await page.dispatchEvent('#teh', 'change');
  await page.locator('#tes').click();
  await expect(page.locator('#wz .tli2')).toHaveCount(2);
  await expect(page.locator('#wz .twr').first().locator('.twi')).toHaveCount(2);
  // protein: po treninku s mlekem
  await page.locator('#wz .tpo', { hasText: 'Po tréninku' }).click();
  await page.locator('#wz .wzr2 .wzo', { hasText: 'S mlékem' }).click();
  const ss = await page.evaluate(() => P.sp.ss.map(x => x.t + x.tm + x.d.join('')));
  expect(ss).toEqual(['sr024', 'kv013']);
  await expect(page.locator('#wz .spk')).toContainText('Tréninkový den');
  const r = await page.evaluate(() => {
    P.mn = 4; wzS(2); wzSet('c', 2); wzGen();
    const sn = mpSnap('t');
    return {
      dev: mpDev(MP), sp: sn.sp,
      days: sn.days.map(d => { let k = 0, b = 0, s = 0; d.ms.forEach(m => { k += m.kcal; b += m.b; s += m.s; });
        return { n: (d.trl || []).length, k, g: d.g, b, tb: d.tg.b, s, ms: d.ms.map(m => ({ h: m.h, rl: m.rl || '', sup: !!m.sup, n: m.n })), trl: d.trl }; }),
      shop: sn.shop.map(x => x.n).join('|'),
      rec: R.filter(x => !x.sup && x.i.some(g => g.k[0] == 'protein')).length,
    };
  });
  expect(r.sp).toBe(1);
  expect(r.rec).toBe(0);
  expect(r.dev).toBeLessThanOrEqual(0.03);
  const two = r.days.filter(d => d.n == 2), rest = r.days.filter(d => !d.n);
  expect(two.length).toBeGreaterThan(0);
  const avg = (a, f) => a.reduce((x, d) => x + d[f], 0) / a.length;
  expect(avg(two, 'g')).toBeGreaterThan(avg(rest, 'g'));
  for (const d of r.days) {
    expect(d.b).toBeGreaterThanOrEqual(d.tb * 0.9);
    // pred kazdym treninkem je jidlo (nejvys 3 h pred zacatkem)
    for (const t of d.trl || []) expect(d.ms.some(m => !m.sup && m.h < t.h && m.h >= t.h - 3)).toBe(true);
    // shake jen v treninkovy den a po treninku
    for (const m of d.ms.filter(m => m.sup)) { expect(d.n).toBeGreaterThan(0); expect(m.rl).toBe('Hned po tréninku'); expect(m.n).toContain('mlékem'); }
    // rezim "po treninku": shake v kazdy treninkovy den
    if (d.n) expect(d.ms.some(m => m.sup)).toBe(true);
  }
  // ranni trenink: jidlo pred nim navic a snidane po nem
  const mon = r.days.find(d => d.n == 2);
  expect(mon.ms[0].rl).toBe('Před tréninkem');
  expect(mon.ms.some(m => /^Po tréninku/.test(m.rl))).toBe(true);
  expect(r.shop).toMatch(/kreatin/i);
  await expect(page.locator('#wz .spc')).toContainText('Trénink');
  await expect(page.locator('#wzed .jtrr')).not.toHaveCount(0);
  await page.evaluate(() => { wzSave(); go('profile'); });
  await expect(page.locator('#pv10')).toContainText('6× týdně');
});

test('kalorie: zapis treninku (aktivita, dny, delka, cas) se propise do jidelnicku', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { P.w = 80; sp(); go('kcal'); });
  await page.locator('#ktr .spad').click();
  await page.locator('.bsh .teq', { hasText: 'Další' }).click();
  await page.fill('#teqi', 'fotbal');
  await page.locator('.bsh .tli', { hasText: 'Fotbal' }).first().click();
  const wd = await page.evaluate(() => wdOf(TD));
  await page.locator('.bsh .wzr7 .wzo').nth(wd).click();
  await page.locator('.bsh .ter .chip', { hasText: '90' }).click();
  // libovolny cas zacatku a delka po 5 minutach
  await page.fill('#teh', '19:05');
  await page.dispatchEvent('#teh', 'change');
  await page.locator('.bsh .tes .ib', { hasText: '+' }).click();
  await page.locator('.bsh .tes .ib', { hasText: '−' }).click();
  await expect(page.locator('.bsh .tek')).toContainText('19:05');
  await page.locator('#tes').click();
  const st = await page.evaluate(() => ({ on: spOn(), ss: P.sp.ss, trk: spTrK(TD) }));
  expect(st.on).toBe(true);
  expect(st.ss).toEqual([{ a: 'Fotbal', met: 7, t: 'k', d: [wd], mn: 90, i: 2, tm: 'v', h: 19 + 5 / 60 }]);
  expect(st.trk).toBeGreaterThan(600);
  // dnes ne -> trenink se dnes nepocita, vratit
  await page.locator('#ktr .ktd .chip', { hasText: 'Dnes ne' }).click();
  expect(await page.evaluate(() => spTrK(TD))).toBe(0);
  await expect(page.locator('#ktr .ktd.off')).toBeVisible();
  await page.locator('#ktr .ktd.off .chip', { hasText: 'Vrátit' }).click();
  expect(await page.evaluate(() => spTrK(TD))).toBe(st.trk);
  // dnesni trenink: odcviceno -> zapise se aktivita a planovany se uz nepricita
  await page.locator('#ktr .ktd .chip', { hasText: 'Odcvičeno' }).click();
  expect(await page.evaluate(() => [spTrK(TD), bn(day())])).toEqual([0, st.trk]);
  await expect(page.locator('#ktr .ktok')).toBeVisible();
  // pruvodce zna trenink z Kalorii a jidelnicek ho ma
  await page.evaluate(() => { wzNew(); wzS(6); });
  await expect(page.locator('#wz .tli2 .spn b')).toHaveText('Fotbal');
  const n = await page.evaluate(() => { wzS(2); wzGen(); wzSave(); const pl = plA(); return pl.days.filter(d => (d.trl || []).some(t => t.a == 'Fotbal')).length; });
  expect(n).toBeGreaterThan(0);
  // zmena treninku -> jidelnicek upozorni na prepocitani
  await page.evaluate(() => { go('kcal'); trEd(0); TE.mn = 60; teS(); });
  await expect(page.locator('#ktr .kts')).toBeVisible();
  await page.evaluate(() => go('plans'));
  await expect(page.locator('#pll .kts')).toContainText('Přepočítat jídelníček');
});

test('uvodni nastaveni pri prvnim spusteni spocita cil a otevre pruvodce', async ({ page }) => {
  await page.goto(APP + 'index.html');
  await page.evaluate(() => { window.name = 'ob'; localStorage.clear(); });
  await page.reload();
  await page.waitForFunction(() => window.FJ && FJ.length > 0, null, { timeout: 20000 });
  const ob = page.locator('#ob');
  await expect(ob).toBeVisible();
  await expect(page.locator('#nav')).toBeHidden();
  await ob.getByRole('button', { name: 'Začít' }).click();
  await ob.locator('.wzv', { hasText: 'Zhubnout' }).click();
  await expect(ob.locator('#obn')).toBeDisabled();
  await ob.locator('.obx button', { hasText: 'Žena' }).click();
  await page.fill('#ob_ag', '28'); await page.fill('#ob_h', '168'); await page.fill('#ob_w', '64,5');
  await ob.locator('.wzv', { hasText: 'Střední' }).click();
  await expect(ob.locator('#obn')).toBeEnabled();
  await ob.locator('#obn').click();
  await expect(ob.locator('.obh')).toHaveText('Tvůj denní cíl');
  const p = await page.evaluate(() => ({ sex: P.sex, age: P.age, h: P.h, w: P.w, goal: P.goal, act: P.act, G: G, wh: P.wh.length, obd: P.obd }));
  expect(p).toMatchObject({ sex: 'f', age: 28, h: 168, w: 64.5, goal: -1, act: 1.55, wh: 1, obd: 0 });
  // Mifflin-St Jeor: (10*64,5 + 6,25*168 - 5*28 - 161) * 1,55 - 500
  expect(Math.abs(p.G - ((645 + 1050 - 140 - 161) * 1.55 - 500))).toBeLessThan(15);
  await ob.getByRole('button', { name: 'Sestavit první jídelníček' }).click();
  await expect(ob).toHaveCount(0);
  expect(await page.evaluate(() => [cur, P.obd, JSON.parse(localStorage.getItem('em_prof')).obd])).toEqual(['budget', 1, 1]);
  // po znovuotevreni se uz neukaze
  await page.reload();
  await page.waitForFunction(() => window.D && D.length > 0);
  await expect(page.locator('#ob')).toHaveCount(0);
});

test('lista ma u vsech zalozek text, o aplikaci a soukromi jsou v profilu', async ({ page }) => {
  await open(page);
  const labels = await page.locator('#nav button .nl').evaluateAll(els => els.map(e => e.getBoundingClientRect().width > 0 ? e.textContent : ''));
  expect(labels).toEqual(['Domů', 'Jídelníček', 'Kalorie', 'Nákup', 'Profil']);
  await expect(page.locator('#home .hpb')).toHaveCount(0);
  await page.locator('#nav button').nth(4).click();
  await page.locator('#plg summary').click();
  await expect(page.locator('#plgi')).toContainText('Nejde o zdravotní ani výživové poradenství');
  await expect(page.locator('#plgi')).toContainText('Open Food Facts');
  await expect(page.locator('#pxf')).not.toContainText('Plán aktivit');
  await expect(page.locator('#pxf')).toContainText('Suroviny, ceny a párování');
  // tydenni prehled je v Kaloriich, AI tlacitko bez klice schovane
  await page.locator('#nav button').nth(2).click();
  await expect(page.locator('#kcal .kwk')).toContainText('Týdenní přehled');
  await expect(page.locator('#kai')).toBeHidden();
  await page.evaluate(() => go('deals'));
  await page.locator('#stl a').click();
  expect(await page.evaluate(() => cur)).toBe('leaflets');
});

test('panel zdola, Vratit, potahnuti na smazani, nadpis v horni liste', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => DLD)).toBe(1);
  await expect(page.locator('#dg .skc')).toHaveCount(0);
  // zaznam v Kaloriich: zmena gramu v panelu
  await page.evaluate(() => { day().push({ m: 1, n: 'Rýže', g: 100, kcal: 130, b: 3, t: 0, s: 28, f: 0 }); sv(); go('kcal'); kd(); });
  await page.locator('#ke .ken').first().click();
  await expect(page.locator('.bsh')).toBeVisible();
  await page.locator('.bsh .egb[aria-label="Více"]').click();
  await expect(page.locator('#egg')).toHaveValue('110');
  await page.locator('.bsh button', { hasText: 'Uložit' }).click();
  await expect(page.locator('.bsh')).toHaveCount(0);
  expect(await page.evaluate(() => Math.round(day()[0].kcal))).toBe(143);
  // potahnuti radku doleva smaze zaznam, Vratit ho vrati
  const swipe = async (sel) => {
    const b = await page.locator(sel).first().boundingBox();
    const cdp = await page.context().newCDPSession(page), y = b.y + b.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width - 20, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: b.x + b.width - 20 - i * 30, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await swipe('#ke .ker');
  await expect.poll(() => page.evaluate(() => day().length)).toBe(0);
  await expect(page.locator('#tst')).toContainText('Smazáno: Rýže');
  await page.locator('#tst button').click();
  expect(await page.evaluate(() => day().length)).toBe(1);
  // vlastni polozka na seznam pres panel, odebrani a Vratit
  await page.evaluate(() => go('cart'));
  await page.locator('.nadd', { hasText: 'Přidat vlastní položku' }).click();
  await page.fill('#xln', 'Mýdlo'); await page.fill('#xlp', '25');
  await page.locator('.bsh button', { hasText: 'Přidat na seznam' }).click();
  await expect(page.locator('#cl')).toContainText('Mýdlo');
  await swipe('#cl .nir[data-sw^="x"]');
  await expect(page.locator('#cl')).not.toContainText('Mýdlo');
  await page.locator('#tst button').click();
  await expect(page.locator('#cl')).toContainText('Mýdlo');
  // recept se otevre v panelu
  await page.evaluate(() => go('recipes'));
  await page.locator('#rg .rch').first().click();
  await expect(page.locator('.bsh')).toContainText('Suroviny');
  await page.keyboard.press('Escape');
  await expect(page.locator('.bsh')).toHaveCount(0);
  // velky nadpis se pri posunuti objevi v horni liste
  await page.evaluate(() => go('profile'));
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(page.locator('#tbar')).toHaveClass(/on/);
  await expect(page.locator('#tbar')).toHaveText('Profil');
});

test('treninky: jiny cas v nektere dny, dva denne, intenzita, vynechany den', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(() => {
    P.w = 80; sp();
    // Po a Ct posilovna, ve Ct jindy (7:15 na 45 min); Po k tomu vecer fotbal
    trEd(-1); TE.a = 37; TE.d = [0, 3]; TE.h = 18; TE.mn = 60; TE.dv = 1; TE.ov = { 3: { h: 7.25, mn: 45 } }; teS();
    trEd(-1); TE.a = 60; TE.d = [0]; TE.h = 20; TE.mn = 90; TE.n = 3; teS();
    let mon = TD, thu = TD;
    while (wdOf(mon) != 0) mon = mpAdd(mon, 1);
    while (wdOf(thu) != 3) thu = mpAdd(thu, 1);
    const m = spSes(mon), t = spSes(thu);
    trSk(1, mon);
    const m2 = spSes(mon).length;
    trUs(1, mon);
    return { m: m.map(x => [x.a, x.h, x.mn]), t: t.map(x => [x.a, x.h, x.mn]), kc: m[1].kcal, m2, m3: spSes(mon).length, ov: P.sp.ss[0].ov };
  });
  expect(r.m).toEqual([['Posilování', 18, 60], ['Fotbal', 20, 90]]);
  expect(r.t).toEqual([['Posilování', 7.25, 45]]);
  expect(r.kc).toBe(Math.round((7 * 1.2 - 1) * 80 * 1.5));
  expect(r.ov).toEqual({ 3: { h: 7.25, mn: 45 } });
  expect([r.m2, r.m3]).toEqual([1, 2]);
  await page.evaluate(() => go('kcal'));
  await expect(page.locator('#ktr .twr').nth(3)).toContainText('7:15');
  await expect(page.locator('#ktr .twr').first().locator('.twi')).toHaveCount(2);
});

test('recepty: vsechny maji suroviny s cenou a vyzivou, rozumne porce a postup', async ({ page }) => {
  await open(page);
  const bad = await page.evaluate(() => {
    const lim = { 0: [250, 750], 1: [400, 900], 2: [300, 850], 3: [80, 450] }, out = [];
    R0.forEach(r => {
      if (r.sup) return;
      r.i.forEach(g => { const k = g.k[0]; if (!N[k] || !LB[k] || !FBD[k]) out.push(r.n + ': surovina ' + k); if (/^0\s/.test(g.t)) out.push(r.n + ': ' + g.t); });
      if (r.f) return;
      const n = rn(r), L = lim[r.m];
      if (n.kcal < L[0] || n.kcal > L[1]) out.push(r.n + ': ' + Math.round(n.kcal) + ' kcal');
      if (r.m < 3 && n.b < 12) out.push(r.n + ': malo bilkovin ' + Math.round(n.b));
      if (!r.s.length) out.push(r.n + ': bez postupu');
    });
    const names = R0.map(r => r.n);
    if (new Set(names).size != names.length) out.push('duplicitni nazev');
    return { out, n: R0.filter(r => !r.sup).length };
  });
  expect(bad.out).toEqual([]);
  expect(bad.n).toBeGreaterThanOrEqual(70);
});

test('domov: plan dne s casy, snedeno a zruseni, detail jidla', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { wzNew(); wzS(2); wzGen(); wzSave(); go('home'); });
  const rows = page.locator('#hpl .hpr:not(.hpt)');
  await expect(rows.first()).toBeVisible();
  await expect(rows.first().locator('.ml')).toContainText(/\d{1,2}:\d\d/);
  await rows.first().locator('.ck').click();
  expect(await page.evaluate(() => (DL[TD] || []).filter(x => x.pe).length)).toBe(1);
  await expect(page.locator('#hpl .hps')).toContainText('Snědeno 1 z');
  await page.locator('#hpl .hpr.done .ck').first().click();
  expect(await page.evaluate(() => (DL[TD] || []).length)).toBe(0);
  await rows.first().locator('.hpo').click();
  await expect(page.locator('.bsh')).toContainText('Postup');
});

test('kalorie: zapis v panelu - baleni, porce, kusy, jidlo podle planu, upravit', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { CF.push({ n: 'Testovací tyčinka', v: [400, 10, 20, 45, 2], q: 45 }); go('kcal'); op(3); });
  await page.fill('#flq', 'testovaci tycinka');
  await page.locator('.bsh .flrn').first().click();
  // potravina s balenim: navrzene 1 baleni = 45 g
  await expect(page.locator('.flu button.on')).toContainText('balení');
  await expect(page.locator('#egg')).toHaveValue('1');
  await expect(page.locator('#flk')).toContainText('180');
  await page.locator('.flu button', { hasText: /^g$/ }).click();
  await expect(page.locator('#egg')).toHaveValue('45');
  await page.locator('.bsh .egb[aria-label="Více"]').click();
  await expect(page.locator('#egg')).toHaveValue('50');
  await page.locator('#flb').click();
  let L = await page.evaluate(() => day().map(x => ({ n: x.n, g: x.g, m: x.m, k: Math.round(x.kcal) })));
  expect(L).toEqual([{ n: 'Testovací tyčinka (vlastní)', g: 50, m: 3, k: 200 }]);
  // zpet ve vyhledavani, pocitadlo zapsanych; naposledy pouzite si pamatuje 50 g
  await expect(page.locator('.flbar')).toContainText('Zapsáno 1');
  await page.fill('#flq', '');
  await page.locator('#flq').dispatchEvent('input');
  await expect(page.locator('.bsh .flr').first()).toContainText('50 g');
  // kusy u bezne potraviny (vejce)
  await page.fill('#flq', 'vejce');
  await page.locator('.bsh .flrn', { hasText: /^Vejce/ }).first().click();
  await expect(page.locator('.flu')).toContainText('kus');
  // recept jako porce
  await page.locator('.flk').click();
  await page.fill('#flq', 'ovesná kaše s banánem');
  await page.locator('.bsh .flrn', { hasText: 'Ovesná kaše s banánem' }).first().click();
  await expect(page.locator('#flul')).toHaveText('porce');
  await page.locator('.bsh .egb[aria-label="Více"]').click();
  await page.locator('#flb').click();
  L = await page.evaluate(() => day().map(x => ({ n: x.n, pq: x.pq || 0 })));
  expect(L[1]).toEqual({ n: 'Ovesná kaše s banánem', pq: 1.5 });
  await page.locator('.flbar .btn').click();
  await expect(page.locator('.bsh')).toHaveCount(0);
  await expect(page.locator('#ke')).toContainText('1,5 porce');
  // uprava zaznamu: jina jidla, jine mnozstvi
  await page.locator('#ke .ken', { hasText: 'Testovací' }).click();
  await expect(page.locator('.bsh .shh')).toContainText('Upravit záznam');
  await page.fill('#egg', '100');
  await page.locator('#egg').dispatchEvent('input');
  await page.locator('.bsh .flm button', { hasText: 'Oběd' }).click();
  await page.locator('#flb').click();
  L = await page.evaluate(() => day().map(x => ({ g: x.g, m: x.m, k: Math.round(x.kcal) })));
  expect(L[0]).toEqual({ g: 100, m: 1, k: 400 });
});

test('kalorie: zapis podle jidelnicku jednim tuknutim', async ({ page }) => {
  await open(page);
  await page.evaluate(() => { wzNew(); wzS(2); wzGen(); wzSave(); go('kcal'); });
  const b = page.locator('#ke .kpl button').first();
  await expect(b).toContainText('Zapsat');
  await b.click();
  expect(await page.evaluate(() => day().filter(x => x.pe).length)).toBe(1);
});

test('vzhled: barevne varianty (zelena vychozi, jemna, cernobila)', async ({ page }) => {
  await page.goto(APP);
  await page.waitForFunction(() => typeof palSet === 'function');
  const ac = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ac').trim().toUpperCase());
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-pal'))).toBe('les');
  expect(await ac()).toBe('#1F4E3A');
  await page.evaluate(() => go('profile'));
  await expect(page.locator('#ppl button')).toHaveCount(3);
  await page.locator('#ppl button', { hasText: 'Černobílá' }).click();
  expect(await ac()).toBe('#111');
  await page.locator('#ppl button', { hasText: 'Jemná' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('em_prof')).pal)).toBe('jemna');
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-pal'))).toBe('jemna');
});

test('panel zapisu: zamkne stranku, Zpet ho zavre, + u jidla bez klavesnice, posuvna pilulka', async ({ page }) => {
  await page.goto(APP);
  await page.waitForFunction(() => window.FJ && FJ.length > 100);
  await page.evaluate(() => { go('kcal'); scrollTo(0, 120); });
  await page.click('#kso');
  await expect(page.locator('.bsh #flq')).toBeFocused();
  expect(await page.evaluate(() => document.body.classList.contains('shlk'))).toBe(true);
  await page.fill('#flq', 'rohlik');
  await expect(page.locator('.flrn b').first()).toHaveText(/^Rohlík/);
  // prepnuti jidla: pilulka se posune
  await page.locator('.flm button').first().click();
  await expect(page.locator('.flm .sgp')).toHaveCount(1);
  await expect(page.locator('.flm .sgp')).toHaveCount(0);
  // tlacitko Zpet v telefonu zavre panel a vrati stranku
  await page.goBack();
  await expect(page.locator('.bsh')).toHaveCount(0);
  expect(await page.evaluate(() => [document.body.classList.contains('shlk'), Math.round(scrollY)])).toEqual([false, 120]);
  // + u jidla otevre navrhy bez klavesnice
  await page.locator('.kep').first().click();
  await expect(page.locator('.bsh #flq')).toBeVisible();
  await expect(page.locator('.bsh #flq')).not.toBeFocused();
  // prepnuti zalozky s otevrenym panelem nic nezamkne
  await page.evaluate(() => go('cart'));
  await expect(page.locator('.bsh')).toHaveCount(0);
  expect(await page.evaluate(() => [document.body.className.includes('shlk'), getComputedStyle(document.getElementById('kcal')).transform])).toEqual([false, 'none']);
});

test('jazyky: slovencina a anglictina z Profilu, produkty z letaku se neprekladaji', async ({ page }) => {
  await open(page);
  await page.evaluate(() => go('profile'));
  await expect(page.locator('#plng button')).toHaveCount(3);
  await page.locator('#plng button', { hasText: 'English' }).click();
  await page.waitForFunction(() => window.FJ && FJ.length > 0 && window.D && D.length > 0 && window.I8, null, { timeout: 20000 });
  expect(await page.evaluate(() => [LNG, document.documentElement.lang])).toEqual(['en', 'en']);
  await expect(page.locator('#nav')).toContainText('Calories');
  await expect(page.locator('#nav')).toContainText('Shopping');
  // recept a suroviny v anglictine
  const r = await page.evaluate(() => { var r = R.find(x => x.n == 'Míchaná vejce s chlebem'); return { t: T8(r.n), i: r.i.map(g => g.t).join(' | ') }; });
  expect(r.t).toBe('Scrambled eggs with bread');
  expect(r.i).toMatch(/egg/);
  // akce: nazev produktu zustava, tlacitko je prelozene
  await page.evaluate(() => go('deals'));
  const card = page.locator('.ndc').first();
  await expect(card.locator('.ndn')).toHaveAttribute('translate', 'no');
  await expect(card.locator('.nda')).toContainText('To list');
  // vlastni potravina: radky s popiskem, tlacitko vzdy videt
  await page.evaluate(() => { go('kcal'); flO(1); flCF(); });
  await expect(page.locator('.bsh .fcr')).toHaveCount(6);
  await expect(page.locator('.bsh .fst .btn')).toContainText('Save and choose amount');
  // ihned znovu otevreny panel se nezavre navratem v historii
  await page.evaluate(() => { shX(1); flO(1); });
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => !!SHC)).toBe(true);
  // zpet na slovencinu
  await page.evaluate(() => { shX(1); go('profile'); });
  await page.locator('#plng button', { hasText: 'Slovenčina' }).click();
  await page.waitForFunction(() => window.I8 && LNG == 'sk', null, { timeout: 20000 });
  await expect(page.locator('#nav')).toContainText('Kalórie');
});

test('nakup: seznam z akci se ulozi po zavreni, Nakoupeno pocita jen odskrtnute', async ({ page }) => {
  await open(page);
  await page.waitForFunction(() => window.DLD);
  await page.evaluate(() => go('deals'));
  await page.locator('#dg .nda').nth(0).click();
  await page.locator('#dg .nda').nth(1).click();
  const names = await page.evaluate(() => Object.keys(cart).map(i => D[i].n).sort());
  expect(names.length).toBe(2);
  await page.reload();
  await page.waitForFunction(() => window.DLD && Object.keys(cart).length > 0, null, { timeout: 20000 });
  expect(await page.evaluate(() => Object.keys(cart).map(i => D[i].n).sort())).toEqual(names);
  // odskrtnu jen prvni polozku a dam Nakoupeno: druha zustane v seznamu
  await page.evaluate(() => go('cart'));
  await page.locator('#cl .nir input[type=checkbox]').first().check();
  await page.locator('#cart button', { hasText: 'Nakoupeno' }).click();
  expect(await page.evaluate(() => Object.keys(cart).length)).toBe(1);
  expect(await page.evaluate(() => Number.isInteger(P.sv.tot))).toBe(true);
});

test('planovac: nesmyslne udaje bez NaN, alergie maji vic snidani, nakup bez dzusu a cukroviny', async ({ page }) => {
  await open(page);
  await page.waitForFunction(() => window.DLD);
  const r = await page.evaluate(() => {
    P.age = ''; P.h = 'abc'; P.w = 0; G = cg().g;
    const g0 = G;
    P.al = ['Lepek']; wzNew(); wzGen();
    const sn = mpSnap(MP), br = new Set();
    sn.days.forEach(d => d.ms.forEach(m => { if (m.m === 0) br.add(m.n) }));
    const shop = mpPack(MP).list.map(x => x.d.n.toLowerCase());
    return { g0, br: br.size, bad: shop.filter(n => /\d\s*m?l\b|džus|medvíd|nuget|granát/.test(n) && !/olej|mlék|smetan/.test(n)) };
  });
  expect(r.g0).toBeGreaterThan(1000);
  expect(r.br).toBeGreaterThanOrEqual(2);
  expect(r.bad).toEqual([]);
  await expect(page.locator('body')).not.toContainText('NaN');
});
