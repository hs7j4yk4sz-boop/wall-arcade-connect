/* The preview's ?demo=before|live|after|transition, and a MINT week's ?demo=mint-before|mint-live|mint-transition (Not Fungible
   Avatars: no prize, the avatars minted) (scripts/build-hub.ts --preview puts this file in the preview only; the real
   hub has no demo): made-up players, the prize running by itself during the live, nothing sent to the service. after: the
   final just closed, "Paid Saturday"; transition: days later, paid, "Next final: soon" until the next launch. Without ?demo=
   the preview shows the real state, read from the Netlify draft. */
(function () {
  var mode = new URLSearchParams(location.search).get('demo');
  var mint = /^mint-/.test(mode || ''), stage = mint ? mode.slice(5) : mode, minted = 1284;
  var demoing = ['before', 'live', 'after', 'transition'].indexOf(stage) >= 0, HOUR = 36e5, start = Date.now();
  var GAME = { slug: 'dirty-signals-radio', title: 'Dirty Signals Radio', artist: 'Bully Meow', origin: 'https://sy3mgnnh.srstudio.dev' };
  var BONUS = '+ a coffee NFT for the top 10', SPACE = 'https://x.com/i/spaces/1demoDEMOdemo';
  var names = ['player-one.eth', 'player-two.eth', '0x1234…abcd'], scores = [31240, 28615, 27102], plays = 46, carried = 37;
  function iso(t) { return new Date(t).toISOString(); }
  function win(final) { var units = 1000 + carried + (final ? Math.floor(plays * 5 / 10) : 0); return (units / 1e4).toFixed(4); }   // 0.1 ETH + 0.0001 a carried play + 0.00005 a play of the final, four decimals
  function mintDoc() {
    var friday = new Date(start), f;
    friday.setDate(friday.getDate() + ((5 - friday.getDay() + 7) % 7 || 7)); friday.setUTCHours(16, 0, 0, 0);
    var NFA = { slug: 'not-fungible-avatars', title: 'Not Fungible Avatars', artist: 'K4NCUN0', origin: 'https://9c9ew745.srstudio.dev' };
    if (stage === 'before') f = { from: iso(friday), to: iso(friday.getTime() + (27 * 24 + 7) * HOUR) };    // Friday 16:00 to the Thursday four weeks on, 23:00
    else if (stage === 'live') f = { from: iso(start - 30 * HOUR), to: '2026-12-24T23:00:00.000Z' };
    else f = { from: '2026-11-27T16:00:00.000Z', to: '2026-12-24T23:00:00.000Z' };               // as it will look once NFA's mint is over
    f.mode = 'mint'; f.n = 5; f.game = NFA; f.bonus = null; f.space = SPACE; f.winEth = null; f.plays = 0; f.carried = 0; f.top = []; f.paid = false; f.minted = stage === 'before' ? 0 : minted;
    return { updatedAt: iso(Date.now()), stage: stage === 'transition' ? 'after' : stage, final: f, last: null, welcomeLeft: 71 };
  }
  function doc() {
    if (mint) return mintDoc();
    var friday = new Date(start), f;
    friday.setDate(friday.getDate() + ((5 - friday.getDay() + 7) % 7 || 7)); friday.setUTCHours(16, 0, 0, 0);
    var top = names.map(function (name, i) { return { rank: i + 1, name: name, score: scores[i], eth: (Number(win(true)) * [0.4, 0.25, 0.15][i]).toFixed(5).replace(/0+$/, '') }; });
    if (mode === 'before') f = { from: iso(friday), to: iso(friday.getTime() + 7 * HOUR), top: [], plays: 0 };
    else if (mode === 'live') f = { from: iso(start - 4 * HOUR), to: iso(start + 3 * HOUR), top: top, plays: plays };
    else f = { from: iso(start - (mode === 'after' ? 12 : 80) * HOUR), to: iso(start - (mode === 'after' ? 5 : 73) * HOUR), top: top, plays: plays, paid: mode === 'transition' };
    f.n = 3; f.game = GAME; f.bonus = BONUS; f.space = SPACE; f.carried = carried; f.winEth = win(mode !== 'before'); f.paid = Boolean(f.paid);
    return { updatedAt: iso(Date.now()), stage: mode === 'transition' ? 'after' : mode, final: f, welcomeLeft: 71 };
  }
  var realFetch = window.fetch;
  window.fetch = function (url, options) {
    if (demoing && String(url).indexOf('/finale.json') >= 0) return Promise.resolve(new Response(JSON.stringify(doc()), { headers: { 'Content-Type': 'application/json' } }));
    return realFetch.call(window, url, options);
  };
  document.addEventListener('DOMContentLoaded', function () {
    var bar = document.createElement('div'), css = document.createElement('style');
    css.textContent = '.demo-bar{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;padding:8px 16px;background:#14161F;color:#FBF8EC;font:500 12px/1.4 "IBM Plex Mono",monospace}.demo-bar a{color:#FFF8A7}.demo-bar a.on{text-decoration:none;background:#FFF8A7;color:#14161F;padding:0 6px}';
    document.head.appendChild(css);
    bar.className = 'demo-bar';
    bar.appendChild(document.createTextNode(demoing ? 'PREVIEW · DEMO · fictitious data' : 'PREVIEW · real data from the draft'));
    [['before', '?demo=before'], ['live', '?demo=live'], ['after', '?demo=after'], ['transition', '?demo=transition'], ['mint-before', '?demo=mint-before'], ['mint-live', '?demo=mint-live'], ['mint-transition', '?demo=mint-transition'], ['real', location.pathname]].forEach(function (l) {
      var a = document.createElement('a'); a.href = l[1]; a.textContent = l[0];
      if (l[0] === mode || (l[0] === 'real' && !demoing)) a.className = 'on';
      bar.appendChild(a);
    });
    document.body.insertBefore(bar, document.body.firstChild);
    var claim = document.getElementById('welcomeClaim'), said = document.getElementById('welcomeSaid'), turn = 0;
    var answers = ['5 free entries are in your wallet, for the next final.', 'This wallet already has its 5 free entries.', 'This wallet has played here before: the 5 free entries are for new wallets. The people of the wall get 3 every week.', 'This week\'s 100 wallets are in. Come back next week.'];
    claim.addEventListener('click', function () { said.textContent = 'Preview, nothing granted: ' + answers[turn++ % answers.length]; });
    if (mint && stage === 'live') { (function count() { setTimeout(function () { minted += 1 + Math.floor(Math.random() * 3); drawLive(doc()); count(); }, 2500); })(); return; }
    if (mode !== 'live') return;
    (function run() {
      setTimeout(function () {
        plays += 1 + Math.floor(Math.random() * 2);
        var i = Math.floor(Math.random() * 3); scores[i] += 120 + Math.floor(Math.random() * 900);
        var order = scores.map(function (s, k) { return [s, names[k]]; }).sort(function (a, b) { return b[0] - a[0]; });
        scores = order.map(function (o) { return o[0]; }); names = order.map(function (o) { return o[1]; });
        drawLive(doc());
        run();
      }, 1500 + Math.random() * 1500);
    })();
  });
})();
