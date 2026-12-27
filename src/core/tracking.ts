/** Box tracker: normalised cross-correlation on two pyramid levels, with scale search and slow template refresh. */
export interface Gray { d: Float32Array; w: number; h: number }
export interface Box { x: number; y: number; w: number; h: number }
export function toGray(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Gray { const d = new Float32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = (rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) / 255; return { d, w, h }; }
function sample(g: Gray, b: Box, n: number): Float32Array { const o = new Float32Array(n * n); let m = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = Math.min(g.w - 1.001, Math.max(0, b.x + (i + 0.5) / n * b.w - 0.5)), y = Math.min(g.h - 1.001, Math.max(0, b.y + (j + 0.5) / n * b.h - 0.5)), X = x | 0, Y = y | 0, fx = x - X, fy = y - Y, k = Y * g.w + X; const v = (g.d[k] * (1 - fx) + g.d[k + 1] * fx) * (1 - fy) + (g.d[k + g.w] * (1 - fx) + g.d[k + g.w + 1] * fx) * fy; o[j * n + i] = v; m += v; } m /= n * n; let s = 0; for (let i = 0; i < o.length; i++) { o[i] -= m; s += o[i] * o[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < o.length; i++) o[i] /= s; return o; }
const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
export class Tracker {
  private t0: Float32Array; private t: Float32Array; private c0: Float32Array; private vx = 0; private vy = 0; lost = 0;
  constructor(g: Gray, public box: Box) { this.t0 = this.t = sample(g, box, 24); this.c0 = sample(g, box, 12); }
  step(g: Gray): { box: Box; score: number } {
    const b = this.box, R = Math.max(b.w, b.h) * (this.lost ? 1.6 : 0.8) + 4, st = Math.max(1, Math.min(b.w, b.h) / 10); let best = { ...b }, bs = -2; const cx = b.x + this.vx, cy = b.y + this.vy;
    for (let dy = -R; dy <= R; dy += st) for (let dx = -R; dx <= R; dx += st) { const q = { x: cx + dx, y: cy + dy, w: b.w, h: b.h }; if (q.x < -b.w / 2 || q.y < -b.h / 2 || q.x > g.w - b.w / 2 || q.y > g.h - b.h / 2) continue; const s = dot(sample(g, q, 12), this.c0) - Math.hypot(dx, dy) / R * 0.06; if (s > bs) { bs = s; best = q; } }
    let score = -2; const sc = (q: Box) => { const v = sample(g, q, 24); return 0.5 * dot(v, this.t0) + 0.5 * dot(v, this.t); }; score = sc(best);
    for (let r = st; r > 0.2; r /= 2) { let moved = true, it = 0; while (moved && it++ < 6) { moved = false; for (const [dx, dy, k] of [[r, 0, 1], [-r, 0, 1], [0, r, 1], [0, -r, 1], [0, 0, 1 + r * 0.02], [0, 0, 1 - r * 0.02]]) { const w = best.w * k, h = best.h * k, q = { x: best.x + dx - (w - best.w) / 2, y: best.y + dy - (h - best.h) / 2, w, h }; const s = sc(q); if (s > score + 1e-4) { score = s; best = q; moved = true; } } } }
    if (score < 0.45) { this.lost++; return { box: this.box, score }; } this.lost = 0; this.vx = (best.x - b.x) * 0.7; this.vy = (best.y - b.y) * 0.7; this.box = best; if (score > 0.75) { const n = sample(g, best, 24); this.t = this.t.map((v, i) => v * 0.9 + n[i] * 0.1); } return { box: best, score };
  }
}
/** Gaussian smoothing of a sampled path. */
export function smooth(v: number[], sigma: number): number[] { if (sigma <= 0) return v.slice(); const r = Math.ceil(sigma * 3); return v.map((_, i) => { let s = 0, w = 0; for (let k = -r; k <= r; k++) { const j = Math.min(v.length - 1, Math.max(0, i + k)), g = Math.exp(-k * k / (2 * sigma * sigma)); s += v[j] * g; w += g; } return s / w; }); }
/** Ramer–Douglas–Peucker on (t, v): keeps keyframe lists short without visible error. */
export function simplify(p: { t: number; v: number }[], eps: number): { t: number; v: number }[] { if (p.length < 3) return p; const a = p[0], b = p[p.length - 1]; let mi = 0, md = 0; for (let i = 1; i < p.length - 1; i++) { const d = Math.abs(p[i].v - (a.v + (b.v - a.v) * (p[i].t - a.t) / (b.t - a.t || 1))); if (d > md) { md = d; mi = i; } } return md <= eps ? [a, b] : [...simplify(p.slice(0, mi + 1), eps).slice(0, -1), ...simplify(p.slice(mi), eps)]; }
