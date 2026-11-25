// THE CYCLE (src/cycle.ts) and its place in the service: LAUNCH THE WEEK in the admin page, the hub's /finale.json before, live
// and after, the final in PAY, its CSV, and week 2 (the last of the old model) on the home until the first launch.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISPERSE, encodeDisperse } from '../src/disperse.js';
import { eth4, finalPlan, launchOf, prizeWei, stageOf, winnersOf, type Launch } from '../src/cycle.js';
import type { Entry } from '../src/finale.js';
import type { Game } from '../src/games.js';
import { adminJackpot, handleEarnings, handleFinale, readPayment, refreshJackpot, type EarningsDoc, type JackpotDeps, type LiveDoc, type WeekRecord } from '../src/jackpot-service.js';
import { ethOf } from '../src/jackpot.js';
import { TREASURY } from '../src/pot.js';

const wallet = (n: number): string => `0x${String(n).padStart(2, '0').repeat(20)}`;
const ARTIST = wallet(9), HASH = `0x${'ab'.repeat(32)}`;
const uuid = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;
const game = (n: number, title: string, artist: string, payoutWallet: string | null, status: Game['status'] = 'live'): Game => ({ appId: uuid(n), origin: `https://game${n}.srstudio.dev`, slug: title.toLowerCase().replace(/ /g, '-'), title, line: '', artist: { name: artist, panel: null }, payoutWallet, submittedAt: null, attachedAt: null, status, publishedAt: null, shot: null, order: n });
const GAMES = [game(1, 'UNBREAKABLE', 'ON THE WALL', null), game(2, 'GATE RUSH', 'K4NCUN0', ARTIST), game(4, 'NOT LIVE', 'Other', wallet(8), 'pending')];
const entry = (n: number, score: number, ensName: string | null = null): Entry => ({ player: { kind: 'wallet', id: wallet(n), ensName }, score: String(score) });
const board = [entry(9, 9999, 'artist.eth'), entry(1, 900, 'one.eth'), entry(2, 800), entry(3, 700), entry(4, 600), entry(5, 500), entry(6, 400)];
const FORM = { appId: uuid(2), date: '2026-11-13', time: '16:00', hours: 7, prize: '0.1', bonus: ' + a coffee NFT  for the top 10 ', space: 'https://twitter.com/i/spaces/1ABCdefGHIjk' };

// The arcade's paid plays, timed: week 2's (paid the old way, never carried), before final 3 (carried: another game, and its
// own game before its window), its 46 in its window, another game during it (carried), and after it closes (for final 4).
const PLAYS: [string, number, number][] = [['2026-11-05T12:00:00Z', 1, 7], ['2026-11-10T12:00:00Z', 1, 5], ['2026-11-12T12:00:00Z', 2, 4], ['2026-11-13T17:00:00Z', 2, 46], ['2026-11-13T17:30:00Z', 1, 2], ['2026-11-14T08:00:00Z', 1, 6]];
function usage(from: string, to: string): unknown {
  const per = new Map<number, number>();
  for (const [t, g, n] of PLAYS) if (Date.parse(t) >= Date.parse(from) && Date.parse(t) < Date.parse(to)) per.set(g, (per.get(g) ?? 0) + n);
  const all = [...per.values()].reduce((a, b) => a + b, 0);
  return { groupId: '60faaf46-ba4b-460c-a82a-adb852371a94', from, to, page: { hasMore: false, nextCursor: null }, totals: { capturedPlays: String(all), completedPlays: String(all), creditsConsumed: String(all) },
    games: [...per].map(([g, n]) => ({ appId: uuid(g), title: g === 1 ? 'UNBREAKABLE' : 'GATE RUSH', capturedPlays: String(n), completedPlays: String(n), creditsConsumed: String(n) })) };
}

