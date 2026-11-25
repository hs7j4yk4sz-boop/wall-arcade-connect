// The admin page's LAUNCH THE WEEK (hub/admin-page.ts): John picks the game, the day and hour of its final (Lisbon time), how
// long it lasts, NFC's prize (0.1 ETH by default), a bonus line and the X space, then clicks. Nothing shows on the hub before.
// A final on: its bonus line and space change until it closes; CANCEL before it starts. Each closed final's top 10 downloads
// as CSV (the coffees). The card service decides (cards/src/jackpot-service.ts, cards/src/cycle.ts).
type Launch = { mode?: 'mint'; n: number; title: string; artist: string; from: string; to: string; baseWei: string; bonus?: string; space?: string; stage: 'before' | 'live' | 'after' };
type Offered = { appId: string; title: string; artist: string };
type Closed = { n: number; title: string; artist: string; to: string; mode?: 'mint' };
type Answer = { code: number; data: { launch?: Launch | null; waiting?: number | null; offered?: Offered[]; closed?: Closed[]; csv?: string; title?: string; rows?: unknown[]; error?: string } };
type Mount = { call(body: Record<string, unknown>): Promise<Answer>; el: <K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, string>, text?: string) => HTMLElementTagNameMap[K] };

const lisbon = (t: string, opts: Intl.DateTimeFormatOptions): string => new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/Lisbon', ...opts });
const when = (l: Launch): string => {
  const day = { weekday: 'short', day: 'numeric', month: 'short' } as const, sameDay = lisbon(l.from, day) === lisbon(l.to, day);   // a mint week ends days later
  return `${lisbon(l.from, { ...day, hour: '2-digit', minute: '2-digit' })} to ${lisbon(l.to, sameDay ? { hour: '2-digit', minute: '2-digit' } : { ...day, hour: '2-digit', minute: '2-digit' })} Lisbon`;
};
const eth = (wei: string): string => (Number(BigInt(wei) / 10n ** 12n) / 1e6).toString();
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const nextFriday = (): string => { const d = new Date(); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7)); return d.toISOString().slice(0, 10); };

