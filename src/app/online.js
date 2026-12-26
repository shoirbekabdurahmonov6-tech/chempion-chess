// Playing against a person on another device: signing in, opening a room, coming into one, and
// letting others watch.
import { h, button, dialog, choice, toast } from '../ui/dom.js';
import { account, home } from '../net/account.js';
import { Room } from '../net/room.js';
import { watchLink, watchCode } from '../net/watch.js';
import { sound } from '../ui/sound.js';
import { TIMES, timeName, parseTime } from './play.js';
import { settings, read, write } from '../storage/settings.js';
import { copyText, insideApp, watchPresence, keepAwake } from '../platform.js';
import { t } from '../i18n/index.js';

const INVITE = /^#xona=(\d{6})$/;
const LOBBY = 'ccuz.lobby';       // the room this device waits in; a phone may drop the page while the invitation is being sent
const REASONS = ['signin', 'net', 'none', 'own', 'version', 'many', 'google', 'elsewhere', 'crowded'];
const failed = why => toast(t('net.err.' + (REASONS.includes(why) ? why : 'server')), 8000);

const invite = code => `${home()}#xona=${code}`;
let signIn = null;                // the window that asks for it

/**
 * `join`: the room this person was invited to, remembered across the visit to Google.
 * `trouble`: Google may refuse this browser, so the way to another one is shown.
 */
function askSignIn(app, join = null, trouble = insideApp()) {
  const go = h('button', { type: 'button', class: 'google', onclick: () => account.signIn({ join }) },
    h('img', { src: 'assets/google-g.svg', alt: '', width: 20, height: 20 }), t('net.google'));
  signIn?.close();
  const d = signIn = dialog(t('net.title'), h('div', { class: 'stack' }, h('p', {}, t(join ? 'net.signInJoin' : 'net.signIn')), go,
    trouble ? [h('p', {}, t('net.otherBrowser')), copyButton(join ? invite(join) : home())] : null, h('p', { class: 'note' }, t('net.privacy')),
    button(t('watch.noAccount'), () => { d.close(); join ? watch(app, join) : askCode(app); }, 'link')), { cls: 'small' });
}
const copyButton = url => button(t('net.copy'), async () => toast(t(await copyText(url) ? 'net.copied' : 'arch.copyFail')));

/** The account: name (can be changed right here), rating, games so far. `gone`: the server no longer knows this device. */
function card(gone) {
  const { me } = account, elo = h('b', {}, me.elo), record = h('p', { class: 'note' }, t('net.record', me));
  const name = h('input', { id: 'net-name', type: 'text', maxlength: 20, autocomplete: 'off', value: me.name });
  name.addEventListener('change', async () => {
    try { await account.rename(name.value); } catch (e) { failed(e.message); }
    name.value = account.me?.name ?? '';
  });
  account.refresh().then(() => { elo.textContent = account.me.elo; record.textContent = t('net.record', account.me); }).catch(() => { if (!account.token) gone(); });
  return h('div', { class: 'account' }, h('label', { class: 'field' }, t('net.name'), name), h('div', { class: 'rating' }, h('small', {}, t('net.rating')), elo), record);
}

export function openOnline(app) {
  if (!account.token) { askSignIn(app); return; }
  const signOut = button(t('net.signOut'), () => { account.signOut(); d.close(); }, 'link');
  const again = () => { if (d.el.open) { d.close(); askSignIn(app); } };
  const d = dialog(t('net.title'), h('div', { class: 'stack' }, card(again), ...(app.play.fair ? [h('p', {}, t('net.busy'))] : rooms(app, () => d.close())), signOut));
}