function stand(now: number): JackpotDeps & { map: Map<string, string>; asked: string[]; at(t: number): void } {
  const map = new Map<string, string>(), asked: string[] = [];
  let clock = now;
  const fetchStub = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u === 'https://studio.superrare.com/auth/cli/exchange') return Response.json({ sessionToken: 'jwt_test' });
    if (u.includes('/scoring/leaderboard')) { asked.push(u); return Response.json({ entries: board }); }
    const body = JSON.parse(String(init?.body ?? '{}')) as { action?: string; from?: string; to?: string };
    if (body.action === 'get-credit-group-usage') { asked.push(`usage ${body.from} ${body.to}`); return Response.json(usage(body.from as string, body.to as string)); }
    throw new Error(`unexpected ${u}`);
  }) as typeof fetch;
  return { map, asked, at: (t) => { clock = t; }, fetch: fetchStub, now: () => clock, token: 'slk_test', rpc: async () => null, finale: true, store: { getText: async (k) => map.get(k) ?? null, set: async (k, v) => { map.set(k, v); } },
    games: { getText: async () => JSON.stringify(GAMES), getBytes: async () => null, set: async () => undefined, delete: async () => undefined } };
}
const live = async (deps: JackpotDeps): Promise<LiveDoc> => await (await handleFinale(deps)).json() as LiveDoc;
const launch = (deps: JackpotDeps, body: Record<string, unknown> = FORM): Promise<{ status: number; body: { error?: string; launch?: Launch & { stage: string }; closed?: { n: number }[]; offered?: { title: string }[] } }> =>
  adminJackpot(deps, { action: 'launch-new', ...body }, '0xadmin') as never;

test('the prize: 0.1 ETH, half of each paid play of the final and the whole of each carried one, four decimals; 40 / 25 / 15 / 12 / 8 % of it, the artist out', () => {
  assert.equal(eth4(prizeWei(10n ** 17n, 46)), '0.1023');
  assert.equal(eth4(prizeWei(10n ** 17n, 0)), '0.1000');
  assert.equal(eth4(prizeWei(10n ** 17n, 46, 11)), '0.1034', '11 plays outside the final: 0.0011 more');
  const prize = prizeWei(10n ** 17n, 46), w = winnersOf(board, ARTIST, prize);
  assert.deepEqual(w.map((x) => [x.rank, x.name, ethOf(x.wei)]), [[1, 'one.eth', '0.04092'], [2, '0x0202…0202', '0.025575'], [3, '0x0303…0303', '0.015345'], [4, '0x0404…0404', '0.012276'], [5, '0x0505…0505', '0.008184']]);
  assert.equal(w.reduce((s, x) => s + BigInt(x.wei), 0n), prize);
});

test('the stages: none before any launch, before, live for its window, after until the next launch', () => {
  const l = { from: '2026-11-13T16:00:00.000Z', to: '2026-11-13T23:00:00.000Z' };
  assert.equal(stageOf(0, null), 'none');
  assert.deepEqual([Date.parse('2026-11-13T15:59:59Z'), Date.parse(l.from), Date.parse('2026-11-13T22:59:59Z'), Date.parse(l.to), Date.parse('2026-12-24T00:00:00Z')].map((t) => stageOf(t, l)), ['before', 'live', 'live', 'after', 'after']);
});

