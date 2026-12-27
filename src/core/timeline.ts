/** Non-destructive timeline operations. Every function mutates the draft it is given (used through immer). */
import type { Clip, ClipType, Project, Sequence, Track, TrackKind } from './types.ts';
import { newClip, newSequence, newTrack, uid } from './defaults.ts';
import { sliceKf } from './anim.ts';
import { clipEnd, consumed, meanRate, seqDur, sliceCurve, srcDur, srcTime } from './time.ts';

export const EPS = 1e-4;
export const kindFor = (t: ClipType): TrackKind => (t === 'audio' ? 'audio' : t === 'text' || t === 'shape' ? 'text' : t === 'adjustment' ? 'effect' : 'video');
export const allClips = (s: Sequence) => s.tracks.flatMap(t => t.clips);
export const findClip = (s: Sequence, id: string): { clip: Clip; track: Track } | null => { for (const track of s.tracks) { const clip = track.clips.find(c => c.id === id); if (clip) return { clip, track }; } return null; };
const sortT = (t: Track) => t.clips.sort((a, b) => a.start - b.start);
export const fits = (t: Track, start: number, dur: number, ignore: Set<string> = new Set()) => !t.clips.some(c => !ignore.has(c.id) && c.start < start + dur - EPS && clipEnd(c) > start + EPS);
export const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));

/** New visual tracks go on top of their kind, audio tracks at the bottom. Order: effect/text/video..., audio. */
export function addTrack(s: Sequence, kind: TrackKind, at?: number): Track {
  const t = newTrack(kind);
  let i = at;
  if (i == null) {
    if (kind === 'audio') i = s.tracks.length;
    else { const f = s.tracks.findIndex(x => x.kind === kind); i = f >= 0 ? f : kind === 'video' ? Math.max(0, s.tracks.findIndex(x => x.kind === 'audio')) : 0; }
  }
  s.tracks.splice(i, 0, t);
  return s.tracks[i];
}
/** Put a clip on the wanted track when it is free, else on another free track of that kind, else on a new one. */
export function placeClip(s: Sequence, c: Clip, trackId?: string): Track {
  c.start = Math.max(0, c.start);
  const kind = kindFor(c.type);
  const want = s.tracks.find(t => t.id === trackId && t.kind === kind && !t.locked);
  const cand = want ? [want] : [];
  const same = s.tracks.filter(t => t.kind === kind && !t.locked && t !== want);
  if (kind !== 'audio') same.reverse();
  if (!want || !fits(want, c.start, c.dur)) cand.push(...(want && kind !== 'audio' ? same.filter(t => s.tracks.indexOf(t) < s.tracks.indexOf(want)) : same));
  const tr = cand.find(t => fits(t, c.start, c.dur)) ?? addTrack(s, kind);
  tr.clips.push(c); sortT(tr);
  return tr;
}
/** Insert and push everything after `at` on that track. */
export function insertClip(s: Sequence, c: Clip, trackId: string, at: number) {
  const tr = s.tracks.find(t => t.id === trackId); if (!tr || tr.locked || tr.kind !== kindFor(c.type)) return placeClip(s, c, trackId);
  const under = tr.clips.find(q => q.start < at - EPS && clipEnd(q) > at + EPS);
  if (under) splitClip(s, under.id, at);
  for (const q of tr.clips) if (q.start >= at - EPS) q.start += c.dur;
  c.start = at; tr.clips.push(c); sortT(tr);
  return tr;
}