/** Opening a room, or coming into one by its number. */
function rooms(app, done) {
  const o = { rated: settings.get('netRated'), time: settings.get('netTime'), color: settings.get('netColor') };
  const set = (key, v) => { o[key] = v; settings.set('net' + key[0].toUpperCase() + key.slice(1), v); };
  const terms = h('div', { class: 'stack' });
  const draw = () => {
    const times = TIMES.filter(x => !o.rated || x !== 'none');
    if (!times.includes(o.time)) o.time = '10+0';
    terms.replaceChildren(h('p', { class: 'note' }, t(o.rated ? 'net.ratedD' : 'net.casualD')), h('h3', {}, t('time')),
      choice('net-time', times.map(x => [x, timeName(x)]), o.time, v => set('time', v), 'wrap'),
      ...(o.rated ? [] : [h('h3', {}, t('side')), choice('net-color', [['w', t('white')], ['random', t('random')], ['b', t('black')]], o.color, v => set('color', v))]));
  };
  draw();
  const open = button(t('net.create'), async () => {
    if (!await app.play.mayLeave()) return;
    open.disabled = true;
    try {
      const code = await account.openRoom({ rated: o.rated, time: parseTime(o.time), color: o.color });
      done();
      enter(app, code, true);
    } catch (e) { failed(e.message); if (!account.token) { done(); askSignIn(app); } }
    open.disabled = false;
  }, 'primary wide');
  const create = h('div', { class: 'stack' }, choice('net-rated', [['yes', t('net.rated')], ['no', t('net.casual')]], o.rated ? 'yes' : 'no', v => { set('rated', v === 'yes'); draw(); }), terms, open);

  const play = async code => { if (await app.play.mayLeave()) { done(); enter(app, code); } };
  const join = h('div', { class: 'stack', hidden: true }, h('p', {}, t('net.joinD')), ...codeField([t('net.join'), play], [t('watch.join'), code => { done(); watch(app, code); }]));
  const show = v => { create.hidden = v !== 'create'; join.hidden = v !== 'join'; if (v === 'join') join.querySelector('input').focus(); };
  return [choice('net-what', [['create', t('net.new')], ['join', t('net.byCode')]], 'create', show, 'joined'), create, join, h('p', { class: 'note' }, t('net.fair'))];
}
/** A field for the number of a room and what can be done with it: [label, fn(code)]… Enter does the first. */
function codeField(...ways) {
  const code = h('input', { id: 'net-code', class: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 7, placeholder: '000 000', 'aria-label': t('net.code') });
  const go = fn => () => { const v = code.value.replace(/\D/g, ''); if (v.length === 6) fn(v); else toast(t('net.codeShort')); };
  code.addEventListener('keydown', e => { if (e.key === 'Enter') go(ways[0][1])(); });
  return [code, h('div', { class: 'row2' }, ways.map(([label, fn], i) => button(label, go(fn), i ? '' : 'primary')))];
}

/** Waiting in the room until both are there. */
function enter(app, code, host = false) {
  if (app.play.fair) app.play.leaveRoom();
  write(LOBBY, { code, host });
  const room = new Room({ code, token: account.token, guest: !host }), wait = h('p', { class: 'waiting', role: 'status' }, t('net.connecting'));
  const d = dialog(t(host ? 'net.room' : 'net.entering'), h('div', { class: 'stack center' }, host ? invitation(code) : null, wait, button(t('cancel'), () => d.close())), {
    cls: 'small', onclose: () => { if (read(LOBBY)?.code === code) write(LOBBY, null); if (!room.session) room.leave(); } });
  room.on('change', () => { wait.textContent = t(!room.online ? 'net.connecting' : room.state.role === 'host' ? 'net.waiting' : 'net.hostAway'); });
  room.on('refused', () => d.close());
  attend(app, room);
}
/** Every way into a room: a phone reads the QR code, on a computer the number is typed in, and a link works on both. */
function invitation(code, watching = false) {
  const url = watching ? watchLink(code) : invite(code), qr = h('div', { class: 'qr', role: 'img', 'aria-label': t('net.qr') });
  drawQr(qr, url);
  const send = () => navigator.share({ title: t('appName'), text: t(watching ? 'watch.inviteText' : 'net.inviteText', { code }), url }).catch(() => { /* called off */ });
  return [h('p', {}, h('b', {}, t('net.phone')), ' ', t(watching ? 'watch.phoneD' : 'net.phoneD')), qr,
    h('p', {}, h('b', {}, t('net.computer')), ' ', t(watching ? 'watch.computerD' : 'net.computerD'), h('span', { class: 'site' }, home().replace(/^https?:\/\/|\/$/g, ''))),
    h('p', { class: 'code' }, `${code.slice(0, 3)} ${code.slice(3)}`),
    h('div', { class: 'row2' }, copyButton(url), navigator.share ? button(t('net.send'), send, 'primary') : null),
    watching ? null : h('p', { class: 'note' }, t('watch.same'))];
}
async function drawQr(box, text) {
  const { encode } = await import('../../vendor/uqr.js'), { data, size } = encode(text, { ecc: 'M', border: 3 });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('shape-rendering', 'crispEdges');
  path.setAttribute('d', data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join(''));
  svg.append(path);
  box.append(svg);
}

