// The hub's PEOPLE section, token-gated: ADD YOURSELF only for a player signed in with SuperRare Connect whose wallet
// holds a name of the wall (the card service's people.json, public). Bundled by scripts/build-hub.ts as people-gate.js.
// The Sprite Party capture link is never in the page: at the click on ADD YOURSELF the page sends its Connect session to
// the card service (POST /people/capture), which checks it with SuperRare and answers a link with a token signed for
// that wallet's name, valid 2 minutes. The link opens in the instant of the click (a window opened at once, sent to the
// link when it arrives); another click asks for a new token. Anyone else keeps "People of the wall only." and SIGN IN.
// Sign-in only: no game authorization, no payment on this page. Connect opens in a popup on the click.
// The page holds either part or both: people.html the PEOPLE section, the hub's (i) GET MY 5 FREE ENTRIES.
// GET MY 5 FREE ENTRIES: a new wallet signs in, the card service (POST /api/welcome) checks the session with
// SuperRare and grants its 5 credits, once.
import { ConnectPopupBlockedError, createSuperRareClient } from '@rareprotocol/connect';

const CARDS = 'https://wall-arcade-cards.netlify.app';
const CAPTURE = /^https:\/\/www\.spriteparty\.com\/p\/[A-Za-z0-9_-]+\/capture#handoff=[\w-]+\.[\w-]+\.[\w-]+$/;
type Person = { panel: number; name: string; wallet?: string; sprite: unknown };

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const out = $('gateOut'), inside = $('gateIn'), signIn = $<HTMLButtonElement>('signIn'), status = $('gateStatus');
const add = $<HTMLButtonElement>('addYourself'), myName = $('myName'), hint = $('gateHint');

const client = createSuperRareClient({ studioUrl: 'https://studio.superrare.com', apiUrl: 'https://api.superrare.com', connectUrl: 'https://connect.superrare.com' });
const hasPeople = Boolean(document.getElementById('people'));
const short = (a: string): string => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** The name a capture would go to (the wallet's first name without a character, else its first, as the card service picks),
 *  and the panels of the wallet's names that have one (people.html's DOWNLOAD MY SPRITE). */
