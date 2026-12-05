/**
 * 効果音(Web Audio でその場で合成するので音声ファイル不要)。
 * ブラウザの制約で、最初に一度ボタンを押して enable() してから鳴る。
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = false;
let volume = 0.6;

export function soundEnabled() {
  return enabled;
}

export async function enableSound(on = true) {
  enabled = on;
  if (!on) return;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") await ctx.resume();
}

export function setVolume(v: number) {
  volume = v;
  if (master) master.gain.value = v;
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "square", gain = 0.2, slideTo?: number) {
  if (!ctx || !master) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, start);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, start + dur);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(master);
  o.start(start);
  o.stop(start + dur + 0.02);
}

function noise(start: number, dur: number, gain = 0.15, hp = 800) {
  if (!ctx || !master) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = hp;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start(start);
}

const t0 = () => ctx!.currentTime + 0.01;
const ready = () => enabled && ctx && ctx.state === "running";

/** ドラムロール(数字ルーレット中) */
export function drumroll(ms: number) {
  if (!ready()) return;
  const s = t0();
  const n = Math.floor(ms / 45);
  for (let i = 0; i < n; i++) noise(s + i * 0.045, 0.04, 0.08 + (i / n) * 0.12, 1500);
}

/** 数字が決まった */
export function ding() {
  if (!ready()) return;
  const s = t0();
  noise(s, 0.18, 0.35, 300);
  tone(1318, s, 0.5, "triangle", 0.25);
  tone(1760, s + 0.06, 0.6, "triangle", 0.18);
}

export function reach() {
  if (!ready()) return;
  const s = t0();
  for (let i = 0; i < 3; i++) tone(660, s + i * 0.22, 0.18, "sawtooth", 0.18, 990);
  tone(990, s + 0.7, 0.5, "square", 0.2);
}

export function fanfare() {
  if (!ready()) return;
  const s = t0();
  const notes = [523, 659, 784, 1047, 784, 1047, 1319];
  notes.forEach((f, i) => tone(f, s + i * 0.12, i === notes.length - 1 ? 0.9 : 0.14, "square", 0.18));
  notes.forEach((f, i) => tone(f / 2, s + i * 0.12, 0.14, "triangle", 0.12));
  noise(s + 0.84, 0.6, 0.25, 200);
}

export function chime() {
  if (!ready()) return;
  const s = t0();
  tone(880, s, 0.25, "sine", 0.25);
  tone(1320, s + 0.12, 0.4, "sine", 0.22);
}

export function coin() {
  if (!ready()) return;
  const s = t0();
  tone(988, s, 0.08, "square", 0.15);
  tone(1319, s + 0.08, 0.4, "square", 0.15);
}

let lastPop = 0;
/** スタンプ(連打されても鳴りすぎないよう間引く) */
export function pop() {
  if (!ready()) return;
  const now = performance.now();
  if (now - lastPop < 90) return;
  lastPop = now;
  tone(500 + Math.random() * 500, t0(), 0.09, "sine", 0.12, 1400);
}

export function tick() {
  if (!ready()) return;
  tone(1000, t0(), 0.06, "square", 0.12);
}

export function kanpai() {
  if (!ready()) return;
  const s = t0();
  noise(s, 0.3, 0.3, 2500);
  [784, 988, 1175, 1568].forEach((f, i) => tone(f, s + 0.05 + i * 0.09, 0.5, "triangle", 0.2));
}
