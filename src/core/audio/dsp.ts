/** Small stateful DSP blocks. All run identically in the preview worker and in the export process. */
import { EQ_FREQS } from '../defaults.ts';
import type { AudioProps } from '../types.ts';
export const SR = 48000;
export const dB = (x: number) => Math.pow(10, x / 20);
export type St = [Float32Array, Float32Array];

export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0; z: number[][] = [[0, 0], [0, 0]];
  constructor(type: 'peak' | 'low' | 'high' | 'lp' | 'hp' | 'bp', f: number, g = 0, q = 0.9) {
    const A = Math.pow(10, g / 40), w = 2 * Math.PI * Math.min(f, SR * 0.49) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q); let b: number[], a: number[]; const s = 2 * Math.sqrt(A) * al;
    if (type === 'peak') { b = [1 + al * A, -2 * c, 1 - al * A]; a = [1 + al / A, -2 * c, 1 - al / A]; }
    else if (type === 'low') { b = [A * ((A + 1) - (A - 1) * c + s), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - s)]; a = [(A + 1) + (A - 1) * c + s, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - s]; }
    else if (type === 'high') { b = [A * ((A + 1) + (A - 1) * c + s), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - s)]; a = [(A + 1) - (A - 1) * c + s, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - s]; }
    else if (type === 'lp') { b = [(1 - c) / 2, 1 - c, (1 - c) / 2]; a = [1 + al, -2 * c, 1 - al]; }
    else if (type === 'hp') { b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]; a = [1 + al, -2 * c, 1 - al]; }
    else { b = [al, 0, -al]; a = [1 + al, -2 * c, 1 - al]; }
    this.b0 = b[0] / a[0]; this.b1 = b[1] / a[0]; this.b2 = b[2] / a[0]; this.a1 = a[1] / a[0]; this.a2 = a[2] / a[0];
  }
  run(s: St) { for (let ch = 0; ch < 2; ch++) { const x = s[ch], z = this.z[ch]; let z1 = z[0], z2 = z[1]; for (let i = 0; i < x.length; i++) { const v = x[i], y = this.b0 * v + z1; z1 = this.b1 * v - this.a1 * y + z2; z2 = this.b2 * v - this.a2 * y; x[i] = y; } z[0] = Math.abs(z1) < 1e-20 ? 0 : z1; z[1] = Math.abs(z2) < 1e-20 ? 0 : z2; } }
}
export class Compressor {
  env = 0;
  run(s: St, thr: number, ratio: number, att: number, rel: number, makeup: number) {
    const a = Math.exp(-1 / (SR * Math.max(att, 0.1) / 1000)), r = Math.exp(-1 / (SR * Math.max(rel, 1) / 1000)), mk = dB(makeup), [L, R] = s;
    for (let i = 0; i < L.length; i++) {
      const p = Math.max(Math.abs(L[i]), Math.abs(R[i]), 1e-6), over = Math.max(0, 20 * Math.log10(p) - thr) * (1 - 1 / ratio);
      this.env = over > this.env ? a * this.env + (1 - a) * over : r * this.env + (1 - r) * over;
      const g = dB(-this.env) * mk; L[i] *= g; R[i] *= g;
    }
  }
}
export class Gate {
  env = 0; g = 0;
  run(s: St, thr: number) {
    const t = dB(thr), [L, R] = s, rl = Math.exp(-1 / (SR * 0.05));
    for (let i = 0; i < L.length; i++) { this.env = Math.max(Math.abs(L[i]), Math.abs(R[i]), this.env * rl); const want = this.env > t ? 1 : 0; this.g += (want - this.g) * (want ? 0.01 : 0.0006); L[i] *= this.g; R[i] *= this.g; }
  }
}
export class Delay { b: Float32Array; i = 0; constructor(n: number) { this.b = new Float32Array(Math.max(1, n | 0)); } tick(x: number, fb: number) { const y = this.b[this.i]; this.b[this.i] = x + y * fb; this.i = (this.i + 1) % this.b.length; return y; } }
export class Reverb {
  c: Delay[][]; a: Delay[][]; lp = [0, 0, 0, 0, 0, 0, 0, 0];
  constructor(size = 1) { this.c = [0, 23].map(o => [1557, 1617, 1491, 1422].map(n => new Delay((n + o) * size))); this.a = [0, 23].map(o => [225, 556].map(n => new Delay(n + o))); }
  run(s: St, fb: number, wet: number) {
    for (let ch = 0; ch < 2; ch++) for (let i = 0, x = s[ch]; i < x.length; i++) {
      let o = 0; const v = x[i] * 0.35;
      for (let k = 0; k < 4; k++) { const d = this.c[ch][k], y = d.b[d.i], q = ch * 4 + k; this.lp[q] = y * 0.7 + this.lp[q] * 0.3; d.b[d.i] = v + this.lp[q] * fb; d.i = (d.i + 1) % d.b.length; o += y; }
      for (const d of this.a[ch]) { const y = d.b[d.i], w = o + y * 0.5; d.b[d.i] = w; d.i = (d.i + 1) % d.b.length; o = y - w * 0.5; }
      x[i] = x[i] * (1 - wet * 0.4) + o * wet;
    }
  }
}
export const VOICES: Record<string, { fr: string; en: string; pitch?: number }> = {
  none: { fr: 'Aucun', en: 'None' }, deep: { fr: 'Grave', en: 'Deep', pitch: -5 }, high: { fr: 'Aigu', en: 'High', pitch: 5 }, chipmunk: { fr: 'Écureuil', en: 'Chipmunk', pitch: 9 }, monster: { fr: 'Monstre', en: 'Monster', pitch: -9 },
  robot: { fr: 'Robot', en: 'Robot' }, phone: { fr: 'Téléphone', en: 'Phone' }, mega: { fr: 'Mégaphone', en: 'Megaphone' }, echo: { fr: 'Écho', en: 'Echo' }, hall: { fr: 'Grande salle', en: 'Hall' }, room: { fr: 'Pièce', en: 'Room' }, under: { fr: 'Sous l’eau', en: 'Underwater' }, alien: { fr: 'Extraterrestre', en: 'Alien', pitch: 3 }, tremolo: { fr: 'Trémolo', en: 'Tremolo' },
};
/** Per-clip insert chain: gate → EQ → voice effect → compressor. */
export class Chain {
  key = ''; eq: Biquad[] = []; fx: Biquad[] = []; comp = new Compressor(); gate = new Gate(); rev?: Reverb; dl?: Delay[]; ph = 0;
  run(s: St, a: AudioProps) {
    const key = JSON.stringify([a.eqOn && a.eq, a.voice]);
    if (key !== this.key) {
      this.key = key; this.rev = undefined; this.dl = undefined; this.fx = [];
      this.eq = a.eqOn ? a.eq.map((g, i) => new Biquad(i === 0 ? 'low' : i === a.eq.length - 1 ? 'high' : 'peak', EQ_FREQS[i], g)).filter((_, i) => a.eq[i] !== 0) : [];
      if (a.voice === 'phone') this.fx = [new Biquad('hp', 400), new Biquad('hp', 400), new Biquad('lp', 3000), new Biquad('lp', 3000)];
      if (a.voice === 'mega') this.fx = [new Biquad('hp', 600), new Biquad('lp', 4500), new Biquad('peak', 1800, 9)];
      if (a.voice === 'under') this.fx = [new Biquad('lp', 500), new Biquad('lp', 700)];
      if (a.voice === 'hall') this.rev = new Reverb(1.4); if (a.voice === 'room') this.rev = new Reverb(0.6);
      if (a.voice === 'echo') this.dl = [new Delay(SR * 0.28), new Delay(SR * 0.28)]; if (a.voice === 'robot') this.dl = [new Delay(SR * 0.009), new Delay(SR * 0.009)];
    }
    if (a.gate.on) this.gate.run(s, a.gate.threshold);
    for (const b of this.eq) b.run(s);
    const k = a.voiceAmt, n = s[0].length;
    for (const b of this.fx) b.run(s);
    if (this.rev) this.rev.run(s, a.voice === 'hall' ? 0.86 : 0.7, k);
    if (a.voice === 'mega' || a.voice === 'phone') for (const x of s) for (let i = 0; i < n; i++) x[i] = Math.tanh(x[i] * (1 + 5 * k)) * 0.8;
    if (a.voice === 'echo') s.forEach((x, c) => { for (let i = 0; i < n; i++) x[i] += this.dl![c].tick(x[i], 0.45) * k; });
    if (a.voice === 'robot') s.forEach((x, c) => { for (let i = 0; i < n; i++) { const m = Math.sin(2 * Math.PI * 55 * (this.ph + i) / SR); x[i] = x[i] * (1 - k) + (x[i] * m * 1.3 + this.dl![c].tick(x[i], 0.6) * 0.6) * k; } });
    if (a.voice === 'alien') for (const x of s) for (let i = 0; i < n; i++) x[i] *= 1 - k + k * Math.sin(2 * Math.PI * (180 + 40 * Math.sin((this.ph + i) / SR * 20)) * (this.ph + i) / SR) * 1.4;
    if (a.voice === 'tremolo') for (const x of s) for (let i = 0; i < n; i++) x[i] *= 1 - k * (0.5 + 0.5 * Math.sin(2 * Math.PI * 6 * (this.ph + i) / SR));
    this.ph += n;
    if (a.comp.on) this.comp.run(s, a.comp.threshold, a.comp.ratio, a.comp.attack, a.comp.release, a.comp.makeup);
  }
}
/** Peak limiter: no overs, no latency (gain ramps down inside the block, recovers slowly). */
export class Limiter {
  g = 1;
  run(s: St, ceil = 0.97) {
    const [L, R] = s, n = L.length, want = new Float32Array(n); const rel = 1 - Math.exp(-1 / (SR * 0.12));
    for (let i = 0; i < n; i++) { const p = Math.max(Math.abs(L[i]), Math.abs(R[i])); want[i] = p > ceil ? ceil / p : 1; }
    for (let i = n - 2; i >= 0; i--) want[i] = Math.min(want[i], want[i + 1] + 1 / 192);
    for (let i = 0; i < n; i++) { this.g = Math.min(want[i], this.g + (1 - this.g) * rel); L[i] *= this.g; R[i] *= this.g; }
  }
}
export function wav(s: St, sr = SR): Uint8Array {
  const n = s[0].length, b = new ArrayBuffer(44 + n * 4), d = new DataView(b); const w = (o: number, t: string) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); d.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 2, true); d.setUint32(24, sr, true); d.setUint32(28, sr * 4, true); d.setUint16(32, 4, true); d.setUint16(34, 16, true); w(36, 'data'); d.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) d.setInt16(44 + i * 4 + c * 2, Math.max(-1, Math.min(1, s[c][i])) * 32767, true);
  return new Uint8Array(b);
}
