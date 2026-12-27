/** The mix engine. One implementation for preview and export: pull blocks of 48 kHz stereo at any timeline position. */
import type { Clip, Project, Sequence } from '../types.ts';
import { val } from '../anim.ts';
import { prevClip, nextClip } from '../timeline.ts';
import { seqDur, srcTime } from '../time.ts';
import { Chain, Limiter, SR, VOICES, dB, type St } from './dsp.ts';

export interface Pcm { frames: number; read(start: number, n: number): Promise<St> }
export type PcmLookup = (mediaId: string) => Pcm | null;
const zeros = (n: number): St => [new Float32Array(n), new Float32Array(n)];

/** Read [a, a+n) with silence outside the file. */
async function readPad(p: Pcm, a: number, n: number): Promise<St> {
  const s = Math.max(0, a), e = Math.min(p.frames, a + n);
  if (e <= s) return zeros(n);
  const r = await p.read(s, e - s); if (s === a && e === a + n) return r;
  const o = zeros(n); o[0].set(r[0], s - a); o[1].set(r[1], s - a); return o;
}
function interp(x: Float32Array, p: number) { const i = Math.floor(p), f = p - i; if (i < 1 || i + 2 >= x.length) return x[i] ?? 0; const a = x[i - 1], b = x[i], c = x[i + 1], d = x[i + 2]; return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))); }

const N = 2048, H = N / 2, SEEK = 480;
const WIN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
/** WSOLA time-stretch driven by the clip's time map: handles constant speed, speed ramps, reverse and pitch shift together. */
export class Stretch {
  k = 0; tail = zeros(H); prevTempl: Float32Array | null = null;
  constructor(private pcm: Pcm, private c: Clip, private pitch: number) {}
  async render(from: number, n: number): Promise<St> {
    const out = zeros(n); const k = Math.floor(from / H);
    if (this.pos !== from || !this.buf) { this.k = k - 1; this.tail = zeros(H); this.prevTempl = null; this.buf = null; }
    for (let o = 0; o < n;) {
      const pos = from + o, want = Math.floor(pos / H);
      while (this.k <= want) await this.grain();
      const i = pos - want * H, m = Math.min(H - i, n - o);
      out[0].set(this.buf![0].subarray(i, i + m), o); out[1].set(this.buf![1].subarray(i, i + m), o); o += m;
    }
    this.pos = from + n; return out;
  }
  private pos = NaN; buf: St | null = null;
  private async grain() {
    const k = this.k++; const dir = this.c.speed.reverse ? -1 : 1, step = dir * this.pitch;
    const mid = srcTime(this.c, (k * H + H) / SR) * SR; const a = mid - H * step;
    const span = Math.ceil(N * Math.abs(step)) + 2 * SEEK + 8; const lo = Math.floor(Math.min(a, a + N * step)) - SEEK - 4;
    const src = await readPad(this.pcm, lo, span + 4); const base = a - lo; let best = 0;
    if (this.prevTempl) {
      let bs = -Infinity;
      const score = (d: number) => { let s = 0, e = 1e-9; for (let i = 0; i < H; i += 8) { const p = Math.round(base + d + i * step), v = (src[0][p] ?? 0) + (src[1][p] ?? 0); s += v * this.prevTempl![i]; e += v * v; } return s / Math.sqrt(e); };
      for (let d = -SEEK; d <= SEEK; d += 8) { const s = score(d); if (s > bs) { bs = s; best = d; } }
      for (let d = best - 7, b0 = best; d <= b0 + 7; d++) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    }
    const out = zeros(H), tail = zeros(H), tm = new Float32Array(H);
    for (let ch = 0; ch < 2; ch++) for (let i = 0; i < N; i++) { const v = interp(src[ch], base + best + i * step); if (i < H) out[ch][i] = this.tail[ch][i] + v * WIN[i]; else { tail[ch][i - H] = v * WIN[i]; tm[i - H] += v; } }
    this.tail = tail; this.prevTempl = tm; this.buf = out;
  }
}
async function resample(pcm: Pcm, c: Clip, from: number, n: number): Promise<St> {
  const S = 64, pts: number[] = []; for (let i = 0; i <= n + S; i += S) pts.push(srcTime(c, (from + i) / SR) * SR);
  const lo = Math.floor(Math.min(...pts)) - 2, hi = Math.ceil(Math.max(...pts)) + 3; if (hi - lo > SR * 30) return zeros(n);
  const s = await readPad(pcm, lo, hi - lo), o = zeros(n);
  for (let i = 0; i < n; i++) { const k = Math.floor(i / S), p = pts[k] + (pts[k + 1] - pts[k]) * ((i % S) / S) - lo; o[0][i] = interp(s[0], p); o[1][i] = interp(s[1], p); }
  return o;
}

