// The front door (Cloudflare Worker): signs people in, opens rooms, and lets signed-in players into them.
//   POST /            {do: 'login' | 'me' | 'name' | 'logout' | 'room', token?, …}  ->  JSON
//   GET  /room/<code>?v=<protocol>[&guest|&watch]  WebSocket; the session token travels as a second subprotocol, so it is in
//        no address or log. Spectators (`watch`) need none: whoever has the room's number may look.
import { SITES, GOOGLE_CLIENT, PROTOCOL } from '../src/net/config.js';
import { cleanName } from '../src/core/names.js';
import { readTerms } from './referee.js';
import { readToken, sha256 } from './google.js';

export { Players } from './players.js';
export { Room } from './room.js';

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const players = env => env.PLAYERS.getByName('all');
const secret = () => [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, '0')).join('');
const isToken = s => /^[0-9a-f]{64}$/.test(s ?? '');
const pub = p => ({ name: p.name, elo: p.elo, won: p.won, lost: p.lost, drawn: p.drawn });

export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = request.headers.get('origin') ?? '';
    const known = SITES.includes(origin) || LOCAL.test(origin);
    const answer = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...(known && { 'access-control-allow-origin': origin, vary: 'Origin' }) } });
    if (url.pathname === '/' && request.method === 'GET') return new Response('Chempion Chess server');
    if (!known) return answer({ error: 'origin' }, 403);
    const room = /^\/room\/(\d{6})$/.exec(url.pathname);
    if (room && request.headers.get('upgrade') === 'websocket') return enter(request, env, room[1], +url.searchParams.get('v'), url.searchParams.has('watch'));
    if (url.pathname !== '/' || request.method !== 'POST') return answer({ error: 'unknown' }, 404);
    let m;
    try { m = JSON.parse((await request.text()).slice(0, 8000)); } catch { return answer({ error: 'unknown' }, 400); }
    try {
      const [body, status] = await act(m ?? {}, env);
      return answer(body, status);
    } catch (e) { console.error(e); return answer({ error: 'server' }, 500); }
  },
};

async function act(m, env) {
  if (m.do === 'login') {
    const who = await readToken(m.credential, m.secret, env.GOOGLE_CLIENT ?? GOOGLE_CLIENT, { url: env.GOOGLE_KEYS });
    if (!who) return [{ error: 'google' }, 401];
    const token = secret();
    return [{ token, me: pub(await players(env).login(who.sub, cleanName(who.name) || 'Oʻyinchi', await sha256(token))) }];
  }
  if (!isToken(m.token)) return [{ error: 'signin' }, 401];
  const hash = await sha256(m.token);
  if (m.do === 'logout') { await players(env).logout(hash); return [{}]; }
  const me = m.do === 'name' ? await players(env).rename(hash, cleanName(m.name)) : await players(env).auth(hash);
  if (!me) return [{ error: 'signin' }, 401];
  if (m.do === 'room') return open(me, m.terms, env);
  return m.do === 'me' || m.do === 'name' ? [{ me: pub(me) }] : [{ error: 'unknown' }, 404];
}

async function open(me, asked, env) {
  const terms = readTerms(asked ?? {});
  if (!terms) return [{ error: 'terms' }, 400];
  if (!await players(env).mayOpen(me.id)) return [{ error: 'many' }, 429];
  for (let i = 0; i < 5; i++) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    if (await env.ROOMS.getByName(code).open(code, { id: me.id, name: me.name, elo: me.elo }, terms)) return [{ code }];
  }
  return [{ error: 'server' }, 503];
}

async function enter(request, env, code, version, watch) {
  const token = request.headers.get('sec-websocket-protocol')?.split(',')[1]?.trim();
  const me = version === PROTOCOL && isToken(token) ? await players(env).auth(await sha256(token)) : null;
  if (!me && !(watch && version === PROTOCOL)) {
    // A refused WebSocket tells the page nothing, so it is accepted, told why, and closed.
    const [client, server] = Object.values(new WebSocketPair()), why = version === PROTOCOL ? 'signin' : 'version';
    server.accept();
    server.send(JSON.stringify({ t: 'no', why }));
    server.close(4000, why);
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'chess' } });
  }
  const headers = new Headers(request.headers);
  headers.delete('x-player');                              // only this door says who somebody is
  headers.delete('sec-websocket-protocol');
  if (me) headers.set('x-player', encodeURIComponent(JSON.stringify({ id: me.id, name: me.name, elo: me.elo })));
  return env.ROOMS.getByName(code).fetch(new Request(request.url, { headers }));
}