test('the plan: the winners and the artist\'s 25% in the lines, NFC\'s 25% and an empty place stay, and are said', () => {
  const l = launchOf(FORM, GAMES, 3, Date.parse('2026-11-08T12:00:00Z'), 'admin') as Launch;
  const prize = prizeWei(10n ** 17n, 46), plan = finalPlan(l, 46, 0, winnersOf(board.slice(0, 4), ARTIST, prize));
  assert.equal(plan.lines.length, 4);                                    // 3 winners and the artist
  assert.deepEqual(plan.lines.at(-1), { wallet: ARTIST, wei: String(1_150_000_000_000_000n), name: 'K4NCUN0', for: ['GATE RUSH: artist, 25% of the final'] });
  assert.equal(ethOf(plan.sendWei), '0.08299');                         // 0.04092 + 0.025575 + 0.015345 + 0.00115
  assert.match(plan.held.join(' | '), /NFC's 25%: 0\.00115 ETH stays.*2 places with no winner: 0\.02046 ETH stays/);
  assert.equal(plan.wallWei, '0');
  assert.equal(plan.finale?.wei, String(prize));
  const carried = finalPlan(l, 46, 11, winnersOf(board, ARTIST, prizeWei(10n ** 17n, 46, 11)));
  assert.deepEqual([carried.carried, ethOf(carried.finale?.wei ?? '0'), ethOf(carried.lines.at(-1)?.wei ?? '0'), carried.held[0]], [11, '0.1034', '0.00115', 'NFC\'s 25%: 0.00115 ETH stays in the treasury'],
    'the carried plays: all to the prize, nothing to the artist, nothing to NFC');
});

test('LAUNCH THE WEEK: the form checked, Lisbon time, the space as x.com; nothing on the hub before the click; one final at a time', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  assert.equal((await live(deps)).stage, 'none', 'nothing launched, no week 2 record: "Next final: soon"');
  for (const [bad, why] of [[{ appId: uuid(4) }, /live game/], [{ date: '2026-11-07' }, /future/], [{ time: '25:00' }, /date and a time/], [{ hours: 0 }, /1 to 48/], [{ prize: 'lots' }, /ETH/], [{ space: 'https://evil.example/i/spaces/1ABCdefGHIjk' }, /X space/]] as const) {
    const r = await launch(deps, { ...FORM, ...bad });
    assert.equal(r.status, 400); assert.match(r.body.error ?? '', why);
  }
  assert.equal(deps.map.has('launch-3.json'), false, 'nothing kept');
  const r = await launch(deps);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.launch?.n, r.body.launch?.from, r.body.launch?.to, r.body.launch?.baseWei, r.body.launch?.bonus, r.body.launch?.space, r.body.launch?.artistWallet, r.body.launch?.stage],
    [3, '2026-11-13T16:00:00.000Z', '2026-11-13T23:00:00.000Z', String(10n ** 17n), '+ a coffee NFT for the top 10', 'https://x.com/i/spaces/1ABCdefGHIjk', ARTIST, 'before']);
  assert.deepEqual(r.body.offered?.map((g) => g.title), ['UNBREAKABLE', 'GATE RUSH'], 'any live game');
  assert.equal((await launch(deps)).status, 409, 'one at a time');
  const ours = stand(Date.parse('2026-11-08T12:00:00Z'));
  assert.equal((await launch(ours, { ...FORM, appId: uuid(1), prize: '0.25' })).body.launch?.artistWallet, null, 'our game: its 25% stays with NFC');
});

test('the final on: its bonus line and space change until it closes; cancelled only before it starts', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  await launch(deps);
  const edit = await adminJackpot(deps, { action: 'launch-edit', n: 3, bonus: 'Top 10: a coffee NFT', space: '' }, 'admin') as { body: { launch: Launch } };
  assert.deepEqual([edit.body.launch.bonus, edit.body.launch.space], ['Top 10: a coffee NFT', undefined]);
  deps.at(Date.parse('2026-11-13T17:00:00Z'));
  assert.equal((await adminJackpot(deps, { action: 'launch-cancel', n: 3 }, 'admin')).status, 409);
  assert.equal((await adminJackpot(deps, { action: 'launch-edit', n: 3, space: 'https://x.com/i/spaces/9ZYXwvuTSrq' }, 'admin')).status, 200);
  deps.at(Date.parse('2026-11-13T23:00:00Z'));
  assert.equal((await adminJackpot(deps, { action: 'launch-edit', n: 3, space: '' }, 'admin')).status, 400, 'closed');
  const early = stand(Date.parse('2026-11-08T12:00:00Z'));
  await launch(early);
  assert.equal((await adminJackpot(early, { action: 'launch-cancel', n: 3 }, 'admin')).status, 200);
  assert.equal((await live(early)).stage, 'none');
  assert.equal((await launch(early)).body.launch?.n, 3, 'the number is free again');
});

