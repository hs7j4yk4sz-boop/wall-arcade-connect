// THE CYCLE, from the hub v5 on: every game of the arcade is free; only the FINAL is paid. John starts each one by hand in the
// admin page (LAUNCH THE WEEK): the game, its window, NFC's prize (0.1 ETH by default), a bonus line and the X space. Nothing
// shows before he clicks. During the window a play of that game costs 1 credit (0.0001 ETH), and only those plays count:
//   50% of each to the prize, on top of NFC's: "WIN 0.1023 ETH", split over the top 5 as 40 / 25 / 15 / 12 / 8 %;
//   25% to the game's artist; 25% to NFC, which stays in the treasury.
// Every other paid play since the last final closed (any game, the game of the week before its window included) is carried:
// all of its credit goes to this final's prize, nothing to an artist, no pot. One payment a week: the final's.
// The artist is out of their own prizes. A place nobody took stays in the treasury. Once closed, the home shows the winners
// ("Paid Saturday") and "Next final: soon" until the next launch. Weeks 1 and 2 were the old weekly model (cards/src/jackpot.ts);
// the finals go on from n = 3, kept as week-<n>.json like them, so PAY and MARK PAID work the same. Everything here is pure.
import { WALLET, type Game } from './games.js';
import { CREDIT_WEI, ethOf, OUR_ARTIST, shortWallet, type PayLine, type Plan } from './jackpot.js';
import type { Entry, Winner } from './finale.js';
import { lisbonToUtc } from './week.js';

export const LEGACY_LAST = 2;                                    // the last week of the old model (Friday 6 November 2026)
export const BASE_WEI = 100_000_000_000_000_000n;                // NFC's prize by default: 0.1 ETH
export const WEIGHTS = [40n, 25n, 15n, 12n, 8n];                 // 1st to 5th, % of the prize
export const PLACES = WEIGHTS.length;
const HOUR_MS = 3_600_000;

export type Launch = {
  /** a MINT (Not Fungible Avatars): from its start to the end John picks, no prize, no top 5, no PAY; its paid plays are carried
   *  into the next final's prize */
  mode?: 'mint';
  n: number; appId: string; slug: string; title: string; origin: string; artist: string; artistWallet: string | null;
  from: string; to: string; baseWei: string; bonus?: string; space?: string; by: string; at: string;
};
export type Stage = 'none' | 'before' | 'live' | 'after';
export const isMint = (l: Pick<Launch, 'mode'> | null | undefined): boolean => l?.mode === 'mint';

/** The home's state for the latest launch: none before the first one, then before, live, and after until the next. */
export function stageOf(now: number, launch: Pick<Launch, 'from' | 'to'> | null): Stage {
  if (!launch) return 'none';
  if (now < Date.parse(launch.from)) return 'before';
  return now < Date.parse(launch.to) ? 'live' : 'after';
}

/** What the paid plays add: half of each credit of the final (0.00005 ETH), the whole of each carried one (0.0001 ETH). */
export const prizeWei = (baseWei: bigint, credits: number, carried = 0): bigint => baseWei + BigInt(credits) * CREDIT_WEI / 2n + BigInt(carried) * CREDIT_WEI;
/** "0.1023": the prize, four decimals, rounded down. */
export function eth4(wei: bigint): string {
  const units = wei / 100_000_000_000_000n;
  return `${units / 10_000n}.${String(units % 10_000n).padStart(4, '0')}`;
}

/** The top 5 wallets of the window's board, the artist out, each with its share of the prize. */
export function winnersOf(entries: Entry[], artistWallet: string | null, prize: bigint): Winner[] {
  return entries.filter((e) => e.player?.kind === 'wallet' && WALLET.test(e.player.id ?? '') && e.player.id?.toLowerCase() !== artistWallet?.toLowerCase())
    .slice(0, PLACES).map((e, i) => {
      const wallet = (e.player?.id as string).toLowerCase();
      return { rank: i + 1, wallet, name: e.player?.ensName || shortWallet(wallet), score: Number(e.score) || 0, wei: String(prize * (WEIGHTS[i] as bigint) / 100n) };
    });
}

/** The final's payment, in the shape of a week (cards/src/jackpot.ts), so the admin page's PAY reads it as one: the winners and
 *  the artist's 25% in the lines; NFC's 25% and any place nobody took stay in the treasury, and are said. */
