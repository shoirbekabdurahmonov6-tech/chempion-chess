// Own moves in a game between others, or in one that is over: from any position the line may leave the
// game ("what if?"), the engines follow it there, the game itself stays as it is, and one button leads back.
import { h, button } from '../ui/dom.js';
import { sound } from '../ui/sound.js';
import { t } from '../i18n/index.js';
import { LiveController } from './live.js';

/** How many moves two lines have in common from the start. */
export const common = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };

/** `real`: the moves of the game. `branch`: how many of them the shown line follows before the own moves begin; null while the game itself is shown. */
export class BranchController extends LiveController {
  constructor(ui, app) { super(ui, app); this.panel.classList.add('branch-pane'); }
  /** Shows a line of moves: the game itself for as long as they are the same, otherwise a variation of it. */
  take(line, ply) {
    const n = common(line, this.real);
    this.branch = n === line.length ? null : n;
    this.load(this.branch === null ? this.real : line, ply);
  }
  play(uci) {
    if (this.game.moves[this.ply]?.uci === uci) this.goto(this.ply + 1);
    else this.take([...this.game.uciMoves(this.ply), uci], this.ply + 1);
    if (this.active) sound.forMove(this.game.moves[this.ply - 1]);
    return true;
  }
  undo() { if (this.branch !== null) { const line = this.game.uciMoves(this.game.moves.length - 1); this.take(line, line.length); } }
  keep() { /* the game is kept elsewhere, own moves are not */ }
  hello() { return t('noMoves'); }
}

/** Own moves in the review of a finished game. */
export class WhatIfController extends BranchController {
  constructor(ui, app) { super(ui, app); this.panel.classList.add('own-pane', 'away'); }
  /** Instead of what was played after `ply` moves, `uci` was. `back(ply)` shows the game again. */
  open(game, side, ply, uci, back) {
    Object.assign(this, { given: game, real: game.uciMoves(), back });
    this.show();
    this.take([...this.real.slice(0, ply), uci], ply + 1);
    this.orient(side);
  }
  players() { return this.given.players; }
  /** Without own moves this is the game again, and that has its own screen. */
  take(line, ply) { common(line, this.real) === line.length ? this.quit(ply) : super.take(line, ply); }
  quit(ply) { this.close(); this.back(ply); }
  header() { return h('header', { class: 'title' }, h('h1', {}, t('watch.own')), this.depth, button(t('watch.back'), () => this.quit(), 'primary')); }
}
