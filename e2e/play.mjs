// Browser end-to-end test: 4 real browsers (phones + a desktop, Arabic + English)
// play through the UI against a running Supabase.
// Needs the dev server (npm run dev) and Playwright.
// run: APP_URL=http://127.0.0.1:5173 SHOTS=./e2e/shots node e2e/play.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const APP = process.env.APP_URL ?? 'http://127.0.0.1:5173';
const SHOTS = process.env.SHOTS ?? './e2e/shots';
mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const errors = [];
let n = 0;
let ok = 0;
const fails = [];
async function step(name, fn) {
  try { await fn(); ok++; console.log('  ✓', name); }
  catch (e) { fails.push(name); console.log('  ✗', name, '\n     ', e.message.split('\n')[0]); }
}

async function player(name, { lang = 'ar', mobile = true } = {}) {
  const ctx = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript((l) => { localStorage.setItem('ml:lang', JSON.stringify(l)); localStorage.setItem('ml:muted', 'true'); }, lang);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts\.g|ERR_|net::/.test(m.text())) errors.push(`${name} console: ${m.text()}`); });
  return { name, page, ctx };
}
const shot = (p, label) => p.page.screenshot({ path: `${SHOTS}/${String(++n).padStart(2, '0')}-${label}.png`, fullPage: true });
const T = {
  ar: { create: 'أنشئ غرفة', join: 'انضم', start: 'ابدأ اللعبة', vote: 'أكّد التصويت', startVoting: 'ابدأ التصويت الآن', next: 'السؤال التالي', kick: 'إخراج', confirm: 'تأكيد', most: 'الأكثر احتمالاً', over: 'انتهت اللعبة!', rematch: 'جولة إعادة', prefix: 'من الأكثر احتمالاً أن', name: 'اكتب اسمك' },
  en: { create: 'Create a room', join: 'Join', start: 'Start game', vote: 'Confirm vote', startVoting: 'Start voting now', next: 'Next question', kick: 'Remove', confirm: 'Confirm', most: 'Most likely', over: 'Game over!', rematch: 'Rematch', prefix: "Who's most likely to", name: 'Type your name' },
};

const host = await player('عوض', { lang: 'ar' });
const b = await player('Hassan', { lang: 'en' });
const c = await player('ربيع', { lang: 'ar' });
const dsk = await player('Shams', { lang: 'en', mobile: false });
const late = await player('Kicked', { lang: 'en' });
const all = [host, b, c, dsk];
const L = (p) => (p === b || p === dsk || p === late ? T.en : T.ar);
let code;

