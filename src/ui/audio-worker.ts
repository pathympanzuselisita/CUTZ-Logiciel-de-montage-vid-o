/** Preview mixing and audio analysis, off the UI thread. Same Mixer as the export. */
import { Mixer, type Pcm } from '../core/audio/mixer.ts'; import { pcmReader } from '../core/pcm.ts'; import { alignOffset, beats, envelope, lufs, silences } from '../core/audio/analysis.ts'; import { SR } from '../core/audio/dsp.ts'; import type { Project } from '../core/types.ts';
const url = (f: string) => 'app://cutz/media?p=' + encodeURIComponent(f); const files = new Map<string, Pcm | null>(), loading = new Map<string, Promise<void>>(); let proj: Project | null = null;
async function load(path: string) { if (files.has(path)) return; let p = loading.get(path); if (!p) { p = (async () => { try { const h = await fetch(url(path), { method: 'HEAD' }); const n = Math.floor(+(h.headers.get('content-length') ?? 0) / 4); if (!h.ok || !n) throw new Error('pcm'); files.set(path, pcmReader(n, async (o, l) => new Uint8Array(await (await fetch(url(path), { headers: { Range: `bytes=${o}-${o + l - 1}` } })).arrayBuffer()))); } catch { loading.delete(path); } })(); loading.set(path, p); } await p; }
const pcmOf = (id: string) => { const f = proj?.media.find(m => m.id === id)?.pcm; return f ? files.get(f) ?? null : null; };
let mix = new Mixer(pcmOf); let q: Promise<unknown> = Promise.resolve(); let gen = 0;
async function need() { if (proj) await Promise.all(proj.media.filter(m => m.pcm && !files.has(m.pcm)).map(m => load(m.pcm!))); }
const OPS: Record<string, (a: any) => Promise<any>> = {
  silences: async a => { await load(a.pcm); return silences(files.get(a.pcm)!, a); }, beats: async a => { await load(a.pcm); return beats(files.get(a.pcm)!, a.from, a.to); }, envelope: async a => { await load(a.pcm); return envelope(files.get(a.pcm)!, a.hop, a.from, a.to); }, lufs: async a => { await load(a.pcm); return lufs(files.get(a.pcm)!, a.from, a.to); }, align: async a => { await Promise.all([load(a.a), load(a.b)]); return alignOffset(files.get(a.a)!, files.get(a.b)!); },
  mixlufs: async a => { await need(); const m = new Mixer(pcmOf); m.setProject(proj!, a.seqId); return lufs({ frames: Math.ceil(a.to * SR), read: async (s, n) => (await m.render(s, n)).pcm }, 0, a.to); },
};
self.onmessage = (e: MessageEvent) => { const d = e.data;
  if (d.t === 'project') { proj = d.p; q = q.then(need).then(() => mix.setProject(proj!, d.seqId)).catch(() => {}); }
  else if (d.t === 'seek') { gen = d.gen; q = q.then(() => { mix.reset(); }); }
  else if (d.t === 'pull') q = q.then(async () => { if (d.gen !== gen) return; try { const r = await mix.render(d.at, d.n); if (d.gen === gen) (self as any).postMessage({ t: 'pcm', gen: d.gen, at: d.at, l: r.pcm[0], r: r.pcm[1], peaks: r.peaks, master: r.master }, [r.pcm[0].buffer, r.pcm[1].buffer]); } catch (x) { (self as any).postMessage({ t: 'pcm', gen: d.gen, at: d.at, l: new Float32Array(d.n), r: new Float32Array(d.n), peaks: {}, master: [0, 0], err: String(x) }); } });
  else if (d.t === 'op') void OPS[d.op](d.a).then(r => self.postMessage({ t: 'res', id: d.id, r }), x => self.postMessage({ t: 'res', id: d.id, e: x?.message ?? String(x) })); };
