/** Real-time preview: decodes with <video>, composites with the export's Compositor, plays the export's Mixer. */
import { Compositor, collect, type Frame, type FrameSource, type Need } from '../core/compositor.ts'; import { parseCube, yuvFix, yuvMatrix, type Lut3 } from '../core/color.ts'; import { rateAt } from '../core/time.ts'; import type { Clip, MediaItem } from '../core/types.ts';
import { duration, get, now, onTime, set, setTime, useS } from './store.ts'; import { murl, srcOf } from './lib.ts';

interface Vid { el: HTMLVideoElement; src: string; used: number; rev: number; last: Frame | null; want: number; ready: boolean; failed: boolean; fix?: number; /** last exact position asked while paused: the element may be unable to reach it, asking again would loop */ asked?: number }
class LiveSource implements FrameSource {
  vids = new Map<string, Vid>(); imgs = new Map<string, { im: HTMLImageElement; f: Frame | null }>(); luts = new Map<string, Lut3 | null>(); tick = 0; constructor(private dirty: () => void) {}
  private media(id: string): MediaItem | undefined { return get().project?.media.find(m => m.id === id); }
  private vid(key: string, m: MediaItem): Vid | null {
    const src = srcOf(m); if (!src) return null; let v = this.vids.get(key); if (v && v.src !== src) { this.drop(key); v = undefined; }
    if (!v) {
      const el = document.createElement('video'); el.muted = true; el.preload = 'auto'; el.playsInline = true; el.crossOrigin = 'anonymous'; (el as any).disablePictureInPicture = true; el.src = murl(src);
      const n: Vid = { el, src, used: this.tick, rev: 0, last: null, want: -1, ready: false, failed: false }; v = n; this.vids.set(key, n);
      const grab = () => { if (this.vids.get(key) !== n) return; n.rev++; n.ready = true; if (!get().playing) this.dirty(); el.requestVideoFrameCallback(grab); }; el.requestVideoFrameCallback(grab);
      el.addEventListener('loadeddata', () => { n.ready = true; n.rev++; this.dirty(); }); el.addEventListener('seeked', () => { if (el.readyState >= 2) { n.ready = true; n.rev++; } if (n.want >= 0 && Math.abs(el.currentTime - n.want) > 0.004) { el.currentTime = n.want; } n.want = -1; this.dirty(); }); el.addEventListener('error', () => { n.failed = true; });
    } v.used = this.tick; return v;
  }
  drop(key: string) { const v = this.vids.get(key); if (!v) return; this.vids.delete(key); v.el.pause(); v.el.removeAttribute('src'); v.el.load(); }
  image(m: MediaItem) { let e = this.imgs.get(m.id); const s = srcOf(m); if (!s) return null; if (!e || e.im.dataset.s !== s) { const im = new Image(); im.crossOrigin = 'anonymous'; im.dataset.s = s; const n = { im, f: null as Frame | null }; e = n; this.imgs.set(m.id, n); im.src = murl(s); im.decode().then(() => { if (m.codec === 'svg') { const c = new OffscreenCanvas(m.width, m.height); c.getContext('2d')!.drawImage(im, 0, 0, m.width, m.height); n.f = { img: c, w: m.width, h: m.height, rev: 1 }; } else n.f = { img: im, w: im.naturalWidth, h: im.naturalHeight, rev: 1 }; this.dirty(); }).catch(() => {}); } return e.f; }
  /** Bring every element to its time. `rate` 0 = paused: exact seek; otherwise let it run and only correct drift. */
  sync(needs: Need[], ahead: Need[], rate: number) {
    this.tick++;
    for (const n of needs) { const m = this.media(n.mediaId); if (!m) continue; if (m.kind === 'image') { this.image(m); continue; } const v = this.vid(n.key, m); if (!v) continue; const el = v.el, t = Math.min(Math.max(0, rate ? n.t : /* paused: aim at the middle of the exact frame the export would pick */ (Math.floor(n.t * (m.fps || 30) + 0.005) + 0.5) / (m.fps || 30)), Math.max(0, m.duration - 0.5 / (m.fps || 30)));
      if (el.readyState < 1) { el.addEventListener('loadedmetadata', () => { el.currentTime = t; }, { once: true }); continue; }
      const own = this.local(n.clip, n.key), r = rate * own; const run = rate > 0 && r >= 0.0625 && r <= 16 && !n.clip.speed.reverse && n.clip.freeze == null;
      if (run) { v.asked = undefined; const d = t - el.currentTime, seeking = el.seeking; if (!seeking && (Math.abs(d) > 0.22 || el.ended)) el.currentTime = t + (el.paused ? 0 : 0.04 * r); else if (!seeking) { const c = r * (1 + Math.max(-0.12, Math.min(0.12, d * 0.9))); if (Math.abs(el.playbackRate - c) > 0.01) el.playbackRate = Math.max(0.0625, Math.min(16, c)); } if (el.paused) void el.play().catch(() => {}); }
      else { if (!el.paused) el.pause(); if (el.seeking) v.want = t; else if ((Math.abs(el.currentTime - t) > 0.004 && v.asked !== t) || !v.ready) { v.want = -1; v.asked = t; el.currentTime = t; } } }
    for (const n of ahead) { const m = this.media(n.mediaId); if (!m) continue; if (m.kind === 'image') this.image(m); else if (!this.vids.has(n.key)) { const v = this.vid(n.key, m); if (v) { v.el.addEventListener('loadedmetadata', () => { if (v.el.paused) v.el.currentTime = n.t; }, { once: true }); } } else this.vids.get(n.key)!.used = this.tick; }
    for (const [k, v] of this.vids) { if (this.tick - v.used > 2 && !v.el.paused) v.el.pause(); if (this.tick - v.used > (this.vids.size > 12 ? 30 : 400)) this.drop(k); }
  }
  private local(c: Clip, _k: string) { return rateAt(c, Math.max(0, now() - c.start)) || c.speed.rate; }
  frame(key: string, mediaId: string): Frame | null { const m = this.media(mediaId); if (!m) return null; if (m.kind === 'image') return this.image(m); const v = this.vids.get(key); if (!v) return null; if (v.ready && v.el.readyState >= 2 && v.el.videoWidth) { if (v.fix === undefined) try { /* the matrix Chromium really used for this file */ const q = new VideoFrame(v.el); v.fix = yuvFix(q.colorSpace.matrix, v.src === m.path ? yuvMatrix(m) : 'bt709'); q.close(); } catch { /* no frame yet: asked again at the next one */ } v.last = { img: v.el, w: v.el.videoWidth, h: v.el.videoHeight, rev: v.rev, fix: v.fix }; } return v.last; }
  lut(f: string) { if (!this.luts.has(f)) { this.luts.set(f, null); void fetch(murl(f)).then(r => r.text()).then(s => { this.luts.set(f, parseCube(s)); this.dirty(); }).catch(() => {}); } return this.luts.get(f)!; }
  get settled() { for (const v of this.vids.values()) if (v.used === this.tick && !v.failed && (v.el.seeking || !v.ready)) return false; return true; }
  clear() { for (const k of [...this.vids.keys()]) this.drop(k); this.imgs.clear(); }
}

