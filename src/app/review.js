// Game Review: analysis progress, report, and the guided walk through the game.
import { GameSession } from '../game/session.js';
import { parsePlacement, findKing, other, rankOf } from '../core/board-map.js';
import { openingAt } from '../core/openings.js';
import { evaluateGame, buildReport, keyMoments } from '../review/analyze.js';
import { evaluate, scoreOf, recall, remember, EVAL_VERSION } from '../engine/evaluate.js';
import { CLASSES, BAD } from '../review/classify.js';
import { explain } from '../review/coach.js';
import { winFor } from '../core/eval-math.js';
import { engines } from '../engine/service.js';
import { settings, read, write } from '../storage/settings.js';
import { db } from '../storage/db.js';
import { h, button, iconButton, toast } from '../ui/dom.js';
import { MoveList } from '../ui/movelist.js';
import { Graph } from '../ui/graph.js';
import { sound } from '../ui/sound.js';
import { t, nameOf } from '../i18n/index.js';
import { drawTrays } from './play.js';

const BEST = '#5fb04a', HINT = 'ccuz.hint.whatif';
const arrow = (uci, color = BEST) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color });
const kindIcon = k => h('i', { class: 'k', style: { background: CLASSES[k].color } }, CLASSES[k].icon);
const pct = v => (v == null ? '–' : v.toFixed(1));