export function finalPlan(launch: Launch, credits: number, carried: number, winners: Winner[]): Plan {
  const wei = BigInt(credits) * CREDIT_WEI, prize = prizeWei(BigInt(launch.baseWei), credits, carried), artistWei = wei * 25n / 100n, nfcWei = wei - wei / 2n - artistWei;
  const lines = new Map<string, PayLine>(), held: string[] = [];
  const pay = (wallet: string, amount: bigint, name: string, why: string): void => {
    if (amount <= 0n) return;
    const line = lines.get(wallet) ?? { wallet, wei: '0', name, for: [] };
    lines.set(wallet, { ...line, wei: String(BigInt(line.wei) + amount), for: [...line.for, why] });
  };
  for (const w of winners) pay(w.wallet, BigInt(w.wei), w.name, `Final, ${launch.title}: #${w.rank}`);
  const won = winners.reduce((sum, w) => sum + BigInt(w.wei), 0n);
  let heldWei = nfcWei;
  if (nfcWei > 0n) held.push(`NFC's 25%: ${ethOf(nfcWei)} ETH stays in the treasury`);
  if (prize > won) { heldWei += prize - won; held.push(`${PLACES - winners.length} place${PLACES - winners.length === 1 ? '' : 's'} with no winner: ${ethOf(prize - won)} ETH stays in the treasury`); }
  if (launch.artistWallet) pay(launch.artistWallet, artistWei, launch.artist, `${launch.title}: artist, 25% of the final`);
  else if (artistWei > 0n) { heldWei += artistWei; held.push(`${launch.title}: no artist wallet, ${ethOf(artistWei)} ETH stays in the treasury`); }
  const sent = [...lines.values()].reduce((sum, l) => sum + BigInt(l.wei), 0n);
  return {
    n: launch.n, from: launch.from, to: launch.to, credits, carried, totalWei: String(wei),
    games: [{ appId: launch.appId, slug: launch.slug, title: launch.title, credits, wei: String(wei), best: null, artist: launch.artist, artistWallet: launch.artistWallet, ours: !launch.artistWallet, bestWei: String(wei / 2n), artistWei: String(artistWei), wallWei: '0' }],
    lines: [...lines.values()], wallWei: '0', sendWei: String(sent), heldWei: String(heldWei), held,
    finale: { title: launch.title, artist: launch.artist, winners, wei: String(prize) },
  };
}

/** The admin's LAUNCH THE WEEK form, checked: the game (a live game of the arcade), the start in Lisbon time, the hours, the
 *  prize in ETH, the bonus line and the X space. An error says what is wrong; nothing is kept. */
export const SPACE = /^https:\/\/(?:x|twitter)\.com\/i\/spaces\/[A-Za-z0-9]{6,32}\/?$/;
export function launchOf(body: Record<string, unknown>, games: Game[], n: number, now: number, by: string): Launch | { error: string } {
  const game = games.find((g) => g.status === 'live' && g.appId === body.appId);
  if (!game) return { error: 'Pick a live game of the arcade.' };
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(body.date ?? '')), time = /^(\d{2}):(\d{2})$/.exec(String(body.time ?? ''));
  if (!day || !time || Number(time[1]) > 23 || Number(time[2]) > 59) return { error: 'The start: a date and a time, Lisbon time.' };
  const from = lisbonToUtc(Number(day[1]), Number(day[2]), Number(day[3]), Number(time[1])) + Number(time[2]) * 60_000;
  const mint = body.mode === 'mint';
  let to: number;
  if (mint) {                                                 // a mint runs until the day and hour John picks (Lisbon), up to 60 days
    const endDay = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(body.endDate ?? '')), endTime = /^(\d{2}):(\d{2})$/.exec(String(body.endTime ?? ''));
    if (!endDay || !endTime || Number(endTime[1]) > 23 || Number(endTime[2]) > 59) return { error: 'The end: a date and a time, Lisbon time.' };
    to = lisbonToUtc(Number(endDay[1]), Number(endDay[2]), Number(endDay[3]), Number(endTime[1])) + Number(endTime[2]) * 60_000;
    if (to - from < HOUR_MS || to - from > 60 * 24 * HOUR_MS) return { error: 'A mint lasts 1 hour to 60 days: the end after the start.' };
  } else {
    const hours = Number(body.hours ?? 7);
    if (!Number.isInteger(hours) || hours < 1 || hours > 48) return { error: 'The final lasts 1 to 48 hours.' };
    to = from + hours * HOUR_MS;
  }
  if (from <= now) return { error: 'The start must be in the future.' };
  const eth = mint ? '0' : String(body.prize ?? '0.1').trim();
  if (!/^\d{1,2}(\.\d{1,6})?$/.test(eth)) return { error: 'The prize: ETH, like 0.1.' };
  const [whole, fraction = ''] = eth.split('.');
  const baseWei = BigInt(whole as string) * 10n ** 18n + BigInt(fraction.padEnd(18, '0'));
  const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
  const bonus = line(body.bonus, 120), space = line(body.space, 200);
  if (space && !SPACE.test(space)) return { error: 'The space: an X space link, https://x.com/i/spaces/…' };
  const ours = game.artist.name === OUR_ARTIST || !game.payoutWallet;
  return {
    ...(mint ? { mode: 'mint' as const } : {}), n, appId: game.appId, slug: game.slug, title: game.title, origin: game.origin, artist: game.artist.name || 'no artist yet',
    artistWallet: ours ? null : (game.payoutWallet as string).toLowerCase(), from: new Date(from).toISOString(), to: new Date(to).toISOString(),
    baseWei: String(baseWei), ...(bonus ? { bonus } : {}), ...(space ? { space: space.replace(/^https:\/\/twitter\.com/, 'https://x.com') } : {}), by, at: new Date(now).toISOString(),
  };
}
