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
  await page.evaluate(() => go('budget'));
  await page.locator('#snav button').nth(1).click();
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
  const st = await page.evaluate(() => ({ plans: (P.plans || []).length, cart: Object.keys(cart).length + (P.xl || []).length }));
  expect(st.plans).toBe(1);
  expect(st.cart).toBeGreaterThan(0);
  // po obnoveni stranky plan zustane
  await page.reload();
  await page.waitForFunction(() => window.P && P.plans);
  expect(await page.evaluate(() => P.plans.length)).toBe(1);
});

test('kalorie: zapis jidla z databaze do denniku', async ({ page }) => {
  await page.addInitScript(() => { window.prompt = () => '150'; });
  await open(page);
  await page.evaluate(() => go('kcal'));
  await page.fill('#sq', 'ovesné');
  await page.waitForTimeout(300);
  await page.locator('#sr li button:last-child').first().click();
  await page.waitForTimeout(300);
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
    if (localStorage.getItem('em_prof')) return;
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
