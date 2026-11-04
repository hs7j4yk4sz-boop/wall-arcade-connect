// GET /pot: no pot any more (the arcade is free; only the final is paid, cards/src/cycle.ts). The games built from the kit, ours
// and the artists', read it under their board and show "Jackpot … ETH" only when it holds an amount: answered without one, the
// line goes from every game at once, with no new version of the artists' games.
const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' };
export default async (): Promise<Response> => new Response(JSON.stringify({ pot: null }), { headers });

export const config = { path: '/pot' };
