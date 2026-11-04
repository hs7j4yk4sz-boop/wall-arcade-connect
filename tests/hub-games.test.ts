// The hub draws MORE GAMES from games.json (cards/src/games.ts): the hub's own functions (the games:start block of
// hub/src.html, the very code scripts/build-hub.ts runs at build), evaluated as written, on the seed and on a game put on
// the hub from the admin page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const hubSource = readFileSync(new URL('../hub/src.html', import.meta.url), 'utf8');
const block = /\/\* games:start[\s\S]*?\/\* games:end \*\//.exec(hubSource)?.[0] ?? '';
type Draw = { gameList(g: unknown, clips: string[], stills: string[], skip: string | null): string; gameMedia(g: unknown, clips: string[], stills: string[], cls: string, still: boolean): string; liveGames(g: unknown): { slug: string }[] };
const draw = new Function(`${block}\nreturn { gameList, gameMedia, liveGames };`)() as Draw;
const seed = JSON.parse(readFileSync(new URL('../cards/games/seed.json', import.meta.url), 'utf8')) as Record<string, unknown>[];
const CLIPS = ['dirty-signals-radio', 'full-row', 'the-morning-brew', 'unbreakable'];
const titles = (html: string): string[] => [...html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1] as string);

test('the seed: the four live games in the hub\'s order, each its frame of play and its name, opening the game', () => {
  const html = draw.gameList(seed, CLIPS, ['unbreakable', 'full-row'], null);
  assert.deepEqual(titles(html), ['UNBREAKABLE', 'FULL ROW', 'DIRTY SIGNALS RADIO', 'THE MORNING BREW']);
  assert.match(html, /<img class="th" src="stills\/unbreakable\.jpg"/, 'a frame of play when the build made one');
  assert.match(html, /<img class="th" src="shots\/the-morning-brew\.jpg"/, 'else the clip\'s poster');
  assert.ok(!html.includes('<video'), 'stills only in the list');
  assert.match(html, /href="https:\/\/k6ag9vxz\.srstudio\.dev\/" data-app="1c10c96c-bf88-471c-88af-7f23a992a7ea"/);
  assert.match(html, /href="https:\/\/7x2phv5j\.srstudio\.dev\/\?practice" data-app="c5285ae3/, 'ours open on their practice');
  assert.match(html, /href="https:\/\/yfq52eu3\.srstudio\.dev\/\?practice" data-app="5932be45/);
  assert.ok(!/sy3mgnnh\.srstudio\.dev\/\?practice/.test(html), 'an artist\'s game opens as it is');
  assert.ok(!/Pot|leader|By /i.test(html), 'the picture and the name, nothing else');
  assert.ok(!/WALL KART|TAP THE NAME/.test(html), 'pending and hidden games are not on the hub');
});

test('the game of the week is left out; a game put on the hub comes in its order; an odd entry is ignored', () => {
  const kart = { ...seed.find((g) => g.slug === 'wall-kart'), status: 'live', order: 5, title: 'Wall <Kart>', shot: '/games/5444a563-cba8-418c-9add-f367140c9511.png' };
  const odd = { appId: 'x', origin: 'javascript:alert(1)', slug: 'x', status: 'live', order: 0, title: 'X' };
  const html = draw.gameList([...seed.filter((g) => g.slug !== 'wall-kart'), kart, odd], CLIPS, [], 'dirty-signals-radio');
  assert.deepEqual(titles(html), ['UNBREAKABLE', 'FULL ROW', 'THE MORNING BREW', 'WALL &lt;KART&gt;']);
  assert.match(html, /<img class="th" src="https:\/\/wall-arcade-cards\.netlify\.app\/games\/5444a563-cba8-418c-9add-f367140c9511\.png"/);
  assert.ok(!html.includes('javascript:'));
});

test("the game of the week's clip: the hub's own first, else the card service's with its poster", () => {
  const tagger = { appId: 'd321d819-33a3-4c80-8f29-a68983287e33', origin: 'https://92hxxw5w.srstudio.dev', slug: 'wall-tagger-2000', title: 'WALL TAGGER 2000', artist: { name: 'Nissla', panel: 40 },
    status: 'live', order: 5, shot: '/games/d321d819-33a3-4c80-8f29-a68983287e33.png', clip: '/games/wall-tagger-2000.mp4' };
  assert.match(draw.gameMedia(tagger, CLIPS, [], 'v', false), /^<video class="v" src="https:\/\/wall-arcade-cards\.netlify\.app\/games\/wall-tagger-2000\.mp4" poster="https:\/\/wall-arcade-cards\.netlify\.app\/games\/wall-tagger-2000\.jpg" autoplay muted loop playsinline/);
  assert.match(draw.gameMedia(tagger, [...CLIPS, 'wall-tagger-2000'], [], 'v', false), /src="clips\/wall-tagger-2000\.mp4" poster="shots\/wall-tagger-2000\.jpg"/);
  assert.match(draw.gameMedia({ ...tagger, clip: 'javascript:x' }, CLIPS, [], 'v', false), /^<img class="v" src="https:\/\/wall-arcade-cards\.netlify\.app\/games\/d321d819/);
});
