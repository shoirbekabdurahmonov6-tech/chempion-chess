// A spectator's end of a room on the server: it only listens. Whoever has the room's number may watch.
import { HERE } from './config.js';
import { home } from './account.js';
import { Line } from './line.js';

/** The address that leads straight to a game. It stays in the browser's bar, so a reloaded page finds its way back. */
export const watchLink = code => `${home()}#kuzat=${code}`;
export const watchCode = () => /^#kuzat=(\d{6})$/.exec(location.hash)?.[1];

/** Events: those of Line. `state.game` is what Referee.watch() on the server shows. */
export class Watch extends Line {
  constructor(o) { super({ ...o, as: '&watch' }); this.connect(); }
  get game() { return this.state?.game ?? null; }
  /** How many people are watching, this one included. */
  get watchers() { return this.state?.watchers ?? 0; }
  look() { return this.send(JSON.parse(HERE)); }
  hear(m) { if (m.t === 'watch') { this.took(m); this.emit('change'); } }
}
