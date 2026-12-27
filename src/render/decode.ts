/** Exact, sequential frame access to any media through an FFmpeg pipe (used by the export process). */
import { spawn, type ChildProcess } from 'node:child_process';
import type { MediaItem } from '../core/types.ts';
import { toRgb } from '../main/ff.ts';

export class VideoReader {
  private p: ChildProcess | null = null; private next = -1; private chunks: Buffer[] = []; private have = 0; private wait: (() => void) | null = null; private ended = false; private cache = new Map<number, Uint8Array>(); private size: number; private last: Uint8Array | null = null; private lastI = -1; private pool: Uint8Array[] = []; frames: number; err = '';
  constructor(private bin: string, private m: MediaItem, public w: number, public h: number) { this.size = w * h * 4; this.frames = Math.max(1, Math.round(m.duration * m.fps)); }
  private start(i: number) {
    this.stop(); const t = Math.max(0, i / this.m.fps); this.ended = false; this.next = i; this.err = ''; const dec = this.m.hasAlpha && this.m.codec === 'vp9' ? ['-c:v', 'libvpx-vp9'] : this.m.hasAlpha && this.m.codec === 'vp8' ? ['-c:v', 'libvpx'] : [];
    const p = spawn(this.bin, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...dec, ...(t > 0 ? ['-ss', t.toFixed(6)] : []), '-i', this.m.path, '-map', '0:v:0', '-an', '-sn', '-vf', `fps=${this.m.fps}:start_time=0,${toRgb(this.m, `${this.w}:${this.h}`)}`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); this.p = p;
    p.stdout!.on('data', (b: Buffer) => { if (this.p !== p) return; this.chunks.push(b); this.have += b.length; if (this.have > this.size * 4) p.stdout!.pause(); this.wait?.(); }); p.stderr!.on('data', b => (this.err += b)); p.on('error', e => { this.err += e.message; if (this.p === p) { this.ended = true; this.wait?.(); } }); p.on('close', () => { if (this.p === p) { this.ended = true; this.wait?.(); } });
  }
  private async pull(): Promise<Uint8Array | null> {
    while (this.have < this.size && !this.ended) await new Promise<void>(r => { this.wait = r; this.p?.stdout?.resume(); }); this.wait = null; if (this.have < this.size) return null;
    const o = this.pool.pop() ?? new Uint8Array(this.size); let n = 0; while (n < this.size) { const c = this.chunks[0], k = Math.min(c.length, this.size - n); o.set(k === c.length ? c : c.subarray(0, k), n); n += k; if (k === c.length) this.chunks.shift(); else this.chunks[0] = c.subarray(k); } this.have -= this.size; if (this.have < this.size * 2) this.p?.stdout?.resume(); this.next++; return o;
  }
  /** Frame index at time t. Forward access streams; backward access decodes blocks and caches them. */
  async at(t: number): Promise<{ data: Uint8Array; i: number }> {
    const i = Math.min(this.frames - 1, Math.max(0, Math.floor(t * this.m.fps + 1e-3))); if (i === this.lastI && this.last) return { data: this.last, i }; const c = this.cache.get(i); if (c) { this.lastI = i; this.last = c; return { data: c, i }; }
    const back = this.lastI >= 0 && i < this.lastI; if (back) { const n = Math.max(4, Math.min(30, Math.floor(400e6 / this.size))), a = Math.max(0, i - n + 1); this.cache.clear(); this.start(a); for (let k = a; k <= i; k++) { const f = await this.pull(); if (!f) break; this.cache.set(k, f); } this.stop(); const f = this.cache.get(i) ?? [...this.cache.values()].pop() ?? this.last!; this.last = f; this.lastI = i; return { data: f, i }; }
    if (this.cache.size) this.cache.clear(); if (!this.p || i < this.next || i > this.next + 90) this.start(i); let f: Uint8Array | null = null; const old = this.last; while (this.next <= i) { const g = await this.pull(); if (!g) break; if (f) this.pool.push(f); f = g; } if (!f && !old) { throw new Error(`Décodage impossible / cannot decode ${this.m.name}: ${this.err.slice(-300)}`); } if (f) { if (old && this.pool.length < 3) this.pool.push(old); this.last = f; } this.lastI = i; return { data: this.last!, i };
  }
  stop() { const p = this.p; this.p = null; p?.kill('SIGKILL'); this.chunks = []; this.have = 0; this.next = -1; }
}
