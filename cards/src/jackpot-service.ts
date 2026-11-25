// The jackpot on the card service: the sources of cards/src/jackpot.ts, and what is kept of each week (store "jackpot").
//   every 15 minutes (netlify/functions/jackpot-refresh.mts): earnings.json, the week so far; and each week that has just
//                             closed (Friday 23:00 Lisbon) is calculated and kept as week-<n>.json, due; PAY on Saturday
//   GET  /earnings.json       the public page's document (hub/earnings.html), read from the store
//   GET  /finale.json         the hub's live document, read from the sources: the plays of the week and the FINALE block
//   POST /api/admin           jackpot: the weeks; jackpot-recompute: a week not sent yet, again; jackpot-paid: the hash of
//                             the payment; jackpot-clear: forget a send that never went through; finale: the weeks to
//                             come and the games to pick from; finale-pick: a week's game, until its finale starts;
//                             jackpot-manual: a week paid by hand, its hashes (each mined and successful), no PAY after;
//                             finale-top10: a closed finale's top 10 (rank, wallet, ENS, score) as CSV, for the coffees;
//                             finale-space: this week's X space, until the week closes (the hub links it while the finale runs)
// No key here: the treasury signs in the admin page, in its own wallet. The service only reads the chain: a week is paid when
// a mined transaction from the treasury to Disperse carries exactly its lines, plus one line of its wall amount (that line's
// address is the wall's, typed in the page). A week with a hash, or marked paid by hand, cannot be paid again.
import { decodeDisperse, DISPERSE } from './disperse.js';
import { readGames, WALLET, type Game, type GamesStore } from './games.js';
import { csvOf, FINALE_WEI, finaleWindow, rowsOf, topFive, topTen, type Entry, type FinalePick, type FinaleRow, type TopRow, type Winner } from './finale.js';
import { eth4, finalPlan, isMint, LEGACY_LAST, launchOf, prizeWei, SPACE, stageOf, winnersOf as finalWinners, type Launch, type Stage } from './cycle.js';
import { buildPlan, closedWeeks, CREDIT_WEI, earningsOf, ethOf, numberedWeek, shortWallet, type Best, type NumberedWeek, type Plan } from './jackpot.js';
import { TREASURY } from './pot.js';
import { clientOf, usageOf } from './stats-sources.js';


export type WeekRecord = { plan: Plan; status: 'due' | 'sent' | 'paid'; computedAt: string; hash?: string; wall?: string; by?: string; sentAt?: string; paidAt?: string; note?: string; manual?: true; hashes?: string[] };
export type JackpotDeps = {
  fetch: typeof fetch; now(): number; token: string | undefined;
  store: { getText(key: string): Promise<string | null>; set(key: string, value: string): Promise<void> };
  games: Pick<GamesStore, 'getText' | 'set' | 'delete' | 'getBytes'>;
  /** one call to a public Ethereum RPC */
  rpc(method: string, params: unknown[]): Promise<unknown>;
  /** a Netlify draft's plays of a final: it has no token (cards/src/jackpot-store.ts); else SuperRare's usage report */
  plays?(launch: Launch): Promise<{ credits: number; carried: number }>;
  /** a mint week's contract (Netlify variable NFA_CONTRACT): its totalSupply() is the hub's counter; none, no counter */
  mintContract?: string | null;
  /** the FINALE on the hub and in PAY (FINALE_PUBLIC in cards/src/finale.ts) */
  finale: boolean;
};

/** A game's best score of the week with a wallet behind it; null when it has none. Throws when the board cannot be read. */
export async function bestOf(fetchImpl: typeof fetch, game: Game, week: NumberedWeek): Promise<Best | null> {
  const r = await fetchImpl(`${game.origin}/api/v1/games/${game.appId}/scoring/leaderboard?from=${encodeURIComponent(week.from)}&to=${encodeURIComponent(week.to)}`, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`${game.title}: HTTP ${r.status}`);
  const { entries } = await r.json() as { entries?: Entry[] };
  const top = (entries ?? []).find((e) => e.player?.kind === 'wallet' && WALLET.test(e.player.id ?? ''));
  if (!top?.player?.id) return null;
  const wallet = top.player.id.toLowerCase();
  return { wallet, name: top.player.ensName || shortWallet(wallet), score: Number(top.score) || 0 };
}