test('/finale.json: before (WIN with the carried plays, no board read), live (the plays so far, WIN, the top 3 now), after (the winners kept, paid or not)', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  await launch(deps);
  deps.asked.length = 0;
  const before = await live(deps);
  assert.deepEqual([before.stage, before.final?.game.title, before.final?.winEth, before.final?.bonus, before.final?.top.length], ['before', 'GATE RUSH', '0.1000', '+ a coffee NFT for the top 10', 0]);
  assert.deepEqual(deps.asked, ['usage 2026-11-06T23:00:00.000Z 2026-11-08T12:00:00.000Z'], 'from the close of week 2; week 2\'s own plays are not carried');
  deps.at(Date.parse('2026-11-12T18:00:00Z'));
  assert.deepEqual([(await live(deps)).final?.carried, (await live(deps)).final?.winEth], [9, '0.1009'], 'another game, and the game of the week before its window');
  deps.at(Date.parse('2026-11-13T18:00:00Z'));
  const now = await live(deps);
  assert.deepEqual([now.stage, now.final?.plays, now.final?.carried, now.final?.winEth], ['live', 46, 11, '0.1034']);
  assert.deepEqual(now.final?.top.map((r) => [r.rank, r.name, r.score, r.eth]), [[1, 'one.eth', 900, '0.04136'], [2, '0x0202…0202', 800, '0.02585'], [3, '0x0303…0303', 700, '0.01551']]);
  assert.ok(deps.asked.includes('usage 2026-11-13T16:00:00.000Z 2026-11-13T18:00:00.000Z'), 'the window so far, its game only');
  assert.ok(!JSON.stringify(now).includes(wallet(1)), 'names, never wallets');
  deps.at(Date.parse('2026-11-14T10:00:00Z'));
  await refreshJackpot(deps);                                           // the closed final is kept as week-3.json
  const after = await live(deps);
  assert.deepEqual([after.stage, after.final?.top.length, after.final?.paid], ['after', 3, false]);
  const kept = JSON.parse(deps.map.get('week-3.json') as string) as WeekRecord;
  deps.map.set('week-3.json', JSON.stringify({ ...kept, status: 'paid' }));
  assert.equal((await live(deps)).final?.paid, true);
  deps.at(Date.parse('2026-12-20T10:00:00Z'));
  const later = await live(deps);
  assert.equal(later.stage, 'after', 'it stays until the next launch');
  assert.deepEqual([later.last?.n, later.last?.title, later.last?.top.map((r) => [r.name, r.score, r.eth]), later.last?.paid], [3, 'GATE RUSH', [['one.eth', 900, '0.04136'], ['0x0202…0202', 800, '0.02585'], ['0x0303…0303', 700, '0.01551']], true]);
  await launch(deps, { ...FORM, appId: uuid(1), date: '2026-12-25' });
  const next = await live(deps);
  assert.deepEqual([next.stage, next.final?.n, next.last?.n, next.last?.top.length], ['before', 4, 3, 3], 'final 4 announced: the last winners are still final 3\'s');
});

test('before the first launch, the home shows week 2\'s final (Dirty Signals Radio) and its winners', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  const winners = winnersOf(board, ARTIST, 10n ** 17n).map((w) => ({ ...w, wei: String([40n, 25n, 15n, 12n, 8n][w.rank - 1] as bigint * 10n ** 15n) }));
  deps.map.set('finale-2.json', JSON.stringify({ n: 2, appId: uuid(2), slug: 'dirty-signals-radio', title: 'Dirty Signals Radio', origin: 'https://sy3mgnnh.srstudio.dev', artist: 'Bully Meow', artistWallet: ARTIST, by: 'x', at: 'x' }));
  deps.map.set('week-2.json', JSON.stringify({ plan: { n: 2, from: '2026-10-30T15:00:00.000Z', to: '2026-11-06T23:00:00.000Z', credits: 9, totalWei: '0', games: [], lines: [], wallWei: '0', sendWei: '0', heldWei: '0', held: [], finale: { title: 'Dirty Signals Radio', artist: 'Bully Meow', winners, wei: String(10n ** 17n) } }, status: 'paid', computedAt: 'x' }));
  const d = await live(deps);
  assert.deepEqual([d.stage, d.final?.game.title, d.final?.from, d.final?.winEth, d.final?.paid, d.final?.top.map((r) => r.eth)], ['after', 'Dirty Signals Radio', '2026-11-06T16:00:00.000Z', '0.1000', true, ['0.04', '0.025', '0.015']]);
  assert.deepEqual([d.last?.n, d.last?.title, d.last?.top.map((r) => r.eth)], [2, 'Dirty Signals Radio', ['0.04', '0.025', '0.015']]);
  await launch(deps);
  assert.deepEqual([(await live(deps)).stage, (await live(deps)).last?.n], ['before', 2], 'final 3 announced: week 2\'s winners until it closes');
});