const SR = 48000, N = 4096;
class Player {
  C: Compositor | null = null; src = new LiveSource(() => this.invalidate()); canvas: HTMLCanvasElement | null = null; private raf = 0; private need = true; q = 0.5; view = { w: 960, h: 540 }; fpsShown = 0; private frames = 0; private fpsAt = 0; lost = false; onFrame = new Set<() => void>();
  worker = new Worker('audio-worker.js'); private ctx: AudioContext | null = null; private gain!: GainNode; private gen = 0; private t0 = 0; private c0 = 0; private p0 = 0; private next = 0; private pulled = 0; private pend = 0; private nodes = new Set<AudioBufferSourceNode>(); rate = 1; useClock = false; meters: { at: number; peaks: Record<string, [number, number]>; master: [number, number] }[] = []; private ops = new Map<number, { r: (v: any) => void; j: (e: Error) => void }>(); private opn = 0; loop = false; volume = 1; private internal = false;
  constructor() {
    this.worker.onmessage = e => { const d = e.data; if (d.t === 'pcm') this.feed(d); else if (d.t === 'res') { const o = this.ops.get(d.id); this.ops.delete(d.id); d.e ? o?.j(new Error(d.e)) : o?.r(d.r); } };
    onTime(() => { if (!this.internal) { if (get().playing) this.restart(); this.invalidate(); } });
    let lp: any = null, ls = ''; useS.subscribe(s => { if (s.project !== lp || s.project?.active !== ls) { lp = s.project; ls = s.project?.active ?? ''; if (lp) this.sendProject(); this.invalidate(); } });
    const loop = () => { this.raf = requestAnimationFrame(loop); this.step(); }; loop();
  }
  private sendT = 0; private sendProject() { if (this.sendT) return; this.sendT = window.setTimeout(() => { this.sendT = 0; const p = get().project; if (p) this.worker.postMessage({ t: 'project', p, seqId: p.active }); }, get().playing ? 60 : 10); }
  op<R = any>(op: string, a: object): Promise<R> { const id = ++this.opn; const p = get().project; if (p && op === 'mixlufs') this.worker.postMessage({ t: 'project', p, seqId: p.active }); return new Promise((r, j) => { this.ops.set(id, { r, j }); this.worker.postMessage({ t: 'op', id, op, a }); }); }
  attach(cv: HTMLCanvasElement) { if (this.canvas === cv) return; this.canvas = cv; try { this.C = new Compositor(cv, { half: true }); this.lost = false; } catch (e) { console.error(e); this.lost = true; this.C = null; } cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; }); cv.addEventListener('webglcontextrestored', () => { this.C = new Compositor(cv, { half: true }); this.lost = false; this.invalidate(); }); this.invalidate(); }
  /** Counts real changes of the picture; redraws caused by pixels() are not counted. */
  changes = 0; invalidate() { this.need = true; this.changes++; }
  /** Slow computers: picture scale used while something moves (playback, slider), found from the measured time per frame. A picture at rest is always drawn at full quality. */
  auto = 1; cost = 0; private wait = 0; private light = false; private lastDraw = 0; private lastFrame = -1; private upAt = 0; private doneAt = 0; /** At rest: scale and estimated time of a full-quality picture. Only a machine that would need more than 0.6 s gets less than full quality. */ private restK = 1; private full = 0; private better = -1;
  /** True when the previous picture is finished. Never queue more than one: a backlog would freeze the whole window. */
  private free() { return !this.wait; }
  private poll = () => {
    if (!this.wait) return; const n = performance.now(); if (this.C && !this.lost && !this.C.done() && n - this.wait < 20000) { setTimeout(this.poll, 4); return; } const ms = n - this.wait; this.wait = 0; this.doneAt = n; if (!this.light) { this.cost = ms; this.full = ms / this.restK ** 2; if (this.restK < 1 && this.fit() > this.restK * 1.4 && this.better !== this.changes) { /* one better try per change: the estimate is rough and could swing for ever */ this.better = this.changes; this.need = true; } return; }
    this.cost = this.cost ? this.cost * 0.6 + ms * 0.4 : ms; const goal = 1000 / Math.min(30, get().project?.settings.fps ?? 30) * 0.85;
    if (this.cost > goal) { this.auto = Math.max(0.2, this.auto * Math.max(0.45, Math.min(0.92, Math.sqrt(goal * 0.7 / this.cost)))); this.cost = 0; this.upAt = n; } else if (this.auto < 1 && this.cost < goal * 0.45 && n - this.upAt > 1500) { this.auto = Math.min(1, this.auto * 1.15); this.upAt = n; this.cost = 0; }
  };
  private fit() { return get().settings.autoQuality === false || this.full <= 600 ? 1 : Math.max(0.35, Math.sqrt(600 / this.full)); }
  /** Output size: never more than the project, scaled by the quality setting and by what is visible. */
  size(): [number, number] { const s = get().project!.settings, m = Math.min(1, Math.max(this.q, 0.1), Math.max(0.15, this.view.h * devicePixelRatio / s.height * 1.05)), k = this.light && get().settings.autoQuality !== false ? Math.max(Math.min(m, 180 / Math.min(s.width, s.height)), m * this.auto) : m * this.restK; return [Math.max(16, Math.round(s.width * k / 2) * 2), Math.max(16, Math.round(s.height * k / 2) * 2)]; }
  private time() { if (!this.ctx || this.useClock || this.rate !== 1) return this.t0 + (performance.now() - this.p0) / 1000 * this.rate; return this.t0 + Math.max(0, this.ctx.currentTime - (this.ctx.outputLatency || 0) - this.c0); }
  private step() {
    const st = get(); if (!st.project || st.screen !== 'editor') return;
    if (st.playing) { const d = duration(); let t = this.time(); const [ra, rb] = st.range ?? [0, d]; if (this.ctx && !this.useClock && this.rate === 1 && performance.now() - this.p0 > 600 && this.ctx.currentTime - this.c0 < 0.05) { this.useClock = true; this.t0 = now(); this.p0 = performance.now(); t = this.t0; }
      const end = this.loop && st.range ? rb : d; if ((this.rate > 0 && t >= end) || (this.rate < 0 && t <= 0)) { if (this.loop && this.rate > 0) { this.jump(st.range ? ra : 0); this.restart(); return; } this.jump(this.rate > 0 ? end : 0); this.pause(); return; }
      this.pull(); /* one picture per project frame is all the export has; clock and playhead follow the same pace */ const nf = Math.floor(t * get().project!.settings.fps + 0.01); if (nf !== this.lastFrame && this.free()) { this.lastFrame = nf; this.jump(t); this.light = true; this.draw(true); this.frames++; } if (performance.now() - this.fpsAt > 500) { this.fpsShown = Math.round(this.frames * 1000 / (performance.now() - this.fpsAt)); this.frames = 0; this.fpsAt = performance.now(); } }
    else if (this.need && this.free()) { this.need = false; this.lastFrame = -1; const n = performance.now(); /* a slider or the playhead is moving and full quality is too slow to follow */ this.light = this.lastDraw > 0 && n - Math.max(this.lastDraw, this.doneAt) < 250 && (this.light || this.cost > 45); if (!this.light) this.restK = this.fit(); this.lastDraw = n; this.draw(false); clearTimeout(this.rest); if (this.light) this.settleSoon(); }
  }
  private rest = 0; /** Full quality once nothing has moved for a while and the last picture is out. */ private settleSoon() { this.rest = window.setTimeout(() => { if (this.wait) return this.settleSoon(); if (get().playing) return; this.lastDraw = 0; this.need = true; }, 260); }
  private jump(t: number) { this.internal = true; setTime(t); this.internal = false; }
  private draw(run: boolean) { const p = get().project; if (!p || !this.C || this.lost) return; const t = now(); const rate = run ? this.rate : 0; const needs = collect(p, p.active, t); const have = new Set(needs.map(n => n.key)); const ahead = run && rate > 0 ? collect(p, p.active, t + 0.8 * rate).filter(n => !have.has(n.key)) : []; this.src.sync(needs, ahead, Math.max(0, rate)); const [W, H] = this.size(); this.C.fast = this.light && this.auto < 1; try { this.C.present(this.C.render(p, p.active, t, W, H, this.src), p.settings.background); this.C.fast = false; this.C.mark(); if (!this.wait) { this.wait = performance.now(); setTimeout(this.poll, 4); } } catch (e) { console.error(e); } for (const f of this.onFrame) f(); }
  async play(rate = 1) { if (!get().project || duration() <= 0) return; if (!this.ctx) { this.ctx = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }); this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); } this.gain.gain.value = this.volume; await Promise.race([this.ctx.resume(), new Promise(r => setTimeout(r, 300))]); if (rate > 0 && now() >= duration() - 0.5 / get().project!.settings.fps) this.jump(this.loop && get().range ? get().range![0] : 0); this.rate = rate; set({ playing: true }); this.frames = 0; this.fpsAt = performance.now(); this.restart(); }
  private restart() { this.stopNodes(); this.gen++; this.worker.postMessage({ t: 'seek', gen: this.gen }); this.t0 = now(); this.p0 = performance.now(); this.c0 = (this.ctx?.currentTime ?? 0) + 0.06; if (this.rate === 1) this.p0 += 60; this.next = Math.round(this.t0 * SR); this.pulled = this.next; this.pend = 0; this.meters = []; }
  private pull() { if (this.rate !== 1 || !this.ctx) return; const want = Math.round((now() + 0.4) * SR); while (this.pulled < want && this.pend < 6) { this.worker.postMessage({ t: 'pull', gen: this.gen, at: this.pulled, n: N }); this.pulled += N; this.pend++; } }
  private feed(d: any) { if (d.gen !== this.gen || !get().playing || !this.ctx) return; this.pend--; if (d.err) console.error('mix', d.err); this.meters.push({ at: d.at / SR, peaks: d.peaks, master: d.master }); if (this.meters.length > 60) this.meters.shift(); if (this.useClock) return; const b = this.ctx.createBuffer(2, d.l.length, SR); b.copyToChannel(d.l, 0); b.copyToChannel(d.r, 1); const at = this.c0 + (d.at / SR - this.t0), n = this.ctx.createBufferSource(); n.buffer = b; n.connect(this.gain); const late = this.ctx.currentTime - at; if (late < d.l.length / SR) { n.start(Math.max(at, 0), Math.max(0, late)); this.nodes.add(n); n.onended = () => this.nodes.delete(n); } }
  private stopNodes() { for (const n of this.nodes) try { n.onended = null; n.stop(); } catch { /* not started */ } this.nodes.clear(); }
  pause() { if (!get().playing) return; this.stopNodes(); this.gen++; set({ playing: false }); this.meters = []; this.rate = 1; const f = get().project!.settings.fps; this.jump(Math.round(now() * f) / f); this.lastDraw = 0; this.light = false; this.invalidate(); }
  toggle() { get().playing ? this.pause() : void this.play(); }
  seek(t: number) { setTime(Math.max(0, t)); }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.gain.gain.value = v; }
  level(id?: string): [number, number] { if (!get().playing) return [0, 0]; const t = now(); let m: any = null; for (const q of this.meters) if (q.at <= t) m = q; return m ? (id ? m.peaks[id] ?? [0, 0] : m.master) : [0, 0]; }
  /** Resolves once the frame at the playhead is fully decoded and drawn. */
  async settle(ms = 4000) { const end = performance.now() + ms; do { this.invalidate(); await new Promise(r => requestAnimationFrame(() => r(0))); await new Promise(r => setTimeout(r, 30)); } while (!this.src.settled && performance.now() < end); this.invalidate(); await new Promise(r => requestAnimationFrame(() => r(0))); }
  /** RGBA pixels of the current composition, for scopes, colour matching and thumbnails. */
  pixels(W = 320, seqId?: string, t = now()): { d: Uint8Array; w: number; h: number } | null { const p = get().project; if (!p || !this.C || this.lost) return null; const H = Math.max(2, Math.round(W * p.settings.height / p.settings.width)), d = new Uint8Array(W * H * 4); this.C.read(this.C.render(p, seqId ?? p.active, t, W, H, this.src), d, false, p.settings.background); this.need = true; return { d, w: W, h: H }; }
  async snapshot(W = 640, type = 'image/jpeg'): Promise<Uint8Array | null> { const q = this.pixels(W); if (!q) return null; const c = new OffscreenCanvas(q.w, q.h); c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(q.d.buffer as ArrayBuffer), q.w, q.h), 0, 0); return new Uint8Array(await (await c.convertToBlob({ type, quality: 0.85 })).arrayBuffer()); }
  reset() { this.pause(); this.src.clear(); this.jump(0); }
}
export const player = new Player();
