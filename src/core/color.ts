import type { Grade } from './types.ts';
/** Monotone cubic (Fritsch–Carlson) through curve points, sampled on n steps. */
export function curveLut(pts: [number, number][], n = 256): Float32Array {
  const p = [...pts].sort((a, b) => a[0] - b[0]), o = new Float32Array(n), k = p.length; if (k < 2) return o.fill(p[0]?.[1] ?? 0);
  const d: number[] = [], m: number[] = []; for (let i = 0; i < k - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]));
  for (let i = 0; i < k; i++) m.push(i === 0 ? d[0] : i === k - 1 ? d[k - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < k - 1; i++) { if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; } const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b; if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; } }
  for (let j = 0, i = 0; j < n; j++) { const x = j / (n - 1); if (x <= p[0][0]) { o[j] = p[0][1]; continue; } if (x >= p[k - 1][0]) { o[j] = p[k - 1][1]; continue; } while (x > p[i + 1][0]) i++; const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, t2 = t * t, t3 = t2 * t; o[j] = (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1]; }
  return o;
}
export interface Lut3 { size: number; data: Float32Array; min: number[]; max: number[] }
/** Adobe/Resolve .cube, 3D and 1D (1D is expanded to 3D). */
export function parseCube(src: string): Lut3 {
  let n = 0, one = 0; const min = [0, 0, 0], max = [1, 1, 1], v: number[] = [];
  for (const raw of src.split(/\r?\n/)) { const l = raw.trim(); if (!l || l[0] === '#' || /^TITLE/i.test(l)) continue; const w = l.split(/\s+/); if (/^LUT_3D_SIZE$/i.test(w[0])) n = +w[1]; else if (/^LUT_1D_SIZE$/i.test(w[0])) one = +w[1]; else if (/^DOMAIN_MIN$/i.test(w[0])) w.slice(1, 4).forEach((x, i) => (min[i] = +x)); else if (/^DOMAIN_MAX$/i.test(w[0])) w.slice(1, 4).forEach((x, i) => (max[i] = +x)); else if (/^LUT_\dD_INPUT_RANGE$/i.test(w[0])) { min.fill(+w[1]); max.fill(+w[2]); } else if (/^[-+.\d]/.test(w[0])) v.push(+w[0], +w[1], +w[2]); }
  if (v.some(x => !Number.isFinite(x))) throw new Error('LUT .cube invalide / invalid .cube LUT');
  if (one && !n) { if (v.length !== one * 3) throw new Error('LUT 1D incomplète / incomplete 1D LUT'); const S = 33, d = new Float32Array(S ** 3 * 3), at = (c: number, x: number) => { const q = x * (one - 1), i = Math.min(one - 2, Math.floor(q)); return v[i * 3 + c] + (v[(i + 1) * 3 + c] - v[i * 3 + c]) * (q - i); }; let j = 0; for (let b = 0; b < S; b++) for (let g = 0; g < S; g++) for (let r = 0; r < S; r++) { d[j++] = at(0, r / (S - 1)); d[j++] = at(1, g / (S - 1)); d[j++] = at(2, b / (S - 1)); } return { size: S, data: d, min, max }; }
  if (n < 2 || n > 129 || v.length !== n ** 3 * 3) throw new Error(`LUT .cube incomplète / incomplete .cube LUT (${v.length / 3}/${n ** 3})`);
  return { size: n, data: Float32Array.from(v), min, max };
}
export interface Stats { mean: [number, number, number]; sd: [number, number, number]; lo: number; hi: number; mid: number }
export function stats(d: Uint8ClampedArray | Uint8Array): Stats {
  const m = [0, 0, 0], q = [0, 0, 0], h = new Uint32Array(256); let n = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; n++; for (let c = 0; c < 3; c++) { const v = d[i + c] / 255; m[c] += v; q[c] += v * v; } h[Math.round(d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722)]++; }
  n ||= 1; const pc = (p: number) => { let s = 0; for (let i = 0; i < 256; i++) { s += h[i]; if (s >= n * p) return i / 255; } return 1; };
  const mean = m.map(x => x / n) as Stats['mean']; return { mean, sd: q.map((x, i) => Math.sqrt(Math.max(1e-6, x / n - mean[i] ** 2))) as Stats['sd'], lo: pc(0.005), hi: pc(0.995), mid: pc(0.5) };
}
/** Per-channel mean/variance transfer (Reinhard) so that `src` gets the look of `ref`. */
export function matchGrade(src: Stats, ref: Stats): NonNullable<Grade['match']> { const gain = [0, 1, 2].map(i => Math.min(3, Math.max(0.33, ref.sd[i] / src.sd[i]))) as [number, number, number]; return { gain, offset: [0, 1, 2].map(i => ref.mean[i] - src.mean[i] * gain[i]) as [number, number, number] }; }
/** Auto colour: stretch levels, neutralise the cast (damped grey-world) and lift the midtones. */
export function autoGrade(s: Stats): NonNullable<Grade['match']> {
  const g = (s.mean[0] + s.mean[1] + s.mean[2]) / 3, k = Math.min(2.2, 0.97 / Math.max(0.2, s.hi - s.lo * 0.9)), gain = [0, 1, 2].map(i => k * (1 + 0.6 * (Math.min(1.6, Math.max(0.6, g / Math.max(0.02, s.mean[i]))) - 1))) as [number, number, number]; const off = 0.015 - s.lo * 0.9 * k; const lift = Math.max(-0.06, Math.min(0.1, (0.44 - (s.mid * k + off)) * 0.35));
  return { gain, offset: [off + lift, off + lift, off + lift] };
}
export const isDefaultGrade = (g: Grade, animated: boolean) => !animated && !g.lut && !g.match && (['exposure', 'brightness', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'whites', 'blacks', 'sharpness', 'clarity', 'vignette', 'grain'] as const).every(k => !g[k]) && g.hsl.every(h => !h[0] && !h[1] && !h[2]) && Object.values(g.wheels).every(w => w.every(v => !v)) && Object.values(g.curves).every(c => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1);

/** YCbCr matrix of a file: its own tag, otherwise BT.709 from 720 lines up and BT.601 below. The export and the preview both follow this. */
export function yuvMatrix(m: { colorSpace?: string; lines?: number; height: number }): 'bt709' | 'bt601' | null { const s = m.colorSpace; if (!s || /unknown|unspecified/.test(s)) return (m.lines ?? m.height) >= 720 ? 'bt709' : 'bt601'; return s === 'bt709' ? 'bt709' : /^(smpte170m|bt470bg)$/.test(s) ? 'bt601' : null; }
/** Chromium ignores a partial colour tag and guesses: 1 = it used BT.601 where BT.709 was right, -1 = the opposite, 0 = nothing to correct. */
export function yuvFix(used: string | null | undefined, right: 'bt709' | 'bt601' | null): number { const u = used === 'bt709' ? 'bt709' : used === 'smpte170m' || used === 'bt470bg' ? 'bt601' : null; return !u || !right || u === right ? 0 : right === 'bt709' ? 1 : -1; }