interface VoiceState { sig: string; at: number; st: Stretch | null; chain: Chain; pcm: Pcm | null }
export interface MixBlock { pcm: St; peaks: Record<string, [number, number]>; master: [number, number] }

export class Mixer {
  private v = new Map<string, VoiceState>(); private lim = new Limiter(); private duckEnv = 0; private proj!: Project; private seqId = '';
  constructor(private lookup: PcmLookup, private top = true) {}
  setProject(p: Project, seqId: string) { this.proj = p; if (seqId !== this.seqId) this.v.clear(); this.seqId = seqId; }
  get seq(): Sequence { return this.proj.sequences[this.seqId]; }
  reset() { this.v.clear(); this.lim = new Limiter(); this.duckEnv = 0; }

  async render(at: number, n: number): Promise<MixBlock> {
    const out = zeros(n), peaks: MixBlock['peaks'] = {}, seq = this.seq; if (!seq) return { pcm: out, peaks, master: [0, 0] };
    const solo = seq.tracks.some(t => t.solo); const live = new Set<string>();
    const mixed: { s: St; duck: number; voice: boolean; id: string }[] = [];
    for (const tr of seq.tracks) {
      if (tr.muted || (solo && !tr.solo) || (tr.kind !== 'audio' && tr.kind !== 'video')) continue;
      const bus = zeros(n); let any = false;
      for (const c of tr.clips) {
        if (c.disabled || c.audio.muted || !(c.type === 'audio' || c.type === 'video' || c.type === 'sequence') || c.freeze != null) continue;
        const nx = nextClip(tr, c), pre = c.trans && prevClip(tr, c) ? c.trans.dur / 2 : 0, post = nx?.trans ? nx.trans.dur / 2 : 0;
        const cs = Math.round((c.start - pre) * SR), ce = Math.round((c.start + c.dur + post) * SR);
        const a = Math.max(at, cs), b = Math.min(at + n, ce); if (b <= a) continue;
        const s = await this.voice(c, a - Math.round(c.start * SR), b - a, live); if (!s) continue;
        any = true; const o = a - at;
        for (let i = 0; i < b - a; i++) { // gain automation: evaluated every 32 samples, ramped in between
          const t0 = (a + i - Math.round(c.start * SR)) / SR;
          if (i % 32 === 0) { this.g0 = this.gain(c, t0, pre, post); this.g1 = this.gain(c, t0 + 32 / SR, pre, post); const p = val(c, 'audio.pan', Math.max(0, t0)); this.pl = Math.min(1, 1 - p); this.pr = Math.min(1, 1 + p); }
          const g = this.g0 + (this.g1 - this.g0) * (i % 32) / 32; bus[0][o + i] += s[0][i] * g * this.pl; bus[1][o + i] += s[1][i] * g * this.pr;
        }
      }
      if (any) { const l = tr.volume * Math.min(1, 1 - tr.pan), r = tr.volume * Math.min(1, 1 + tr.pan); for (let i = 0; i < n; i++) { bus[0][i] *= l; bus[1][i] *= r; } mixed.push({ s: bus, duck: tr.duck, voice: tr.voice, id: tr.id }); }
    }
    for (const k of this.v.keys()) if (!live.has(k)) this.v.delete(k);
    const side = mixed.filter(m => m.voice); const red = new Float32Array(n);
    for (let i = 0; i < n; i++) { let p = 0; for (const m of side) p = Math.max(p, Math.abs(m.s[0][i]), Math.abs(m.s[1][i])); const w = p > 0.02 ? 1 : 0; this.duckEnv += (w - this.duckEnv) * (w ? 0.0006 : 0.00004); red[i] = Math.min(1, this.duckEnv * 1.15); }
    for (const m of mixed) {
      let pl = 0, pr = 0; const d = m.duck && !m.voice ? 1 - dB(-m.duck) : 0;
      for (let i = 0; i < n; i++) { const g = 1 - d * red[i], l = m.s[0][i] * g, r = m.s[1][i] * g; out[0][i] += l; out[1][i] += r; if (l > pl) pl = l; else if (-l > pl) pl = -l; if (r > pr) pr = r; else if (-r > pr) pr = -r; }
      peaks[m.id] = [pl, pr];
    }
    if (this.top) { const mv = this.proj.settings.masterVolume; if (mv !== 1) for (const x of out) for (let i = 0; i < n; i++) x[i] *= mv; if (this.proj.settings.limiter) this.lim.run(out); }
    const pk = (x: Float32Array) => { let m = 0; for (const v of x) { const a = v < 0 ? -v : v; if (a > m) m = a; } return m; };
    return { pcm: out, peaks, master: [pk(out[0]), pk(out[1])] };
  }
  private g0 = 0; private g1 = 0; private pl = 1; private pr = 1;
  private gain(c: Clip, t: number, pre: number, post: number) {
    let g = Math.max(0, val(c, 'audio.volume', Math.min(Math.max(t, 0), c.dur))); const A = c.audio;
    if (A.fadeIn > 0 && t < A.fadeIn) g *= Math.max(0, t / A.fadeIn);
    if (A.fadeOut > 0 && t > c.dur - A.fadeOut) g *= Math.max(0, (c.dur - t) / A.fadeOut);
    if (pre && t < pre) g *= Math.sin(Math.PI / 2 * Math.max(0, (t + pre) / (2 * pre)));
    if (post && t > c.dur - post) g *= Math.cos(Math.PI / 2 * Math.min(1, (t - c.dur + post) / (2 * post)));
    return g;
  }
  private async voice(c: Clip, from: number, n: number, live: Set<string>): Promise<St | null> {
    live.add(c.id);
    const pitch = c.audio.pitch + (VOICES[c.audio.voice]?.pitch ?? 0) * (c.audio.voice in VOICES && VOICES[c.audio.voice].pitch ? c.audio.voiceAmt / 0.6 : 0);
    const sig = JSON.stringify([c.mediaId, c.seqId, c.in, c.speed, c.speed.curve || c.speed.reverse ? c.dur : 0, pitch, c.audio.preservePitch]);
    let v = this.v.get(c.id);
    if (!v || v.sig !== sig || v.at !== from) {
      const pcm = v?.sig === sig ? v.pcm : c.seqId ? new SeqPcm(this.lookup, this.proj, c.seqId) : c.mediaId ? this.lookup(c.mediaId) : null;
      v = { sig, at: from, st: null, chain: v?.sig === sig || v?.at === from ? v!.chain : new Chain(), pcm }; this.v.set(c.id, v);
    }
    if (v.pcm instanceof SeqPcm) v.pcm.update(this.proj);
    v.at = from + n; if (!v.pcm) return null;
    const plain = !c.speed.curve && c.speed.rate === 1 && !c.speed.reverse; let s: St;
    if (plain && !pitch) s = await readPad(v.pcm, Math.round(c.in * SR) + from, n);
    else if (!c.audio.preservePitch && !pitch) s = await resample(v.pcm, c, from, n);
    else { v.st ??= new Stretch(v.pcm, c, c.audio.preservePitch ? Math.pow(2, pitch / 12) : Math.pow(2, pitch / 12) * c.speed.rate); s = await v.st.render(from, n); }
    s = [s[0].slice(), s[1].slice()]; v.chain.run(s, c.audio); return s;
  }
}
/** A nested sequence seen as an audio source, so speed, pitch and effects work on compound clips too. */
class SeqPcm implements Pcm {
  private m: Mixer; private at = -1; private cache: { a: number; s: St } | null = null;
  constructor(l: PcmLookup, private p: Project, private id: string) { this.m = new Mixer(l, false); this.m.setProject(p, id); }
  update(p: Project) { if (p !== this.p) { this.p = p; this.m.setProject(p, this.id); this.cache = null; } }
  get frames() { const s = this.p.sequences[this.id]; return s ? Math.round(seqDur(s) * SR) : 0; }
  async read(a: number, n: number): Promise<St> {
    const c = this.cache;
    if (c && a >= c.a && a + n <= c.a + c.s[0].length) return [c.s[0].subarray(a - c.a, a - c.a + n), c.s[1].subarray(a - c.a, a - c.a + n)];
    if (c && a >= c.a && a <= c.a + c.s[0].length && this.at === c.a + c.s[0].length) { // overlapping forward read (time-stretch grains): continue the mix, keep the tail
      const keep = c.a + c.s[0].length - a, more = await this.m.render(this.at, n - keep); this.at += n - keep;
      const s = zeros(n); for (const ch of [0, 1]) { s[ch].set(c.s[ch].subarray(a - c.a)); s[ch].set(more.pcm[ch], keep); }
      this.cache = { a, s }; return s;
    }
    if (a !== this.at) this.m.reset();
    const r = await this.m.render(a, n); this.at = a + n; this.cache = { a, s: r.pcm }; return r.pcm;
  }
}
