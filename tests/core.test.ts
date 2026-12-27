import { describe, expect, it } from 'vitest';
import { newClip, newProject, normalizeProject } from '../src/core/defaults.ts';
import * as TL from '../src/core/timeline.ts';
import { srcTime, srcDur, curveInt, clipEnd } from '../src/core/time.ts';
import { ease, evalKf, val, putKf, setPath } from '../src/core/anim.ts';
import { parseSubs, retimeWords, toASS, toSRT, toVTT, wordsToCues } from '../src/core/subtitles.ts';
const setup = (n = 1, over: any = {}) => { const p = newProject('t'); const s = p.sequences[p.root]; const v = s.tracks[0]; const cs = Array.from({ length: n }, (_, i) => { const c = newClip('video', { mediaId: 'm', start: i * 4, dur: 4, in: 2 + i * 4, ...structuredClone(over) }); v.clips.push(c); return c; }); return { p, s, v, cs }; };
describe('time map', () => {
  it('split keeps source mapping: constant, curve and reverse', () => {
    for (const sp of [{ rate: 1, curve: null, reverse: false }, { rate: 2, curve: null, reverse: false }, { rate: 1, curve: [[0, 1], [0.3, 4], [0.6, 0.5], [1, 1]], reverse: false }, { rate: 1.5, curve: [[0, 0.5], [1, 3]], reverse: true }, { rate: 1, curve: null, reverse: true }] as any[]) {
      const { s, cs } = setup(1, { speed: sp }); const ref = structuredClone(cs[0]); const rid = TL.splitClip(s, cs[0].id, 1.5)!; const r = TL.findClip(s, rid)!.clip;
      for (const t of [0.1, 0.7, 1.4]) expect(srcTime(cs[0], t)).toBeCloseTo(srcTime(ref, t), 6);
      for (const t of [1.6, 2.5, 3.9]) expect(srcTime(r, t - 1.5)).toBeCloseTo(srcTime(ref, t), 6);
    }
  });
  it('curve integral', () => { expect(curveInt([[0, 1], [1, 3]], 1)).toBeCloseTo(2); expect(curveInt([[0, 1], [1, 3]], 0.5)).toBeCloseTo(0.75); });
});
describe('timeline', () => {
  it('split then merge is identity', () => { const { s, v, cs } = setup(); const r = TL.splitClip(s, cs[0].id, 1)!; expect(v.clips).toHaveLength(2); expect(TL.mergeClips(s, [cs[0].id, r])).toBe(true); expect(v.clips).toHaveLength(1); expect(v.clips[0].dur).toBe(4); });
  it('keyframes survive a split', () => { const { s, cs } = setup(); putKf(cs[0], 'x', 0, 0, 'linear'); putKf(cs[0], 'x', 4, 100, 'linear'); const r = TL.findClip(s, TL.splitClip(s, cs[0].id, 1)!)!.clip; expect(val(cs[0], 'x', 1)).toBeCloseTo(25); expect(val(r, 'x', 0)).toBeCloseTo(25); expect(val(r, 'x', 3)).toBeCloseTo(100); });
  it('ripple delete closes the gap, plain delete does not', () => { let a = setup(3); TL.deleteClips(a.s, [a.cs[1].id], true); expect(a.v.clips.map(c => c.start)).toEqual([0, 4]); a = setup(3); TL.deleteClips(a.s, [a.cs[1].id], false); expect(a.v.clips.map(c => c.start)).toEqual([0, 8]); });
  it('trim respects media bounds and neighbours; ripple shifts', () => { let a = setup(2); expect(TL.trimClip(a.s, a.cs[0].id, 'l', -5, false, 20)).toBe(0); expect(TL.trimClip(a.s, a.cs[0].id, 'r', 6, false, 20)).toBe(0); expect(TL.trimClip(a.s, a.cs[0].id, 'r', 3, true, 20)).toBe(-1); expect(a.cs[1].start).toBe(3); TL.trimClip(a.s, a.cs[0].id, 'l', 1, true, 20); expect(a.cs[0].start).toBe(0); expect(a.cs[0].in).toBe(3); expect(a.cs[1].start).toBe(2); expect(TL.trimClip(a.s, a.cs[1].id, 'r', 100, false, 11)).toBeCloseTo(1); });
  it('roll moves the cut only', () => { const { s, cs } = setup(2); TL.rollCut(s, cs[0].id, cs[1].id, 5, 20, 20); expect(clipEnd(cs[0])).toBe(5); expect(cs[1].start).toBe(5); expect(clipEnd(cs[1])).toBe(8); expect(cs[1].in).toBe(7); });
  it('moving onto an occupied spot goes to another track', () => { const { s, cs } = setup(2); TL.moveClips(s, [cs[1].id], -3); expect(TL.findClip(s, cs[1].id)!.track).not.toBe(TL.findClip(s, cs[0].id)!.track); expect(s.tracks.filter(t => t.kind === 'video')).toHaveLength(2); expect(s.tracks.indexOf(TL.findClip(s, cs[1].id)!.track)).toBeLessThan(s.tracks.indexOf(TL.findClip(s, cs[0].id)!.track)); });
  it('locked tracks never change', () => { const { s, v, cs } = setup(2); v.locked = true; TL.deleteClips(s, [cs[0].id], true); TL.moveClips(s, [cs[0].id], 5); TL.splitAt(s, 1); TL.trimClip(s, cs[0].id, 'r', 1, false); expect(v.clips).toHaveLength(2); expect(cs[0].start).toBe(0); expect(cs[0].dur).toBe(4); });
  it('speed change keeps the source range and ripples', () => { const { s, cs } = setup(2); TL.setSpeed(s, cs[0].id, 2, null); expect(cs[0].dur).toBe(2); expect(srcDur(cs[0])).toBe(4); expect(cs[1].start).toBe(2); TL.setSpeed(s, cs[0].id, 1, [[0, 0.5], [1, 0.5]]); expect(cs[0].dur).toBeCloseTo(8); });
  it('freeze inserts a still', () => { const { s, v, cs } = setup(); TL.freezeAt(s, cs[0].id, 1, 2); expect(v.clips).toHaveLength(3); expect(v.clips[1].freeze).toBeCloseTo(3); expect(clipEnd(v.clips[2])).toBe(6); });
  it('nest and unnest round-trip', () => { const { p, s, cs } = setup(2); const id = TL.nest(p, s, cs.map(c => c.id), 'N')!; expect(TL.allClips(s)).toHaveLength(1); TL.unnest(p, s, id); expect(TL.allClips(s).map(c => [c.start, c.dur, c.in])).toEqual([[0, 4, 2], [4, 4, 6]]); });
  it('multicam switching', () => { const { p, s } = setup(0); const id = TL.makeMulticam(p, s, [{ mediaId: 'a', name: 'a', dur: 10, offset: 0 }, { mediaId: 'b', name: 'b', dur: 10, offset: 2 }], 0); const c = TL.findClip(s, id)!.clip; const ang = p.sequences[c.seqId!].tracks[1].id; const r = TL.switchAngle(s, id, 5, ang); expect(TL.findClip(s, r)!.clip.angle).toBe(ang); expect(TL.findClip(s, r)!.clip.in).toBe(5); expect(c.angle).not.toBe(ang); });
  it('range ripple delete across tracks', () => { const { s, v } = setup(2); TL.rippleRange(s, 3, 5); expect(v.clips.map(c => [c.start, c.dur])).toEqual([[0, 3], [3, 3]]); });
  it('detach audio links and mutes', () => { const { s, cs } = setup(); const id = TL.detachAudio(s, cs[0].id)!; expect(cs[0].audio.muted).toBe(true); expect(TL.findClip(s, id)!.track.kind).toBe('audio'); expect(TL.expand(s, [id]).length).toBe(2); });
});
describe('animation', () => {
  it('eases', () => { expect(ease([0.42, 0, 0.58, 1], 0.5)).toBeCloseTo(0.5, 3); expect(ease('hold', 0.9)).toBe(0); expect(evalKf([{ t: 0, v: 0, e: 'hold' }, { t: 1, v: 5, e: 'linear' }], 0.99)).toBe(0); });
  it('addresses effects by id', () => { const c = newClip('video', { effects: [{ id: 'e1', type: 'blur', on: true, p: { amount: 3 } }] }); expect(val(c, 'effects.e1.p.amount', 0)).toBe(3); setPath(c, 'effects.e1.p.amount', 9); expect(c.effects[0].p.amount).toBe(9); });
});
describe('subtitles', () => {
  const cues = [{ start: 1.5, end: 3.25, text: 'Bonjour <le> monde' }, { start: 3661.01, end: 3662, text: 'Deux\nlignes' }];
  it('round-trips SRT, VTT and ASS', () => { for (const f of [toSRT, toVTT, toASS]) { const r = parseSubs(f(cues)); expect(r).toHaveLength(2); expect(r[1].start).toBeCloseTo(3661.01, 2); expect(r[1].text).toBe('Deux\nlignes'); expect(r[0].end).toBeCloseTo(3.25, 2); } expect(parseSubs(toVTT(cues))[0].text).toBe('Bonjour <le> monde'); });
  it('groups and retimes words', () => { const w = 'un deux trois quatre cinq six sept huit'.split(' ').map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 })); const c = wordsToCues(w, 4); expect(c).toHaveLength(2); expect(retimeWords(w, 'a b c', 2)).toHaveLength(3); });
});
describe('project files', () => { it('rejects garbage and fills defaults', () => { expect(() => normalizeProject({})).toThrow(); const { p } = setup(1); const j = JSON.parse(JSON.stringify(p)); delete j.sequences[j.root].tracks[0].clips[0].grade; expect(normalizeProject(j).sequences[j.root].tracks[0].clips[0].grade.exposure).toBe(0); }); });
