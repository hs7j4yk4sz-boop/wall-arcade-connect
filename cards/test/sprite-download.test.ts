// THE SPRITES TO KEEP (src/gif.ts, src/sprite-gif.ts, the download routes of src/people-service.ts): the walk towards us as a
// 192 px transparent GIF, the sheet, the names NNN-NAME, and the admin's zip (PNG + GIF each, guests, the CSV, everyone walking).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { strFromU8, unzipSync } from 'fflate';
import { allSpritesZip, fileBase, handlePeople, type PeopleDeps } from '../src/people-service.js';
import { groupGif, walkGif } from '../src/sprite-gif.js';

/** A 192 × 192 sheet: in each 48 px frame a 24 px square, its colour telling the row and step; the rest transparent. */
const colourOf = (row: number, step: number): [number, number, number] => [40 + row * 50, 30 + step * 50, 200 - row * 20];
function sheet(): Uint8Array {
  const c = createCanvas(192, 192), ctx = c.getContext('2d');
  for (let row = 0; row < 4; row++) for (let step = 0; step < 4; step++) {
    const [r, g, b] = colourOf(row, step);
    ctx.fillStyle = `rgb(${r},${g},${b})`; ctx.fillRect(step * 48 + 12, row * 48 + 12, 24, 24);
  }
  return new Uint8Array(c.toBuffer('image/png'));
}
const SHEET = sheet();
const size = (gif: Uint8Array): [number, number] => [gif[6]! | (gif[7]! << 8), gif[8]! | (gif[9]! << 8)];
const frames = (gif: Uint8Array): number => { let n = 0; for (let i = 0; i + 2 < gif.length; i++) if (gif[i] === 0x21 && gif[i + 1] === 0xf9 && gif[i + 2] === 4) n++; return n; };

test('the walk towards us: 192 px, 4 frames looping, transparent around, the row facing us scaled 4 ×', async () => {
  const gif = await walkGif(SHEET) as Uint8Array;
  assert.equal(strFromU8(gif.slice(0, 6)), 'GIF89a');
  assert.deepEqual([size(gif), frames(gif), strFromU8(gif).includes('NETSCAPE2.0')], [[192, 192], 4, true]);
  const img = await loadImage(Buffer.from(gif)), c = createCanvas(192, 192), ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  assert.deepEqual([...ctx.getImageData(96, 96, 1, 1).data], [...colourOf(2, 0), 255], 'frame 1: row 2, step 0, in the middle');
  assert.equal(ctx.getImageData(4, 4, 1, 1).data[3], 0, 'transparent around');
  assert.equal(await walkGif(new Uint8Array([1, 2, 3])), null);
});

test('everyone walking together: a grid on the paper, 96 px cells, about 16:9', async () => {
  const gif = await groupGif(Array.from({ length: 7 }, () => SHEET)) as Uint8Array;
  assert.deepEqual([size(gif), frames(gif)], [[4 * 96, 2 * 96], 4]);
  const img = await loadImage(Buffer.from(gif)), c = createCanvas(384, 192), ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  assert.deepEqual([...ctx.getImageData(2, 2, 1, 1).data], [0xfb, 0xf8, 0xec, 255], 'the paper');
  assert.deepEqual([...ctx.getImageData(48, 48, 1, 1).data], [...colourOf(2, 0), 255]);
  assert.deepEqual([...ctx.getImageData(48 + 48, 96 + 48, 1, 1).data], [...colourOf(2, 0), 255], 'the last row centred: 3 of 4 cells, half a cell in');
});

test('the names: panel on 3 digits and the name of the wall, letters, digits, . and -; a guest guest-NAME', () => {
  assert.deepEqual([fileBase('FROGGY', 211), fileBase('JOHNKARP.ETH', 10), fileBase('Zoë & Co / 2', 7), fileBase('Nobody On The Wall', null), fileBase('***', 3)],
    ['211-FROGGY', '010-JOHNKARP.ETH', '007-Zoe-Co-2', 'guest-Nobody-On-The-Wall', '003-character']);
});