const pickKey = (n: number): string => `finale-${n}.json`;
async function readPick(deps: JackpotDeps, n: number): Promise<FinalePick | null> {
  return JSON.parse((await deps.store.getText(pickKey(n))) ?? 'null') as FinalePick | null;
}
/** The board of a finale's seven hours (ten lines at most). Throws when it cannot be read. */
async function boardOf(deps: JackpotDeps, pick: FinalePick, week: NumberedWeek): Promise<Entry[]> {
  const window = finaleWindow(week);
  if (!window) return [];
  const r = await deps.fetch(`${pick.origin}/api/v1/games/${pick.appId}/scoring/leaderboard?from=${encodeURIComponent(window.from)}&to=${encodeURIComponent(window.to)}`, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`${pick.title}: HTTP ${r.status}`);
  return ((await r.json()) as { entries?: Entry[] }).entries ?? [];
}
/** The top 5 of a finale's seven hours. Throws when the board cannot be read. */
const winnersOf = async (deps: JackpotDeps, pick: FinalePick, week: NumberedWeek): Promise<Winner[]> => topFive(await boardOf(deps, pick, week), pick.artistWallet);

/** The week from the sources. Strict: a report or a board that cannot be read throws, so no week is ever kept with a hole in it. */
async function planOf(deps: JackpotDeps, week: NumberedWeek, opts: { strict: boolean; everyGame: boolean }): Promise<Plan> {
  const client = clientOf({ fetch: deps.fetch, token: deps.token });
  if (!client) throw new Error('no RARE_PROFILE_TOKEN');
  const usage = await usageOf(client, Date.parse(week.from), Math.min(Date.parse(week.to), deps.now() + 1));
  const credits = Object.fromEntries(Object.entries(usage.games).map(([id, g]) => [id, g.credits]));
  const games = await readGames(deps.games as GamesStore);
  const wanted = games.filter((g) => (credits[g.appId] ?? 0) > 0 || (opts.everyGame && g.status === 'live'));
  const bests = Object.fromEntries(await Promise.all(wanted.map(async (g): Promise<[string, Best | null]> => {
    try { return [g.appId, await bestOf(deps.fetch, g, week)]; } catch (error) { if (opts.strict) throw error; return [g.appId, null]; }
  })));
  const pick = opts.strict && deps.finale ? await readPick(deps, week.n) : null;   // a closed week carries its finale
  return buildPlan(week, credits, games, bests, opts.everyGame, pick ? { pick, winners: await winnersOf(deps, pick, week), prizeWei: FINALE_WEI } : undefined);
}

const keyOf = (n: number): string => `week-${n}.json`;
async function readWeek(deps: JackpotDeps, n: number): Promise<WeekRecord | null> {
  return JSON.parse((await deps.store.getText(keyOf(n))) ?? 'null') as WeekRecord | null;
}
const saveWeek = (deps: JackpotDeps, r: WeekRecord): Promise<void> => deps.store.set(keyOf(r.plan.n), JSON.stringify(r));
async function computeWeek(deps: JackpotDeps, week: NumberedWeek): Promise<WeekRecord> {
  const record: WeekRecord = { plan: await planOf(deps, week, { strict: true, everyGame: false }), status: 'due', computedAt: new Date(deps.now()).toISOString() };
  await saveWeek(deps, record);
  return record;
}

/** The finals launched by hand (cards/src/cycle.ts): launch-<n>.json, the latest number in launch-last.json. */
const launchKey = (n: number): string => `launch-${n}.json`;
async function readLaunch(deps: JackpotDeps, n: number): Promise<Launch | null> {
  return JSON.parse((await deps.store.getText(launchKey(n))) ?? 'null') as Launch | null;
}
async function lastLaunch(deps: JackpotDeps): Promise<Launch | null> {
  const n = Number(await deps.store.getText('launch-last.json')) || 0;
  return n > LEGACY_LAST ? readLaunch(deps, n) : null;
}
/** The number of the next final: after week 2 and the last launch, and past any week the old model kept on its own (the v4
 *  service kept weeks 3 and 4 as week-<n>.json, never paid: their plays are carried), so a final never reads another's record. */