async function nameOf(wallet: string): Promise<{ pick: Person | null; withSprite: number[] }> {
  const response = await fetch(`${CARDS}/people.json`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const list = await response.json() as Person[];
  const mine = Array.isArray(list) ? list.filter((p) => p && p.wallet === wallet && typeof p.name === 'string') : [];
  return { pick: mine.find((p) => !p.sprite) ?? mine[0] ?? null, withSprite: mine.filter((p) => p.sprite).map((p) => p.panel) };
}
/** people.html's own: draws the signed-in person's characters (an empty list hides them). */
const showMine = (panels: number[]): void => { (window as unknown as { showMine?: (p: number[]) => void }).showMine?.(panels); };

let shownFor: string | undefined | null = null;              // the wallet the section shows (undefined: signed out; null: to check)
let signingIn = false;                                       // SIGN IN is running: its line stays until the session arrives

/** Shows the section for whoever is signed in, once per wallet: a holder gets their name, the button and the instruction. */
async function render(): Promise<void> {
  const wallet = client.auth.getSession()?.address.toLowerCase();
  if (!hasPeople || wallet === shownFor) return;
  shownFor = wallet;
  inside.hidden = true; out.hidden = false; showMine([]);
  if (!wallet) { if (!signingIn) status.textContent = ''; return; }
  status.textContent = 'Checking your wallet…';
  try {
    const { pick: person, withSprite } = await nameOf(wallet);
    if (client.auth.getSession()?.address.toLowerCase() !== wallet) return;
    showMine(withSprite);
    if (!person) { status.textContent = `${short(wallet)} holds no name of the wall.`; return; }
    myName.textContent = person.name;
    hint.textContent = `Your character goes on ${person.name}. If Sprite Party asks for a Player name, type ${person.name}.`;
    out.hidden = true; inside.hidden = false; status.textContent = '';
  } catch {
    if (shownFor === wallet) shownFor = null;                // the next return to the page tries again
    status.textContent = 'Your wallet could not be checked. Try again in a minute.';
  }
}

// ADD YOURSELF: the window opens in the instant of the click (no popup blocker), then goes to the freshly signed link
if (hasPeople) add.addEventListener('click', async () => {
  const win = window.open('', '_blank');
  add.disabled = true; status.textContent = 'Opening Sprite Party…';
  try {
    const accessToken = await client.auth.getAccessToken();
    const response = await fetch(`${CARDS}/people/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accessToken }) });
    const data = await response.json().catch(() => ({})) as { url?: unknown; error?: unknown };
    if (!response.ok || typeof data.url !== 'string' || !CAPTURE.test(data.url)) {
      throw new Error(response.status === 401 ? 'Sign in again: your SuperRare session is not valid any more.' : typeof data.error === 'string' ? data.error : 'The link could not be made. Try again.');
    }
    if (win && !win.closed) { win.opener = null; win.location.href = data.url; } else window.location.href = data.url;
    status.textContent = '';
  } catch (error) {
    win?.close();
    status.textContent = error instanceof Error ? error.message : 'The link could not be made. Try again.';
  } finally {
    add.disabled = false;
  }
});

// prepared when the section comes into view, so the tap opens Connect at once (iOS keeps a blank window otherwise)
let prepared = false;
if (hasPeople) new IntersectionObserver((entries, observer) => {
  if (!entries.some((e) => e.isIntersecting) || prepared || client.auth.getSession()) return;
  prepared = true; observer.disconnect();
  void client.auth.prepareLogin().catch(() => { prepared = false; });
}).observe($('people'));

const claim = document.getElementById('welcomeClaim') as HTMLButtonElement | null, said = $('welcomeSaid');
const answers: Record<string, string> = {
  granted: '5 free entries are in your wallet, for the next final.', already: 'This wallet already has its 5 free entries.',
  known: 'This wallet has played here before: the 5 free entries are for new wallets. The people of the wall get 3 every week.', full: 'This week\'s 100 wallets are in. Come back next week.',
};
if (claim) claim.addEventListener('click', async () => {
  claim.disabled = true; said.textContent = 'SuperRare Connect is open in a popup.';
  let watch: ReturnType<typeof setInterval> | undefined;
  try {
    // login() ends after the session is saved, up to 20 s later (see SIGN IN): the session is what counts
    if (!client.auth.getSession()) await Promise.race([client.auth.login(), new Promise((signedIn) => { watch = setInterval(() => { if (client.auth.getSession()) signedIn(null); }, 500); })]);
    clearInterval(watch);
    if (!client.auth.getSession()) { said.textContent = 'Sign in to get your entries.'; return; }
    said.textContent = 'Adding your entries…';
    const accessToken = await client.auth.getAccessToken();
    const response = await fetch(`${CARDS}/api/welcome`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accessToken }) });
    const data = await response.json().catch(() => ({})) as { state?: string; error?: string };
    said.textContent = answers[data.state ?? ''] ?? data.error ?? 'The entries could not be added. Try again in a minute.';
    void render();
  } catch (error) {
    said.textContent = error instanceof ConnectPopupBlockedError ? 'Allow pop-ups for this page, then press the button again.' : 'Sign-in failed. Try again.';
  } finally { clearInterval(watch); claim.disabled = false; }
});

if (hasPeople) signIn.addEventListener('click', async () => {
  signIn.disabled = true; signingIn = true;
  status.textContent = 'SuperRare Connect is open in a popup.';
  // login() ends after the session is saved (it still fetches the profile, up to 20 s, and a phone may hold it in the
  // background): the section follows the session itself
  const watch = setInterval(() => void render(), 500);
  try {
    if (client.auth.getSession()) await client.auth.logout().catch(() => client.auth.clearSession());   // another wallet
    const result = await client.auth.login();
    if (result.status !== 'authenticated' && !client.auth.getSession()) status.textContent = `Sign-in ${result.status}.`;
  } catch (error) {
    if (!client.auth.getSession()) status.textContent = error instanceof ConnectPopupBlockedError ? 'Allow pop-ups for this page, then press SIGN IN again.' : 'Sign-in failed. Try again.';
  } finally {
    clearInterval(watch);
    signingIn = false; signIn.disabled = false;
    await render();
  }
});

// a sign-in that ended while this page was away (the popup, another tab, a phone's app switch): the session is read again on return
for (const type of ['focus', 'pageshow', 'storage']) window.addEventListener(type, () => void render());
document.addEventListener('visibilitychange', () => { if (!document.hidden) void render(); });
void render();
