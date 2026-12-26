// The networks in a worker of their own (opened by openHuman in human.js).
import { humanMoves } from './human.js';

onmessage = async ({ data: { id, name, fens } }) => {
  try { postMessage({ id, moves: await humanMoves(name, fens) }); } catch (e) { postMessage({ id, error: String(e) }); }
};