async function nextNumber(deps: JackpotDeps): Promise<number> {
  let n = Math.max(LEGACY_LAST, Number(await deps.store.getText('launch-last.json')) || 0) + 1;
  while (await readWeek(deps, n)) n++;
  return n;
}
async function allLaunches(deps: JackpotDeps): Promise<Launch[]> {
  const last = Number(await deps.store.getText('launch-last.json')) || 0, out: Launch[] = [];
  for (let n = LEGACY_LAST + 1; n <= last; n++) { const l = await readLaunch(deps, n); if (l) out.push(l); }
  return out;
}
/** The close of week 2, the last of the old model (Friday 6 November 2026, 23:00 Lisbon): the first final carries from it. */
export const LEGACY_END = ((): number => { let w = numberedWeek(0); while (w.n < LEGACY_LAST) w = numberedWeek(Date.parse(w.to)); return Date.parse(w.to); })();
/** Where final n's carried plays start: the close of the final before it (a mint week between them is carried), else of week 2. */
async function sinceOf(deps: JackpotDeps, n: number): Promise<number> {
  for (let k = n - 1; k > LEGACY_LAST; k--) { const l = await readLaunch(deps, k); if (l && !isMint(l)) return Date.parse(l.to); }   // a mint week is carried over
  return LEGACY_END;
}
/** Every credit spent in the arcade's group in [since, to) (SuperRare's usage report); null without a token (a draft). */
async function spentSince(deps: JackpotDeps, since: number, to: number): Promise<number | null> {
  const client = clientOf({ fetch: deps.fetch, token: deps.token });
  if (!client) return null;
  return to > since ? (await usageOf(client, since, to)).total.credits : 0;
}
/** The plays of a final at `to`: its credits (its game, in its window) and the carried ones (every other credit spent since the
 *  last final closed, on any game). SuperRare's usage report; a draft is told. */
async function playsOf(deps: JackpotDeps, launch: Launch, to: number): Promise<{ credits: number; carried: number }> {
  const client = clientOf({ fetch: deps.fetch, token: deps.token });
  if (!client) { if (deps.plays) return deps.plays(launch); throw new Error('no RARE_PROFILE_TOKEN'); }
  const end = Math.min(to, Date.parse(launch.to)), from = Date.parse(launch.from), since = await sinceOf(deps, launch.n);
  const [all, credits] = await Promise.all([
    spentSince(deps, since, end),
    end > from ? usageOf(client, from, end).then((u) => u.games[launch.appId]?.credits ?? 0) : Promise.resolve(0),
  ]);
  return { credits, carried: Math.max(0, (all ?? 0) - credits) };
}
/** The board of a final's window (ten lines at most). Throws when it cannot be read. */
async function windowBoard(deps: JackpotDeps, launch: Launch): Promise<Entry[]> {
  const r = await deps.fetch(`${launch.origin}/api/v1/games/${launch.appId}/scoring/leaderboard?from=${encodeURIComponent(launch.from)}&to=${encodeURIComponent(launch.to)}`, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`${launch.title}: HTTP ${r.status}`);
  return ((await r.json()) as { entries?: Entry[] }).entries ?? [];
}
/** A final as it stands at `to` (its end once closed): plays, prize, winners. Throws when a source cannot be read. */
async function finalNow(deps: JackpotDeps, launch: Launch, to: number): Promise<{ credits: number; carried: number; prize: bigint; winners: Winner[] }> {
  const { credits, carried } = await playsOf(deps, launch, to), prize = prizeWei(BigInt(launch.baseWei), credits, carried);
  return { credits, carried, prize, winners: Date.parse(launch.from) <= to ? finalWinners(await windowBoard(deps, launch), launch.artistWallet, prize) : [] };
}
async function computeFinal(deps: JackpotDeps, launch: Launch): Promise<WeekRecord> {
  const { credits, carried, winners } = await finalNow(deps, launch, Date.parse(launch.to));
  const record: WeekRecord = { plan: finalPlan(launch, credits, carried, winners), status: 'due', computedAt: new Date(deps.now()).toISOString() };
  await saveWeek(deps, record);
  return record;
}

/** Every closed week and final, newest first: weeks 1 and 2 of the old model, then the finals launched; one that cannot be
 *  calculated yet says why. */
async function allWeeks(deps: JackpotDeps): Promise<(WeekRecord | { n: number; error: string })[]> {
  const now = deps.now(), why = (n: number, error: unknown): { n: number; error: string } => ({ n, error: error instanceof Error ? error.message.slice(0, 160) : 'unreadable' });
  const legacy = await Promise.all(closedWeeks(now).filter((w) => w.n <= LEGACY_LAST).map(async (w) => {
    try { return await readWeek(deps, w.n) ?? await computeWeek(deps, w); } catch (error) { return why(w.n, error); }
  }));
  const finals = await Promise.all((await allLaunches(deps)).filter((l) => !isMint(l) && Date.parse(l.to) <= now).map(async (l) => {
    try { return await readWeek(deps, l.n) ?? await computeFinal(deps, l); } catch (error) { return why(l.n, error); }
  }));
  return [...legacy, ...finals].reverse();
}

