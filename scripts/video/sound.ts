/** The soundtrack, all synthesised here: the narration, a quiet pad under it and a few small effects. */
import { writeFileSync } from "node:fs";

export const RATE = 48_000;
export type Effect = "pop" | "click" | "seal" | "stamp" | "chime" | "tick";
export type Voice = { at: number; samples: Float32Array; rate: number };

/** Repeatable noise, so two renders of the same story sound the same. */
let seed = 7;
const noise = () => ((seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647) * 2 - 1;

const effects: Record<Effect, [seconds: number, wave: (t: number) => number]> = {
  pop: [0.09, (t) => Math.sin(2 * Math.PI * (430 + 2600 * t) * t) * Math.exp(-t * 40) * 0.13],
  click: [0.05, (t) => (noise() * 0.6 + Math.sin(2 * Math.PI * 1800 * t)) * Math.exp(-t * 140) * 0.16],
  tick: [0.03, (t) => Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t * 220) * 0.07],
  seal: [0.35, (t) => Math.sin(2 * Math.PI * (150 - 120 * t) * t) * Math.exp(-t * 14) * 0.4 + noise() * Math.exp(-t * 90) * 0.08],
  stamp: [0.9, (t) => Math.sin(2 * Math.PI * (85 - 30 * t) * t) * Math.exp(-t * 6) * 0.6 + noise() * Math.exp(-t * 28) * 0.22],
  chime: [1.6, (t) => [659.25, 987.77, 1318.5].reduce((sum, f, i) => sum + (t > i * 0.09 ? Math.sin(2 * Math.PI * f * t) * Math.exp(-(t - i * 0.09) * 3.2) : 0), 0) * 0.07],
};

export function soundtrack(path: string, seconds: number, voices: Voice[], events: [number, Effect][]) {
  const length = Math.ceil(seconds * RATE);
  const speech = new Float32Array(length);
  for (const { at, samples, rate } of voices) {
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
    const start = Math.round(at * RATE);
    const count = Math.floor((samples.length * RATE) / rate);
    for (let i = 0; i < count && start + i < length; i++) {
      const x = (i * rate) / RATE;
      const a = samples[Math.floor(x)]!;
      const b = samples[Math.min(samples.length - 1, Math.floor(x) + 1)]!;
      speech[start + i]! += ((a + (b - a) * (x % 1)) / peak) * 0.82;
    }
  }

  const out = new Float32Array(length);
  // Two slow chords take turns. The pad drops back while someone is talking.
  const chords = [[110, 164.81, 220, 277.18], [98, 146.83, 196, 246.94]];
  let talking = 0;
  for (let i = 0; i < length; i++) {
    const t = i / RATE;
    talking += (Math.min(1, Math.abs(speech[i]!) * 12) - talking) * (Math.abs(speech[i]!) > talking ? 0.002 : 0.00004);
    const turn = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 24);
    let pad = 0;
    for (const [c, chord] of chords.entries()) {
      const weight = c === 0 ? 1 - turn : turn;
      for (const [n, f] of chord.entries()) {
        pad += weight * Math.sin(2 * Math.PI * f * t + n) * (0.75 + 0.25 * Math.sin(2 * Math.PI * (0.11 + n * 0.05) * t));
      }
    }
    const fade = Math.min(1, t / 2, (seconds - t) / 3);
    out[i] = speech[i]! + pad * 0.011 * (1 - talking * 0.55) * Math.max(0, fade);
  }

  for (const [at, kind] of events) {
    const [duration, wave] = effects[kind];
    const start = Math.round(at * RATE);
    for (let i = 0; i < duration * RATE && start + i < length; i++) out[start + i]! += wave(i / RATE);
  }

  // A soft ceiling, so a stamp landing on a word cannot clip.
  for (let i = 0; i < length; i++) {
    const loud = Math.abs(out[i]!);
    if (loud > 0.7) out[i] = Math.sign(out[i]!) * (0.7 + 0.2 * Math.tanh((loud - 0.7) / 0.2));
  }

  const wav = Buffer.alloc(44 + length * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + length * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(length * 2, 40);
  for (let i = 0; i < length; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[i]!)) * 32767), 44 + i * 2);
  writeFileSync(path, wav);
}
