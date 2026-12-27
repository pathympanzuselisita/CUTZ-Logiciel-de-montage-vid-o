import { describe, expect, it } from 'vitest';
import { newClip, newProject } from '../src/core/defaults.ts';
import { Mixer, type Pcm } from '../src/core/audio/mixer.ts';
import { SR, type St, Limiter } from '../src/core/audio/dsp.ts';
import { alignOffset, beats, lufs, silences } from '../src/core/audio/analysis.ts';
import fs from 'node:fs'; import { SOUNDS } from '../src/core/sounds.ts';
import { nest } from '../src/core/timeline.ts';

const mk = (d: number, f: (t: number) => number): Pcm => { const a = Float32Array.from({ length: d * SR }, (_, i) => f(i / SR)); return { frames: a.length, read: async (s, n) => [a.slice(s, s + n), a.slice(s, s + n)] as St }; };
const sine = (hz: number) => (t: number) => 0.5 * Math.sin(2 * Math.PI * hz * t);
function freq(x: Float32Array) { let z = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] <= 0 && x[i] > 0) z++; return z / (x.length / SR); }
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
async function mix(p: any, src: Record<string, Pcm>, a: number, b: number, bl = 2048) { const m = new Mixer(id => src[id] ?? null); m.setProject(p, p.root); const o = new Float32Array(Math.round((b - a) * SR)); for (let i = 0; i < o.length; i += bl) { const n = Math.min(bl, o.length - i); o.set((await m.render(Math.round(a * SR) + i, n)).pcm[0], i); } return o; }
const proj = (over: any = {}) => { const p = newProject('t'); const c = newClip('audio', { mediaId: 'm', dur: 4, ...over }); p.sequences[p.root].tracks[1].clips.push(c); return { p, c }; };