/** The scheduled pass: the closed weeks and finals, and the final so far (the last good earnings stay if the sources fail). */
export async function refreshJackpot(deps: JackpotDeps): Promise<void> {
  await allWeeks(deps);
  await writeEarnings(deps);
}
export type EarningsDoc = { updatedAt: string; final: { n: number; title: string; artist: string; from: string; to: string; plays: number; carried: number; carriedEth: string; prizeEth: string; artistEth: string; nfcEth: string; winners: FinaleRow[]; closed: boolean } | null };
/** The earnings document, from the sources, kept as earnings.json (a draft's store keeps nothing). */
export async function writeEarnings(deps: JackpotDeps): Promise<string> {
  const launch = (await allLaunches(deps)).filter((l) => !isMint(l)).at(-1) ?? null, now = deps.now();   // a mint week has no earnings
  let final: EarningsDoc['final'] = null;
  if (launch && Date.parse(launch.from) <= now) {
    const kept = await readWeek(deps, launch.n), plan = kept?.plan ?? finalPlan(launch, ...(await finalNow(deps, launch, now).then((f) => [f.credits, f.carried, f.winners] as const)));
    const wei = BigInt(plan.totalWei);
    final = { n: launch.n, title: launch.title, artist: launch.artist, from: launch.from, to: launch.to, plays: plan.credits, carried: plan.carried ?? 0, carriedEth: ethOf(BigInt(plan.carried ?? 0) * CREDIT_WEI), prizeEth: ethOf(plan.finale?.wei ?? launch.baseWei), artistEth: ethOf(wei * 25n / 100n), nfcEth: ethOf(wei - wei / 2n - wei * 25n / 100n), winners: rowsOf(plan.finale?.winners ?? []), closed: Date.parse(launch.to) <= now };
  }
  const body = JSON.stringify({ updatedAt: new Date(now).toISOString(), final } satisfies EarningsDoc);
  await deps.store.set('earnings.json', body);
  return body;
}

export async function handleEarnings(deps: JackpotDeps): Promise<Response> {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
  try {
    const body = await deps.store.getText('earnings.json') ?? await writeEarnings(deps);
    return new Response(body, { headers: { ...headers, 'Cache-Control': 'public, max-age=60', 'Netlify-CDN-Cache-Control': 'public, s-maxage=60' } });
  } catch {
    return new Response(JSON.stringify({ error: 'not ready' }), { status: 503, headers: { ...headers, 'Cache-Control': 'no-store' } });
  }
}

export type LiveGame = { slug: string; title: string; artist: string; origin: string };
/** The home's FINAL: before (the countdown), live (the top 3 now), after (the winners, until the next launch). */
export type LiveFinal = { mode: 'final' | 'mint'; n: number; from: string; to: string; game: LiveGame; bonus: string | null; space: string | null; winEth: string | null; plays: number; carried: number; top: FinaleRow[]; paid: boolean;
  /** a mint week: the avatars minted so far (the contract's totalSupply), null when it cannot be read or NFA_CONTRACT is unset */
  minted: number | null };
/** The last closed final's top 3 (our games show it as LAST WEEK'S WINNERS outside their own final, src/shell/app.ts). */
export type LastFinal = { n: number; title: string; top: FinaleRow[]; paid: boolean };
export type LiveDoc = { updatedAt: string; stage: Stage; final: LiveFinal | null; last: LastFinal | null; welcomeLeft: number };
export const WELCOME_CAP = 100;                                 // new wallets a week (cards/src/credits-service.ts)
export const welcomeKey = (n: number): string => `welcome-week-${n}.json`;

/** The last final of the old model (week 2, Dirty Signals Radio), as the home shows it until the first launch. */
async function legacyFinal(deps: JackpotDeps): Promise<LiveFinal | null> {
  const [record, pick] = await Promise.all([readWeek(deps, LEGACY_LAST), readPick(deps, LEGACY_LAST)]);
  if (!record?.plan.finale || !pick) return null;
  return { mode: 'final', minted: null, n: LEGACY_LAST, from: finaleWindow(record.plan)?.from ?? record.plan.from, to: record.plan.to, game: { slug: pick.slug, title: pick.title, artist: pick.artist, origin: pick.origin }, bonus: null, space: null,
    winEth: eth4(BigInt(record.plan.finale.wei)), plays: 0, carried: 0, top: rowsOf(record.plan.finale.winners).slice(0, 3), paid: record.status === 'paid' };
}