export function mountLaunch({ call, el }: Mount): { load(): Promise<void> } {
  const box = document.getElementById('launchBody') as HTMLElement, note = document.getElementById('launchNote') as HTMLElement;
  const intro = note.textContent ?? '';
  const say = (text: string, bad = false): void => { note.textContent = text || intro; note.className = `note${bad ? ' bad' : ''}`; };
  const field = (label: string, input: HTMLElement): HTMLLabelElement => { const l = el('label', {}, label); l.append(input); return l; };
  const button = (text: string, onClick: () => void, cls = 'btn blue'): HTMLButtonElement => { const b = el('button', { class: cls, type: 'button' }, text); b.addEventListener('click', onClick); return b; };

  async function apply(body: Record<string, unknown>, done = ''): Promise<boolean> {
    const { code, data } = await call(body);
    if (code !== 200) { say(data.error ?? `The service answered ${code}.`, true); return false; }
    draw(data.launch ?? null, data.offered ?? [], data.closed ?? [], data.waiting ?? null);
    say(done);
    return true;
  }

  function form(offered: Offered[], waiting: number | null): HTMLElement {
    const card = el('form', { class: 'week launch', id: 'launchForm' });
    const game = el('select', { 'aria-label': 'The game of the week', name: 'appId' });
    game.append(el('option', { value: '' }, '— pick the game —'));
    for (const g of offered) game.append(el('option', { value: g.appId }, `${g.title} · ${g.artist}`));
    const date = el('input', { type: 'date', name: 'date', value: nextFriday() }), time = el('input', { type: 'time', name: 'time', value: '16:00' });
    const hours = el('input', { type: 'number', name: 'hours', value: '7', min: '1', max: '48' }), prize = el('input', { name: 'prize', value: '0.1', inputmode: 'decimal' });
    // FINAL (a prize, the top 5, PAY) or MINT (a week of a mint game: no prize, no top 5, no PAY; its plays carried into the next final)
    const modes = el('div', { class: 'modes', role: 'radiogroup', 'aria-label': 'The kind of week' });
    const radio = (value: string, label: string, checked: boolean): HTMLInputElement => {
      const input = el('input', { type: 'radio', name: 'mode', value, ...(checked ? { checked: '' } : {}) }), l = el('label', { class: 'mode' });
      l.append(input, document.createTextNode(` ${label}`)); modes.append(l); return input;
    };
    const asFinal = radio('final', 'Final: a prize, the top 5, PAY', true), asMint = radio('mint', 'Mint: a mint game until the end you pick, no prize', false);
    const bonus = el('input', { name: 'bonus', maxlength: '120', placeholder: '+ a coffee NFT for the top 10', autocomplete: 'off' });
    const space = el('input', { name: 'space', maxlength: '200', placeholder: 'https://x.com/i/spaces/…', autocomplete: 'off' });
    const go = el('button', { class: 'btn blue big', type: 'submit' }, 'LAUNCH THE WEEK');
    const dayLabel = field('Final: day', date), timeLabel = field('Final: start, Lisbon time', time), hoursLabel = field('Final: hours', hours), prizeLabel = field('NFC\'s prize, ETH', prize);
    // a mint runs until the day and hour picked (Lisbon), not a number of hours
    const endDate = el('input', { type: 'date', name: 'endDate' }), endTime = el('input', { type: 'time', name: 'endTime', value: '23:00' });
    const endDayLabel = field('Mint: last day', endDate), endTimeLabel = field('Mint: end, Lisbon time', endTime);
    endDayLabel.hidden = true; endTimeLabel.hidden = true;
    const finalMeta = 'Nothing shows on the hub before this click. During the final a play of its game costs 1 credit: half of it to the prize, 25% to the artist, 25% to NFC. Every other paid play since the last final adds its whole credit to the prize.';
    const mintMeta = 'Nothing shows on the hub before this click. A mint, from its start to its end (the hub says "Until Dec 24"): every run costs 1 credit and gives an avatar to mint (1 wei + gas, in the game). No prize, no top 5, no PAY: every paid play goes to the next final\'s prize. The hub counts the avatars minted when NFA_CONTRACT is set.';
    const meta = el('p', { class: 'meta' }, finalMeta);
    const setMode = (): void => {
      const mint = asMint.checked;
      (dayLabel.firstChild as Text).textContent = mint ? 'Mint: first day' : 'Final: day';
      (timeLabel.firstChild as Text).textContent = mint ? 'Mint: start, Lisbon time' : 'Final: start, Lisbon time';
      hoursLabel.hidden = mint; endDayLabel.hidden = !mint; endTimeLabel.hidden = !mint;
      prizeLabel.hidden = mint; meta.textContent = mint ? mintMeta : finalMeta;
      const waitingLine = card.querySelector<HTMLElement>('#launchWaiting');
      if (waitingLine) waitingLine.hidden = mint;               // those plays go to a final, not to a mint week
    };
    asFinal.addEventListener('change', setMode); asMint.addEventListener('change', setMode);
    card.append(el('h3', {}, 'Launch the week'), modes, field('The game', game), dayLabel, timeLabel, hoursLabel, endDayLabel, endTimeLabel,
      prizeLabel, field('Bonus line (optional)', bonus), field('X space (optional, can wait)', space), meta, go);
    if (waiting !== null) card.insertBefore(el('p', { class: 'meta', id: 'launchWaiting' }, `Paid plays since the last final: ${waiting}, +${(waiting / 1e4).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} ETH on this final's prize.`), go);
    card.addEventListener('submit', async (e) => {
      e.preventDefault();
      const picked = offered.find((g) => g.appId === game.value);
      if (!picked) { say('Pick the game.', true); return; }
      const mint = asMint.checked;
      if (mint && !endDate.value) { say('Pick the last day of the mint.', true); return; }
      if (!confirm(mint ? `Launch a MINT of ${picked.title} by ${picked.artist}: from ${date.value} at ${time.value} until ${endDate.value} at ${endTime.value} Lisbon, no prize, no PAY? The hub shows it at once.`
        : `Launch ${picked.title} by ${picked.artist}: final ${date.value} at ${time.value} Lisbon for ${hours.value} h, ${prize.value} ETH from NFC? The hub shows it at once.`)) return;
      go.disabled = true;
      await apply({ action: 'launch-new', mode: mint ? 'mint' : 'final', appId: game.value, date: date.value, time: time.value, ...(mint ? { endDate: endDate.value, endTime: endTime.value } : { hours: Number(hours.value), prize: prize.value }), bonus: bonus.value, space: space.value }, `${picked.title} is launched.`);
      go.disabled = false;
    });
    return card;
  }

  function current(l: Launch): HTMLElement {
    const card = el('div', { class: 'week', id: `launch-${l.n}` });
    const mint = l.mode === 'mint';
    card.append(el('h3', {}, `${mint ? 'Mint' : 'Final'} ${l.n}: ${l.title}`), el('p', { class: 'meta' }, `by ${l.artist} · ${when(l)} · ${mint ? 'no prize, its plays go to the next final' : `${eth(l.baseWei)} ETH from NFC`} · ${l.stage === 'live' ? 'LIVE NOW' : `on the hub, before its ${mint ? 'start' : 'final'}`}`));
    const bonus = el('input', { maxlength: '120', value: l.bonus ?? '', class: 'bonus', autocomplete: 'off' }), space = el('input', { maxlength: '200', value: l.space ?? '', placeholder: 'https://x.com/i/spaces/…', class: 'space', autocomplete: 'off' });
    const acts = el('div', { class: 'acts' });
    acts.append(button('Save', () => void apply({ action: 'launch-edit', n: l.n, bonus: bonus.value, space: space.value }, `Final ${l.n} saved.`)));
    if (l.stage === 'before') acts.append(button('Cancel this launch', () => { if (confirm(`Cancel final ${l.n}, ${l.title}? The hub goes back to "Next final: soon".`)) void apply({ action: 'launch-cancel', n: l.n }, 'Cancelled.'); }, 'btn'));
    card.append(field('Bonus line', bonus), field('X space', space), acts);
    return card;
  }

  function closed(c: Closed): HTMLElement {
    const card = el('div', { class: 'week', id: `final-${c.n}` });
    if (c.mode === 'mint') {                                   // a mint week: no board, nothing to download
      card.append(el('h3', {}, `Mint ${c.n}: ${c.title}`), el('p', { class: 'meta' }, `by ${c.artist} · closed ${lisbon(c.to, { dateStyle: 'medium' })}. No prize, no top 10: its plays went to the next final.`));
      return card;
    }
    const csv = button('Download the top 10 (CSV)', () => void download(c, csv));
    const acts = el('div', { class: 'acts' });
    acts.append(csv);
    card.append(el('h3', {}, `${c.n === 2 ? 'Week 2' : `Final ${c.n}`}: ${c.title}`), el('p', { class: 'meta' }, `by ${c.artist} · closed ${lisbon(c.to, { dateStyle: 'medium' })}. Rank, wallet, ENS and score of the final, the artist left out.`), acts);
    return card;
  }
  async function download(c: Closed, b: HTMLButtonElement): Promise<void> {
    b.disabled = true;
    const { code, data } = await call({ action: 'finale-top10', week: c.n });
    b.disabled = false;
    if (code !== 200 || typeof data.csv !== 'string') { say(data.error ?? `The service answered ${code}.`, true); return; }
    const a = el('a', { href: URL.createObjectURL(new Blob([data.csv], { type: 'text/csv;charset=utf-8' })), download: `final-${c.n}-${slug(data.title ?? 'top10')}-top10.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    say(`Final ${c.n}: ${data.rows?.length ?? 0} lines downloaded.`);
  }

  function draw(l: Launch | null, offered: Offered[], done: Closed[], waiting: number | null): void {
    const on = l && l.stage !== 'after' ? l : null;
    box.replaceChildren(on ? current(on) : form(offered, waiting), ...done.map(closed));
  }

  return { async load() { (document.getElementById('launchBox') as HTMLElement).hidden = false; say(''); await apply({ action: 'launch' }); } };
}
