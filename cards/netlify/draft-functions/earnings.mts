// The Netlify draft's /earnings.json (cards/scripts/deploy-draft.sh): the real calculation on the real sources, nothing written.
import { writeEarnings } from '../../src/jackpot-service.js';
import { draftDeps } from '../../src/jackpot-store.js';

export default async (): Promise<Response> => new Response(await writeEarnings(draftDeps()), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } });

export const config = { path: '/earnings.json' };