const lastOf = (f: LiveFinal): LastFinal => ({ n: f.n, title: f.game.title, top: f.top, paid: f.paid });
/** The newest closed final before launch n that is kept (week-<n>.json), else week 2's. */
async function closedBefore(deps: JackpotDeps, n: number): Promise<LastFinal | null> {
  for (let k = n - 1; k > LEGACY_LAST; k--) {
    const [l, r] = await Promise.all([readLaunch(deps, k), readWeek(deps, k)]);
    if (l && r?.plan.finale) return { n: k, title: l.title, top: rowsOf(r.plan.finale.winners).slice(0, 3), paid: r.status === 'paid' };
  }
  const legacy = await legacyFinal(deps);
  return legacy && lastOf(legacy);
}

/** The hub's document: the stage of the latest launch and its final, and the last closed final. */
async function readLive(deps: JackpotDeps): Promise<LiveDoc> {
  const now = deps.now(), week = numberedWeek(now), launch = await lastLaunch(deps);
  const welcomeLeft = Math.max(0, WELCOME_CAP - (Number(await deps.store.getText(welcomeKey(week.n))) || 0));
  const base = { updatedAt: new Date(now).toISOString(), welcomeLeft };
  if (!launch) { const last = await legacyFinal(deps); return { ...base, stage: last ? 'after' : 'none', final: last, last: last && lastOf(last) }; }
  const game = { slug: launch.slug, title: launch.title, artist: launch.artist, origin: launch.origin };
  if (isMint(launch)) {                                       // no prize, no board: the avatars minted
    return { ...base, stage: stageOf(now, launch), last: await closedBefore(deps, launch.n),
      final: { mode: 'mint', n: launch.n, from: launch.from, to: launch.to, game, bonus: launch.bonus ?? null, space: launch.space ?? null, winEth: null, plays: 0, carried: 0, top: [], paid: false, minted: await mintedNow(deps) } };
  }
  const stage = stageOf(now, launch), kept = stage === 'after' ? await readWeek(deps, launch.n) : null;
  let credits = 0, carried = 0, prize = BigInt(launch.baseWei), winners: Winner[] = [];
  if (kept?.plan.finale) { credits = kept.plan.credits; carried = kept.plan.carried ?? 0; prize = BigInt(kept.plan.finale.wei); winners = kept.plan.finale.winners; }
  else ({ credits, carried, prize, winners } = await finalNow(deps, launch, now));   // before its window too: the carried plays already count
  const final: LiveFinal = { mode: 'final', n: launch.n, from: launch.from, to: launch.to, game, bonus: launch.bonus ?? null,
    space: launch.space ?? null, winEth: eth4(prize), plays: credits, carried, top: rowsOf(winners).slice(0, 3), paid: kept?.status === 'paid', minted: null };
  return { ...base, stage, final, last: stage === 'after' ? lastOf(final) : await closedBefore(deps, launch.n) };
}

/** A mint week's counter: totalSupply() of NFA_CONTRACT on mainnet (a public RPC), kept a minute in the store; the last
 *  number read if the RPC fails; null without a contract. */
const TOTAL_SUPPLY = '0x18160ddd';
async function mintedNow(deps: JackpotDeps): Promise<number | null> {
  const contract = deps.mintContract?.trim().toLowerCase() ?? '';
  if (!/^0x[0-9a-f]{40}$/.test(contract)) return null;
  const kept = JSON.parse((await deps.store.getText('mint-supply.json')) ?? 'null') as { contract: string; at: number; supply: number } | null;
  const mine = kept?.contract === contract ? kept : null;
  if (mine && deps.now() - mine.at < 60_000) return mine.supply;
  try {
    const hex = await deps.rpc('eth_call', [{ to: contract, data: TOTAL_SUPPLY }, 'latest']);
    if (typeof hex !== 'string' || !/^0x[0-9a-f]{1,64}$/i.test(hex)) throw new Error('not a number');
    const supply = Number(BigInt(hex));
    await deps.store.set('mint-supply.json', JSON.stringify({ contract, at: deps.now(), supply }));
    return supply;
  } catch { return mine?.supply ?? null; }
}

