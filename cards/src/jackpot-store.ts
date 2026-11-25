// The jackpot's store on Netlify Blobs (store "jackpot"): earnings.json, live.json, week-<n>.json and finale-<n>.json (cards/src/jackpot-service.ts).
import { getStore } from '@netlify/blobs';
import { FINALE_PUBLIC } from './finale.js';
import { gamesStore } from './games-store.js';
import type { JackpotDeps } from './jackpot-service.js';
import { RPCS } from './pot.js';

/** The first public RPC that answers; a null result is an answer (a transaction not seen yet). */
async function rpc(method: string, params: unknown[]): Promise<unknown> {
  let last: unknown = new Error('no RPC');
  for (const url of RPCS) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(5000) });
      const body = await r.json() as { result?: unknown; error?: unknown };
      if (r.ok && 'result' in body) return body.result;
      last = new Error(`${url}: no answer`);
    } catch (error) { last = error; }
  }
  throw last;
}

export function jackpotDeps(): JackpotDeps {
  const store = getStore({ name: 'jackpot', consistency: 'strong' });
  return {
    fetch, now: () => Date.now(), token: process.env.RARE_PROFILE_TOKEN || undefined, rpc, games: gamesStore(), finale: FINALE_PUBLIC, mintContract: process.env.NFA_CONTRACT || null,
    store: { getText: (key) => store.get(key, { type: 'text' }), set: async (key, value) => { await store.set(key, value); } },
  };
}

/** A Netlify draft's: Blobs are shared by every deploy, so a draft reads and never writes. RARE_PROFILE_TOKEN is production's only,
 *  so a draft counts no paid play of a final (its ?demo= shows them). */
export function draftDeps(): JackpotDeps {
  const deps = jackpotDeps();
  return { ...deps, token: undefined, finale: true, plays: async () => ({ credits: 0, carried: 0 }),
    store: { getText: async (key) => (key === 'live.json' ? null : deps.store.getText(key)), set: async () => undefined } };
}
