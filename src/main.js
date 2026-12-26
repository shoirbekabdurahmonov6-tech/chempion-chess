// Start-up: builds the screen and connects its uses (play, live analysis, watching, review).
import { settings } from './storage/settings.js';
import { setLanguage, t } from './i18n/index.js';
import { applyTheme } from './themes/registry.js';
import { registerOffline } from './platform.js';
import { Board } from './ui/board.js';
import { EvalBar } from './ui/evalbar.js';
import { PlayerBar } from './ui/playerbar.js';
import { sound } from './ui/sound.js';
import { h, toast } from './ui/dom.js';
import { PlayController } from './app/play.js';
import { ReviewController } from './app/review.js';
import { LiveController } from './app/live.js';
import { WatchController } from './app/watch.js';
import { WhatIfController } from './app/branch.js';
import { openMenu, openNewGame, openSettings, openGameOver } from './app/dialogs.js';
import { openDesigns } from './app/designs.js';
import { openOnline, openAudience, rejoin, watch, arrive } from './app/online.js';

const $ = id => document.getElementById(id);
setLanguage(settings.get('lang'));

const ui = { board: new Board($('board')), evalBar: new EvalBar($('eval')), top: new PlayerBar($('top')), bottom: new PlayerBar($('bottom')), panel: $('panel') };

for (const [sel, text] of [['.files', 'ABCDEFGH'], ['.ranks', '87654321']]) for (const el of document.querySelectorAll(sel)) el.append(...[...text].map(c => h('span', {}, c)));

const app = {
  async applyTheme() {
    const { look } = await applyTheme(settings.get('theme'), settings.get('pieces'));
    app.play.subtitle.textContent = look.name;
  },
  openMenu: () => openMenu(app), openNewGame: () => openNewGame(app), openSettings, openDesigns: () => openDesigns(app),
  openOnline: () => openOnline(app), openAudience: () => openAudience(app), rejoin: (code, session) => rejoin(app, code, session),
  gameOver: s => openGameOver(app, s),
  leave() { app.play.deactivate(); app.reviewer.close(); app.whatif.close(); app.live.close(); app.watcher.close(); returnTo = null; },
  newGame(o) { app.leave(); app.play.start(o); },
  /** Another use of the board. An unfinished game against a person would be lost, so that is asked first. */
  async instead(open) {
    const { fair } = app.play;
    if (!await app.play.mayLeave(true)) return;
    if (fair) app.play.leaveRoom();
    app.leave();
    open();
  },
  /** `from`: where its close button leads, if not to the game on the board. */
  review: (game, from = null) => app.instead(() => { returnTo = from; app.reviewer.open(game); }),
  openLive: () => app.instead(() => app.live.open()),
  /** Looks at a game between two people elsewhere. */
  watch: code => watch(app, code),
  showEval(on) { if (on === evalAllowed) return; evalAllowed = on; applySettings(); },
  back() {
    const to = returnTo;
    app.leave();
    if (to) to(); else app.play.session.over ? app.play.activate() : app.play.load(app.play.session);
  },
  get mode() { return [app.live, app.watcher, app.whatif, app.reviewer].find(m => m.active) ?? app.play; },
};
let returnTo = null;
let evalAllowed = true;           // not while a game against a person is on
app.play = new PlayController(ui, app);
app.reviewer = new ReviewController(ui, app);
app.whatif = new WhatIfController(ui, app);
app.live = new LiveController(ui, app);
app.watcher = new WatchController(ui, app);

function applySettings() {
  sound.enabled = settings.get('sound');
  document.documentElement.classList.toggle('no-eval', !settings.get('evalBar') || !evalAllowed);
  document.documentElement.classList.toggle('no-coords', !settings.get('coords'));
}
settings.on('change', applySettings);
applySettings();

document.addEventListener('keydown', e => {
  if (e.target.closest?.('input,textarea,dialog')) return;
  const { mode } = app;
  if (e.key === ' ' && mode === app.reviewer && mode.report && e.target.tagName !== 'BUTTON') { e.preventDefault(); mode.mode === 'walk' ? mode.nextMoment() : mode.walk(); return; }
  const act = { ArrowLeft: () => mode.step(-1), ArrowRight: () => mode.step(1), Home: () => mode.goto(0), End: () => mode.goto(Infinity), f: () => mode.flip(), Escape: () => app.play.session.clearPremoves() }[e.key];
  if (act) { e.preventDefault(); act(); }
});
// The mouse wheel over the board steps through a game that is being looked at, never through one being played.
let wheel = 0;
$('board').addEventListener('wheel', e => {
  if (app.mode === app.play && !app.play.session.over) return;
  e.preventDefault();
  wheel += e.deltaY;
  if (Math.abs(wheel) < 50) return;
  app.mode.step(Math.sign(wheel));
  wheel = 0;
}, { passive: false });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

await app.applyTheme();
app.play.resume();
document.documentElement.classList.add('ready');
arrive(app);
addEventListener('hashchange', () => arrive(app));
addEventListener('pageshow', e => { if (e.persisted) arrive(app); });       // back from Google by hand
registerOffline(apply => toast(t('update.ready'), 20000, { label: t('update.now'), fn: apply }));
window.chempion = app;          // handy in the console and in tests