/** GET /finale.json. The last good document if a source fails; nothing but an error if there is none. */
export async function handleFinale(deps: JackpotDeps): Promise<Response> {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' };
  try {
    const body = JSON.stringify(await readLive(deps));
    await deps.store.set('live.json', body);
    return new Response(body, { headers: { ...headers, 'Cache-Control': 'public, max-age=15', 'Netlify-CDN-Cache-Control': 'public, s-maxage=20' } });
  } catch {
    const last = await deps.store.getText('live.json').catch(() => null);
    if (last) return new Response(last, { headers: { ...headers, 'Cache-Control': 'public, max-age=15' } });
    return new Response(JSON.stringify({ error: 'not ready' }), { status: 503, headers: { ...headers, 'Cache-Control': 'no-store' } });
  }
}

/** The admin page's LAUNCH THE WEEK: the final on (or the last one), the games to pick from, the closed finals (their top 10 as
 *  CSV). launch-new starts one, only when none is on; launch-edit changes its bonus line and X space until it closes;
 *  launch-cancel removes it before it starts. */
async function adminLaunch(deps: JackpotDeps, body: Record<string, unknown>, admin: string): Promise<{ status: number; body: unknown }> {
  const now = deps.now(), games = await readGames(deps.games as GamesStore);
  let launch = await lastLaunch(deps);
  const on = launch && Date.parse(launch.to) > now ? launch : null;
  if (body.action === 'launch-new') {
    if (on) return { status: 409, body: { error: `Final ${on.n}, ${on.title}, is on until ${on.to}: one at a time.` } };
    const made = launchOf(body, games, await nextNumber(deps), now, admin);
    if ('error' in made) return { status: 400, body: made };
    await deps.store.set(launchKey(made.n), JSON.stringify(made));
    await deps.store.set('launch-last.json', String(made.n));
    launch = made;
  } else if (body.action === 'launch-edit' || body.action === 'launch-cancel') {
    if (!on || body.n !== on.n) return { status: 400, body: { error: 'No final on with that number.' } };
    if (body.action === 'launch-cancel') {
      if (now >= Date.parse(on.from)) return { status: 409, body: { error: 'This final has started: it cannot be cancelled.' } };
      await deps.store.set(launchKey(on.n), 'null');
      await deps.store.set('launch-last.json', String(on.n - 1));
      launch = await lastLaunch(deps);
    } else {
      const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
      const bonus = line(body.bonus, 120), space = line(body.space, 200);
      if (space && !SPACE.test(space)) return { status: 400, body: { error: 'The space: an X space link, https://x.com/i/spaces/…' } };
      const { bonus: _b, space: _s, ...rest } = on;
      launch = { ...rest, ...(bonus ? { bonus } : {}), ...(space ? { space: space.replace(/^https:\/\/twitter\.com/, 'https://x.com') } : {}) };
      await deps.store.set(launchKey(on.n), JSON.stringify(launch));
    }
  }
  const closed = [...(await legacyFinalRows(deps)), ...(await allLaunches(deps)).filter((l) => Date.parse(l.to) <= now).map((l) => ({ n: l.n, title: l.title, artist: l.artist, to: l.to, ...(isMint(l) ? { mode: 'mint' } : {}) }))].reverse();
  // no final on: the paid plays already waiting for the next one (null when the report cannot be read, or in a draft)
  const next = await nextNumber(deps);
  const waiting = launch && Date.parse(launch.to) > now ? null : await sinceOf(deps, next).then((since) => spentSince(deps, since, now)).catch(() => null);
  return { status: 200, body: { ok: true, launch: launch ? { ...launch, stage: stageOf(now, launch) } : null, waiting, offered: games.filter((g) => g.status === 'live').map((g) => ({ appId: g.appId, title: g.title, artist: g.artist.name || 'no artist yet' })), closed } };
}
async function legacyFinalRows(deps: JackpotDeps): Promise<{ n: number; title: string; artist: string; to: string }[]> {
  const pick = await readPick(deps, LEGACY_LAST), week = closedWeeks(deps.now()).find((w) => w.n === LEGACY_LAST);
  return pick && week ? [{ n: LEGACY_LAST, title: pick.title, artist: pick.artist, to: week.to }] : [];
}

