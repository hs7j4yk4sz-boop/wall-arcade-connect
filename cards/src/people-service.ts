// PEOPLE's HTTP side (src/people.ts holds the rules), independent of Netlify:
//   GET /people.json            one object per named panel of the wall, its sprite or null (CORS *, cached 60 s)
//   GET /people/stats.json      { names, withSprite, lastSpriteAt }, for the hub's counter
//   GET /people/unmatched.json  sprites whose "Player name" matches no panel (for John: add an alias)
//   GET /people/all.json        every sprite of the event, newest first: the hub's grid (the matched ones with their name
//                               of the wall and panel, the others as guests under their Sprite Party name)
//   GET /people/sprites/<id>.png  a mirrored sprite sheet (CORS *, immutable): games draw it on a canvas
//   GET /people/sprites.zip     every sprite sheet and people.json, rebuilt when they change
//   GET /people/download/<id>.gif | .png   one character to keep (people.html's DOWNLOAD): the walk towards us, 192 px,
//                               transparent (cards/src/sprite-gif.ts), or the sheet; named NNN-NAME (panel on 3 digits and
//                               the name of the wall), a guest guest-NAME; as an attachment
//   GET /people/sprites-all.zip the admin's DOWNLOAD ALL SPRITES: each name of the wall with a character as NNN-NAME.png and
//                               .gif, the guests in guests/, people-of-the-wall.csv (panel, name, X handle, wallet: what
//                               people.json already says) and everyone walking together (people-of-the-wall-walking.gif)
//   GET /people/refresh         reads the sources now (also every 5 minutes, netlify/functions/people-refresh.mts)
//   POST /people/capture        { accessToken }: the player's SuperRare Connect session, checked with SuperRare as for
//                               /api/submit. For a wallet that holds a name of the wall: { url, name, panel, expiresAt },
//                               the Sprite Party capture link with a fresh signed token (cards/src/capture-link.ts) for
//                               its first name without a character (else its first name); 401 for a session SuperRare
//                               does not know, 404 for a wallet without a name. Asked at the click on ADD YOURSELF
//                               (the token lives 2 minutes, enough to open the link); a new click asks again. From the
//                               arcade's pages only (CORS: the hub and the games, cards/src/group.ts). The pages never
//                               carry the link.
import { zipSync, strToU8 } from 'fflate';
import { frontFrames, groupGifOf, walkGif, walkGifOf } from './sprite-gif.js';
import { TTL_SECONDS, captureLink, type CaptureSubject } from './capture-link.js';
import { MANIFEST_URL, POSITIONS_URL, SPRITE_PARTY, buildPeople, isSpritePng, keyOf, validSprites, type Character, type Mirrored, type Person, type Position } from './people.js';

export interface PeopleStore {
  getText(key: string): Promise<string | null>;
  getBytes(key: string): Promise<Uint8Array | null>;
  set(key: string, value: string | Uint8Array): Promise<void>;
}
/** The capture's needs: who a Connect session is (SuperRare's answer), the signing, which pages may ask. */
export type CaptureDeps = { walletOf(token: unknown): Promise<string | null>; sign(subject: CaptureSubject): string; allowed(origin: string | null): Promise<boolean> };
export type PeopleDeps = { store: PeopleStore; fetch: typeof fetch; aliases: Record<string, string>; now(): number; capture?: CaptureDeps };

