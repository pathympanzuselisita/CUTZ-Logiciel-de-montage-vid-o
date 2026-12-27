import type { Clip, Ease, Keyframe } from './types.ts';

export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const EASES: Record<string, Ease> = {
  linear: 'linear', hold: 'hold', easeIn: [0.42, 0, 1, 1], easeOut: [0, 0, 0.58, 1], easeInOut: [0.42, 0, 0.58, 1],
  cubicIn: [0.55, 0.055, 0.675, 0.19], cubicOut: [0.215, 0.61, 0.355, 1], expoOut: [0.16, 1, 0.3, 1], back: [0.34, 1.56, 0.64, 1], anticipate: [0.68, -0.55, 0.27, 1.55],
};

export function ease(e: Ease, x: number): number {
  if (e === 'linear') return x;
  if (e === 'hold') return x >= 1 ? 1 : 0;
  if (x <= 0) return 0; if (x >= 1) return 1;
  const [x1, y1, x2, y2] = e;
  const f = (a: number, b: number, t: number) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 24; i++) { const v = f(x1, x2, t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2; }
  return f(y1, y2, t);
}
export function evalKf(k: Keyframe[], t: number): number {
  if (t <= k[0].t) return k[0].v;
  const last = k[k.length - 1]; if (t >= last.t) return last.v;
  let i = 1; while (k[i].t <= t) i++;
  const a = k[i - 1], b = k[i];
  return a.v + (b.v - a.v) * ease(a.e, (t - a.t) / (b.t - a.t));
}

/** Resolve "a.b.0.c" in an object. Effects and masks are addressed by id: "effects.<id>.p.amount". */
export function getPath(o: any, path: string): any {
  for (const k of path.split('.')) { if (o == null) return undefined; o = Array.isArray(o) && !/^\d+$/.test(k) ? o.find((x: any) => x.id === k) : o[k]; }
  return o;
}
export function setPath(o: any, path: string, v: any) {
  const ks = path.split('.'); const l = ks.pop()!;
  const p = ks.length ? getPath(o, ks.join('.')) : o; if (p != null) p[l] = v;
}
/** Value of any numeric property at clip-local time t, keyframed or not. */
export function val(c: Clip, path: string, t: number): number {
  const k = c.kf[path];
  return k && k.length ? evalKf(k, t) : (getPath(c, path) as number);
}
export function putKf(c: Clip, path: string, t: number, v: number, e?: Ease, eps = 0.004) {
  const k = (c.kf[path] ??= []);
  const i = k.findIndex(q => Math.abs(q.t - t) < eps);
  if (i >= 0) { k[i].v = v; if (e) k[i].e = e; } else { k.push({ t, v, e: e ?? [0.42, 0, 0.58, 1] }); k.sort((a, b) => a.t - b.t); }
}
export function delKf(c: Clip, path: string, t: number, eps = 0.004) {
  const k = c.kf[path]; if (!k) return;
  const keep = k.filter(q => Math.abs(q.t - t) >= eps);
  if (keep.length) c.kf[path] = keep; else { setPath(c, path, evalKf(k, t)); delete c.kf[path]; }
}
/** Split a keyframe track at t: both halves keep the same rendered values at the cut. */
export function sliceKf(k: Keyframe[], from: number, to: number): Keyframe[] {
  const inside = k.filter(q => q.t > from && q.t < to).map(q => ({ ...q, t: q.t - from }));
  const at = (t: number) => { let e: Ease = 'linear'; for (const q of k) if (q.t <= t) e = q.e; return e; };
  return [{ t: 0, v: evalKf(k, from), e: at(from) }, ...inside, { t: to - from, v: evalKf(k, to), e: 'linear' }];
}