/** A closed final's top 10 (rank, wallet, ENS, score) as CSV, for the coffees: week 2's or a launched one's. */
async function adminTop10(deps: JackpotDeps, n: unknown): Promise<{ status: number; body: unknown }> {
  const now = deps.now(), read = typeof n === 'number' && n > LEGACY_LAST ? await readLaunch(deps, n) : null, launch = read && !isMint(read) ? read : null;
  const week = n === LEGACY_LAST ? closedWeeks(now).find((w) => w.n === n) : undefined, pick = week ? await readPick(deps, LEGACY_LAST) : null;
  let rows: TopRow[], title: string;
  try {
    if (launch && Date.parse(launch.to) <= now) { rows = topTen(await windowBoard(deps, launch), launch.artistWallet ?? ''); title = launch.title; }
    else if (week && pick) { rows = topTen(await boardOf(deps, pick, week), pick.artistWallet); title = pick.title; }
    else return { status: 400, body: { error: 'No final closed with that number.' } };
  } catch { return { status: 502, body: { error: 'The final\'s board cannot be read right now: try again.' } }; }
  return { status: 200, body: { ok: true, n, title, rows, csv: csvOf(rows) } };
}

type Tx = { from?: string; to?: string; value?: string; input?: string };
type Receipt = { status?: string };
export type Payment = { state: 'unseen' | 'pending' | 'reverted' } | { state: 'wrong'; why: string } | { state: 'paid'; wall: string };

/** What the chain says of a hash, against the week's plan. */
export async function readPayment(deps: Pick<JackpotDeps, 'rpc'>, plan: Plan, hash: string): Promise<Payment> {
  const tx = await deps.rpc('eth_getTransactionByHash', [hash]) as Tx | null;
  if (!tx) return { state: 'unseen' };
  const receipt = await deps.rpc('eth_getTransactionReceipt', [hash]) as Receipt | null;
  if (!receipt) return { state: 'pending' };
  if (receipt.status !== '0x1') return { state: 'reverted' };
  if (tx.from?.toLowerCase() !== TREASURY) return { state: 'wrong', why: 'not sent by the treasury' };
  if (tx.to?.toLowerCase() !== DISPERSE) return { state: 'wrong', why: 'not a Disperse payment' };
  if (BigInt(tx.value ?? '0') !== BigInt(plan.sendWei)) return { state: 'wrong', why: 'the amount is not the week\'s' };
  let sent;
  try { sent = decodeDisperse(tx.input ?? ''); } catch { return { state: 'wrong', why: 'not a Disperse payment' }; }
  const rest = sent.map((l) => ({ wallet: l.wallet.toLowerCase(), wei: l.wei }));
  for (const line of plan.lines) {
    const i = rest.findIndex((l) => l.wallet === line.wallet && l.wei === BigInt(line.wei));
    if (i < 0) return { state: 'wrong', why: `${line.name} is missing or wrong` };
    rest.splice(i, 1);
  }
  if (BigInt(plan.wallWei) === 0n) return rest.length ? { state: 'wrong', why: 'it pays more than the final\'s lines' } : { state: 'paid', wall: '' };   // a final: no wall line
  const wall = rest[0];
  if (rest.length !== 1 || !wall || wall.wei !== BigInt(plan.wallWei)) return { state: 'wrong', why: 'the wall\'s line is missing or wrong' };
  return { state: 'paid', wall: wall.wallet };
}

