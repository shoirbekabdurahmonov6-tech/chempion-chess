// Menu, new game, settings, archive, PGN import, game over.
import { h, icon, button, iconButton, dialog, choice, toast } from '../ui/dom.js';
import { signed, gained } from '../ui/playerbar.js';
import { BOTS, botOf } from '../engine/bots.js';
import { engines } from '../engine/service.js';
import { TIMES, timeName, showAgain } from './play.js';
import { account } from '../net/account.js';
import { settings } from '../storage/settings.js';
import { db } from '../storage/db.js';
import { pgnToGame, gameToPgn } from '../game/pgn.js';
import { copyText, installWay, install } from '../platform.js';
import { t, nameOf } from '../i18n/index.js';

export function openMenu(app) {
  const way = installWay();
  const item = (ic, label, fn) => h('button', { type: 'button', class: 'item', onclick: () => { d.close(); fn(); } }, icon(ic), label);
  const now = app.play.active && !app.play.session.over && app.play.session.moves.length;
  const d = dialog(t('menu'), h('div', { class: 'items' },
    app.play.active ? h('div', { class: 'row2' }, item('flip', t('short.flip'), () => app.play.flip()), now ? item('equal', t('draw'), () => app.play.draw()) : null) : null,
    item('plus', t('newGame'), () => openNewGame(app)),
    app.play.active && app.play.room && !app.play.room.left ? item('eye', t('watch.call'), () => app.openAudience()) : null,
    account.available ? item('people', h('span', {}, t('net.title'), account.me ? h('small', {}, t('net.myRating', account.me)) : null), () => app.openOnline()) : null,
    item('chart', t('live.title'), () => app.openLive()),
    item('list', t('myGames'), () => openArchive(app)),
    item('text', t('importPgn'), () => openPgn(app)), item('palette', t('designs'), () => app.openDesigns()),
    item('gear', t('settings'), () => openSettings()),
    way ? item('save', t('install.item'), () => (way === 'prompt' ? install() : dialog(t('install.item'), h('p', {}, t('install.apple')), { cls: 'small' }))) : null), { cls: 'small' });
}

export function openNewGame(app) {
  const o = { mode: settings.get('mode'), bot: botOf(settings.get('bot')).elo, color: settings.get('color'), time: settings.get('time') };
  const botPart = h('div', { class: 'stack' },
    h('h3', {}, t('chooseBot')),
    h('div', { class: 'bots', role: 'radiogroup', 'aria-label': t('chooseBot') }, BOTS.map(b => h('label', { class: 'bot' },
      h('input', { type: 'radio', name: 'bot', id: 'bot-' + b.elo, value: b.elo, checked: b.elo === o.bot, onchange: () => { o.bot = b.elo; } }),
      h('span', {}, h('i', { class: `pc b${b.piece}` }), h('b', {}, b.elo))))),
    h('p', { class: 'note' }, t('botNote', BOTS.at(-1))),
    h('h3', {}, t('side')),
    choice('color', [['w', t('white')], ['random', t('random')], ['b', t('black')]], o.color, v => { o.color = v; }));
  const show = v => { o.mode = v; botPart.hidden = v !== 'bot'; };
  const d = dialog(t('newGame'), h('div', { class: 'stack' },
    choice('mode', [['bot', t('vsBot')], ['local', t('twoPlayers')], ...(account.available ? [['net', t('net.short')]] : [])], o.mode, v => { if (v === 'net') { d.close(); app.openOnline(); } else show(v); }), botPart,
    h('h3', {}, t('time')),
    choice('time', TIMES.map(x => [x, timeName(x)]), o.time, v => { o.time = v; }, 'wrap'),
    button(t('start'), async () => {
      if (!await app.play.mayLeave()) return;
      d.close();
      app.newGame(o);
    }, 'primary wide')));
  show(o.mode);
}

export function openSettings() {
  const toggle = key => h('label', { class: 'set' }, h('span', {}, h('b', {}, t('set.' + key)), h('small', {}, t(`set.${key}D`))),
    h('input', { type: 'checkbox', class: 'switch', id: 'set-' + key, checked: settings.get(key), onchange: e => settings.set(key, e.target.checked) }));
  const pick = (key, label, desc, options) => h('div', { class: 'set col' }, h('span', {}, h('b', {}, t(label)), h('small', {}, t(desc))), choice(key, options, settings.get(key), v => settings.set(key, v)));
  const elo = h('input', { type: 'number', class: 'num', id: 'set-myElo', inputmode: 'numeric', min: 100, max: 3300, step: 50, value: String(settings.get('myElo')),
    onchange: e => { const v = Math.round(+e.target.value); if (v >= 100 && v <= 3300) settings.set('myElo', v); e.target.value = settings.get('myElo'); } });
  dialog(t('settings'), h('div', { class: 'stack' },
    h('label', { class: 'set' }, h('span', {}, h('b', {}, t('set.myElo')), h('small', {}, t('set.myEloD'))), elo),
    ['evalBar', 'premove', 'dots', 'autoQueen', 'sound', 'coords', 'anim'].map(toggle),
    pick('tray', 'set.tray', 'set.trayD', [['lost', t('set.trayLost')], ['taken', t('set.trayTaken')]]),
    pick('level', 'set.level', 'set.levelD', [['fast', t('set.fast')], ['normal', t('set.normal')], ['deep', t('set.deep')]]),
    h('p', { class: 'note' }, t('set.about'), ' ', t('set.cores', { n: engines.cores }))));
}