/** Connects a room with the screen for as long as it lasts. */
function attend(app, room) {
  const stop = watchPresence(out => room.setOut(out)), rest = () => keepAwake(false);
  keepAwake(true);
  room.session?.on('end', rest);
  room.on('game', session => {
    for (const x of document.querySelectorAll('dialog[open]')) x.close();
    app.leave();
    app.play.load(session, room);
    session.on('end', rest);
    keepAwake(true);
    if (!session.over) sound.play('good');
  });
  room.on('delta', () => account.refresh().catch(() => {}));
  room.on('refused', why => {
    if (why === 'signin') account.refresh().catch(() => {});
    if (why === 'taken') { toast(t('watch.taken'), 6000); watch(app, room.code); return; }
    if (room.session?.over) return;
    if (!room.session || why !== 'elsewhere') failed(why);
    app.play.roomGone(room, why);
  });
  room.on('closed', () => { stop(); rest(); });
}
/** Back into an unfinished game after the app was closed. Returns the room, or null when nobody is signed in. */
export function rejoin(app, code, session) {
  if (!account.available || !account.token) return null;
  const room = new Room({ code, token: account.token, session });
  attend(app, room);
  return room;
}

/** Looks at the game in a room without taking part. No account is needed. */
export function watch(app, code) {
  return app.instead(() => {
    for (const x of document.querySelectorAll('dialog[open]')) x.close();
    app.watcher.open(code, why => {
      if (why === 'player') toast(t('watch.player'), 12000, { label: t('watch.enter'), fn: () => enter(app, code) }); else failed(why);
    });
  });
}
/** For somebody without an account: only the number of the room is asked. */
function askCode(app) {
  dialog(t('watch.title'), h('div', { class: 'stack' }, h('p', {}, t('watch.codeD')), ...codeField([t('watch.join'), code => watch(app, code)])), { cls: 'small' }).el.querySelector('input').focus();
}
/** A player shows others the way to look on. */
export const openAudience = app => dialog(t('watch.call'), h('div', { class: 'stack center' }, invitation(app.play.room.code, true)), { cls: 'small' });

/** What the address asks for when the app opens: a return from Google, an invitation, or a game to watch. */
export async function arrive(app) {
  if (!account.available) return;
  const looking = watchCode();
  if (looking) { if (!app.watcher.active || app.watcher.code !== looking) watch(app, looking); return; }
  let code = INVITE.exec(location.hash)?.[1], lobby = read(LOBBY);
  if (code) history.replaceState(null, '', home());
  const back = await account.finishSignIn(), lost = back ? null : account.unfinished();
  if (back && !back.ok) { failed('google'); return; }
  code ??= back?.then?.join;
  if (back && !code) { openOnline(app); return; }
  if (lost && !account.token) { askSignIn(app, code ?? lost.join, true); return; }
  if (code) lobby = null; else code = lobby?.code;
  if (!code || app.play.room?.code === code) return;
  if (!account.token) askSignIn(app, code);
  else if (await app.play.mayLeave()) enter(app, code, lobby?.host);
}
