// The signed-in player. The account and its rating live on the server; this device keeps only the
// key to it and a copy to show.
import { Emitter } from '../core/emitter.js';
import { read, write } from '../storage/settings.js';
import { SERVER, GOOGLE_CLIENT } from './config.js';

const KEY = 'ccuz.account', ASKED = 'ccuz.signin';
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
/** The app's own address without anything after it. Google sends people back exactly there. */
export const home = () => new URL('.', location.href).href;

class Account extends Emitter {
  #v = read(KEY);                // {token, me: {name, elo, won, lost, drawn}}
  /** False while there is no server, and in the Claude preview, which cannot reach it. */
  get available() { return !!SERVER && !!GOOGLE_CLIENT && !window.claude; }
  get token() { return this.#v?.token ?? null; }
  get me() { return this.#v?.me ?? null; }
  #keep(v) { this.#v = v; write(KEY, v); this.emit('change'); }

  /** Goes to Google and comes back to finishSignIn(). `then`: what the person was about to do. */
  async signIn(then = null) {
    const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
    const nonce = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
    write(ASKED, { secret, then });
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: GOOGLE_CLIENT, redirect_uri: home(), response_type: 'id_token', scope: 'openid profile', nonce, prompt: 'select_account' }));
  }
  /** Returns null when this visit is not a return from Google, otherwise {ok, then}. */
  async finishSignIn() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has('id_token') && !q.has('error')) return null;
    history.replaceState(null, '', home());
    const asked = read(ASKED), then = asked?.then ?? null;
    write(ASKED, null);
    if (!q.has('id_token') || !asked) return { ok: false, then };
    try {
      const { token, me } = await this.#call({ do: 'login', credential: q.get('id_token'), secret: asked.secret });
      this.#keep({ token, me });
      return { ok: true, then };
    } catch (e) { console.warn(e); return { ok: false, then }; }
  }
  /** A visit to Google that brought no answer: the person came back by hand. Says once what they were about to do. */
  unfinished() {
    const asked = read(ASKED);
    write(ASKED, null);
    return asked && (asked.then ?? {});
  }
  signOut() {
    if (this.token) this.#call({ do: 'logout', token: this.token }).catch(() => {});
    this.#keep(null);
  }

  async refresh() { if (this.token) await this.#me({ do: 'me' }); }
  async rename(name) { await this.#me({ do: 'name', name }); }
  async openRoom(terms) { return (await this.#call({ do: 'room', token: this.token, terms })).code; }
  async #me(ask) {
    const { token } = this, { me } = await this.#call({ ...ask, token });
    if (this.token === token) this.#keep({ token, me });
  }
  /** Rejects with Error('signin') when this device is signed out, or Error('net') when the server cannot be reached. */
  async #call(ask) {
    let r, body;
    try {
      r = await fetch(SERVER, { method: 'POST', body: JSON.stringify(ask), signal: AbortSignal.timeout(12000) });
      body = await r.json();
    } catch { throw new Error('net'); }
    if (body.error === 'signin') this.#keep(null);
    if (!r.ok) throw new Error(body.error ?? 'net');
    return body;
  }
}
export const account = new Account();
