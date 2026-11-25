# THE WALL ARCADE on SuperRare Connect

Arcade games played on the names of a real wall in Lisbon (550 panels, ON THE WALL by NFC Summit), running entirely
on SuperRare's plumbing: Connect sign-in, a shared credit group paid in ETH (50 plays for 0.005 ETH), server-run games whose score is computed by a
verifier the platform runs, and the server leaderboard.

| | URL |
| --- | --- |
| Hub (the games; `builders.html`: make a game on the wall, the kit; `assets.html`: THE WALL KIT, the wall's assets) | https://6972mvu4.srstudio.dev/ |
| UNBREAKABLE (the reference game of this repo) | https://7x2phv5j.srstudio.dev/ |
| FULL ROW (game #02: Block Blast rules, the names of the wall on the pieces) | https://yfq52eu3.srstudio.dev/ |

This repository started from SuperRare's public template, [superrare/studio-games-example](https://github.com/superrare/studio-games-example)
(MIT), on the published `@rareprotocol/connect@0.9.0-beta.0`.

## What comes from SuperRare's template, what is ours

| Part | Origin | Files |
| --- | --- | --- |
| Wallet-isolated storage, hosted-flow error mapping | **Template**, unchanged | `src/shell/account-storage.ts`, `src/shell/hosted-flow.ts` |
| Purchase / claim / recovery of credits | **Template**, adapted: our pack terms as one source of truth, a buy screen (`buyNow`), purchase history, refused-claim handling | `src/shell/credits.ts` |
| Paid start, consent, recovery, server-run socket (the state machine) | **Template** (`round.js`), logic unchanged; the game plugs in through an adapter and reports its state to the page instead of drawing buttons | `src/shell/paid-round.js`, `src/shell/saved-round.ts` |
| Public config schema | **Template**, adapted (`display: popup \| embed`, game ids, hub link) | `src/shell/config.ts` |
| Verifier envelope (`POST /v1`, strict JSON, version 1) | **Template** (`server-verifier.ts`), generalised to any engine | `src/verifiers/protocol.ts` |
| Build and packaging (esbuild, zip with `server-verifier.js` + `scoring-config.json`) | **Template**, adapted for several games and hashed assets | `scripts/package-game.ts`, `scripts/build.ts` |
| Game seam (`GameAdapter`, `Stage`) | **Ours** | `src/shell/adapter.ts` |
| One-screen page: bar, full-frame game, overlay (PLAY / PRACTICE / top 5 / end screen), wallet menu, buy screen, embedded Connect, boot guard | **Ours** (replaces the template's `main.ts` and page) | `src/shell/app.ts`, `src/index.html`, `src/shell/styles.css` |
| Practice mode (local, unrecorded) | **Ours** | `src/shell/practice.ts` |
| Game engine, verifier, canvas client | **Ours** | `src/games/unbreakable/`, `src/verifiers/unbreakable.ts`, `src/common/det.ts` |
| Wall data (names) and the Survivor hit feed of NFC's own backend | **Ours** | `src/shell/wall-data.ts`, `src/shell/hits.ts`, `src/generated/*`, `scripts/snapshot-wall.ts` |
| Hub page | **Ours** | `hub/`, `scripts/build-hub.ts` |
| Tests, coordinator stand-in, fake Connect SDK for walking the page | **Ours** | `tests/`, `src/dev/`, `scripts/dev-*.ts` |

## How a game is built: engine / verifier / client / config

Three pieces that must agree, plus the public config:

1. **Engine** (`src/games/<game>/engine.ts`): the rules as pure, deterministic functions
   `createRun(seed, config) · advance(state, serverTick) · applyInput(state, input, serverTick) · view · isFinished · score`.
   Integer maths only (`+ − × ÷`, `Math.sqrt`, `floor`, `abs`), seeded PRNG (`src/common/det.ts`), state that round-trips
   through JSON exactly, no clock, no network. The **same module** runs in the browser (prediction) and in the verifier.
2. **Verifier** (`src/verifiers/<game>.ts`): the engine behind the template's `POST /v1` protocol. Bundled as
   `server-verifier.js` in the archive; Studio runs it (Workers for Platforms, 10 ms CPU per call, 64 KiB state, 256 KB
   bundle, no outbound requests). The server owns time (50 ms ticks) and applies at most one ordered input per tick.
3. **Client** (`src/games/<game>/client.ts`): a `Stage` that draws the authoritative state (advanced locally between
   snapshots) and turns a gesture into **one ordered input** (`{action:'fire', angle}`). It never sends a score, a time or
   a state. The `GameAdapter` exported next to it gives PaidRound the schemas, the prediction and the practice rules.
4. **Config** (`deploy/<game>.config.json` → `config.json` in the archive): public identity and routing only
   (`appId`, `groupId`, origins, `display`, `game`, `hubUrl`). Never a key, token or treasury: payment terms come from
   Studio's quote. `scoring-config.json` (round length in ticks) comes from `scoringConfiguration()` in `src/shell/config.ts`.

`src/games/full-row/` is game #02, **FULL ROW**: a copy of the most common
Block Blast / 1010! rules (8×8 grid, three pieces in a tray, full rows and columns clear, combo, the run ends when no piece
fits; 8-minute server cap, LAST MINUTE shown only in its last minute). One input, `{action:'place', slot, x, y}`; the generator is a pure function of the run seed
(weights and the "one piece of 3 cells or fewer per trio" guarantee are in its `RULES`). The names of the wall are a client
skin over the pieces' draw index (`names.ts`), never seen by the engine. `scripts/calibrate-full-row.ts` plays a random and a
greedy bot through the built verifier.

Screens follow one rule: one job, one sentence and one blue button per screen; every explanation sits behind the (i)
of the bar ("How it works"). The entry is the title, one sentence, PLAY · 1 CREDIT, "Practice, free" and this week's
top 3; the wallet is the balance, the shortened address and BUY; "purchase help" holds the history and the recovery.
During a run the bar goes away (a discreet ← in a corner): the score, big, and the names only when something is
painted; the first full row of a FULL ROW run gets a short ROW PAINTED moment. After a run, both games show the card
itself (`src/share/end-screen.ts`, drawn in the page by the same `src/share/card-draw.ts` as the card service), POST ON
X in blue under it, then PLAY AGAIN in ink (the page passes its end figures through the optional `Stage.endStats`).
The leaderboard is THIS WEEK's everywhere (Friday 23:00 to Friday 23:00, Lisbon, one closing for every game; `src/shell/week.ts`), names are ENS
when the platform resolved one.

**POST ON X** (`src/share/post.ts`): one link to `x.com/intent/post` with the tweet written (X handles of the names
when known, the wall name otherwise, ≤ 280 characters) and a card link. The link is made by the **card service**
(`cards/`, its own Netlify site, https://wall-arcade-cards.netlify.app): `POST /api/cards` validates the card (names of
the wall only, integer scores, a player that is an ENS name or a shortened address; a leaderboard card's rows are read
from the platform's public leaderboard, never sent by the page), renders it server-side with the same drawing code
(`src/share/card-draw.ts`, @napi-rs/canvas, embedded Anton and IBM Plex Mono) and stores it in Netlify Blobs;
`/r/<id>` carries the og: / twitter: tags (summary_large_image, a 1200 × 630 preview with the whole card) and sends a
person on to the game; `/r/<id>.png` is the 1080 × 1080 card. Deploy: `cd cards && npm install && npm run deploy`;
tests: `cd cards && npm run assets && npm test`. No key in the repository (the Netlify CLI's own login).

`src/games/tap-the-name/` is a second, experimental game kept for reference only: it is **not** a supported game (in
live play its first answer was not counted by the platform, a cause not identified yet; see `docs/friction-with-the-template.md`).

UNBREAKABLE: a 180 Hz brick-breaker simulation, 9 steps per server tick, 3 minutes per run; `tests/unbreakable.test.ts`
replays the original browser game against the port when it is available on the machine (otherwise the test is skipped).

## Build, test, deploy

Requirements: Node.js 22+, npm (the lockfile is npm; pnpm is not needed), the `rare-profile` CLI **0.1.0-beta.4 or newer**
(`npm i -g @rareprotocol/rare-profile@beta`, or locally under `tools/`), a Studio creator account.

```sh
npm ci
npm run typecheck && npm test                    # engines, built verifiers, paid-round state machine, purchase guard
node --import tsx scripts/snapshot-wall.ts       # refresh the wall's names (the verifier has no network)
npm run build -- --config deploy/unbreakable.config.json --output dist/unbreakable.zip
npm run build:hub -- --output dist/hub.zip
rare-profile app update <app-id> --zip dist/unbreakable.zip --max-attempts 10000
```

* A server-scored archive needs `--max-attempts`: `app update` then registers the deployment's verifier version (Studio runs
  a conformance check) and creates its scoring event. **Every update supersedes the deployment and its event** (the
  leaderboard is kept: it spans deployments). Never run `app deploy` twice for a game: it allocates a new origin.
* The first deployment of a new game: `app deploy` a placeholder to get the origin, put that origin in the config, build,
  then `app update`; create or reuse a credit group (`rare-profile credit-group create …`) and attach the app
  (`credit-group add-game <group> --app <id> --origin <origin> --credits 1`). Details: the template's
  `docs/organizer-runbook.md`, and what differs today in `docs/friction-with-the-template.md`.
* The pack the client accepts is pinned in `src/shell/credits.ts` (`EXPECTED_PACK_PRICE_ATOMIC`, `EXPECTED_PACK_CREDITS`)
  and must equal the credit group's terms; `tests/credits-terms.test.ts` checks it against `deploy/credit-group.json`.
* Walk the whole page without a wallet: `node --import tsx scripts/dev-flow.ts <dir> [unbreakable|full-row]`, serve `<dir>`
  at its root (fake sign-in, quote, checkout, claim and coordinator; `?credits=N&signed=1&ticks=N&mismatch=1&address=0x…`).
  It proves the page, not SuperRare's side. On a phone: `node --import tsx scripts/dev-serve.ts <dir> --lan` serves it over
  HTTPS with a throwaway self-signed certificate (the paid flow needs a secure context) and prints the wifi address.

## The kit, and adding an artist's game

`docs/CONNECT-KIT.md` is what an artist pastes into their AI to make a new game for the arcade: how a Connect game works
(what not to touch, Practice, embedded Connect, the weekly leaderboard window, credits given by the organizer), the data of
the wall, the shared group id, the two commands that put a game online, SuperRare's developer guide
([`docs/creator-handoff.md`](https://github.com/superrare/studio-games-example/blob/main/docs/creator-handoff.md)) and what
to send back. The hub's builders page (`hub/builders.html`) copies this repository's link followed by that kit; the build
inlines it from the Markdown file, so the file is the only place to edit it.

An artist submits their game on the hub's SUBMIT YOUR GAME page (`hub/submit.html`, from the builders page's step 4):
they sign in with SuperRare Connect, and only a wallet that holds a name of the wall opens the form (game address, app
ID, title, one line, payout wallet, and the box: 1 credit per play, the credit line, one edition). The card service
(`POST /api/submit`, `cards/src/submit.ts`) asks SuperRare whose session it is, then checks, each green or red with its
remedy: the name on the wall; the address is an exact `https://<host>.srstudio.dev` that answers; its `config.json` has
the arcade's `groupId` and the same `appId`; no key, token or secret in it; `scoring-config.json` answers; the page
carries the credit line, linked; the leaderboard answers; the app is not submitted or attached already. All green: the
service attaches the app to the shared group at 1 credit per play (SuperRare's SDK, `creditGroups.addApp`, with the
`RARE_PROFILE_TOKEN` variable), records it in `games.json` as `pending`, captures its page at 1080 × 1080
(`netlify/functions/games-shot-background.mts`: Playwright and `@sparticuz/chromium`) and mails John (Resend, when the
`RESEND_API_KEY` and `NOTIFY_EMAIL` variables are set). Nothing reaches the hub without John's click (`AUTO_PUBLISH =
false` in `cards/src/games.ts`).

**Its clip, made on the Mac:** `npm run clip -- <slug>` (`scripts/clip-game.ts`). The local Chrome (WebGL on the
graphics card) plays the game's free practice as a stand-in (`cards/src/autoplay.ts`: the free entry, then the arrows,
Space, Enter, digits and taps inside the game; never a paid play, a sign-in or a link out) on a virtual clock, a picture
per frame; ffmpeg cuts the 10 s and the square where it moves most (`cards/src/clip.ts`): 720 × 720, 24 frames a second,
muted H.264, its poster. Both go to the card service's store (`clips/<slug>.mp4`, `.jpg`, served at
`/games/<slug>.mp4` with byte ranges, for Safari) and `games.json` points at it: the hub plays it within a minute, after
a hand-made clip of the hub (`hub/clips/<slug>.mp4`) if there is one, before the capture. If the clip fails, nothing
changes: the still capture stays (five minutes at most per game). USE THE STILL on the admin page sets a clip aside.

**Every night, without the Mac:** `.github/workflows/clips.yml` runs `npm run clips:night` at 02:30 UTC: every live game
with no clip (a hand-made clip counts, USE THE STILL is left alone), one after the other, Chrome in software rendering,
ten minutes at most each. No secret: the clip goes to `POST /api/clip` with the workflow's OIDC token, which the service
checks against GitHub's keys (`cards/src/clip-upload.ts`: this repository, main, this workflow). A failed clip changes
nothing, the still stays, and the next night tries again.

**THE FINALE:** each week from week 2, one artist's game has its last seven hours, Friday 16:00 to 23:00 Lisbon: 0.1 ETH from
NFC to the top 5 of those hours, 0.04 / 0.025 / 0.015 / 0.012 / 0.008 ETH, the artist out of their own prizes. The admin page picks the game
(`cards/src/finale.ts`), the hub's first block and its prizes counter read `/finale.json`, and the winners go out with the week
in PAY's one send, from the treasury, which must hold that 0.1 ETH. The admin's pick can carry one bonus line, shown under the
prizes ("+ 10 coffees by Bully Meow for the top 10"); once a finale has closed, the admin page downloads its top 10 (rank,
wallet, ENS, score) as CSV, the artist left out. The hub dates it in three cities ("FRI NOV 6 · 4PM LISBON · 8AM SF · 11AM NY").
`FINALE_PUBLIC` switches it all off: `/finale.json` without a finale, the hub with the plays alone, PAY without a finale; a draft
(`cards/scripts/deploy-draft.sh`) always shows it.

**THE FREE CREDITS** (`cards/src/credits-service.ts`): 3 to each wallet holding a name, every Friday as soon as the week closes at 23:00 Lisbon, 25 grants
per pass; 5 to a new wallet, once, from the hub's GET 5 FREE PLAYS, 100 wallets a week.

**A preview:** `cards/scripts/deploy-draft.sh [alias]` puts the hub on a Netlify draft of the card service, no `--prod`, no
`rare-profile`. Blobs are shared by every deploy of a site, so a draft holds only `cards/netlify/draft-functions` (read-only) and
no scheduled function. `?demo=before|live|after` and the admin page's stand-ins exist only in that build.

**JACKPOT, in the admin page:** every Friday at 23:00 Lisbon the card service calculates the week that closed, paid on Saturday
(`cards/src/jackpot.ts`, the scheduled pass of `netlify/functions/jackpot-refresh.mts` every 15 minutes, kept as
`week-<n>.json` in the store "jackpot"): by game, the credits played (SuperRare's usage report) × 0.0001 ETH, a pack
divided by 50; 50% to the week's best score, 40% to the artist (`payoutWallet` of games.json; our own games: to the
wall), 10% to the wall. Credits not played stay in the treasury, and so does a share with nowhere to go (no score, no
artist wallet: the week says so). PAY builds one Disperse call (`0xD152f549545093347A162Dce210e7293f1452150`,
`cards/src/disperse.ts`) for the wallet in the browser, with a line for the wall's NFC address typed there. It is live
only for the treasury, on mainnet, with a balance that covers the week. No key on the service: the treasury signs. The
hash is recorded at once, so a send on its way cannot be doubled, and the service marks the week paid only from the
chain: a mined transaction from the treasury to Disperse with exactly the week's lines plus the wall's. MARK PAID (manual)
records a week paid by hand with its hashes, each mined and successful; PAY is then off for it. Week 1 was paid by hand
on 31 October and never offers PAY. The admin wallets
are `ADMINS` in `cards/src/submit-netlify.ts` (johnkarp.eth and the treasury), and `ADMIN_WALLET` adds others.

**Earnings, in public:** `earnings.html` on the hub, linked from the JACKPOT band and the builders page, reads
`/earnings.json` on the card service: the week so far, by game, the credits played, the artist's share and the best
score's share if the week ended now. The same calculation as PAY (`cards/src/jackpot.ts`), read again every 15 minutes;
names and amounts, no wallet.

John plays it at its address, then opens `admin.html` on the hub (linked from no page; the card service answers only to
a wallet of its `ADMIN_WALLET` variable, comma-separated): PUT IT ON THE HUB (last column, NEW), HIDE, ↑ ↓ for the order
of the columns, EDIT, ATTACH again if the group refused it, a new capture. ADD A GAME, for a game sent by DM: the name on
the wall (or its panel number), the address, the app ID; the same eight checks; all green, the same as a submission
(attached, `pending`, captured, the 40% to the wallet holding that name), no mail. Its title is its page's, its line is
given with EDIT before PUT IT ON THE HUB.

**One list: `games.json`** (`GET https://wall-arcade-cards.netlify.app/games.json`, public, store "games" on Netlify
Blobs; seeded from `cards/games/seed.json`). The hub draws its columns and its boards from it (at build, and again live:
no new build to add a game; a game's 10 s clip is `hub/clips/<slug>.mp4` with its poster `hub/shots/<slug>.jpg` when we
make one, its capture otherwise); `/stats` names the games with it; the card service lets in their pages and their games
with it (`cards/src/group.ts`); the table below is printed from it (`npx tsx scripts/readme-games.ts`).

By hand, still: John's test play, the click, a better clip when the stand-in's isn't good enough, and the week's payment to
the wallets below.
To attach an app outside the form and the admin page (then add it to `games.json`):

```sh
rare-profile credit-group add-game 60faaf46-ba4b-460c-a82a-adb852371a94 --app <ARTIST_APP_ID> --origin https://<artist-host>.srstudio.dev --credits 1
```

(CLI 0.1.0 applies `add-game` but may report "Unexpected response shape" because the API no longer returns
`creditCost`: check the group afterwards before retrying.)

### The artists' games

Attached to the shared group at 1 credit per play. The 40% of the jackpot that goes to the artists each week is paid
to the wallet below (from `games.json`; for THE MORNING BREW, the wallet holding K4NCUN0 unless the artist gives
another).

<!-- games:start -->
| Game | Artist (name on the wall, panel) | App ID | Origin | 40% paid to | Attached | On the hub |
|---|---|---|---|---|---|---|
| Dirty Signals Radio | Bully Meow (BULLY-MEOW, panel 18) | `8617e311-f5d4-4e04-9010-19298f2ff9a0` | https://sy3mgnnh.srstudio.dev | `0x14076eFC88Ca7D53594500261AdA8185033e6D5B` | 27 Oct 2026 | 28 Oct 2026, column 3 |
| THE MORNING BREW | osaykancuno (K4NCUN0, panel 33) | `1c10c96c-bf88-471c-88af-7f23a992a7ea` | https://k6ag9vxz.srstudio.dev | `0x41b199A5194c58b29559A482E919331E1c8EEF85` | 28 Oct 2026 | 28 Oct 2026, column 4 |
| WALL KART | to confirm | `5444a563-cba8-418c-9add-f367140c9511` | https://wxrb8y3y.srstudio.dev | — | 28 Oct 2026 | pending |
| WALL TAGGER 2000 | Nissla (NISSLA, panel 40) | `d321d819-33a3-4c80-8f29-a68983287e33` | https://92hxxw5w.srstudio.dev | `0x92fab452e2f14c7730f79031906e06326c916946` | 28 Oct 2026 | pending |
<!-- games:end -->

## The people of the wall: walking sprites

Every person of the wall has a walking sprite. Use them.

People of the wall make a pixel character in 30 seconds at Sprite Party (event "PEOPLE OF THE WALL"), typing their
name as painted on the wall. The way in is token-gated: the hub's PEOPLE section (`hub/people-gate.ts`) shows ADD
YOURSELF only to a player signed in with Connect whose wallet holds a name of the wall, and the games' band and end link
only to such a holder. The capture link is in no page: at the click, the page sends its Connect session to the card
service (`POST /people/capture { accessToken }`, checked with SuperRare as for `/api/submit`), which answers
`https://www.spriteparty.com/p/sp_Fr4EW5t7XNjm0E_q/capture#handoff=<JWT>` for the wallet's first name without a character;
the token lives 2 minutes (just to open the link; the capture then lasts an hour), a new click makes a new one. A sprite
made through that link carries `ref`, `recipientWallet` and `partnerIssuer`: with our issuer, it belongs to panel `ref` if
that wallet holds it, else to no panel. Any other sprite belongs to the panel whose name matches its Player name; one that
matches none stays out of people.json. The card service mirrors each sheet and matches it to its panel
(`cards/src/people.ts`, `cards/people/aliases.json` for the rest):

- `GET https://wall-arcade-cards.netlify.app/people.json` (public, no key, CORS *, refreshed every 5 minutes): one object
  per name painted on the wall, `{ panel, name, handle, wallet?, sprite: { id, url, cols: 4, rows: 4, frame: 48 } | null, updatedAt }`.
- `GET https://wall-arcade-cards.netlify.app/people/all.json` (same terms), for the hub's PEOPLE grid only, for now:
  every sprite of the Sprite Party event, newest first, `{ name, panel, guest, partyName, sprite }`; one matched to a
  name of the wall carries that name and its panel, any other is a guest under its Sprite Party name, with no panel
  (panel null). The hub counts them as "N characters · M on the wall". Display only: matching, aliases and the games
  still go by people.json.
- `GET https://wall-arcade-cards.netlify.app/.well-known/jwks.json` (public, CORS *, cached 5 minutes): the RS256 key
  (kid `potw-2026-10`) Sprite Party checks our capture tokens with. `signCaptureToken({ wallet, panel, name })`
  (`cards/src/capture-link.ts`) issues them in Sprite Party's partner-capture format: header `{ alg: RS256, typ: JWT,
  kid: potw-2026-10 }`; claims `iss` `https://wall-arcade-cards.netlify.app`, `aud` `spriteparty-partner-capture`, `party`
  `sp_Fr4EW5t7XNjm0E_q`, `recipient_wallet` and `sub` (the address, lowercase), `ref` (the panel, a string), `name` (as
  painted), `iat`, `exp` (iat + 120), `jti` (a random UUID). The private key is only the Netlify secret
  `SPRITE_JWT_PRIVATE_KEY` (production, functions); the JWKS is derived from it.
- A sheet is a PNG of 192 × 192, transparent, 4 × 4 frames of 48 px: row = direction (0 up, 1 right, 2 down, facing
  you, 3 left), column = step (4 steps, 130 ms each). `/people/sprites.zip` holds them all.
- In the games (`src/shell/people.ts`, `src/share/sprite.ts`, display only): FULL ROW's ROW PAINTED shows the row's
  people walking and its card carries their sprites (resolved by the card service, never sent by the page);
  UNBREAKABLE shows the signed-in player's character where the dragon stands; a holder without a character gets a band
  and a "Make your character →" link.

The hub's `assets.html`, THE WALL KIT, gathers what an artist can use: people.json, the sprites, the names, the palette,
the fonts, the dragon, and a 20-line example that walks a sprite on a canvas (`hub/kit/walk-a-sprite.html`).

## A mint week (LAUNCH THE WEEK, mode MINT)

Next to a final, LAUNCH THE WEEK can start a MINT of one game (Not Fungible Avatars by K4NCUN0), from its start to the day
and hour John picks (Lisbon, up to 60 days; NFA: Friday 27 November 16:00 to Thursday 24 December 23:00), no prize, no top 5,
no PAY. Every run costs 1 credit and gives an avatar to mint in the game (1 wei + gas, paid by the player).
Its paid plays, like every play outside a final, go whole into the next final's prize. The home: BEFORE (THIS FRIDAY · LIVE
ON X, MINT YOUR AVATAR, when it starts in the visitor's time), LIVE (● LIVE, "X / 10,000 minted", "Until Dec 24", PLAY · 1 CREDIT, "1 run =
1 avatar. You only pay gas."), then MINTED UNTIL DEC 24 with "X avatars minted" and "Next final: soon". No ETH amount anywhere. The
counter is the contract's `totalSupply()` read by a public RPC, kept a minute; the contract is the Netlify variable
`NFA_CONTRACT` (no counter while it is unset). Mint weeks take a launch number, are never in PAY or earnings, and a final
carries from the close of the final before it, across a mint week. `cards/src/cycle.ts`, `cards/src/jackpot-service.ts`.

## The sprites to keep

`people.html`: DOWNLOAD under each character gives the GIF (walking towards us, 192 px, transparent) or the PNG sheet, named
`NNN-NAME` (panel on 3 digits, the name of the wall; a guest `guest-NAME`): `GET /people/download/<id>.gif|.png` on the card
service. A signed-in holder sees their own first, DOWNLOAD MY SPRITE. The admin page's DOWNLOAD ALL SPRITES serves
`/people/sprites-all.zip`: each name's PNG and GIF, the guests in `guests/`, `people-of-the-wall.csv` (panel, name, X
handle, wallet, as `people.json` already says) and `people-of-the-wall-walking.gif`, everyone walking in step. The GIFs are
made by `cards/src/gif.ts` and `cards/src/sprite-gif.ts` (no dependency); the zip is rebuilt by the 5-minute refresh when a
character changes. The preview: `people.html?me=<panel>` shows that panel's character as a signed-in holder's.

## The cycle (hub v5, after week 2)

Every game of the arcade is free; only the FINAL is paid. John starts each week by hand in the admin page, LAUNCH THE WEEK:
the game, the day and hour of its final (Lisbon time), its length (7 h by default), NFC's prize (0.1 ETH by default), a bonus
line and the X space. Nothing shows on the hub before the click. During the final a play of that game costs 1 credit; only
those plays count, and the board of the window gives the top 5. The prize shown live is NFC's plus 50% of each paid play
("WIN 0.1023 ETH"), split 40 / 25 / 15 / 12 / 8 % over the top 5, the artist out; 25% to the game's artist, 25% to NFC (it
stays in the treasury). Every other paid play since the last final closed (any game, the game of the week before its window
included) is carried: its whole credit goes to this final's prize, nothing to an artist, no pot. One payment a week, the
final's; earnings shows only the final. The first final carries from the close of week 2. The closed final is kept as `week-<n>.json` (n from 3), so PAY and MARK PAID work as for weeks 1 and
2, with no wall line. The home: BEFORE (the countdown), LIVE (the top 3, PLAY · 1 CREDIT), then the last final's winners and
"Next final: soon" until the next launch. `cards/src/cycle.ts`, `cards/src/jackpot-service.ts`, `hub/admin-launch.ts`.
`/pot` answers no amount, so the "Jackpot … ETH" line leaves every game built from the kit; ours show "This week's final: … →".
Our games offer the paid run only while their own final is live (else practice alone, "Free to play. Only the final counts.");
`?practice` opens them on practice first, and the hub links them so. The artists' games keep their own buttons.
Their board: during their own final, the final's window, live ("Top 3 · live final", read again every 30 s); outside it,
LAST WEEK'S WINNERS, the last closed final's top 3 with their prizes (`last` in `/finale.json`); this week's board only if
the service cannot be read.

## The jackpot and the split (weeks 1 and 2)

Every paid play goes straight into the jackpot. Every Friday at 23:00 Lisbon the week closes, and on Saturday it's split: half to the best score on each game, 40% to the artists who made the games (their payout wallets: [The artists' games](#the-artists-games)), 10% to the wall. It is stated once in each place a player or an artist reads it: the games' (i) and the kit. It replaces the original 50/35/15 split.

The jackpot shown is the treasury wallet's balance (0xb6ede0158e1792ed25e1367edeec05a824d7c9ad), live: the card
service's own `GET https://wall-arcade-cards.netlify.app/pot` (`cards/src/pot.ts`) reads it by a public RPC and answers
`{ pot }` (ETH, 4 decimals), cached 60 s; if no RPC answers, the last amount served. The hub's jackpot line (under its title) and
the line "Jackpot … ETH" on the games' entry screen read it. The former arcade's `/pot` (otw-arcade) is not read any more.

## Required credit line

Every game built from this project or the kit shows, visibly in the game, linked to the wall:

> **A REMIX THE WALL EXPERIMENT · NFC SUMMIT 2027 · LISBON** — link to https://onthewall.nfcsummit.com

and keeps SuperRare's MIT notice for the template-derived code (`LICENSE`, `NOTICE`).

## Not in this repository

No credential of any kind: the CLI's token lives in `~/.rare-profile/config.json`, never here. No deployment records with
account identifiers (kept privately by the organizer). The NFC backend (`otw-arcade`, wall names and Survivor feed) is a
separate project; this repo only reads its public `GET /positions` and posts best-effort `POST /hits`.

## License

See `LICENSE` (SuperRare's MIT license for the template-derived code) and `NOTICE` (attribution and the license of the
NFC parts).

## The teaser

`comms/teaser/` holds THE WALL ARCADE's launch teaser (37 s: the opening with the two logos, the title, five sequences of
a card and then a clip, the wall's photo or nothing, the end card) in 16:9, 9:16 and 1:1, its stills and `holders.png`. `scripts/teaser-capture.ts` records the clips (the
game stages on the test bench, the entry screen with the fake Connect SDK, the player page), `scripts/teaser.ts`
draws the pixel world (8 tones, `comms/teaser/palette.json`), the cards, the photo's push-in and the music (Korobeiniki,
synthesized) and encodes the films; texts and sources are in `comms/teaser/teaser.config.json`.

