import type { Clip, Project, Sequence } from './types.ts';
import { clamp } from './anim.ts';

const REV_EPS = 1e-3;
export type Curve = [number, number][];
/** Speed multiplier at clip fraction u (piecewise linear, so a curve can be split exactly). */
export function curveAt(c: Curve, u: number): number {
  if (u <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i++) if (u <= c[i][0]) { const [x0, y0] = c[i - 1], [x1, y1] = c[i]; return x1 === x0 ? y1 : y0 + (y1 - y0) * (u - x0) / (x1 - x0); }
  return c[c.length - 1][1];
}
/** Exact integral of the curve from 0 to u; linear extrapolation outside [0,1]. */
export function curveInt(c: Curve, u: number): number {
  if (u < 0) return u * curveAt(c, 0);
  let s = 0, x = 0, y = curveAt(c, 0);
  for (const [px, py] of [...c, [1, curveAt(c, 1)] as [number, number]]) {
    if (px <= x) { if (px === x) y = py; continue; }
    if (u <= px) { const yu = curveAt(c, u); return s + (u - x) * (y + yu) / 2; }
    s += (px - x) * (y + py) / 2; x = px; y = py;
  }
  return s + (u - x) * y;
}
export function sliceCurve(c: Curve, u0: number, u1: number): Curve {
  const r: Curve = [[0, curveAt(c, u0)]];
  for (const [x, y] of c) if (x > u0 && x < u1) r.push([(x - u0) / (u1 - u0), y]);
  r.push([1, curveAt(c, u1)]);
  return r;
}
export const meanRate = (c: Clip) => c.speed.rate * (c.speed.curve ? curveInt(c.speed.curve, 1) : 1);
export const srcDur = (c: Clip) => (c.freeze != null ? 0 : c.dur * meanRate(c));
/** Seconds of source consumed after t seconds of timeline inside the clip. */
export const consumed = (c: Clip, t: number) => (c.speed.curve ? c.speed.rate * c.dur * curveInt(c.speed.curve, t / c.dur) : t * c.speed.rate);
export function srcTime(c: Clip, t: number): number {
  if (c.freeze != null) return c.freeze;
  const k = consumed(c, t);
  /* a reversed span is open at its end: exactly on a boundary, the frame before it is the one shown */ return c.speed.reverse ? Math.max(c.in, c.in + srcDur(c) - k - REV_EPS) : c.in + k;
}
export const rateAt = (c: Clip, t: number) => (c.freeze != null ? 0 : c.speed.rate * (c.speed.curve ? curveAt(c.speed.curve, clamp(t / c.dur)) : 1));
export const clipEnd = (c: Clip) => c.start + c.dur;
export const seqDur = (s: Sequence) => s.tracks.reduce((m, t) => t.clips.reduce((q, c) => Math.max(q, c.start + c.dur), m), 0);
export const snapFrame = (t: number, fps: number) => Math.round(t * fps) / fps;
export function timecode(t: number, fps: number): string {
  const f = Math.max(0, Math.round(t * fps)), F = Math.round(fps), s = Math.floor(f / F);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(f % F)}`;
}
/** Does sequence `inner` (transitively) contain `target`? Guards against recursive nesting. */
export function seqContains(p: Project, inner: string, target: string): boolean {
  if (inner === target) return true;
  return p.sequences[inner]?.tracks.some(t => t.clips.some(c => c.seqId && seqContains(p, c.seqId, target))) ?? false;
}
