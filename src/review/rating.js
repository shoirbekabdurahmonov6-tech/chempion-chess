// "Game rating": how strong the play in one game looked.
//
// Every move that was a choice says how well it fits a player of each rating (skill.js). One game is still
// little evidence, so the search starts from what is already known about the player and the moves pull it
// up or down. Play far from the usual level is rare but possible, so clear evidence can carry it any distance.
import { LEVELS } from './skill.js';

const TRUST = 0.4;                                     // moves of one game resemble each other: less evidence than their number suggests
const SPREAD = 500;                                    // how far one game usually lies from the player's level
const UNKNOWN = { elo: 1500, spread: 1000 };           // starting point when a player's rating is not known
const SURPRISE = 0.05;                                 // share of games that may lie anywhere
const FEWEST = 5;                                      // moves needed to say anything

/** Reads a curve given at LEVELS between its points. */
function at(curve, rating) {
  const i = Math.min(LEVELS.length - 2, Math.floor((rating - LEVELS[0]) / (LEVELS[1] - LEVELS[0]))), k = (rating - LEVELS[i]) / (LEVELS[1] - LEVELS[0]);
  return curve[i] + (curve[i + 1] - curve[i]) * k;
}

/**
 * @param {{color:string, skill?:number[]}[]} moves
 * @param {{elo?:number}} player
 */
export function gameRating(moves, color, player) {
  const mine = moves.filter(m => m.color === color && m.skill);
  if (mine.length < FEWEST) return null;
  const fit = LEVELS.map((_, i) => TRUST * mine.reduce((n, m) => n + m.skill[i], 0)), top = Math.max(...fit);
  const usual = player.elo || UNKNOWN.elo, spread = player.elo ? SPREAD : UNKNOWN.spread;
  const ratings = [];
  for (let r = LEVELS[0]; r <= LEVELS.at(-1); r += 50) ratings.push(r);
  const near = ratings.map(r => Math.exp(-(((r - usual) / spread) ** 2) / 2)), all = near.reduce((a, b) => a + b);
  const odds = ratings.map((r, i) => Math.exp(at(fit, r) - top) * ((1 - SURPRISE) * near[i] / all + SURPRISE / ratings.length));
  const sum = odds.reduce((a, b) => a + b);
  return Math.round(ratings.reduce((n, r, i) => n + r * odds[i], 0) / sum / 50) * 50;
}
