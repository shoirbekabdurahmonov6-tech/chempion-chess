// Turns a classified move into one or two plain sentences.
import { Chess } from '../../vendor/chess.js';
import { exchangeGain, BAD } from './classify.js';
import { VALUE } from '../core/board-map.js';
import { t } from '../i18n/index.js';

export function toSan(fen, uci) {
  if (!uci) return '';
  try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; }
}
/** An engine line as readable notation: "12. Nf3 Nc6 13. Bb5". */
export function lineToSan(fen, pv, max = 8) {
  const c = new Chess(fen), out = [];
  let no = +fen.split(' ')[5] || 1;
  for (const u of pv.slice(0, max)) {
    const white = c.turn() === 'w';
    let m;
    try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    out.push((white ? `${no}. ` : out.length ? '' : `${no}… `) + m.san);
    if (!white) no++;
  }
  return out.join(' ');
}
const mateIn = (score, color) => ('mate' in score && (score.mate > 0) === (color === 'w') ? Math.ceil(Math.abs(score.mate)) : 0);
const pieceName = p => t('piece.' + p.toUpperCase());
const cap = s => s[0].toUpperCase() + s.slice(1);

/**
 * Piece type won by playing `uci`, or null when nothing worth naming is won.
 * `prev` is the move just played: taking back on its square is a trade, not a win.
 */
function wonPiece(fen, uci, prev) {
  if (!uci) return null;
  const c = new Chess(fen), to = uci.slice(2, 4), target = c.get(to);
  if (!target || target.type === 'p') return null;
  const paid = prev?.captured && prev.to === to ? VALUE[prev.captured] : 0;
  return exchangeGain(c, to) - paid >= 2 ? target.type : null;
}

/** @param {object} m move record  @param {object} r review entry for it  @param {object} prev move before it */
export function explain(m, r, prev, openingName) {
  const san = m.san, best = toSan(m.before, r.best), out = [];
  if (san.includes('#')) return `${san}. ${t('coach.mate')}`;
  out.push(t('coach.' + r.kind, { san }));
  const opp = m.color === 'w' ? 'b' : 'w';

  if (r.kind === 'book') { if (openingName) out.push(t('coach.theory', { name: openingName })); return out.join(' '); }
  if (r.kind === 'forced') return out[0];
  if (r.kind === 'brilliant') { out.push(t('coach.sacrifice', { piece: cap(sacrificed(m)) })); return out.join(' '); }
  if (!BAD.has(r.kind)) {
    const mate = mateIn(r.score, m.color);
    if (mate) out.push(t('coach.mateFor', { n: mate }));
    else if (r.kind === 'great') out.push(t(r.wBefore >= 60 && m.captured ? 'coach.punish' : 'coach.only'));
    else if (m.captured && wonPiece(m.before, m.uci, prev)) out.push(t('coach.wins', { piece: pieceName(m.captured) }));
    else if (r.kind === 'good' && best) out.push(t('coach.better', { best }));
    return out.join(' ');
  }
  // What went wrong, most important reason first.
  const missed = mateIn(r.before, m.color), allowed = mateIn(r.score, opp);
  const replyPiece = wonPiece(m.after, r.reply[0], m), couldWin = wonPiece(m.before, r.best, prev);
  if (allowed && !mateIn(r.before, opp)) out.push(t('coach.mateAllowed', { n: allowed }));
  else if (missed && !mateIn(r.score, m.color)) return [...out, t('coach.mateMissed', { n: missed, best })].join(' ');
  else if (replyPiece) out.push(t('coach.hangs', { reply: toSan(m.after, r.reply[0]), piece: pieceName(replyPiece) }));
  else if (couldWin) return [...out, t('coach.winsWas', { best, piece: pieceName(couldWin) })].join(' ');
  else if (r.wBefore >= 65 && r.wAfter < 58) out.push(t('coach.lostWin'));
  else if (r.wBefore >= 42 && r.wAfter < 35) out.push(t('coach.nowWorse'));
  if (best) out.push(t('coach.better', { best }));
  return out.join(' ');
}
function sacrificed(m) {
  const c = new Chess(m.after);
  let worst = 0, type = m.piece;
  for (const x of c.moves({ verbose: true })) if (x.captured && x.captured !== 'p') {
    const g = exchangeGain(c, x.to);
    if (g > worst) { worst = g; type = x.captured; }
  }
  return pieceName(type);
}