// ---- entrance / exit / loop animations --------------------------------------------------------
export interface Pose { x: number; y: number; s: number; rot: number; o: number; blur: number; wipe: number; ry: number }
export const IDENT: Pose = { x: 0, y: 0, s: 1, rot: 0, o: 1, blur: 0, wipe: 1, ry: 0 };
const eo = (p: number) => 1 - Math.pow(1 - p, 3);
const back = (p: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };
const bounce = (x: number) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; };
const elastic = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * (2 * Math.PI) / 3) + 1);
/** p: 0 = off, 1 = settled. x/y are in fractions of the frame, k is intensity (1 = default). */
type InFn = (p: number, k: number) => Partial<Pose>;
export const IN_ANIMS: Record<string, { fr: string; en: string; f: InFn }> = {
  fade: { fr: 'Fondu', en: 'Fade', f: p => ({ o: p }) },
  slideL: { fr: 'Glisser gauche', en: 'Slide left', f: (p, k) => ({ x: (1 - eo(p)) * k, o: clamp(p * 3) }) },
  slideR: { fr: 'Glisser droite', en: 'Slide right', f: (p, k) => ({ x: -(1 - eo(p)) * k, o: clamp(p * 3) }) },
  slideU: { fr: 'Glisser haut', en: 'Slide up', f: (p, k) => ({ y: (1 - eo(p)) * k, o: clamp(p * 3) }) },
  slideD: { fr: 'Glisser bas', en: 'Slide down', f: (p, k) => ({ y: -(1 - eo(p)) * k, o: clamp(p * 3) }) },
  zoomIn: { fr: 'Zoom avant', en: 'Zoom in', f: (p, k) => ({ s: Math.max(0, 1 - k * 0.6 * (1 - eo(p))), o: clamp(p * 2) }) },
  zoomOut: { fr: 'Zoom arrière', en: 'Zoom out', f: (p, k) => ({ s: 1 + k * 0.8 * (1 - eo(p)), o: clamp(p * 2) }) },
  pop: { fr: 'Pop', en: 'Pop', f: p => ({ s: Math.max(0, back(p)), o: clamp(p * 4) }) },
  bounce: { fr: 'Rebond', en: 'Bounce', f: (p, k) => ({ y: -(1 - bounce(p)) * k * 0.6, o: clamp(p * 5) }) },
  elastic: { fr: 'Élastique', en: 'Elastic', f: p => ({ s: Math.max(0, elastic(p)), o: clamp(p * 5) }) },
  spin: { fr: 'Tournoiement', en: 'Spin', f: (p, k) => ({ rot: -360 * k * (1 - eo(p)), s: eo(p), o: clamp(p * 3) }) },
  swing: { fr: 'Balancier', en: 'Swing', f: (p, k) => ({ rot: Math.cos(p * 9) * 30 * k * (1 - p), o: clamp(p * 4) }) },
  blurIn: { fr: 'Flou', en: 'Blur', f: (p, k) => ({ blur: (1 - p) * k, o: clamp(p * 1.5) }) },
  wipe: { fr: 'Dévoilement', en: 'Wipe', f: p => ({ wipe: p }) },
  flip: { fr: 'Retournement 3D', en: '3D flip', f: (p, k) => ({ ry: 90 * k * (1 - eo(p)), o: clamp(p * 4) }) },
  drop: { fr: 'Chute', en: 'Drop', f: (p, k) => ({ y: -(1 - back(p)) * 0.4 * k, s: 1 + 0.4 * (1 - eo(p)), o: clamp(p * 3) }) },
};
export const LOOP_ANIMS: Record<string, { fr: string; en: string; f: (t: number, k: number) => Partial<Pose> }> = {
  pulse: { fr: 'Pulsation', en: 'Pulse', f: (t, k) => ({ s: 1 + 0.08 * k * Math.sin(t * 2 * Math.PI) }) },
  float: { fr: 'Flottement', en: 'Float', f: (t, k) => ({ y: 0.025 * k * Math.sin(t * 2 * Math.PI) }) },
  sway: { fr: 'Oscillation', en: 'Sway', f: (t, k) => ({ rot: 6 * k * Math.sin(t * 2 * Math.PI) }) },
  rotate: { fr: 'Rotation', en: 'Rotate', f: t => ({ rot: (t * 360) % 360 }) },
  shake: { fr: 'Tremblement', en: 'Shake', f: (t, k) => ({ x: 0.01 * k * Math.sin(t * 61), y: 0.01 * k * Math.cos(t * 53) }) },
  blink: { fr: 'Clignotement', en: 'Blink', f: (t, k) => ({ o: 1 - clamp(k) * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI)) }) },
  heartbeat: { fr: 'Battement', en: 'Heartbeat', f: (t, k) => { const u = t % 1; return { s: 1 + 0.15 * k * (Math.exp(-40 * (u - 0.1) ** 2 * 10) + 0.7 * Math.exp(-40 * (u - 0.35) ** 2 * 10)) }; } },
  spin3d: { fr: 'Rotation 3D', en: '3D spin', f: t => ({ ry: (t * 360) % 360 }) },
};
export function clipPose(c: Clip, t: number): Pose {
  const r = { ...IDENT };
  const mul = (q: Partial<Pose>) => { r.x += q.x ?? 0; r.y += q.y ?? 0; r.s *= q.s ?? 1; r.rot += q.rot ?? 0; r.o *= q.o ?? 1; r.blur += q.blur ?? 0; r.wipe *= q.wipe ?? 1; r.ry += q.ry ?? 0; };
  if (c.animIn && t < c.animIn.dur) { const a = IN_ANIMS[c.animIn.preset]; if (a) mul(a.f(clamp(t / c.animIn.dur), c.animIn.intensity)); }
  if (c.animOut && t > c.dur - c.animOut.dur) { const a = IN_ANIMS[c.animOut.preset]; if (a) mul(a.f(clamp((c.dur - t) / c.animOut.dur), c.animOut.intensity)); }
  if (c.animLoop) { const a = LOOP_ANIMS[c.animLoop.preset]; if (a) mul(a.f(t / Math.max(0.1, c.animLoop.dur), c.animLoop.intensity)); }
  return r;
}