/** Keep only [a,b] (clip-local seconds) of a clip. Exact with constant speed, speed curves, reverse and keyframes. */
export function cutRange(c: Clip, a: number, b: number) {
  const old = c.dur; const S = srcDur(c);
  if (c.freeze == null) { const ka = consumed(c, a), kb = consumed(c, b); c.in = c.speed.reverse ? c.in + S - kb : c.in + ka; }
  if (c.speed.curve) c.speed.curve = sliceCurve(c.speed.curve, a / old, b / old);
  for (const k of Object.keys(c.kf)) c.kf[k] = sliceKf(c.kf[k], a, b);
  if (c.faces) c.faces = c.faces.map(f => ({ ...f })); // samples are in source time: unaffected
  if (c.text?.words) c.text.words = c.text.words.map(w => ({ ...w, start: w.start - a, end: w.end - a }));
  c.start += a; c.dur = b - a;
  if (a > EPS) { c.animIn = null; c.audio.fadeIn = 0; c.trans = null; }
  if (b < old - EPS) { c.animOut = null; c.audio.fadeOut = 0; }
}
export function splitClip(s: Sequence, id: string, t: number): string | null {
  const f = findClip(s, id); if (!f || f.track.locked) return null;
  const { clip: c, track } = f; const a = t - c.start;
  if (a <= EPS || a >= c.dur - EPS) return null;
  const r: Clip = clone(c); r.id = uid('c');
  cutRange(c, 0, a); cutRange(r, a, r.dur);
  for (const e of r.effects) { const o = e.id; e.id = uid('e'); renameKf(r, 'effects.' + o, 'effects.' + e.id); }
  track.clips.push(r); sortT(track);
  return r.id;
}
function renameKf(c: Clip, from: string, to: string) { for (const k of Object.keys(c.kf)) if (k.startsWith(from + '.')) { c.kf[to + k.slice(from.length)] = c.kf[k]; delete c.kf[k]; } }
export function splitAt(s: Sequence, t: number, ids?: string[]): string[] {
  const l = allClips(s).filter(c => (!ids?.length || ids.includes(c.id)) && c.start < t - EPS && clipEnd(c) > t + EPS).map(c => c.id);
  const groups: Record<string, string> = {};
  const out: string[] = [];
  for (const id of l) { const r = splitClip(s, id, t); if (!r) continue; const c = findClip(s, r)!.clip; for (const k of ['group', 'link'] as const) if (c[k]) c[k] = groups[c[k]!] ??= uid('g'); out.push(r); }
  return out;
}

export function expand(s: Sequence, ids: string[]): string[] {
  const set = new Set(ids); const keys = new Set<string>();
  for (const c of allClips(s)) if (set.has(c.id)) { if (c.group) keys.add(c.group); if (c.link) keys.add(c.link); }
  for (const c of allClips(s)) if ((c.group && keys.has(c.group)) || (c.link && keys.has(c.link))) set.add(c.id);
  return [...set];
}
export function deleteClips(s: Sequence, ids: string[], ripple: boolean) {
  const set = new Set(ids);
  for (const t of s.tracks) {
    if (t.locked) continue;
    const gone = t.clips.filter(c => set.has(c.id));
    if (!gone.length) continue;
    t.clips = t.clips.filter(c => !set.has(c.id));
    if (ripple) for (const c of t.clips) c.start -= gone.reduce((m, g) => m + (g.start < c.start ? g.dur : 0), 0);
  }
  cleanup(s);
}
/** Remove a time range on every unlocked track; used by "remove silences" and ripple range delete. */
export function rippleRange(s: Sequence, a: number, b: number, trackIds?: string[]) {
  if (b - a < EPS) return;
  splitAt(s, a, trackIds && s.tracks.filter(t => trackIds.includes(t.id)).flatMap(t => t.clips.map(c => c.id)));
  splitAt(s, b, trackIds && s.tracks.filter(t => trackIds.includes(t.id)).flatMap(t => t.clips.map(c => c.id)));
  for (const t of s.tracks) {
    if (t.locked || (trackIds && !trackIds.includes(t.id))) continue;
    t.clips = t.clips.filter(c => !(c.start >= a - EPS && clipEnd(c) <= b + EPS));
    for (const c of t.clips) if (c.start >= b - EPS) c.start -= b - a;
  }
  if (!trackIds) s.markers = s.markers.filter(m => m.t < a || m.t >= b).map(m => (m.t >= b ? { ...m, t: m.t - (b - a) } : m));
}
/** Drop empty extra tracks and transitions whose left neighbour is gone. */
export function cleanup(s: Sequence) {
  for (const k of ['video', 'audio', 'text', 'effect'] as TrackKind[]) {
    const l = s.tracks.filter(t => t.kind === k); let keep = k === 'video' || k === 'audio' ? 1 : 0; const full = l.filter(t => t.clips.length).length;
    keep = Math.max(keep - full, 0);
    for (const t of [...l].reverse()) if (!t.clips.length && !t.name && !t.locked) { if (keep > 0) keep--; else s.tracks.splice(s.tracks.indexOf(t), 1); }
  }
  for (const t of s.tracks) for (const c of t.clips) if (c.trans && !prevClip(t, c)) c.trans = null;
}
export const prevClip = (t: Track, c: Clip) => t.clips.find(q => q !== c && Math.abs(clipEnd(q) - c.start) < 0.01) ?? null;
export const nextClip = (t: Track, c: Clip) => t.clips.find(q => q !== c && Math.abs(q.start - clipEnd(c)) < 0.01) ?? null;