export class ReviewController {
  constructor(ui, app) {
    this.ui = ui;
    this.app = app;
    this.list = new MoveList(p => this.goto(p));
    this.graph = new Graph(p => this.goto(p));
    this.actions = h('div', { class: 'advice' });
    this.panel = h('div', { class: 'pane review-pane' });
  }
  /** Fills the panel. `kind` tells the style sheet what is on it: 'busy', 'report' or 'walk'. */
  #show(kind, ...parts) {
    this.panel.className = 'pane review-pane ' + kind;
    this.panel.replaceChildren(...parts);
  }

  async open(saved) {
    this.close();
    this.saved = saved;
    this.game = GameSession.fromJSON({ ...saved, timeControl: null });
    this.game.reason = saved.reason;
    this.report = null;
    this.retry = null;
    this.ply = this.game.moves.length;
    this.kinds = null;
    const { players } = this.game;
    // Games saved before the player's own rating was asked for.
    if (!saved.imported) for (const c of ['w', 'b']) if (players[c].type === 'human' && players[other(c)].type === 'bot') players[c].elo ??= settings.get('myElo');
    this.#enter(players.w.type === 'human' ? 'w' : 'b');
    this.#draw(false);
    await this.#analyse();
  }
  /** Takes over the board and the panel. */
  #enter(side) {
    this.active = true;
    this.ui.board.hooks = { canPick: s => this.#canPick(s), targets: s => this.#targets(s), onMove: (a, b) => (this.retry ? this.#try(a, b) : this.#own(a, b)), onCancel() {} };
    this.orient(side);
    this.ui.panel.replaceChildren(this.panel);
  }
  close() {
    this.active = false;
    this.abort?.abort();
    clearInterval(this.player);
  }
  orient(c) {
    this.side = c;
    const { players } = this.game;
    this.ui.board.setOrientation(c);
    this.ui.evalBar.setOrientation(c);
    this.ui.bottom.setPlayer(players[c], c);
    this.ui.top.setPlayer(players[other(c)], other(c));
    for (const b of [this.ui.top, this.ui.bottom]) { b.setClock(null); b.setActive(false); }
  }
  flip() { this.orient(other(this.side)); this.#draw(false); }

  // --- analysis -----------------------------------------------------------
  async #analyse() {
    const level = settings.get('level'), ctl = this.abort = new AbortController();
    const old = this.saved.evals;
    let evals = old?.level === level && old.version === EVAL_VERSION ? old.list : null, pool;
    try {
      if (!evals) {
        const bar = h('div', { class: 'progress' }, h('i')), num = h('b', {}, '0%');
        this.#show('busy', this.#header(), h('div', { class: 'working' }, num, h('p', {}, t('rev.working')), bar));
        pool = await engines.borrow();
        if (ctl.signal.aborted) return;
        evals = await evaluateGame(this.game, pool.list, { level, signal: ctl.signal,
          onProgress: p => { num.textContent = Math.round(p * 100) + '%'; bar.firstChild.style.transform = `scaleX(${p})`; } });
      }
      const report = await buildReport(this.game, evals);
      if (ctl.signal.aborted) return;
      this.evals = report.evals;
      evals.forEach((e, i) => recall(this.game, i, level) ?? remember(this.game, i, level, e));       // saved ones too, for own moves later
      this.report = report;
      this.kinds = report.moves.map(m => m.kind);
      this.moments = keyMoments(report);
      const list = evals.map(e => ({ ...e, lines: e.lines.map(l => ({ ...l, pv: l.pv.slice(0, 8) })) }));
      const stored = await db.get('games', this.saved.id) ?? this.saved;
      db.put('games', { ...stored, evals: { level, version: EVAL_VERSION, list }, accuracy: report.accuracy });
      this.showReport();
      engines.analyst.ready().catch(() => {});         // so that the first own move need not wait for the engine to start
    } catch (e) {
      if (e.name === 'AbortError') return;
      console.error(e);
      this.#show('busy', this.#header(), h('p', { class: 'coach-text' }, t('rev.fail')), button(t('rev.again'), () => this.#analyse(), 'primary'));
    } finally { pool?.release(); }
  }

  // --- report -------------------------------------------------------------
  showReport() {
    this.mode = 'report';
    this.#endRetry();
    const r = this.report, p = this.game.players;
    const cell = (v, cls) => h('div', { class: 'cell ' + (cls ?? '') }, v);
    const row = (label, w, b, cls = '') => h('div', { class: 'r3 ' + cls }, h('span', { class: 'lab' }, label), w, b);
    const phaseCell = v => cell(v == null ? '–' : Math.round(v), 'small');
    this.#show('report', this.#header(),
      h('div', { class: 'scroll' },
        h('p', { class: 'coach-text' }, this.#summary()),
        this.graph.root,
        row('', h('div', { class: 'cell name' }, nameOf(p.w)), h('div', { class: 'cell name' }, nameOf(p.b))),
        row(t('rev.accuracy'), cell(pct(r.accuracy.w), 'big light'), cell(pct(r.accuracy.b), 'big dark')),
        row(t('rev.rating'), cell(r.rating.w ? '≈' + r.rating.w : '–', 'big plain'), cell(r.rating.b ? '≈' + r.rating.b : '–', 'big plain')),
        h('p', { class: 'note' }, t('rev.ratingNote')),
        h('div', { class: 'counts' }, Object.keys(CLASSES).filter(k => r.counts.w[k] + r.counts.b[k] || !['forced', 'book'].includes(k)).map(k =>
          h('div', { class: 'r3', style: { '--k': CLASSES[k].color } }, h('span', { class: 'lab' }, kindIcon(k), t('kind.' + k)), cell(r.counts.w[k], 'n'), cell(r.counts.b[k], 'n')))),
        row(t('rev.opening'), phaseCell(r.phase.opening.w), phaseCell(r.phase.opening.b)),
        row(t('rev.middle'), phaseCell(r.phase.middle.w), phaseCell(r.phase.middle.b)),
        row(t('rev.end'), phaseCell(r.phase.end.w), phaseCell(r.phase.end.b)),
        h('p', { class: 'note' }, t('rev.phaseNote')),
        r.opening ? h('p', { class: 'opening' }, `${r.opening.eco} · ${r.opening.name}`) : null),
      this.#nav(t('rev.begin'), () => this.walk()));
    this.#draw();
  }
  #summary() {
    const r = this.report, names = this.game.players;
    let worst = null;
    for (const m of r.moves) if (['blunder', 'miss'].includes(m.kind) && (!worst || m.loss > worst.loss)) worst = m;
    if (worst) return t('rev.summary.swing', { n: Math.ceil(worst.ply / 2), san: this.game.moves[worst.ply - 1].san });
    const top = (r.accuracy.w ?? 0) >= (r.accuracy.b ?? 0) ? 'w' : 'b';
    if ((r.accuracy[top] ?? 0) > 92 && r.moves.length > 16) return names[top].name === t('you') ? t('rev.summary.cleanYou') : t('rev.summary.clean', { name: nameOf(names[top]) });
    return t(this.game.result === '1/2-1/2' ? 'rev.summary.draw' : 'rev.summary.plain');
  }

  // --- walk-through -------------------------------------------------------
  walk() {
    this.mode = 'walk';
    this.goto(this.moments[0] ?? 1);
    if (!read(HINT)) { write(HINT, 1); toast(t('rev.hint'), 9000); }
  }
  nextMoment() {
    const n = this.moments.find(p => p > this.ply);
    if (n) this.goto(n); else { this.ply = this.game.moves.length; this.showReport(); }
  }
  goto(ply) {
    clearInterval(this.player);
    if (!this.report) return;
    this.#endRetry();
    const before = this.ply;
    this.ply = Math.max(0, Math.min(this.game.moves.length, ply));
    if (this.mode !== 'walk') { this.mode = 'walk'; }
    if (this.ply === before + 1) sound.forMove(this.game.moves[this.ply - 1]);
    this.#walkPanel();
    this.#draw();
  }
  step(d) { this.goto(this.ply + d); }

  /** Every button keeps its place from move to move; what does not apply is greyed out. */
  #walkPanel() {
    const m = this.game.moves[this.ply - 1], r = this.report.moves[this.ply - 1], bad = r && BAD.has(r.kind) && r.best;
    const text = this.text = h('p', { class: 'coach-text', role: 'status' });
    if (r) text.append(kindIcon(r.kind), ' ', explain(m, r, this.game.moves[this.ply - 2], openingAt(m.after)?.name));
    else text.textContent = t('rev.summary.plain');
    const act = (label, on, fn) => { const b = button(label, fn); b.disabled = !on; return b; };
    this.actions.replaceChildren(
      act(t('rev.best'), r && !r.isBest && r.best, () => this.#explore(this.ply - 1, r.best)),
      act(t('rev.line'), r?.line.length > 1, () => this.#playLine(m.before, r.line)),
      act(t('rev.retry'), bad, () => this.#startRetry()));
    const more = this.moments.some(p => p > this.ply);
    this.#show('walk', this.#header(true), h('div', { class: 'coach' }, text), this.graph.root, this.list.root, this.actions,
      this.#nav(t(more ? 'rev.next' : 'rev.finish'), () => this.nextMoment()));
  }
  #header(back) {
    return h('header', { class: 'title' }, h('h1', {}, t('rev.title')), back ? button(t('rev.report'), () => this.showReport(), 'link') : null,
      iconButton('flip', t('flip'), () => this.flip()), iconButton('palette', t('designs'), () => this.app.openDesigns()),
      iconButton('close', t('rev.back'), () => this.app.back()));
  }
  /** Bottom row: the next step in the middle, single moves around it. */
  #nav(label, onclick) {
    return h('div', { class: 'nav' },
      iconButton('first', t('first'), () => this.goto(0)), iconButton('prev', t('prev'), () => this.step(-1)),
      button(label, onclick, 'primary'),
      iconButton('next', t('next'), () => this.step(1)), iconButton('last', t('last'), () => this.goto(this.game.moves.length)));
  }

  /** Shows the engine's line on the board, then returns to the game. */
  #playLine(fen, line) {
    clearInterval(this.player);
    this.showing = true;
    const g = new GameSession({ players: this.game.players, startFen: fen });
    let i = 0;
    this.ui.board.setPosition(parsePlacement(fen), {});
    this.ui.board.setMarks({});
    this.ui.board.setArrows([]);
    this.player = setInterval(() => {
      const u = line[i++];
      if (!u || i > 7) { clearInterval(this.player); setTimeout(() => this.active && !this.retry && this.#draw(), 1200); return; }
      const m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (!m) { clearInterval(this.player); return; }
      sound.forMove(m);
      this.ui.board.setPosition(parsePlacement(g.fen), {});
      this.ui.board.setMarks({ last: [m.from, m.to], tint: BEST });
    }, 750);
  }

  // --- own moves: "what if?" ----------------------------------------------
  /** Where a move of the piece on this square belongs: the side to move goes on from here, the other one plays something else instead of its last move. */
  #origin(s) {
    const { ply } = this, fen = this.game.fenAt(ply), piece = parsePlacement(fen).get(s), m = this.game.moves[ply - 1];
    if (!piece) return null;
    return piece[0] === fen.split(' ')[1] ? { ply, from: s } : m ? { ply: ply - 1, from: s === m.to ? m.from : s } : null;
  }
  #at(ply) { return new GameSession({ players: this.game.players, startFen: this.game.fenAt(ply) }); }
  #own(a, b) {
    const { ply, from } = this.#origin(a), g = this.#at(ply), at = this.ply, go = (p = '') => this.#explore(ply, from + b + p);
    if (g.needsPromotion(from, b)) this.ui.board.askPromotion(g.turn, b).then(p => { if (this.active && this.ply === at) p ? go(p) : this.#draw(); }); else go();
  }
  /** Plays `uci` instead of what was played after `ply` moves and leaves the game from there. The way back leads to where the review was. */
  #explore(ply, uci) {
    if (this.game.moves[ply]?.uci === uci) { this.goto(ply + 1); return; }
    const from = this.ply;
    this.close();
    this.app.whatif.open(this.game, this.side, ply, uci, (to = from) => { this.#enter(this.app.whatif.side); this.goto(to); });
  }

  // --- retry --------------------------------------------------------------
  #startRetry() {
    clearInterval(this.player);
    const m = this.game.moves[this.ply - 1];
    this.retry = m;
    this.trial = new GameSession({ players: this.game.players, startFen: m.before });
    this.#trialPosition();
    this.text.replaceChildren(t('rev.retryAsk'));
    const r = this.report.moves[this.ply - 1];
    this.actions.replaceChildren(
      button(t('rev.give'), () => { this.goto(this.ply); this.ui.board.setArrows([arrow(r.best)]); }),
      button(t('cancel'), () => this.goto(this.ply)));
  }
  #trialPosition() {
    this.ui.board.setPosition(parsePlacement(this.retry.before), {});
    this.ui.board.setMarks({});
    this.ui.board.setArrows([]);
    this.ui.evalBar.set(this.report.moves[this.ply - 1].before);
  }
  #endRetry() { this.retry = null; this.trial = null; }
  #canPick(s) {
    if (!this.retry) return this.report && !this.showing && this.#origin(s) ? 'move' : null;
    return !this.trial.moves.length && this.trial.virtualBoard.get(s)?.[0] === this.trial.turn ? 'move' : null;
  }
  #targets(s) {
    if (this.retry) return this.trial.legalFrom(s);
    const { ply, from } = this.#origin(s);
    return this.#at(ply).legalFrom(from);
  }
  async #try(from, to) {
    const m0 = this.retry, r = this.report.moves[this.ply - 1], g = this.trial;
    const last = rankOf(to) === 0 || rankOf(to) === 7;
    const promotion = last && g.needsPromotion(from, to) ? await this.ui.board.askPromotion(g.turn, to) ?? 'q' : undefined;
    const m = g.move({ from, to, promotion });
    if (!m) return;
    this.ui.board.setPosition(parsePlacement(g.fen), { animate: false });
    sound.forMove(m);
    let kind = m.uci === r.best ? 'best' : null;
    if (!kind) {
      this.text.replaceChildren(t('rev.checking'));
      const res = await evaluate(engines.analyst, g, g.moves.length, { level: settings.get('level') });
      if (this.retry !== m0) return;
      kind = r.wBefore - winFor(scoreOf(res), m.color) <= 5 ? 'excellent' : 'mistake';
    }
    const ok = kind !== 'mistake';
    sound.play(ok ? 'good' : 'bad');
    this.ui.board.setMarks({ last: [from, to], tint: CLASSES[kind].color, badge: { square: to, ...CLASSES[kind] } });
    this.text.replaceChildren(t(kind === 'best' ? 'rev.retryOk' : ok ? 'rev.retryGood' : 'rev.retryNo', { san: m.san }));
    if (ok) { this.actions.replaceChildren(button(t('rev.go'), () => this.#explore(this.ply - 1, m.uci), 'primary')); return; }
    setTimeout(() => { if (this.retry === m0) { this.trial = new GameSession({ players: this.game.players, startFen: m0.before }); this.#trialPosition(); } }, 900);
  }

  // --- drawing ------------------------------------------------------------
  #draw(animate = true) {
    if (!this.active) return;
    this.showing = false;
    const g = this.game, { board, evalBar } = this.ui, m = g.moves[this.ply - 1], fen = g.fenAt(this.ply), map = parsePlacement(fen);
    const r = this.report?.moves[this.ply - 1];
    board.setPosition(map, { animate: animate && settings.get('anim') });
    board.setMarks({
      last: m ? [m.from, m.to] : [], tint: r && this.mode === 'walk' ? CLASSES[r.kind].color : null,
      check: m?.check ? findKing(map, fen.split(' ')[1]) : null,
      badge: r && this.mode === 'walk' ? { square: m.to, ...CLASSES[r.kind] } : null,
    });
    board.setArrows(r && this.mode === 'walk' && BAD.has(r.kind) && r.best ? [arrow(r.best)] : []);
    drawTrays(this.ui, g.moves.slice(0, this.ply), map);
    if (this.report) {
      evalBar.set(scoreOf(this.evals[this.ply]));
      this.graph.render(this.report.wins, this.report.moves, this.ply);
      this.list.render(g.moves, this.ply, this.kinds, g.startTurn);
    }
  }
}
