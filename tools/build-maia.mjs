// npm run maia -- maia-1100.pb.gz [...]: packs Maia networks (https://github.com/CSSLab/maia-chess, folder maia_weights)
// for src/engine/human.js. Only the part that chooses moves is kept, with weights rounded to 8 bits: about 0.6 MB each.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { gunzipSync } from 'node:zlib';

/** Protocol buffer message -> { field number: [values] }. */
function fields(buf) {
  const out = {};
  let i = 0;
  const varint = () => { let r = 0, s = 1, b; do { b = buf[i++]; r += (b & 127) * s; s *= 128; } while (b > 127); return r; };
  while (i < buf.length) {
    const key = varint(), type = key & 7, n = type === 0 ? 0 : type === 5 ? 4 : type === 1 ? 8 : varint();
    (out[key >> 3] ??= []).push(type === 0 ? varint() : buf.subarray(i, i += n));
  }
  return out;
}
/** A layer is stored as 16-bit steps between its smallest and largest value. */
function layer(buf) {
  const { 1: [lo] = [], 2: [hi] = [], 3: [data] } = fields(buf);
  const min = lo?.readFloatLE() ?? 0, max = hi?.readFloatLE() ?? 0;
  return Float32Array.from({ length: data.length / 2 }, (_, i) => data.readUInt16LE(i * 2) / 65535 * (max - min) + min);
}
const layers = buf => Object.fromEntries(Object.entries(fields(buf)).map(([k, [v]]) => [k, layer(v)]));

/** A convolution with its batch normalisation folded in. */
function conv(buf) {
  const { 1: weights, 2: biases, 3: means, 4: variances, 5: gammas, 6: betas } = layers(buf);
  if (!means) return { weights, biases };
  const row = weights.length / means.length, k = means.map((_, o) => (gammas?.[o] ?? 1) / Math.sqrt(variances[o] + 1e-5));
  return { weights: weights.map((w, i) => w * k[Math.floor(i / row)]), biases: means.map((m, o) => (betas?.[o] ?? 0) - m * k[o]) };
}

for (const file of process.argv.slice(2)) {
  const net = fields(fields(gunzipSync(readFileSync(file)))[10][0]);
  const parts = [conv(net[1][0])];
  for (const block of net[2].map(fields)) {
    const se = layers(block[3][0]);
    parts.push(conv(block[1][0]), conv(block[2][0]), { weights: se[1], biases: se[2] }, { weights: se[3], biases: se[4] });
  }
  parts.push(conv(net[11][0]), conv(net[3][0]));
  const floats = [], bytes = [];
  for (const { weights, biases } of parts) {
    const row = weights.length / biases.length;
    biases.forEach((bias, o) => {
      const w = weights.subarray(o * row, (o + 1) * row), step = w.reduce((m, x) => Math.max(m, Math.abs(x)), 0) / 127 || 1;
      floats.push(step, bias);
      for (const x of w) bytes.push(Math.round(x / step));
    });
  }
  const out = new URL(`../vendor/maia/${basename(file).replace(/\..*$/, '')}.bin`, import.meta.url);
  writeFileSync(out, Buffer.concat([Buffer.from(Float32Array.from(floats).buffer), Buffer.from(Int8Array.from(bytes).buffer)]));
  console.log(out.pathname, floats.length * 4 + bytes.length, 'bayt');
}