/** What a game against a person adds to the list: rating points, and whether the opponent had left the app. */
function online(g) {
  const me = ['w', 'b'].find(c => g.players[c].type === 'human'), rival = Object.values(g.players).find(p => p.type === 'online');
  return !rival ? [] : [g.players[me].delta != null ? t('net.points', { n: signed(g.players[me].delta) }) : null, rival.out ? t('net.outShort', rival.out) : null];
}
const resultText = g => (g.result === '1/2-1/2' ? '½–½' : g.result === '1-0' ? '1–0' : g.result === '0-1' ? '0–1' : '*');

export async function openArchive(app) {
  const games = (await db.all('games')).sort((a, b) => b.id - a.id);
  const list = h('div', { class: 'items' });
  const draw = () => list.replaceChildren(...(games.length ? games.slice(0, 100).map(g => h('div', { class: 'game' },
    h('button', { type: 'button', class: 'item', onclick: () => { d.close(); app.review(g); } },
      h('b', { class: 'res' }, resultText(g)),
      h('span', {}, `${nameOf(g.players.w)} – ${nameOf(g.players.b)}`,
        h('small', {}, [new Date(g.date).toLocaleDateString('uz-Latn-UZ'), t('arch.moves', { n: Math.ceil(g.uci.length / 2) }), g.accuracy?.w != null ? `${g.accuracy.w.toFixed(0)}% / ${(g.accuracy.b ?? 0).toFixed(0)}%` : null, ...online(g)].filter(Boolean).join(' · ')))),
    iconButton('text', t('arch.pgn'), async () => toast(await copyText(gameToPgn(g)) ? t('arch.copied') : t('arch.copyFail'))),
    iconButton('trash', t('remove'), async () => { await db.remove('games', g.id); games.splice(games.indexOf(g), 1); draw(); }))) : [h('p', { class: 'empty' }, t('arch.empty'))]));
  draw();
  const d = dialog(t('myGames'), list);
}

export function openPgn(app) {
  const box = h('textarea', { id: 'pgn', rows: 9, spellcheck: 'false', placeholder: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *' });
  const err = h('p', { class: 'error', role: 'alert' });
  const d = dialog(t('importPgn'), h('div', { class: 'stack' }, h('p', {}, t('arch.pgnHelp')), box, err,
    button(t('arch.analyse'), async () => {
      let g;
      try { g = pgnToGame(box.value); } catch { err.textContent = t('arch.pgnBad'); return; }
      await db.put('games', g);
      d.close();
      app.review(g);
    }, 'primary wide')));
}

export function openGameOver(app, s) {
  const me = app.play.human, { rival, room } = app.play, won = s.result === '1-0' ? 'w' : s.result === '0-1' ? 'b' : null;
  const title = s.result === '*' ? t('net.off') : !won ? t('drawn') : me ? (won === me ? t('youWin') : t('youLose', { name: nameOf(rival) })) : t(won === 'w' ? 'winW' : 'winB');
  const gain = h('p', { class: 'gain' }), again = button(t('rematch'), () => { if (room) { if (!room.rematch()) toast(t('net.offline')); } else { d.close(); app.newGame({}); } });
  const draw = () => {
    const { elo, delta } = s.players[me];
    gain.hidden = delta == null;
    if (delta != null) gain.replaceChildren(`${t('net.rating')}: ${elo} → ${elo + delta} `, gained(delta));
    showAgain(again, room);
  };
  const d = dialog(title, h('div', { class: 'stack center' },
    h('div', { class: 'trophy' }, h('i', { class: `pc ${won ?? 'w'}K` }), won ? null : h('i', { class: 'pc bK' })),
    h('p', {}, t('reason.' + s.reason)), room ? gain : null,
    rival?.out ? h('p', { class: 'note' }, t('net.outReport', { name: rival.name, ...rival.out })) : null,
    s.moves.length >= 2 ? button(t('review'), () => { d.close(); app.review(s.toJSON()); }, 'primary wide') : null,
    h('div', { class: 'grid2' }, again, button(t('newGame'), () => { d.close(); openNewGame(app); }))), { cls: 'small', onclose: () => stop?.() });
  const stop = room?.on('change', draw);
  if (room) draw();
}