const ID = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;
const sprite = (n: number) => ({ id: ID(n), url: `https://wall-arcade-cards.netlify.app/people/sprites/${ID(n)}.png`, cols: 4, rows: 4, frame: 48 });
const PEOPLE = [
  { panel: 211, name: 'FROGGY', handle: 'froggy', wallet: '0xaaaa000000000000000000000000000000000211', sprite: sprite(1), updatedAt: null },
  { panel: 10, name: 'JOHNKARP.ETH', handle: '=cmd', wallet: '0xaaaa000000000000000000000000000000000010', sprite: sprite(2), updatedAt: null },
  { panel: 12, name: 'NOBODY YET', handle: null, sprite: null, updatedAt: null },
];
const ALL = [
  { name: 'FROGGY', panel: 211, guest: false, partyName: 'Froggy', sprite: sprite(1) },
  { name: 'JOHNKARP.ETH', panel: 10, guest: false, partyName: 'John', sprite: sprite(2) },
  { name: 'Mx Guest', panel: null, guest: true, partyName: 'Mx Guest', sprite: sprite(3) },
  { name: 'Mx Guest', panel: null, guest: true, partyName: 'Mx Guest', sprite: sprite(4) },
];
const deps = (): PeopleDeps => {
  const text: Record<string, string> = { 'people.json': JSON.stringify(PEOPLE), 'all.json': JSON.stringify(ALL) };
  return { fetch: (async () => { throw new Error('no network'); }) as typeof fetch, aliases: {}, now: () => 0,
    store: { getText: async (k) => text[k] ?? null, getBytes: async (k) => (/^sprites\/0{8}-0{4}-4000-8000-00000000000[1-4]\.png$/.test(k) ? SHEET : null), set: async () => { throw new Error('read only'); } } };
};
const get = (path: string): Promise<Response> => handlePeople(new Request(`https://wall-arcade-cards.netlify.app${path}`), deps());

test('DOWNLOAD: the GIF or the sheet as an attachment, named for its panel; a guest as a guest; an unknown one 404', async () => {
  const gif = await get(`/people/download/${ID(1)}.gif`);
  assert.deepEqual([gif.status, gif.headers.get('content-type'), gif.headers.get('content-disposition'), gif.headers.get('access-control-allow-origin')], [200, 'image/gif', 'attachment; filename="211-FROGGY.gif"', '*']);
  assert.deepEqual(size(new Uint8Array(await gif.arrayBuffer())), [192, 192]);
  const png = await get(`/people/download/${ID(2)}.png`);
  assert.deepEqual([png.headers.get('content-disposition'), (await png.arrayBuffer()).byteLength], ['attachment; filename="010-JOHNKARP.ETH.png"', SHEET.byteLength]);
  assert.equal((await get(`/people/download/${ID(3)}.gif`)).headers.get('content-disposition'), 'attachment; filename="guest-Mx-Guest.gif"');
  assert.equal((await get(`/people/download/${ID(5)}.gif`)).status, 404);
  assert.equal((await get('/people/download/x.gif')).status, 404);
});

test('DOWNLOAD ALL SPRITES: NNN-NAME.png and .gif in panel order, the guests apart, the CSV, everyone walking', async () => {
  const r = await get('/people/sprites-all.zip');
  assert.deepEqual([r.status, r.headers.get('content-disposition')], [200, 'attachment; filename="people-of-the-wall-all-sprites.zip"']);
  const zip = unzipSync(new Uint8Array(await r.arrayBuffer()));
  assert.deepEqual(Object.keys(zip).sort(), ['010-JOHNKARP.ETH.gif', '010-JOHNKARP.ETH.png', '211-FROGGY.gif', '211-FROGGY.png', 'guests/guest-Mx-Guest-2.gif', 'guests/guest-Mx-Guest-2.png',
    'guests/guest-Mx-Guest.gif', 'guests/guest-Mx-Guest.png', 'people-of-the-wall-walking.gif', 'people-of-the-wall.csv']);
  assert.equal(strFromU8(zip['people-of-the-wall.csv'] as Uint8Array), 'panel,name,x_handle,wallet\r\n10,JOHNKARP.ETH,\'=cmd,0xaaaa000000000000000000000000000000000010\r\n211,FROGGY,froggy,0xaaaa000000000000000000000000000000000211\r\n,Mx Guest,,\r\n,Mx Guest,,\r\n',
    'panel order; a cell a spreadsheet would run is made text');
  assert.deepEqual(size(zip['people-of-the-wall-walking.gif'] as Uint8Array), [3 * 96, 2 * 96], 'the four characters');
});

test('DOWNLOAD ALL SPRITES: the zip the refresh kept is the one served; without one, it is made on the asking', async () => {
  const kept = new Uint8Array([0x50, 0x4b, 5, 6, 7]), base = deps();
  const store = { ...base.store, getBytes: async (k: string) => (k === 'sprites-all.zip' ? kept : base.store.getBytes(k)) };
  const r = await handlePeople(new Request('https://wall-arcade-cards.netlify.app/people/sprites-all.zip'), { ...base, store });
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [...kept]);
  const made = await allSpritesZip({ store: base.store }) as Uint8Array;
  assert.ok(Object.keys(unzipSync(made)).includes('people-of-the-wall-walking.gif'));
});
