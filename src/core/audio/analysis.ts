import type { Pcm } from './mixer.ts';
import { Biquad, SR, type St } from './dsp.ts';
/** Loudness envelope (RMS) every hop seconds, mono. */
export async function envelope(p: Pcm, hop = 0.01, from = 0, to = p.frames / SR, onProg?: (x: number) => void): Promise<Float32Array> {
  const h = Math.round(hop * SR), a = Math.round(from * SR), n = Math.max(0, Math.floor((Math.min(p.frames, to * SR) - a) / h)), e = new Float32Array(n), B = 200;
  for (let i = 0; i < n; i += B) { const m = Math.min(B, n - i), [L, R] = await p.read(a + i * h, m * h); for (let j = 0; j < m; j++) { let s = 0; for (let k = j * h; k < (j + 1) * h; k++) { const v = (L[k] + R[k]) / 2; s += v * v; } e[i + j] = Math.sqrt(s / h); } onProg?.(i / n); }
  return e;
}
export async function silences(p: Pcm, opt: { from: number; to: number; db: number; min: number; pad: number }): Promise<[number, number][]> {
  const hop = 0.01, e = await envelope(p, hop, opt.from, opt.to), th = Math.pow(10, opt.db / 20), r: [number, number][] = []; let s = -1;
  for (let i = 0; i <= e.length; i++) { const q = i < e.length && e[i] < th; if (q && s < 0) s = i; if (!q && s >= 0) { const a = opt.from + s * hop + (s === 0 ? 0 : opt.pad), b = opt.from + i * hop - (i === e.length ? 0 : opt.pad); if (b - a >= opt.min) r.push([a, b]); s = -1; } }
  return r;
}
/** Onset-based beat tracker: band energy flux → autocorrelation tempo → dynamic-programming beat path (Ellis 2007). */
export async function beats(p: Pcm, from = 0, to = p.frames / SR): Promise<{ bpm: number; beats: number[] }> {
  const hop = 480, a0 = Math.round(from * SR), n = Math.floor((Math.min(p.frames, to * SR) - a0) / hop); if (n < 200) return { bpm: 0, beats: [] };
  const on = new Float32Array(n), bands = [new Biquad('lp', 150), new Biquad('bp', 1000, 0, 0.7), new Biquad('hp', 5000)], prev = [0, 0, 0], B = 100;
  for (let i = 0; i < n; i += B) {
    const m = Math.min(B, n - i), s = await p.read(a0 + i * hop, m * hop);
    bands.forEach((b, bi) => { const x: St = [s[0].slice(), s[1].slice()]; b.run(x); for (let j = 0; j < m; j++) { let e = 0; for (let k = j * hop; k < (j + 1) * hop; k++) { const v = x[0][k] + x[1][k]; e += v * v; } const l = Math.log10(1e-6 + e / hop); on[i + j] += Math.max(0, l - prev[bi]); prev[bi] = l; } });
  }
  on[0] = 0; let mean = 0; for (const v of on) mean += v / n; let sd = 0; for (const v of on) sd += (v - mean) ** 2 / n; sd = Math.sqrt(sd) || 1; for (let i = 0; i < n; i++) on[i] = Math.max(0, (on[i] - mean) / sd);
  let bl = 50, bs = -1; for (let lag = 30; lag <= 120; lag++) { let s = 0; for (let i = lag; i < n; i++) s += on[i] * on[i - lag]; s = s / (n - lag) * Math.exp(-0.5 * (Math.log2(lag / 50) / 0.9) ** 2); if (s > bs) { bs = s; bl = lag; } }
  const sc = new Float32Array(n), bk = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) { let b = 0; for (let l = Math.round(bl / 2); l <= bl * 2 && l <= i; l++) { const q = sc[i - l] - 8 * Math.log(l / bl) ** 2; if (q > b) { b = q; bk[i] = i - l; } } sc[i] = on[i] + b; }
  let e = n - 1; for (let i = Math.max(0, n - bl); i < n; i++) if (sc[i] > sc[e]) e = i;
  const r: number[] = []; for (let i = e; i >= 0; i = bk[i]) { r.push(from + i * hop / SR); if (bk[i] < 0) break; } r.reverse();
  const d = r.slice(1).map((x, i) => x - r[i]).sort((x, y) => x - y);
  return { bpm: d.length ? Math.round(60 / d[d.length >> 1] * 10) / 10 : 0, beats: r };
}
/** Offset (s) to add to b so that it lines up with a, from the cross-correlation of the envelopes' onsets. */
export async function alignOffset(a: Pcm, b: Pcm, max = 600): Promise<{ offset: number; score: number }> {
  const hop = 0.01, f = async (p: Pcm) => { const e = await envelope(p, hop, 0, Math.min(max, p.frames / SR)); const d = new Float32Array(e.length); let m = 0; for (let i = 1; i < e.length; i++) { d[i] = Math.log(1e-4 + e[i]) - Math.log(1e-4 + e[i - 1]); m += d[i] / e.length; } for (let i = 0; i < d.length; i++) d[i] -= m; return d; };
  const x = await f(a), y = await f(b); let best = 0, bs = -Infinity; const nx = Math.sqrt(x.reduce((s, v) => s + v * v, 0)), ny = Math.sqrt(y.reduce((s, v) => s + v * v, 0));
  const lo = -(y.length - 50), hi = x.length - 50; for (let l = lo; l < hi; l++) { let s = 0; for (let i = Math.max(0, -l), e = Math.min(y.length, x.length - l); i < e; i++) s += x[i + l] * y[i]; if (s > bs) { bs = s; best = l; } }
  return { offset: best * hop, score: bs / (nx * ny || 1) };
}
/** Integrated loudness, ITU-R BS.1770-4 (48 kHz coefficients, gated). */
export async function lufs(p: Pcm, from = 0, to = p.frames / SR): Promise<{ lufs: number; peak: number }> {
  const f1 = new Biquad('lp', 100), f2 = new Biquad('lp', 100); Object.assign(f1, { b0: 1.53512485958697, b1: -2.69169618940638, b2: 1.19839281085285, a1: -1.69065929318241, a2: 0.73248077421585 }); Object.assign(f2, { b0: 1, b1: -2, b2: 1, a1: -1.99004745483398, a2: 0.99007225036621 });
  const q = SR / 10, a = Math.round(from * SR), n = Math.floor((Math.min(p.frames, to * SR) - a) / q), e: number[] = []; let peak = 0;
  for (let i = 0; i < n; i++) { const r = await p.read(a + i * q, q), s: St = [r[0].slice(), r[1].slice()]; for (const c of s) for (const v of c) peak = Math.max(peak, Math.abs(v)); f1.run(s); f2.run(s); let z = 0; for (const c of s) for (const v of c) z += v * v; e.push(z / q); }
  const bl: number[] = []; for (let i = 0; i + 4 <= e.length; i++) bl.push((e[i] + e[i + 1] + e[i + 2] + e[i + 3]) / 4);
  const L = (z: number) => -0.691 + 10 * Math.log10(z + 1e-12), avg = (x: number[]) => x.reduce((s, v) => s + v, 0) / (x.length || 1);
  const g1 = bl.filter(z => L(z) > -70); if (!g1.length) return { lufs: -Infinity, peak }; const rel = L(avg(g1)) - 10; return { lufs: L(avg(g1.filter(z => L(z) > rel))), peak };
}