try {
  await step('host creates a room from the home screen (Arabic, RTL)', async () => {
    await host.page.goto(APP);
    await host.page.waitForSelector(`input[placeholder="${T.ar.name}"]`);
    if (await host.page.evaluate(() => document.documentElement.dir) !== 'rtl') throw new Error('not RTL');
    await host.page.waitForTimeout(600);
    await shot(host, 'home-ar');
    await host.page.fill(`input[placeholder="${T.ar.name}"]`, host.name);
    await host.page.getByRole('button', { name: T.ar.create }).click();
    await host.page.waitForURL(/#\/r\/[A-Z2-9]{6}$/);
    code = host.page.url().split('/').pop();
    await host.page.getByText(code, { exact: true }).first().waitFor();
  });

  await step('3 friends + 1 extra join from the invite link (English is LTR)', async () => {
    for (const p of [b, c, dsk, late]) {
      await p.page.goto(`${APP}/#/r/${code}`);
      await p.page.fill(`input[placeholder="${L(p).name}"]`, p.name);
      await p.page.getByRole('button', { name: L(p).join, exact: true }).click();
    }
    if (await b.page.evaluate(() => document.documentElement.dir) !== 'ltr') throw new Error('not LTR');
    await host.page.getByText('Kicked').waitFor({ timeout: 10000 });
    await host.page.waitForTimeout(800);
    await shot(host, 'lobby-host-mobile');
    await shot(dsk, 'lobby-guest-desktop-en');
  });

  await step('host removes a player; that browser is sent out', async () => {
    await host.page.getByRole('button', { name: T.ar.kick }).last().click();
    await host.page.getByRole('button', { name: T.ar.kick }).last().click(); // confirm dialog
    await late.page.getByText('You were removed from the room').waitFor({ timeout: 10000 });
  });

  await step('host picks competitive + public votes; guests see it live', async () => {
    await host.page.getByRole('button', { name: /تنافسي/ }).click();
    await host.page.getByRole('button', { name: /علني/ }).click();
    await host.page.getByRole('button', { name: '5', exact: true }).click();
    await dsk.page.getByText('Everyone sees who voted for whom').waitFor({ timeout: 10000 });
    await shot(dsk, 'settings-desktop-en');
  });

  await step('a guest adds their own question', async () => {
    await b.page.fill('input[placeholder="sing in the shower…"]', 'eat the last slice of pizza');
    await b.page.getByRole('button', { name: /Add/ }).click();
    await b.page.getByText('eat the last slice of pizza').waitFor({ timeout: 10000 });
    await host.page.getByText('eat the last slice of pizza').waitFor({ timeout: 15000 }); // host sees all suggestions
  });

  await step('chat works between browsers', async () => {
    await dsk.page.getByRole('button', { name: 'Chat' }).click();
    await dsk.page.locator('input[placeholder="Say something…"]').fill('Ready? 😎');
    await dsk.page.keyboard.press('Enter');
    await dsk.page.keyboard.press('Escape');
    await dsk.page.getByRole('button', { name: 'close' }).click().catch(() => {});
    await host.page.getByRole('button', { name: 'الدردشة' }).click();
    await host.page.getByText('Ready? 😎').waitFor({ timeout: 10000 });
    await shot(host, 'chat-ar');
    await host.page.getByRole('button', { name: 'close' }).click();
  });

  for (let round = 1; round <= 2; round++) {
    await step(`round ${round}: everyone sees the same question`, async () => {
      if (round === 1) await host.page.getByRole('button', { name: T.ar.start }).click();
      else await host.page.getByRole('button', { name: new RegExp(T.ar.next) }).click();
      for (const p of all) await p.page.getByText(`${L(p).prefix}…`).first().waitFor({ timeout: 10000 });
      if (round === 1) { await host.page.waitForTimeout(700); await shot(host, 'question-ar'); await shot(b, 'question-en'); }
    });

    await step(`round ${round}: voting, no self-vote, live "who voted" counter`, async () => {
      await host.page.getByRole('button', { name: new RegExp(T.ar.startVoting) }).click();
      // everyone votes for the next player; c and dsk both vote for Hassan in round 1
      const target = { [host.name]: b.name, [b.name]: c.name, [c.name]: b.name, [dsk.name]: round === 1 ? b.name : host.name };
      for (const p of all) {
        await p.page.getByRole('button', { name: L(p).vote }).waitFor({ timeout: 10000 });
        const self = p.page.getByRole('button', { name: p.name, exact: true });
        await self.click();
        if (await p.page.getByRole('button', { name: L(p).vote }).isEnabled()) throw new Error('could select self');
        await p.page.getByRole('button', { name: target[p.name], exact: true }).click();
        if (p === host && round === 1) await shot(host, 'voting-ar');
        await p.page.getByRole('button', { name: L(p).vote }).click();
        if (p === host) await dsk.page.getByText(/1\/4 voted/).waitFor({ timeout: 10000 });
      }
    });

    await step(`round ${round}: results with drumroll, winner, counts and %`, async () => {
      for (const p of all) await p.page.getByText(L(p).most, { exact: false }).first().waitFor({ timeout: 15000 });
      await host.page.waitForTimeout(2600);
      if (round === 1) {
        for (const p of all) await p.page.getByText(/75%|٧٥/).first().waitFor({ timeout: 8000 });
        await shot(host, 'results-ar');
        await shot(dsk, 'results-desktop-en');
      }
    });
  }

  await step('emoji reactions float up on other screens', async () => {
    await b.page.getByRole('button', { name: '😂' }).click();
    await host.page.locator('.float-up', { hasText: '😂' }).first().waitFor({ timeout: 8000 });
  });

  await step('a player refreshes mid-game and lands back on the results', async () => {
    await c.page.reload();
    await c.page.getByText(T.ar.most).first().waitFor({ timeout: 15000 });
  });

  await step('host ends the game: final screen with verdicts on every phone', async () => {
    await host.page.getByRole('button', { name: 'اللاعبون' }).click();
    await host.page.getByRole('button', { name: 'إنهاء اللعبة' }).click();
    await host.page.getByRole('button', { name: T.ar.confirm }).click();
    for (const p of all) await p.page.getByText(L(p).over).first().waitFor({ timeout: 10000 });
    await host.page.getByText('الأحكام').waitFor({ timeout: 10000 });
    await host.page.waitForTimeout(1500);
    await shot(host, 'final-ar');
    await shot(b, 'final-en');
  });

  await step('stats and game history show the finished game', async () => {
    await b.page.goto(APP);
    await b.page.getByRole('button', { name: 'My stats' }).first().click();
    await b.page.getByText('Game history').waitFor({ timeout: 10000 });
    await b.page.getByText('Competitive').first().waitFor({ timeout: 10000 });
    await b.page.getByText(/Times most voted/).waitFor();
    await b.page.locator('button:has-text("Competitive")').first().click();
    await b.page.waitForTimeout(500);
    await shot(b, 'stats-en');
    await b.page.keyboard.press('Escape');
  });

  await step('rematch starts a new game for everyone still in the room', async () => {
    await host.page.getByRole('button', { name: new RegExp(T.ar.rematch) }).click();
    for (const p of [host, c, dsk]) await p.page.getByText(`${L(p).prefix}…`).first().waitFor({ timeout: 10000 });
  });
} finally {
  console.log(`\n${ok} passed, ${fails.length} failed`);
  if (errors.length) console.log('browser errors:\n  ' + [...new Set(errors)].slice(0, 15).join('\n  '));
  await browser.close();
  process.exit(fails.length ? 1 : 0);
}