test('PAY: a final is calculated once closed, numbered after week 2; its send has no wall line; its top 10 downloads as CSV', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  deps.map.set('week-1.json', '{"plan":{"n":1},"status":"paid"}'); deps.map.set('week-2.json', '{"plan":{"n":2},"status":"paid"}');
  await launch(deps);
  assert.equal((await adminJackpot(deps, { action: 'jackpot-recompute', week: 3 }, 'admin')).status, 400, 'not closed');
  deps.at(Date.parse('2026-11-14T10:00:00Z'));
  const r = await adminJackpot(deps, { action: 'jackpot' }, 'admin') as { body: { weeks: WeekRecord[] } };
  const final = r.body.weeks[0] as WeekRecord;
  assert.deepEqual([final.plan.n, final.plan.credits, final.plan.carried, final.plan.finale?.winners.length, ethOf(final.plan.finale?.wei ?? '0')], [3, 46, 11, 5, '0.1034']);
  const lines = final.plan.lines.map((l) => ({ wallet: l.wallet, wei: BigInt(l.wei) }));
  const rpc = (input: string) => async (method: string): Promise<unknown> => (method === 'eth_getTransactionByHash' ? { from: TREASURY, to: DISPERSE, value: `0x${BigInt(final.plan.sendWei).toString(16)}`, input } : { status: '0x1' });
  assert.deepEqual(await readPayment({ rpc: rpc(encodeDisperse(lines)) }, final.plan, HASH), { state: 'paid', wall: '' });
  assert.equal((await readPayment({ rpc: rpc(encodeDisperse([...lines, { wallet: wallet(7), wei: 1n }])) }, final.plan, HASH)).state, 'wrong');
  const csv = await adminJackpot(deps, { action: 'finale-top10', week: 3 }, 'admin') as { status: number; body: { rows: { wallet: string }[]; csv: string } };
  assert.equal(csv.status, 200);
  assert.deepEqual(csv.body.rows.map((x) => x.wallet), [1, 2, 3, 4, 5, 6].map(wallet), 'the artist out');
  const list = await adminJackpot(deps, { action: 'launch' }, 'admin') as { body: { closed: { n: number }[]; launch: { stage: string }; waiting: number } };
  assert.deepEqual([list.body.closed.map((c) => c.n), list.body.launch.stage, list.body.waiting], [[3], 'after', 6], 'the plays since final 3 closed wait for final 4');
});

test('earnings: the final so far, its plays, prize, the artist\'s and NFC\'s 25%, the winners', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  await launch(deps);
  deps.at(Date.parse('2026-11-13T18:00:00Z'));
  await refreshJackpot(deps);
  const d = await (await handleEarnings(deps)).json() as EarningsDoc;
  assert.deepEqual([d.final?.n, d.final?.plays, d.final?.carried, d.final?.carriedEth, d.final?.prizeEth, d.final?.artistEth, d.final?.nfcEth, d.final?.winners.length, d.final?.closed], [3, 46, 11, '0.0011', '0.1034', '0.00115', '0.00115', 5, false]);
});

test('weeks 3 and 4 kept by the old service, never paid: the first final takes the next free number, carries from week 2\'s close, and PAY lists only it', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  const v4 = (n: number): string => JSON.stringify({ plan: { n, from: 'x', to: 'x', credits: 10, totalWei: '1000000000000000', games: [], lines: [], wallWei: '0', sendWei: '1000000000000000', heldWei: '0', held: [] }, status: 'due', computedAt: 'x' });
  deps.map.set('week-3.json', v4(3)); deps.map.set('week-4.json', v4(4));
  const r = await launch(deps);
  assert.equal(r.body.launch?.n, 5);
  deps.at(Date.parse('2026-11-13T18:00:00Z'));
  assert.deepEqual([(await live(deps)).final?.n, (await live(deps)).final?.carried], [5, 11], 'the carried plays from the close of week 2, as for a final 3');
  deps.at(Date.parse('2026-11-14T10:00:00Z'));
  const weeks = (await adminJackpot(deps, { action: 'jackpot' }, 'admin') as { body: { weeks: { plan?: { n: number; finale?: unknown } }[] } }).body.weeks;
  assert.deepEqual(weeks.filter((w) => w.plan && w.plan.n > 2).map((w) => [w.plan?.n, Boolean(w.plan?.finale)]), [[5, true]], 'weeks 3 and 4 are not offered to PAY');
  assert.equal(JSON.parse(deps.map.get('week-3.json') as string).status, 'due', 'nothing written over them');
  assert.equal((await adminJackpot(deps, { action: 'jackpot-recompute', week: 3 }, 'admin')).status, 400);
});