export function moveClips(s: Sequence, ids: string[], dt: number, dTrack = 0, targetTrack?: string) {
  const set = new Set(ids);
  const moving = s.tracks.flatMap(t => (t.locked ? [] : t.clips.filter(c => set.has(c.id)).map(c => ({ c, t }))));
  if (!moving.length) return;
  dt = Math.max(dt, -Math.min(...moving.map(m => m.c.start)));
  const tracksBefore = s.tracks.slice();
  for (const t of s.tracks) if (!t.locked) t.clips = t.clips.filter(c => !set.has(c.id));
  for (const { c, t } of moving) {
    c.start += dt;
    const same = tracksBefore.filter(x => x.kind === t.kind); const i = same.indexOf(t) + dTrack;
    const target = moving.length === 1 && targetTrack ? targetTrack : (same[Math.min(Math.max(i, 0), same.length - 1)] ?? t).id;
    if (i < 0 && dTrack && t.kind !== 'audio' || i >= same.length && dTrack && t.kind === 'audio') { const nt = addTrack(s, t.kind); nt.clips.push(c); } else placeClip(s, c, target);
  }
  cleanup(s);
}
/** Trim an edge to timeline time t. mediaDur limits how far source material exists. Returns applied delta. */
export function trimClip(s: Sequence, id: string, edge: 'l' | 'r', t: number, ripple: boolean, mediaDur = Infinity, minDur = 1 / 60): number {
  const f = findClip(s, id); if (!f || f.track.locked) return 0;
  const { clip: c, track } = f; const r = Math.max(meanRate(c), 1e-6);
  const bounded = (c.type === 'video' || c.type === 'audio' || c.type === 'sequence') && c.freeze == null;
  const headroom = bounded ? (c.speed.reverse ? mediaDur - (c.in + srcDur(c)) : c.in) / r : Infinity;
  const tailroom = bounded ? (c.speed.reverse ? c.in : mediaDur - (c.in + srcDur(c))) / r : Infinity;
  const others = track.clips.filter(q => q !== c);
  if (edge === 'l') {
    let d = t - c.start;
    d = Math.min(Math.max(d, -Math.max(0, headroom)), c.dur - minDur);
    if (!ripple) { const p = others.filter(q => clipEnd(q) <= c.start + EPS).reduce((m, q) => Math.max(m, clipEnd(q)), 0); d = Math.max(d, p - c.start); }
    const start = c.start; extend(c, d, c.dur);
    if (ripple) { c.start = start; for (const q of others) if (q.start > start) q.start -= d; }
    return d;
  }
  let d = t - clipEnd(c);
  d = Math.max(Math.min(d, Math.max(0, tailroom)), minDur - c.dur);
  if (!ripple) { const n = others.filter(q => q.start >= clipEnd(c) - EPS).reduce((m, q) => Math.min(m, q.start), Infinity); d = Math.min(d, n - clipEnd(c)); }
  const end = clipEnd(c); extend(c, 0, c.dur + d);
  if (ripple) for (const q of others) if (q.start >= end - EPS) q.start += d;
  return d;
}
/** Like cutRange, but a/b may lie outside the clip and fades/animations survive. */
function extend(c: Clip, a: number, b: number) {
  const { animIn, animOut, trans } = c; const { fadeIn, fadeOut } = c.audio; const kf = c.kf; c.kf = {};
  const old = c.dur;
  cutRange(c, a, b);
  for (const k of Object.keys(kf)) c.kf[k] = a === 0 ? kf[k] : kf[k].map(q => ({ ...q, t: q.t - a })).filter((q, i, l) => q.t >= 0 || (l[i + 1]?.t ?? 1) > 0);
  c.animIn = animIn; c.animOut = animOut; c.trans = a === 0 || Math.abs(a) < EPS ? trans : null; c.audio.fadeIn = Math.min(fadeIn, c.dur); c.audio.fadeOut = Math.min(fadeOut, c.dur); void old;
}
export function slipClip(c: Clip, d: number, mediaDur: number) { c.in = Math.min(Math.max(0, c.in + d), Math.max(0, mediaDur - srcDur(c))); }
/** Move the cut between two adjacent clips. */
export function rollCut(s: Sequence, leftId: string, rightId: string, t: number, durL: number, durR: number) {
  const L = findClip(s, leftId)!.clip, cut = clipEnd(L);
  if (t > cut) { const d = trimClip(s, rightId, 'l', t, false, durR); trimClip(s, leftId, 'r', cut + d, false, durL); }
  else { const d = trimClip(s, leftId, 'r', t, false, durL); trimClip(s, rightId, 'l', cut + d, false, durR); }
}
export function setSpeed(s: Sequence, id: string, rate: number, curve: [number, number][] | null, ripple = true) {
  const f = findClip(s, id); if (!f) return; const { clip: c, track } = f;
  const S = srcDur(c), end = clipEnd(c), old = c.dur;
  c.speed.rate = rate; c.speed.curve = curve;
  c.dur = S / meanRate(c); const k = c.dur / old;
  for (const p of Object.keys(c.kf)) c.kf[p] = c.kf[p].map(q => ({ ...q, t: q.t * k }));
  const d = clipEnd(c) - end;
  const next = track.clips.filter(q => q !== c && q.start >= end - EPS);
  if (ripple || (d > 0 && next.some(q => q.start < clipEnd(c)))) for (const q of next) q.start += d;
}
export function freezeAt(s: Sequence, id: string, t: number, dur = 2): string | null {
  const f = findClip(s, id); if (!f || f.clip.type !== 'video') return null;
  const a = t - f.clip.start; if (a < 0 || a > f.clip.dur) return null;
  const c: Clip = clone(f.clip); c.id = uid('c'); c.freeze = srcTime(f.clip, a); c.dur = dur; c.kf = {}; c.trans = null; c.animIn = c.animOut = null; c.audio.muted = true; c.speed = { rate: 1, curve: null, reverse: false }; c.group = c.link = undefined;
  insertClip(s, c, f.track.id, t);
  return c.id;
}
export function detachAudio(s: Sequence, id: string): string | null {
  const f = findClip(s, id); if (!f || f.clip.type !== 'video') return null;
  const c: Clip = clone(f.clip); c.id = uid('c'); c.type = 'audio'; c.effects = []; c.masks = []; c.trans = null; c.animIn = c.animOut = c.animLoop = null; c.matte = null; c.faces = undefined;
  c.kf = Object.fromEntries(Object.entries(c.kf).filter(([k]) => k.startsWith('audio.')));
  f.clip.audio.muted = true; c.link = f.clip.link = uid('l');
  placeClip(s, c); return c.id;
}
/** Merge contiguous pieces of the same source back into one clip. Returns false when they are not contiguous. */
export function mergeClips(s: Sequence, ids: string[]): boolean {
  const t = s.tracks.find(t => ids.every(i => t.clips.some(c => c.id === i))); if (!t || ids.length < 2) return false;
  const l = t.clips.filter(c => ids.includes(c.id)).sort((a, b) => a.start - b.start);
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i];
    const cont = Math.abs(clipEnd(a) - b.start) < 0.01 && a.mediaId === b.mediaId && a.seqId === b.seqId && a.type === b.type && !a.speed.curve && !b.speed.curve && a.speed.rate === b.speed.rate && !a.speed.reverse && !b.speed.reverse && a.freeze == null && b.freeze == null && Math.abs(a.in + srcDur(a) - b.in) < 0.02;
    if (!cont || !a.mediaId) return false;
  }
  const first = l[0]; let off = first.dur;
  for (const b of l.slice(1)) { for (const k of Object.keys(b.kf)) (first.kf[k] ??= []).push(...b.kf[k].map(q => ({ ...q, t: q.t + off }))); off += b.dur; }
  first.dur = off; first.animOut = l[l.length - 1].animOut; first.audio.fadeOut = l[l.length - 1].audio.fadeOut;
  t.clips = t.clips.filter(c => c === first || !ids.includes(c.id));
  return true;
}
/** Wrap clips in a nested sequence. */
export function nest(p: Project, s: Sequence, ids: string[], name: string): string | null {
  const l = s.tracks.flatMap(t => t.clips.filter(c => ids.includes(c.id)).map(c => ({ c, t }))); if (!l.length) return null;
  const start = Math.min(...l.map(x => x.c.start)), end = Math.max(...l.map(x => clipEnd(x.c)));
  const n = newSequence(name); n.tracks = [];
  for (const t of s.tracks) { const cs = t.clips.filter(c => ids.includes(c.id)); if (cs.length) n.tracks.push({ ...newTrack(t.kind), volume: t.volume, pan: t.pan, clips: clone(cs).map(c => ({ ...c, start: c.start - start })) }); }
  if (!n.tracks.some(t => t.kind === 'video')) n.tracks.unshift(newTrack('video'));
  p.sequences[n.id] = n;
  const host = l.find(x => x.t.kind === 'video')?.t.id;
  for (const t of s.tracks) t.clips = t.clips.filter(c => !ids.includes(c.id));
  const c = newClip('sequence', { name, seqId: n.id, start, dur: end - start });
  placeClip(s, c, host); cleanup(s);
  return c.id;
}
export function unnest(p: Project, s: Sequence, id: string) {
  const f = findClip(s, id); if (!f?.clip.seqId) return; const inner = p.sequences[f.clip.seqId]; const { clip } = f;
  f.track.clips = f.track.clips.filter(c => c !== clip);
  for (const t of [...inner.tracks].reverse()) for (const c of clone(t.clips)) {
    const a = Math.max(0, clip.in - c.start), b = Math.min(c.dur, clip.in + clip.dur - c.start); if (b - a < EPS) continue;
    if (a > EPS || b < c.dur - EPS) cutRange(c, a, b);
    c.id = uid('c'); c.start += clip.start - clip.in; placeClip(s, c, f.track.id);
  }
}
/** Multicam: one nested sequence, one video track per angle; offsets align the sources. */
export function makeMulticam(p: Project, s: Sequence, cams: { mediaId: string; name: string; dur: number; offset: number }[], at: number): string {
  const n = newSequence('Multicam'); n.multicam = true; n.tracks = [];
  const min = Math.min(...cams.map(c => c.offset));
  for (const [i, cam] of cams.entries()) { const t = newTrack('video', `Cam ${i + 1}`); t.muted = i > 0; t.clips.push(newClip('video', { name: cam.name, mediaId: cam.mediaId, start: cam.offset - min, dur: cam.dur })); n.tracks.push(t); }
  p.sequences[n.id] = n;
  const c = newClip('sequence', { name: 'Multicam', seqId: n.id, start: at, dur: seqDur(n), angle: n.tracks[0].id });
  placeClip(s, c); return c.id;
}
export function switchAngle(s: Sequence, id: string, t: number, angle: string): string {
  const f = findClip(s, id)!; if (f.clip.angle === angle) return id;
  const r = splitClip(s, id, t) ?? id; findClip(s, r)!.clip.angle = angle; return r;
}
export function copyClips(s: Sequence, ids: string[]): Clip[] { return clone(allClips(s).filter(c => ids.includes(c.id))); }
export function pasteClips(s: Sequence, clips: Clip[], t: number): string[] {
  const min = Math.min(...clips.map(c => c.start)); const g: Record<string, string> = {};
  return clone(clips).map(c => { c.id = uid('c'); c.start = c.start - min + t; for (const k of ['group', 'link'] as const) if (c[k]) c[k] = g[c[k]!] ??= uid('g'); placeClip(s, c); return c.id; });
}
export type Attr = 'transform' | 'effects' | 'grade' | 'anim' | 'audio' | 'masks' | 'speed' | 'text';
export function pasteAttrs(from: Clip, to: Clip, what: Attr[]) {
  const f: Clip = clone(from);
  const kf = (pre: (k: string) => boolean) => { for (const k of Object.keys(to.kf)) if (pre(k)) delete to.kf[k]; for (const k of Object.keys(f.kf)) if (pre(k)) to.kf[k] = f.kf[k].filter(q => q.t <= to.dur + EPS); };
  for (const w of what) switch (w) {
    case 'transform': Object.assign(to, { x: f.x, y: f.y, scale: f.scale, sx: f.sx, sy: f.sy, rot: f.rot, opacity: f.opacity, crop: f.crop, flipH: f.flipH, flipV: f.flipV, blend: f.blend }); break;
    case 'anim': to.animIn = f.animIn; to.animOut = f.animOut; to.animLoop = f.animLoop; kf(k => /^(x|y|scale|sx|sy|rot|opacity)$/.test(k)); break;
    case 'effects': to.effects = f.effects; kf(k => k.startsWith('effects.')); break;
    case 'grade': to.grade = f.grade; kf(k => k.startsWith('grade.')); break;
    case 'masks': to.masks = f.masks; kf(k => k.startsWith('masks.')); break;
    case 'audio': to.audio = f.audio; kf(k => k.startsWith('audio.')); break;
    case 'text': if (to.text && f.text) to.text = { ...f.text, text: to.text.text, words: to.text.words }; break;
    case 'speed': break;
  }
}
export function closeGaps(t: Track) { let x = 0; for (const c of sortT(t)) { c.start = x; x += c.dur; } }
export function snapPoints(s: Sequence, exclude: Set<string>, playhead: number): number[] {
  const r = [0, playhead, ...s.markers.map(m => m.t)];
  for (const c of allClips(s)) if (!exclude.has(c.id)) r.push(c.start, clipEnd(c));
  return r;
}
export function snapTo(points: number[], times: number[], tol: number): { d: number; at: number } | null {
  let best: { d: number; at: number } | null = null;
  for (const t of times) for (const p of points) if (Math.abs(p - t) <= tol && (!best || Math.abs(p - t) < Math.abs(best.d))) best = { d: p - t, at: p };
  return best;
}
