// Short synthesized sounds: no audio files to download.
let ctx;
function tone(freq, at, dur, type = 'sine', vol = .2, slide = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t0 = ctx.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(.0008, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur);
}
function knock(at = 0, vol = .5, pitch = 900) {
  const n = ctx.sampleRate * .05, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * .12));
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf; f.type = 'bandpass'; f.frequency.value = pitch; f.Q.value = 1.1; g.gain.value = vol;
  s.connect(f).connect(g).connect(ctx.destination);
  s.start(ctx.currentTime + at);
}
const SOUNDS = {
  move: () => { knock(0, .8, 750); tone(170, 0, .07, 'sine', .25, -60); },
  capture: () => { knock(0, 1.1, 1500); knock(.035, .8, 700); tone(130, .02, .1, 'triangle', .3, -50); },
  castle: () => { knock(0, .8, 750); knock(.11, .8, 650); },
  check: () => { knock(0, .8, 900); tone(620, .02, .16, 'triangle', .16); tone(830, .1, .2, 'triangle', .12); },
  premove: () => knock(0, .35, 1800),
  end: () => [392, 494, 587, 784].forEach((f, i) => tone(f, i * .11, .4, 'triangle', .13)),
  good: () => { tone(660, 0, .14, 'triangle', .14); tone(990, .09, .24, 'triangle', .12); },
  bad: () => tone(200, 0, .22, 'sawtooth', .07, -80),
  low: () => tone(880, 0, .08, 'square', .05),
};
export const sound = {
  enabled: true,
  play(name) {
    if (!this.enabled) return;
    try {
      ctx ??= new (window.AudioContext ?? window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      SOUNDS[name]?.();
    } catch { /* audio is optional */ }
  },
  forMove(m) { this.play(m.check ? 'check' : m.captured ? 'capture' : m.san.startsWith('O-O') ? 'castle' : 'move'); },
};