test('MINT: a week of one game (no prize, no top 5, no PAY), its counter read on the contract a minute at a time, its paid plays carried into the next final', async () => {
  const deps = stand(Date.parse('2026-11-08T12:00:00Z'));
  const NFA = '0x' + 'ab'.repeat(20), calls: unknown[] = [];
  let supply = 42;
  const mint = { ...deps, mintContract: NFA, rpc: async (method: string, params: unknown[]) => { calls.push([method, params]); return `0x${supply.toString(16)}`; } };
  for (const [end, why] of [[{}, /The end: a date and a time/], [{ endDate: '2026-11-13', endTime: '16:30' }, /1 hour to 60 days/], [{ endDate: '2027-02-01', endTime: '23:00' }, /1 hour to 60 days/]] as const) {
    assert.match((await launch(stand(Date.parse('2026-11-08T12:00:00Z')), { ...FORM, mode: 'mint', ...end })).body.error ?? '', why);
  }
  const dec = await launch(stand(Date.parse('2026-11-25T12:00:00Z')), { ...FORM, mode: 'mint', date: '2026-11-27', time: '16:00', endDate: '2026-12-24', endTime: '23:00' });
  assert.deepEqual([dec.body.launch?.from, dec.body.launch?.to], ['2026-11-27T16:00:00.000Z', '2026-12-24T23:00:00.000Z'], 'NFA: Friday 27 November 16:00 to Thursday 24 December 23:00, Lisbon');
  const r = await launch(mint, { ...FORM, mode: 'mint', prize: 'ignored', hours: 999, date: '2026-11-13', time: '16:00', endDate: '2026-11-20', endTime: '16:00' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.launch?.mode, r.body.launch?.n, r.body.launch?.baseWei, r.body.launch?.to], ['mint', 3, '0', '2026-11-20T16:00:00.000Z'], 'the end picked, no prize, no hours');
  const before = await live(mint);
  assert.deepEqual([before.stage, before.final?.mode, before.final?.winEth, before.final?.minted, before.final?.top.length], ['before', 'mint', null, 42, 0]);
  assert.ok(!/"winEth":"/.test(JSON.stringify(before)), 'no ETH amount anywhere');
  assert.deepEqual(calls[0], ['eth_call', [{ to: NFA, data: '0x18160ddd' }, 'latest']]);
  supply = 50;
  assert.equal((await live(mint)).final?.minted, 42, 'kept a minute');
  mint.at(Date.parse('2026-11-08T12:01:01Z'));
  assert.equal((await live(mint)).final?.minted, 50);
  mint.rpc = async () => { throw new Error('rpc down'); };
  mint.at(Date.parse('2026-11-13T18:00:00Z'));
  const now = await live(mint);
  assert.deepEqual([now.stage, now.final?.minted, now.last], ['live', 50, null], 'the last number read when the RPC fails; no final closed yet');
  assert.equal((await live({ ...mint, mintContract: '' })).final?.minted, null, 'no contract: no counter');
  mint.at(Date.parse('2026-11-21T10:00:00Z'));
  await refreshJackpot(mint);
  assert.equal(mint.map.has('week-3.json'), false, 'nothing to pay');
  const after = await live(mint);
  assert.deepEqual([after.stage, after.final?.mode, after.final?.game.title], ['after', 'mint', 'GATE RUSH']);
  assert.equal((await adminJackpot(mint, { action: 'finale-top10', week: 3 }, 'admin')).status, 400);
  assert.equal((await adminJackpot(mint, { action: 'jackpot-recompute', week: 3 }, 'admin')).status, 400);
  assert.equal(JSON.parse(await (await handleEarnings(mint)).text()).final, null, 'earnings: finals only');
  // the next final (n = 4) carries every paid play since week 2 closed, the mint week's included
  const next = await launch(mint, { ...FORM, date: '2026-11-27' });
  assert.equal(next.body.launch?.n, 4);
  assert.equal((await live(mint)).final?.carried, 63, 'all 63 plays from 6 November on (5 + 4 + 46 + 2 + 6, the mint week\'s included): none is the final\'s own yet');
});
