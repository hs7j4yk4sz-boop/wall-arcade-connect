// The hub v5 (hub/src.html) in the local Chrome, on the built pages: the real page with /finale.json stubbed, before, during and
// after a final, and before the first launch; MORE GAMES; the (i); the preview's ?demo=; the real page has no demo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { chromium, type Browser, type Page } from 'playwright-core';

const CHROME = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
const HUB = 'https://thewallarcade.superrare.com', DRAFT = 'https://v5--wall-arcade-cards.netlify.app';
const GAME = { slug: 'dirty-signals-radio', title: 'Dirty Signals Radio', artist: 'Bully Meow', origin: 'https://sy3mgnnh.srstudio.dev' };
const row = (rank: number): unknown => ({ rank, name: `<b>p${rank}</b>`, score: 10000 - rank, eth: ['0.04092', '0.025575', '0.015345'][rank - 1] });
const doc = (stage: string, final: Record<string, unknown> | null = {}): unknown => ({
  updatedAt: 'x', stage, welcomeLeft: 100,
  final: final && { n: 3, from: new Date(Date.now() + 864e5 * 2).toISOString(), to: new Date(Date.now() + 864e5 * 2 + 252e5).toISOString(), game: GAME, bonus: '+ a coffee NFT for the top 10', space: null, winEth: '0.1000', plays: 0, top: [], paid: false, ...final },
});

function built(preview: boolean): Record<string, Uint8Array> {
  const out = join(mkdtempSync(join(tmpdir(), 'hub-')), 'hub.zip');
  execFileSync('npx', ['tsx', 'scripts/build-hub.ts', '--output', out, '--offline', ...(preview ? ['--preview', DRAFT] : [])], { stdio: 'pipe' });
  return unzipSync(readFileSync(out));
}
let browser: Browser, real: Record<string, Uint8Array>, draft: Record<string, Uint8Array>;
before(async () => {
  real = built(false); draft = built(true);
  if (CHROME) browser = await chromium.launch({ executablePath: CHROME, headless: true });
});
after(() => browser?.close());

async function open(site: string, files: Record<string, Uint8Array>, path: string, answer: () => unknown, viewport = { width: 390, height: 844 }, wait = '#gameList li'): Promise<Page> {
  const context = await browser.newContext({ viewport, timezoneId: 'America/New_York', locale: 'en-US' }), page = await context.newPage();
  await context.route('**/*', (r) => {
    const url = new URL(r.request().url());
    if (url.pathname.endsWith('/finale.json')) return r.fulfill({ json: answer(), headers: { 'Access-Control-Allow-Origin': '*' } });
    if (url.origin === site) { const f = files[url.pathname.slice(1) || 'index.html']; return f ? r.fulfill({ body: Buffer.from(f), contentType: url.pathname.endsWith('.js') ? 'text/javascript' : 'text/html' }) : r.fulfill({ status: 404 }); }
    return r.abort();
  });
  await page.goto(`${site}${path}`);
  await page.locator(wait).first().waitFor();
  return page;
}
const text = (page: Page, id: string): Promise<string> => page.locator(`#${id}`).innerText();
const listed = async (page: Page): Promise<string[]> => page.locator('#gameList h3').allInnerTexts();

test('BEFORE: the day, live on X, the name, the artist, the clip, WIN, the bonus, the countdown and the visitor\'s own time, one PLAY, free', { skip: !CHROME }, async () => {
  const from = new Date(Date.now() + 2 * 864e5 + 6e4).toISOString();
  const page = await open(HUB, real, '/', () => doc('before', { from }));
  await page.locator('#top:not([hidden])').waitFor();
  assert.match(await text(page, 'wLabel'), /^THIS [A-Z]+DAY · LIVE ON X$/);
  assert.equal(await text(page, 'wGame'), 'DIRTY SIGNALS RADIO');
  assert.equal(await text(page, 'wBy'), 'a game by Bully Meow');
  assert.equal(await page.locator('#wClip video').getAttribute('src'), 'clips/dirty-signals-radio.mp4');
  assert.equal(await text(page, 'wWin'), 'WIN 0.1 ETH');
  assert.equal(await text(page, 'wBonus'), '+ a coffee NFT for the top 10');
  assert.match(await text(page, 'wWhen'), /^The final starts in 2D \d\d:\d\d:\d\d\n.+ (EST|EDT)$/, 'the start in New York time for a New York visitor');
  assert.equal(await text(page, 'wPlay'), 'PLAY');
  assert.equal(await page.locator('#wPlay').getAttribute('href'), `${GAME.origin}/`);
  assert.equal(await text(page, 'wFree'), 'Free to play. Only the final counts.');
  assert.equal(await page.locator('#wTop').isVisible(), false);
  assert.equal(await page.locator('#wSpace').isVisible(), false);
  assert.equal(await text(page, 'moreTitle'), 'MORE GAMES');
  assert.deepEqual(await listed(page), ['UNBREAKABLE', 'FULL ROW', 'THE MORNING BREW'], 'the game of the week above, not twice');
  const body = await page.locator('body').innerText();
  for (const gone of [/pot/i, /leader/i, /Paid by NFC/, /\bSF\b/, /LISBON ·/, /score to beat/i, /Practice for free first/, /GET MY FREE PLAYS/, /earnings/i, /People of the wall\n/]) assert.ok(!gone.test(body), String(gone));
  await page.context().close();
});