/** MARK PAID: a week paid by hand, outside PAY. Each hash must be a mined, successful transaction; the amounts are the admin's. */
async function markManual(deps: JackpotDeps, record: WeekRecord, body: Record<string, unknown>, admin: string, done: () => Promise<{ status: number; body: unknown }>): Promise<{ status: number; body: unknown }> {
  if (record.status === 'sent') return { status: 409, body: { error: 'A PAY is on its way for this week: wait for it, or forget it first.' } };
  const hashes = [...new Set((Array.isArray(body.hashes) ? body.hashes : []).map((h) => String(h).trim().toLowerCase()).filter(Boolean))];
  if (!hashes.length || hashes.length > 20 || !hashes.every((h) => /^0x[0-9a-f]{64}$/.test(h))) return { status: 400, body: { error: 'hashes: 1 to 20, each 0x and 64 hex digits' } };
  for (const hash of hashes) {
    let receipt: Receipt | null;
    try { receipt = await deps.rpc('eth_getTransactionReceipt', [hash]) as Receipt | null; } catch { return { status: 502, body: { error: 'The chain cannot be read right now. Nothing changed: try again.' } }; }
    if (receipt?.status !== '0x1') return { status: 400, body: { error: `${hash.slice(0, 10)}…: ${receipt ? 'reverted' : 'not mined'}. Nothing changed.` } };
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
  await saveWeek(deps, { ...record, status: 'paid', manual: true, hashes, by: admin, paidAt: new Date(deps.now()).toISOString(), ...(note ? { note } : {}) });
  return done();
}

/** The admin page's jackpot actions. */
export async function adminJackpot(deps: JackpotDeps, body: Record<string, unknown>, admin: string): Promise<{ status: number; body: unknown }> {
  const done = async (): Promise<{ status: number; body: unknown }> => ({ status: 200, body: { ok: true, weeks: await allWeeks(deps), treasury: TREASURY, disperse: DISPERSE } });
  if (body.action === 'jackpot') return done();
  if (body.action === 'finale-top10') return adminTop10(deps, body.week);
  if (typeof body.action === 'string' && body.action.startsWith('launch')) return adminLaunch(deps, body, admin);
  const now = deps.now(), legacy = closedWeeks(now).find((w) => w.n === body.week && w.n <= LEGACY_LAST);
  const read = !legacy && typeof body.week === 'number' && body.week > LEGACY_LAST ? await readLaunch(deps, body.week) : null, launch = read && !isMint(read) ? read : null;
  if (!legacy && !(launch && Date.parse(launch.to) <= now)) return { status: 400, body: { error: 'no such closed week' } };
  const week = { n: body.week as number };
  const record = await readWeek(deps, week.n);
  if (body.action === 'jackpot-recompute') {
    if (record && record.status !== 'due') return { status: 409, body: { error: 'A payment went out for this week: it cannot be calculated again.' } };
    try { if (legacy) await computeWeek(deps, legacy); else await computeFinal(deps, launch as Launch); } catch (error) { return { status: 502, body: { error: `Not recalculated: ${error instanceof Error ? error.message : 'the sources failed'}` } }; }
    return done();
  }
  if (!record) return { status: 404, body: { error: 'This week has not been calculated yet.' } };
  if (record.status === 'paid') return { status: 409, body: { error: 'This week is already paid.' } };
  if (body.action === 'jackpot-manual') return markManual(deps, record, body, admin, done);
  const hash = body.action === 'jackpot-clear' ? record.hash ?? '' : typeof body.hash === 'string' ? body.hash.trim().toLowerCase() : '';
  if (!/^0x[0-9a-f]{64}$/.test(hash)) return { status: 400, body: { error: 'hash: 0x and 64 hex digits' } };
  const others = await Promise.all([...closedWeeks(now).filter((w) => w.n <= LEGACY_LAST).map((w) => w.n), ...(await allLaunches(deps)).map((l) => l.n)].filter((n) => n !== week.n).map((n) => readWeek(deps, n)));
  if (others.some((r) => r?.hash === hash || r?.hashes?.includes(hash))) return { status: 409, body: { error: 'This hash already paid another week.' } };
  let payment: Payment;
  try { payment = await readPayment(deps, record.plan, hash); } catch { return { status: 502, body: { error: 'The chain cannot be read right now. Nothing changed: try again.' } }; }
  if (body.action === 'jackpot-clear') {
    if (payment.state === 'pending' || payment.state === 'paid') return { status: 409, body: { error: 'This transaction is on its way or mined: it cannot be forgotten.' } };
    const { hash: _h, sentAt: _s, wall: _w, ...rest } = record;
    await saveWeek(deps, { ...rest, status: 'due', note: `${hash} forgotten by ${admin}` });
    return done();
  }
  if (payment.state === 'wrong') return { status: 400, body: { error: `Not this week's payment: ${payment.why}.` } };
  if (payment.state === 'reverted') {
    const { hash: _h, sentAt: _s, wall: _w, ...rest } = record;
    await saveWeek(deps, { ...rest, status: 'due', note: `${hash} reverted: nothing was paid` });
    return done();
  }
  const at = new Date(deps.now()).toISOString();
  await saveWeek(deps, payment.state === 'paid'
    ? { ...record, status: 'paid', hash, wall: payment.wall, by: admin, paidAt: at, sentAt: record.sentAt ?? at }
    : { ...record, status: 'sent', hash, by: admin, sentAt: record.sentAt ?? at });
  return done();
}