const cors = { 'Access-Control-Allow-Origin': '*' };
const json = (body: string, cache = 'public, max-age=60', status = 200): Response =>
  new Response(body, { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': cache } });

async function getJson<T>(fetchImpl: typeof fetch, url: string): Promise<T> {
  const response = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status} ${text.slice(0, 120)}`);
  try { return JSON.parse(text) as T; } catch { throw new Error(`${url}: not JSON (${text.slice(0, 120)})`); }
}

/** Reads the wall and the manifest, mirrors the new sprite sheets, writes people.json, stats, unmatched, all and the zip. */
export async function refresh(deps: PeopleDeps): Promise<{ sprites: number; mirroredNow: number; withSprite: number; unmatched: number }> {
  const [raw, manifest] = await Promise.all([getJson<Position[] | { positions: Position[] }>(deps.fetch, POSITIONS_URL), getJson<unknown>(deps.fetch, MANIFEST_URL)]);
  const positions = Array.isArray(raw) ? raw : raw?.positions;      // the wall answers a list, or { positions } (both seen)
  if (!Array.isArray(positions) || positions.length < 500) throw new Error(`positions: not the wall (${JSON.stringify(positions).slice(0, 160)})`);
  const sprites = validSprites(manifest);
  const mirrored = JSON.parse((await deps.store.getText('mirrored.json')) ?? '{}') as Mirrored;
  let mirroredNow = 0;
  for (const s of sprites) {
    if (mirrored[s.id]) continue;
    try {
      const response = await deps.fetch(`${SPRITE_PARTY}${s.src}`, { signal: AbortSignal.timeout(10_000) });
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!response.ok || !isSpritePng(bytes)) continue;               // not a 192 × 192 PNG: skipped, tried again later
      await deps.store.set(`sprites/${s.id}.png`, bytes);
      mirrored[s.id] = new Date(deps.now()).toISOString(); mirroredNow++;
    } catch { /* Sprite Party slow or down: the next refresh tries again */ }
  }
  const { people, unmatched, stats, all } = buildPeople(positions, sprites, deps.aliases, mirrored);
  const peopleJson = JSON.stringify(people);
  const changed = mirroredNow > 0 || (await deps.store.getText('people.json')) !== peopleJson || !(await deps.store.getBytes('sprites.zip')) || !(await deps.store.getBytes('sprites-all.zip'));
  await deps.store.set('mirrored.json', JSON.stringify(mirrored));
  await deps.store.set('people.json', peopleJson);
  await deps.store.set('unmatched.json', JSON.stringify(unmatched));
  await deps.store.set('stats.json', JSON.stringify(stats));
  await deps.store.set('all.json', JSON.stringify(all));
  if (changed) {
    const files: Record<string, Uint8Array> = { 'people.json': strToU8(JSON.stringify(people, null, 1)) };
    for (const id of Object.keys(mirrored)) { const png = await deps.store.getBytes(`sprites/${id}.png`); if (png) files[`sprites/${id}.png`] = png; }
    await deps.store.set('sprites.zip', zipSync(files, { level: 6 }));
    const all = await allSpritesZip(deps);                       // DOWNLOAD ALL SPRITES, ready before anyone asks
    if (all) await deps.store.set('sprites-all.zip', all);
  }
  return { sprites: sprites.length, mirroredNow, withSprite: stats.withSprite, unmatched: unmatched.length };
}

export async function handlePeople(request: Request, deps: PeopleDeps): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === '/people/capture') return handleCapture(request, deps);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET' } });
  if (request.method !== 'GET' && request.method !== 'HEAD') return json('{"error":"GET only"}', 'no-store', 405);
  if (path === '/people/refresh') {
    try { return json(JSON.stringify(await refresh(deps)), 'no-store'); }
    catch (error) { return json(JSON.stringify({ error: error instanceof Error ? error.message : 'refresh failed' }), 'no-store', 502); }
  }
  const doc = ({ '/people.json': 'people.json', '/people/stats.json': 'stats.json', '/people/unmatched.json': 'unmatched.json', '/people/all.json': 'all.json' } as Record<string, string>)[path];
  if (doc) {
    let body = await deps.store.getText(doc);
    if (body === null) { try { await refresh(deps); body = await deps.store.getText(doc); } catch { /* answered below */ } }
    return body === null ? json('{"error":"not ready"}', 'no-store', 503) : json(body);
  }
  const sprite = /^\/people\/sprites\/([0-9a-f-]{36})\.png$/.exec(path);
  if (sprite) {
    const png = await deps.store.getBytes(`sprites/${sprite[1]}.png`);
    return png ? new Response(png, { headers: { ...cors, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } })
      : new Response('not found', { status: 404, headers: cors });
  }
  const download = /^\/people\/download\/([0-9a-f-]{36})\.(gif|png)$/.exec(path);
  if (download) return downloadOne(deps, download[1] as string, download[2] as 'gif' | 'png');
  if (path === '/people/sprites-all.zip') return downloadAll(deps);
  if (path === '/people/sprites.zip') {
    const zip = await deps.store.getBytes('sprites.zip');
    return zip ? new Response(zip, { headers: { ...cors, 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="people-of-the-wall-sprites.zip"', 'Cache-Control': 'public, max-age=300' } })
      : new Response('not ready', { status: 503, headers: cors });
  }
  return new Response('not found', { status: 404, headers: cors });
}

/** A file's name: NNN-NAME (the panel on 3 digits, the name of the wall), a guest guest-NAME; letters, digits, . and - only. */
export function fileBase(name: string, panel: number | null): string {
  const clean = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9.]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'character';
  return panel === null ? `guest-${clean}` : `${String(panel).padStart(3, '0')}-${clean}`;
}
const attachment = (bytes: Uint8Array, type: string, filename: string, cache: string): Response =>
  new Response(bytes, { headers: { ...cors, 'Content-Type': type, 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': cache, 'Netlify-CDN-Cache-Control': cache } });
const readList = async <T>(deps: Pick<PeopleDeps, 'store'>, key: string): Promise<T[]> => { const list = JSON.parse((await deps.store.getText(key)) ?? '[]') as unknown; return Array.isArray(list) ? list as T[] : []; };

/** GET /people/download/<id>.gif | .png: one character of people/all.json, named for its panel (or as a guest). */
async function downloadOne(deps: PeopleDeps, id: string, kind: 'gif' | 'png'): Promise<Response> {
  const character = (await readList<Character>(deps, 'all.json')).find((c) => c?.sprite?.id === id);
  const png = character ? await deps.store.getBytes(`sprites/${id}.png`) : null;
  if (!character || !png) return new Response('not found', { status: 404, headers: cors });
  const name = fileBase(character.guest ? character.partyName : character.name, character.guest ? null : character.panel);
  const cache = 'public, max-age=86400';
  if (kind === 'png') return attachment(png, 'image/png', `${name}.png`, cache);
  const gif = await walkGif(png);
  return gif ? attachment(gif, 'image/gif', `${name}.gif`, cache) : new Response('not a sprite sheet', { status: 422, headers: cors });
}

const csvCell = (v: string): string => { const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
/** GET /people/sprites-all.zip: see the top of the file. Kept by the refresh when the people change (a draft, which keeps
 *  nothing, makes it on the asking). */
async function downloadAll(deps: PeopleDeps): Promise<Response> {
  const zip = await deps.store.getBytes('sprites-all.zip') ?? await allSpritesZip(deps);
  return zip ? attachment(zip, 'application/zip', 'people-of-the-wall-all-sprites.zip', 'public, max-age=300')
    : new Response('not ready', { status: 503, headers: cors });
}
/** The zip of DOWNLOAD ALL SPRITES, from the store's people.json, all.json and sheets; null when no sheet can be read. */
export async function allSpritesZip(deps: Pick<PeopleDeps, 'store'>): Promise<Uint8Array | null> {
  const people = (await readList<Person>(deps, 'people.json')).filter((p) => p?.sprite).sort((a, b) => a.panel - b.panel);
  const guests = (await readList<Character>(deps, 'all.json')).filter((c) => c?.guest && c.sprite);
  // every sheet read at once, decoded once (its GIF and its place in the group come from the same frames)
  const wanted = [...people.map((p) => ({ id: (p.sprite as NonNullable<Person['sprite']>).id, person: p as Person | null, guest: null as Character | null })),
    ...guests.map((g) => ({ id: g.sprite.id, person: null, guest: g as Character | null }))].filter((w, i, all) => all.findIndex((o) => o.id === w.id) === i);
  const read = await Promise.all(wanted.map(async (w) => {
    const png = await deps.store.getBytes(`sprites/${w.id}.png`), frames = png ? await frontFrames(png) : null;
    return png && frames ? { ...w, png, frames } : null;
  }));
  const files: Record<string, Uint8Array> = {}, group: Uint8ClampedArray[][] = [];
  const rows = [['panel', 'name', 'x_handle', 'wallet']];
  for (const r of read) {
    if (!r) continue;
    let base: string;
    if (r.person) { base = fileBase(r.person.name, r.person.panel); rows.push([String(r.person.panel), r.person.name, r.person.handle ?? '', r.person.wallet ?? '']); }
    else {
      const name = (r.guest as Character).partyName;
      base = `guests/${fileBase(name, null)}`;
      for (let n = 2; files[`${base}.png`]; n++) base = `guests/${fileBase(name, null)}-${n}`;   // two guests, one name
      rows.push(['', name, '', '']);
    }
    files[`${base}.png`] = r.png; files[`${base}.gif`] = walkGifOf(r.frames); group.push(r.frames);
  }
  if (!group.length) return null;
  files['people-of-the-wall.csv'] = strToU8(`${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`);
  files['people-of-the-wall-walking.gif'] = groupGifOf(group) as Uint8Array;
  return zipSync(files, { level: 1 });
}

/** POST /people/capture: a fresh capture link for the signed-in holder of a name of the wall (see the top of the file). */
async function handleCapture(request: Request, deps: PeopleDeps): Promise<Response> {
  const origin = request.headers.get('origin'), capture = deps.capture;
  const allowed = capture ? await capture.allowed(origin) : false;
  const h: Record<string, string> = allowed && origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : { Vary: 'Origin' };
  const answer = (body: unknown, status: number): Response => new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...h, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' } });
  if (request.method !== 'POST') return answer({ error: 'POST { accessToken } from the arcade\'s pages' }, 405);
  if (!capture) return answer({ error: 'capture links are not set up' }, 503);
  if (!allowed) return answer({ error: "from the arcade's pages only" }, 403);
  let body: { accessToken?: unknown };
  try { body = await request.json() as { accessToken?: unknown }; } catch { return answer({ error: 'JSON body' }, 400); }
  const wallet = await capture.walletOf(body?.accessToken);
  if (!wallet) return answer({ error: 'Sign in again: your SuperRare session is not valid any more.' }, 401);
  const people = JSON.parse((await deps.store.getText('people.json')) ?? '[]') as Person[];
  const mine = people.filter((p) => p.wallet === wallet);
  if (!mine.length) return answer({ error: 'this wallet holds no name of the wall' }, 404);
  const pick = mine.find((p) => !p.sprite) ?? (mine[0] as Person);
  let jwt: string;
  try { jwt = capture.sign({ wallet, panel: pick.panel, name: pick.name }); } catch { return answer({ error: 'the capture cannot be signed right now' }, 503); }
  const exp = (JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString()) as { exp?: number }).exp;
  return answer({ url: captureLink(jwt), name: pick.name, panel: pick.panel, expiresAt: new Date((exp ?? deps.now() / 1000 + TTL_SECONDS) * 1000).toISOString() }, 200);
}

/** For the cards (src/service.ts): the sprite id of each name (people.json, read at most once a minute) and a mirrored
 *  sheet's bytes, straight from this store. */
export function peopleSprites(store: PeopleStore, now: () => number = Date.now): { idsOf(names: string[]): Promise<(string | null)[]>; sheet(id: string): Promise<Uint8Array | null> } {
  let cache: { at: number; ids: Map<string, string> } | null = null;
  return {
    async idsOf(names) {
      if (!cache || now() - cache.at > 60_000) {
        const people = JSON.parse((await store.getText('people.json')) ?? '[]') as Person[];
        cache = { at: now(), ids: new Map(people.filter((p) => p.sprite).map((p) => [keyOf(p.name), (p.sprite as NonNullable<Person['sprite']>).id])) };
      }
      const ids = cache.ids;
      return names.map((n) => ids.get(keyOf(n)) ?? null);
    },
    sheet: (id) => (/^[0-9a-f-]{36}$/.test(id) ? store.getBytes(`sprites/${id}.png`) : Promise.resolve(null)),
  };
}