test('LIVE: LIVE NOW ON X, ends in, the top 3 (names as text), PLAY · 1 CREDIT, the live\'s link; WIN as it grows', { skip: !CHROME }, async () => {
  const slot = { from: new Date(Date.now() - 36e5).toISOString(), to: new Date(Date.now() + 72e5).toISOString() };
  let win = '0.1023';
  const page = await open(HUB, real, '/', () => doc('live', { ...slot, winEth: win, top: [1, 2, 3].map(row), space: 'https://x.com/i/spaces/1ABCdefGHIjk' }));
  await page.locator('#top.live').waitFor();
  assert.equal(await text(page, 'wLabel'), 'LIVE NOW ON X');
  assert.match(await text(page, 'wWhen'), /^Ends in 01:59:\d\d$/);
  assert.equal(await page.locator('#wTop .r').count(), 3);
  assert.equal(await page.locator('#wTop .p').first().innerText(), '<b>p1</b>');
  assert.equal(await page.locator('#wTop .s').first().innerText(), '9,999');
  assert.equal(await text(page, 'wPlay'), 'PLAY · 1 CREDIT');
  assert.equal(await page.locator('#wSpace').getAttribute('href'), 'https://x.com/i/spaces/1ABCdefGHIjk');
  assert.equal(await text(page, 'wSpace'), 'Listen to the live →');
  assert.equal(await text(page, 'wWin'), 'WIN 0.1023 ETH');
  win = '0.1031';
  await page.evaluate(() => (window as unknown as { loadLive(): void }).loadLive());
  await page.locator('#wWin', { hasText: 'WIN 0.1031 ETH' }).waitFor();
  await page.context().close();
  const empty = await open(HUB, real, '/', () => doc('live', { ...slot, space: 'javascript:alert(1)' }));
  await empty.locator('#top.live').waitFor();
  assert.match(await text(empty, 'wTop'), /No score yet/);
  assert.equal(await empty.locator('#wSpace').isVisible(), false, 'only an X space link');
  await empty.context().close();
});

test('AFTER, then TRANSITION: no game of the week; the last final\'s top 3 with amounts, Paid Saturday then Paid, Next final: soon; free games', { skip: !CHROME }, async () => {
  let paid = false;
  const page = await open(HUB, real, '/', () => doc('after', { from: new Date(Date.now() - 5e7).toISOString(), to: new Date(Date.now() - 2e7).toISOString(), winEth: '0.1023', top: [1, 2, 3].map(row), paid }));
  await page.locator('#last:not([hidden])').waitFor();
  assert.equal(await page.locator('#top').isVisible(), false);
  assert.equal(await text(page, 'lGame'), 'DIRTY SIGNALS RADIO');
  assert.match(await text(page, 'lTop'), /1\n?\s*<b>p1<\/b>\s*9,999\s*0\.04092 ETH/);
  assert.equal(await page.locator('#lTop .r').count(), 3);
  assert.equal(await text(page, 'lPaid'), 'PAID SATURDAY');
  assert.match(await page.locator('#last').innerText(), /Next final: soon/);
  assert.equal(await text(page, 'moreTitle'), 'FREE GAMES');
  assert.equal((await listed(page)).length, 4, 'every game, free');
  paid = true;
  await page.evaluate(() => (window as unknown as { loadLive(): void }).loadLive());
  await page.locator('#lPaid', { hasText: /^paid$/i }).waitFor();
  await page.context().close();
  const none = await open(HUB, real, '/', () => doc('none', null));
  await none.locator('#last:not([hidden])').waitFor();
  assert.equal(await none.locator('#lGame').isVisible(), false);
  assert.match(await none.locator('#last').innerText(), /^Next final: soon$/);
  await none.context().close();
});