describe('mixer', () => {
  it('passes audio through untouched', async () => { const { p } = proj(); const src = mk(5, sine(440)); const o = await mix(p, { m: src }, 1, 2); const e = (await src.read(SR, SR))[0]; expect(Math.max(...o.map((v, i) => Math.abs(v - e[i])).slice(0, 5000))).toBeLessThan(1e-6); });
  it('2x speed keeps pitch, or doubles it when asked', async () => {
    const { p, c } = proj({ dur: 2 }); c.speed.rate = 2;
    const a = await mix(p, { m: mk(5, sine(440)) }, 0.5, 1.5); expect(freq(a)).toBeGreaterThan(430); expect(freq(a)).toBeLessThan(450); expect(rms(a)).toBeGreaterThan(0.3);
    c.audio.preservePitch = false; const b = await mix(p, { m: mk(5, sine(440)) }, 0.5, 1.5); expect(freq(b)).toBeCloseTo(880, -1);
  });
  it('pitch shift +12 doubles frequency without changing duration', async () => { const { p, c } = proj(); c.audio.pitch = 12; const a = await mix(p, { m: mk(5, sine(300)) }, 1, 2); expect(freq(a)).toBeGreaterThan(585); expect(freq(a)).toBeLessThan(615); });
  it('is independent of the block size', async () => { const { p, c } = proj({ dur: 2 }); c.speed.rate = 1.5; const s = { m: mk(5, t => sine(220)(t) * (0.5 + 0.5 * Math.sin(t * 9))) }; const a = await mix(p, s, 0, 1, 2048), b = await mix(p, s, 0, 1, 777); let d = 0; a.forEach((v, i) => d = Math.max(d, Math.abs(v - b[i]))); expect(d).toBeLessThan(1e-4); });
  it('applies fades, volume keyframes and mute', async () => {
    const { p, c } = proj(); c.audio.fadeIn = 1; const s = { m: mk(5, sine(440)) }; let o = await mix(p, s, 0, 3); expect(rms(o.slice(0, 4800))).toBeLessThan(0.05); expect(rms(o.slice(SR * 2))).toBeCloseTo(0.3535, 2);
    c.audio.fadeIn = 0; c.kf['audio.volume'] = [{ t: 0, v: 0, e: 'linear' }, { t: 2, v: 1, e: 'linear' }]; o = await mix(p, s, 0, 3); expect(rms(o.slice(SR - 500, SR + 500))).toBeCloseTo(0.177, 1);
    p.sequences[p.root].tracks[1].muted = true; expect(rms(await mix(p, s, 0, 1))).toBe(0);
  });
  it('ducks music under voice', async () => { const { p } = proj(); const s = p.sequences[p.root]; s.tracks[1].duck = 12; s.tracks[0].voice = true; s.tracks[0].clips.push(newClip('video', { mediaId: 'v', start: 2, dur: 2 })); const o = await mix(p, { m: mk(5, sine(440)), v: mk(5, t => (Math.floor(t * 100) % 2 ? 0.03 : -0.03)) }, 0, 4); expect(rms(o.slice(SR * 3, SR * 3.5))).toBeLessThan(rms(o.slice(SR, SR * 1.5)) * 0.4); });
  it('nested sequence sounds the same as its content', async () => { const { p, c } = proj(); const s = { m: mk(5, sine(440)) }; const a = await mix(p, s, 1, 2); nest(p, p.sequences[p.root], [c.id], 'n'); const b = await mix(p, s, 1, 2); let d = 0; a.forEach((v, i) => d = Math.max(d, Math.abs(v - b[i]))); expect(d).toBeLessThan(1e-5); });
  it('limiter never exceeds the ceiling', () => { const l = new Limiter(); const x = Float32Array.from({ length: 48000 }, (_, i) => 3 * Math.sin(i / 7) * (i % 9000 > 4000 ? 1 : 0.1)); const s: St = [x, x.slice()]; l.run(s); expect(Math.max(...s[0].map(Math.abs))).toBeLessThanOrEqual(0.9701); });
});
describe('analysis', () => {
  it('finds silences', async () => { const r = await silences(mk(6, t => (t > 2 && t < 4 ? 0 : sine(300)(t))), { from: 0, to: 6, db: -40, min: 0.5, pad: 0.1 }); expect(r).toHaveLength(1); expect(r[0][0]).toBeCloseTo(2.1, 1); expect(r[0][1]).toBeCloseTo(3.9, 1); });
  it('finds the tempo of a click track', async () => { const r = await beats(mk(20, t => { const u = t % 0.5; return u < 0.03 ? Math.sin(2 * Math.PI * 1200 * u) * 0.8 : 0; })); expect(r.bpm).toBeCloseTo(120, 0); expect(r.beats.length).toBeGreaterThan(35); });
  it('aligns two recordings', async () => { const n = Array.from({ length: 200 }, (_, i) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1); const f = (t: number) => (t < 0 ? 0 : n[Math.floor(t * 8) % 200] * sine(200)(t)); const r = await alignOffset(mk(15, f), mk(10, t => f(t + 3.2))); expect(r.offset).toBeCloseTo(3.2, 1); });
  it('measures loudness per BS.1770', async () => { const r = await lufs(mk(5, t => 0.1 * Math.sin(2 * Math.PI * 997 * t))); expect(r.lufs).toBeCloseTo(-20, 0); });
  it('every library sound has a file, an author and an origin', () => { const dir = 'assets/sounds/'; for (const s of SOUNDS) { expect(fs.statSync(dir + s.id + '.opus').size).toBeGreaterThan(500); expect(s.author && /^https:\/\/(freepd\.com|freesound\.org)\//.test(s.src) && s.dur > 0).toBe(true); } expect(new Set(SOUNDS.map(s => s.id)).size).toBe(SOUNDS.length); expect(fs.readdirSync(dir).length).toBe(SOUNDS.length + 1); for (const m of fs.readFileSync('src/ui/templates.ts', 'utf8').matchAll(/music: '([^']+)'/g)) expect(SOUNDS.some(s => s.id === m[1])).toBe(true); });
});
