// The Netlify draft's DOWNLOAD and DOWNLOAD ALL SPRITES (cards/scripts/deploy-draft.sh): the real code on the real sprites,
// read only. Its other /people/* files come from production (the draft's _redirects).
import { handlePeople } from '../../src/people-service.js';
import { draftPeopleStore } from '../../src/people-store.js';

export default async (request: Request): Promise<Response> => handlePeople(request, { store: draftPeopleStore(), fetch, aliases: {}, now: () => Date.now() });

export const config = { path: ['/people/download/*', '/people/sprites-all.zip'] };