test('MORE GAMES: two columns on a phone, a frame of play and the name; the footer\'s three links; no sideways scroll in any state', { skip: !CHROME }, async () => {
  for (const [stage, final] of [['before', {}], ['live', { from: new Date(Date.now() - 36e5).toISOString(), top: [1, 2, 3].map(row) }], ['after', { top: [1, 2, 3].map(row) }], ['none', null]] as const) {
    const page = await open(HUB, real, '/', () => doc(stage, final));
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, stage);
    if (stage === 'before') {
      const cols = await page.locator('#gameList li').evaluateAll((li) => new Set(li.map((l) => Math.round(l.getBoundingClientRect().left))).size);
      assert.equal(cols, 2);
      const play = await page.locator('#wPlay').boundingBox();
      assert.ok(play && play.y + play.height <= 844, 'PLAY in the first screen of an iPhone');
      assert.deepEqual(await page.locator('footer a.go').allInnerTexts(), ['Make the next game of the week →', 'People of the wall →']);
      assert.deepEqual(await page.locator('footer a.go').evaluateAll((a) => a.map((x) => x.getAttribute('href'))), ['./builders.html', './people.html']);
      assert.match(await page.locator('footer').innerText(), /NFC SUMMIT 2027[\s\S]*BUILT ON SUPERRARE STUDIO/);
    }
    await page.context().close();
  }
});

