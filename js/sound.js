// All sounds are made on the spot from filtered noise and short tones.

const KEY = 'typewriter-journal:quiet';
let context;
let output;
let noise;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* sound stays on */ }

export const isMuted = () => muted;

export function setMuted(value) {
  muted = value;
  try { localStorage.setItem(KEY, value ? '1' : '0'); } catch { /* lasts until reload */ }
}

function ready() {
  if (muted) return false;
  if (!context) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    context = new Audio();
    // Pushes these very short sounds up to a level laptop speakers can manage.
    output = context.createGain();
    output.gain.value = 3;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.08;
    output.connect(limiter).connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate / 2, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (context.state !== 'running') context.resume().catch(() => {});
  return true;
}

function envelope(at, volume, length) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(output);
  return gain;
}

function tick(delay, frequency, volume, length, q = 1) {
  const at = context.currentTime + delay;
  const source = context.createBufferSource();
  source.buffer = noise;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = q;
  source.connect(filter).connect(envelope(at, volume, length));
  source.start(at, Math.random() * 0.2, length);
}

function tone(delay, frequency, volume, length) {
  const at = context.currentTime + delay;
  const source = context.createOscillator();
  source.frequency.value = frequency;
  source.connect(envelope(at, volume, length));
  source.start(at);
  source.stop(at + length);
}

// Safari only allows sound to start during a key press, click or tap, which
// the "input" events that play most sounds don't count as.
for (const type of ['keydown', 'pointerdown', 'pointerup', 'click']) {
  document.addEventListener(type, ready, { capture: true, passive: true });
}

const vary = (n) => n * (0.88 + Math.random() * 0.24);

export function strike() {
  if (!ready()) return;
  tick(0, vary(2600), vary(0.5), 0.035);
  tick(0.012, vary(900), vary(0.35), 0.05, 2);
  tone(0, vary(140), 0.12, 0.05);
}

export function space() {
  if (!ready()) return;
  tick(0, vary(600), 0.3, 0.05);
  tone(0, vary(95), 0.14, 0.06);
}

export function back() {
  if (!ready()) return;
  tick(0, vary(1500), 0.22, 0.03);
}

export function bell() {
  if (!ready()) return;
  tone(0, 2093, 0.07, 0.9);
  tone(0, 5274, 0.025, 0.5);
}

export function carriageReturn() {
  if (!ready()) return;
  for (let i = 0; i < 9; i++) tick(i * 0.022, 1900 + i * 60, 0.1, 0.018, 3);
  tick(0.21, 500, 0.45, 0.08);
  tone(0.21, 80, 0.16, 0.08);
}

export function pull() {
  if (!ready()) return;
  for (let i = 0; i < 24; i++) tick(i * i * 0.0011, 2400 + i * 50, 0.13, 0.016, 4);
}