test('the (i): How it works in five lines (the four asked, and the carried plays), the free entries; people.html holds the people of the wall', { skip: !CHROME }, async () => {
  const page = await open(HUB, real, '/', () => doc('before'));
  await page.click('#infoBtn');
  const lines = await page.locator('#howFinal li').allInnerTexts();
  assert.equal(lines.length, 5);
  assert.match(lines[0] as string, /Every game is free\. Only the final counts/);
  assert.match(lines[1] as string, /0\.1 ETH from NFC plus half of every play of the final, to the top 5 \(40 \/ 25 \/ 15 \/ 12 \/ 8 %\)/);
  assert.equal(lines[2], 'Paid plays outside the final add to the next final\'s prize.');
  assert.match(lines[3] as string, /people of the wall get 3 every week, a new wallet gets 5/);
  assert.match(lines[4] as string, /artist of the week gets 25% of the final's plays\. Everything is paid on Saturday/);
  assert.equal(await page.locator('#how h2').count(), 1, 'How it works once');
  assert.equal(await text(page, 'welcomeClaim'), 'GET MY 5 FREE ENTRIES');
  await page.context().close();
  const people = strFromU8(real['people.html'] as Uint8Array);
  assert.ok(people.includes('id="gateOut"') && people.includes('people-gate.js?v=') && people.includes('href="./"'));
  assert.ok(!strFromU8(real['index.html'] as Uint8Array).includes('class="people"'), 'no People section on the home');
});

test('the real build has no demo: no file, no bar, ?demo= changes nothing', { skip: !CHROME }, async () => {
  assert.equal(real['demo.js'], undefined);
  assert.ok(!strFromU8(real['index.html'] as Uint8Array).includes('demo.js'));
  assert.ok(!strFromU8(real['admin-page.js'] as Uint8Array).includes('fictitious'));
  assert.ok(strFromU8(real['tag.js'] as Uint8Array).includes('/api/events'));
  const page = await open(HUB, real, '/?demo=live', () => doc('before'));
  await page.locator('#top:not([hidden])').waitFor();
  assert.equal(await page.locator('.demo-bar').count(), 0);
  assert.equal(await text(page, 'wPlay'), 'PLAY');
  await page.context().close();
});

test('the preview: ?demo= runs by itself, nothing reaches the service, nobody signs in, the tags go nowhere, the pages read the draft', { skip: !CHROME }, async () => {
  assert.ok(!strFromU8(draft['tag.js'] as Uint8Array).includes('/api/'));
  for (const f of ['index.html', 'people.html']) {
    assert.ok(!strFromU8(draft[f] as Uint8Array).includes('https://wall-arcade-cards.netlify.app'), f);
    assert.ok(!strFromU8(draft[f] as Uint8Array).includes("s.src = 'people-gate.js"), f);
  }
  let served = 0;
  const page = await open(DRAFT, draft, '/?demo=live', () => { served++; return {}; });
  await page.locator('.demo-bar').waitFor();
  await page.locator('#top.live').waitFor();
  const first = await text(page, 'wWin');
  await page.waitForFunction((was) => (document.getElementById('wWin') as HTMLElement).innerText !== was, first, { timeout: 15000 });
  assert.equal(served, 0);
  assert.equal(await page.locator('#wTop .r').count(), 3);
  await page.click('#infoBtn');
  await page.click('#welcomeClaim');
  assert.match(await text(page, 'welcomeSaid'), /nothing granted/i);
  await page.context().close();
  const transition = await open(DRAFT, draft, '/?demo=transition', () => ({}));
  await transition.locator('#last:not([hidden])').waitFor();
  assert.match(await text(transition, 'lPaid'), /^paid$/i);
  await transition.context().close();
});

const NFA = { slug: 'not-fungible-avatars', title: 'Not Fungible Avatars', artist: 'K4NCUN0', origin: 'https://9c9ew745.srstudio.dev' };
const mint = (stage: string, minted: number | null, final: Record<string, unknown> = {}): unknown => doc(stage, { mode: 'mint', game: NFA, bonus: null, winEth: null, minted, to: '2026-12-24T23:00:00.000Z', ...final });
const noEth = async (page: Page): Promise<void> => { assert.ok(!/ETH\b/.test(await page.locator('#top, #last').evaluateAll((els) => els.filter((e) => !(e as HTMLElement).hidden).map((e) => (e as HTMLElement).innerText).join(' '))), 'no ETH amount'); };

test('MINT, before: THIS FRIDAY · LIVE ON X, the name, the artist, MINT YOUR AVATAR, when it starts in the visitor\'s time; no PLAY, no ETH', { skip: !CHROME }, async () => {
  const page = await open(HUB, real, '/', () => mint('before', 0));
  assert.match(await text(page, 'wLabel'), /· LIVE ON X$/i);
  assert.deepEqual([await text(page, 'wGame'), await text(page, 'wBy'), await text(page, 'wWin')], ['NOT FUNGIBLE AVATARS', 'a game by K4NCUN0', 'MINT YOUR AVATAR']);
  assert.match(await text(page, 'wWhen'), /^Starts in .+\n?.*(AM|PM) E[SD]T · Until Dec 24$/);
  assert.deepEqual([await page.locator('#wPlay').isVisible(), await page.locator('#wFree').isVisible(), await page.locator('#wTop').isVisible()], [false, false, false]);
  await noEth(page);
  await page.click('#infoBtn');
  const lines = await page.locator('#howMint li').allInnerTexts();
  assert.deepEqual([lines.length, await page.locator('#howFinal').isVisible()], [4, false]);
  assert.match(lines[3] as string, /next final's prize\. NOT FUNGIBLE AVATARS is a gift to NFC from K4NCUN0\./);
  await page.context().close();
});

test('MINT, live: ● LIVE, X / 10,000 minted, PLAY · 1 CREDIT to the game, 1 run = 1 avatar; the counter hidden while unknown', { skip: !CHROME }, async () => {
  const live = { from: new Date(Date.now() - 36e5).toISOString(), to: '2099-12-24T23:00:00.000Z' };
  const page = await open(HUB, real, '/', () => mint('live', 1284, live));
  assert.deepEqual([await text(page, 'wLabel'), await text(page, 'wWin'), await text(page, 'wPlay'), await page.locator('#wPlay').getAttribute('href'), await text(page, 'wFree')],
    ['LIVE', '1,284 / 10,000 MINTED', 'PLAY · 1 CREDIT', 'https://9c9ew745.srstudio.dev/', '1 run = 1 avatar. You only pay gas.']);
  assert.equal(await text(page, 'wWhen'), 'Until Dec 24', 'its last day, Lisbon\'s, not a countdown of weeks');
  await noEth(page);
  assert.ok(!(await listed(page)).includes('NOT FUNGIBLE AVATARS'), 'the week\'s game is not in MORE GAMES');
  await page.context().close();
  const blind = await open(HUB, real, '/', () => mint('live', null, live));
  assert.equal(await text(blind, 'wWin'), 'MINT YOUR AVATAR', 'no contract yet: no counter');
  await blind.context().close();
});

test('MINT, transition: LAST WEEK, X avatars minted in place of the winners, Next final: soon; no ETH, no Paid', { skip: !CHROME }, async () => {
  const page = await open(HUB, real, '/', () => mint('after', 1284, { from: '2026-11-27T16:00:00.000Z', to: '2026-12-24T23:00:00.000Z' }));
  assert.deepEqual([await text(page, 'lLabel'), await text(page, 'lGame'), await text(page, 'lBy'), await text(page, 'lTop'), await page.locator('#lPaid').isVisible()],
    ['MINTED UNTIL DEC 24', 'NOT FUNGIBLE AVATARS', 'a game by K4NCUN0', '1,284 avatars minted', false]);
  assert.match(await page.locator('#last').innerText(), /Next final: soon/i);
  await noEth(page);
  await page.click('#infoBtn');
  assert.equal(await page.locator('#howFinal').isVisible(), true, 'the (i) is the usual one again');
  await page.context().close();
});
