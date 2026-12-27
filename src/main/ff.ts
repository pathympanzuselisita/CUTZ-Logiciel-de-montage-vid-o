/** FFmpeg access: binary lookup, probing, media cache files, encoder detection. */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs'; import fsp from 'node:fs/promises'; import path from 'node:path'; import crypto from 'node:crypto';
import type { MediaItem } from '../core/types.ts';
import { yuvMatrix } from '../core/color.ts';

let dir = '';
/** Order: CUTZ_FFMPEG_DIR, bundled resources, development vendor folder, PATH. */
export function initFF(resources: string) { for (const d of [process.env.CUTZ_FFMPEG_DIR, path.join(resources, 'ffmpeg'), path.join(resources, 'ffmpeg', 'bin'), path.join(process.cwd(), 'vendor', process.platform), path.join(process.cwd(), 'vendor', process.platform, 'bin')]) if (d && fs.existsSync(path.join(d, exe('ffmpeg')))) { dir = d; return d; } return ''; }
const exe = (n: string) => (process.platform === 'win32' ? n + '.exe' : n);
export const ffmpegPath = () => (dir ? path.join(dir, exe('ffmpeg')) : exe('ffmpeg'));
export const ffprobePath = () => (dir && fs.existsSync(path.join(dir, exe('ffprobe'))) ? path.join(dir, exe('ffprobe')) : exe('ffprobe'));

export interface RunOpt { signal?: AbortSignal; onProgress?: (sec: number) => void; onData?: (b: Buffer) => void; cwd?: string }
export function ffmpeg(args: string[], o: RunOpt = {}): Promise<string> {
  return new Promise((res, rej) => {
    const p = spawn(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', ...(o.onProgress ? ['-progress', 'pipe:2', '-nostats'] : []), ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, cwd: o.cwd }); let err = '';
    const kill = () => p.kill('SIGKILL'); o.signal?.addEventListener('abort', kill, { once: true }); if (o.signal?.aborted) kill();
    p.stdout.on('data', b => o.onData?.(b)); p.stderr.on('data', b => { const s = String(b); err = (err + s).slice(-60000); if (o.onProgress) { const m = s.match(/out_time_us=(\d+)/g); if (m) o.onProgress(+m[m.length - 1].slice(12) / 1e6); } });
    p.on('error', e => rej(new Error(`FFmpeg introuvable / not found: ${e.message}`))); p.on('close', c => { o.signal?.removeEventListener('abort', kill); if (o.signal?.aborted) rej(new Error('Annulé / Cancelled')); else if (c === 0) res(err); else rej(new Error('FFmpeg: ' + tail(err))); });
  });
}
const tail = (s: string) => s.split('\n').filter(l => l.trim() && !/^\w+=/.test(l)).slice(-4).join(' | ').slice(-600);
export function ffprobe(file: string): Promise<any> { return new Promise((res, rej) => { const p = spawn(ffprobePath(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { windowsHide: true }); let o = '', e = ''; p.stdout.on('data', d => (o += d)); p.stderr.on('data', d => (e += d)); p.on('error', x => rej(new Error('ffprobe: ' + x.message))); p.on('close', c => { try { if (c) throw 0; res(JSON.parse(o)); } catch { rej(new Error('Fichier illisible / unreadable file: ' + path.basename(file) + ' ' + e.split('\n')[0].slice(0, 200))); } }); }); }

const IMG = /^\.(jpe?g|png|webp|svg|tiff?|bmp|avif)$/i; const frac = (s?: string) => { const [a, b] = (s ?? '0/1').split('/').map(Number); return b ? a / b : 0; };
export const MEDIA_EXT = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'm4v', 'mpg', 'mpeg', 'ts', 'mts', 'wmv', 'flv', '3gp', 'mp3', 'wav', 'aac', 'flac', 'ogg', 'opus', 'm4a', 'wma', 'aiff', 'jpg', 'jpeg', 'png', 'webp', 'svg', 'gif', 'tif', 'tiff', 'bmp', 'avif'];
export async function probe(file: string, id: string): Promise<MediaItem> {
  const st = await fsp.stat(file); if (!st.isFile()) throw new Error('Pas un fichier / not a file: ' + file); const ext = path.extname(file);
  const base: MediaItem = { id, name: path.basename(file), path: file, kind: 'video', duration: 0, width: 0, height: 0, fps: 0, hasAudio: false, hasVideo: false, hasAlpha: false, codec: '', size: st.size };
  if (/^\.svg$/i.test(ext)) { const s = (await fsp.readFile(file, 'utf8')).slice(0, 20000); if (!/<svg/i.test(s)) throw new Error('SVG invalide / invalid SVG'); const at = (n: string) => { const m = s.match(new RegExp(`<svg[^>]*\\s${n}="([\\d.]+)(px)?"`, 'i')); return m ? +m[1] : 0; }; const vb = s.match(/viewBox="([^"]+)"/i)?.[1].split(/[\s,]+/).map(Number); const w = at('width') || vb?.[2] || 512, h = at('height') || vb?.[3] || 512; const q = Math.max(1, 1024 / Math.max(w, h)); return { ...base, kind: 'image', width: Math.round(w * q), height: Math.round(h * q), hasVideo: true, hasAlpha: true, codec: 'svg', duration: 5, playable: true }; }
  const j = await ffprobe(file); const v = j.streams.find((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic), a = j.streams.find((s: any) => s.codec_type === 'audio'); const dur = +(j.format.duration ?? v?.duration ?? a?.duration ?? 0) || 0;
  if (!v && !a) throw new Error('Aucune piste audio ou vidéo / no audio or video stream: ' + base.name);
  if (v) { const rot = Math.abs(+(v.side_data_list?.find((x: any) => x.rotation != null)?.rotation ?? v.tags?.rotate ?? 0)) % 180 === 90; const sar = frac(v.sample_aspect_ratio?.replace(':', '/')) || 1; let w = Math.round(v.width * sar), h = v.height; if (rot) [w, h] = [h, w]; Object.assign(base, { width: w, height: h, hasVideo: true, codec: v.codec_name, colorSpace: v.color_space, lines: v.height, hdr: /smpte2084|arib-std-b67/.test(v.color_transfer ?? ''), hasAlpha: /^(yuva|rgba|bgra|argb|abgr|ya|gbrap|pal8)/.test(v.pix_fmt ?? '') || v.tags?.alpha_mode === '1' || v.tags?.ALPHA_MODE === '1' }); const f = frac(v.avg_frame_rate) || frac(v.r_frame_rate) || 25; base.fps = Math.min(240, f); }
  if (IMG.test(ext) || (v && !a && /^(png|mjpeg|webp|tiff|bmp)$/.test(v.codec_name) && dur < 0.1)) return { ...base, kind: 'image', duration: 5, playable: !/tiff?/i.test(ext) };
  base.hasAudio = !!a; base.duration = dur; if (!v) return { ...base, kind: 'audio', codec: a.codec_name, playable: true };
  if (!dur) { let n = 0; await ffmpeg(['-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'null', '-'], { onProgress: s => (n = s) }); base.duration = n || 1; }
  base.playable = /^(h264|vp8|vp9|av1)$/.test(v.codec_name) && /^\.(mp4|m4v|mov|webm|mkv)$/i.test(ext) && !/10|12|422|444/.test(v.pix_fmt ?? '') && !base.hdr && !base.hasAlpha; return base;
}
/** Input colour handling shared by every decode: untagged HD material is BT.709, HDR is tone-mapped to SDR. */
export function toRgb(m: Pick<MediaItem, 'colorSpace' | 'hdr' | 'height' | 'lines'>, scale = ''): string { if (m.hdr) return `zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=pc,format=gbrp${scale ? ',scale=' + scale : ''},format=rgba`; return `scale=${scale ? scale + ':' : ''}flags=bicubic+accurate_rnd+full_chroma_int${yuvMatrix(m) === 'bt709' ? ':in_color_matrix=bt709' : ''},format=rgba`; }
export const cacheKey = async (f: string) => { const s = await fsp.stat(f); return crypto.createHash('sha1').update(`${path.resolve(f)}|${s.size}|${Math.round(s.mtimeMs)}`).digest('hex').slice(0, 20); };
const exists = (f: string) => fsp.access(f).then(() => true, () => false);
export async function atomically(out: string, f: (tmp: string) => Promise<unknown>) { if (await exists(out)) return out; const e = path.extname(out), tmp = out.slice(0, -e.length) + '.' + process.pid + Math.random().toString(36).slice(2, 6) + '.part' + e; try { await f(tmp); await fsp.rename(tmp, out); } finally { fsp.rm(tmp, { force: true }).catch(() => {}); } return out; }

export async function makeThumbs(m: MediaItem, dirC: string, signal?: AbortSignal) {
  const k = await cacheKey(m.path), d = path.join(dirC, 'thumbs'); await fsp.mkdir(d, { recursive: true }); const r: Partial<MediaItem> = {}; if (m.codec === 'svg') return { thumb: m.path };
  const f = `scale=320:180:force_original_aspect_ratio=decrease:flags=bilinear`;
  if (m.kind === 'image') { r.thumb = await atomically(path.join(d, k + '.png'), t => ffmpeg(['-i', m.path, '-frames:v', '1', '-vf', f, t], { signal })); if (!m.playable) r.proxy = await atomically(path.join(d, k + '-full.png'), t => ffmpeg(['-i', m.path, '-frames:v', '1', t], { signal })); return r; }
  if (m.kind !== 'video') return r; r.thumb = await atomically(path.join(d, k + '.jpg'), t => ffmpeg(['-ss', String(Math.min(m.duration * 0.1, 3)), '-i', m.path, '-frames:v', '1', '-vf', f + ',format=yuvj420p', '-q:v', '4', t], { signal }));
  const n = Math.min(100, Math.max(1, Math.ceil(m.duration / Math.max(1, m.duration / 100)))); r.stripCount = n; const step = m.duration / n;
  r.strip = await atomically(path.join(d, k + '-strip.jpg'), async t => { const h = 60, w = Math.max(20, Math.round(h * m.width / m.height)); if (m.duration < 40) return ffmpeg(['-i', m.path, '-an', '-vf', `fps=${n / m.duration}:round=up,scale=${w}:${h}:flags=fast_bilinear,tpad=stop_mode=clone:stop=${n},tile=${n}x1,format=yuvj420p`, '-frames:v', '1', '-q:v', '5', t], { signal });
    const parts: string[] = []; const work = fs.mkdtempSync(path.join(d, 'w-')); try { for (let i = 0; i < n; i += 6) await Promise.all(Array.from({ length: Math.min(6, n - i) }, (_, j) => { const o = path.join(work, String(i + j).padStart(4, '0') + '.jpg'); parts.push(o); return ffmpeg(['-ss', String((i + j + 0.5) * step), '-i', m.path, '-an', '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=fast_bilinear,format=yuvj420p`, '-q:v', '5', o], { signal }).catch(() => {}); })); return await ffmpeg(['-framerate', '1', '-pattern_type', 'sequence', '-start_number', '0', '-i', path.join(work, '%04d.jpg'), '-vf', `tpad=stop_mode=clone:stop=${n},tile=${n}x1`, '-frames:v', '1', '-q:v', '5', t], { signal }); } finally { fs.rmSync(work, { recursive: true, force: true }); } }).catch(() => undefined as any); return r;
}
/** 48 kHz stereo s16le cache + 100 peaks/s for the waveform. Constant memory. */
export async function makePcm(m: MediaItem, dirC: string, signal?: AbortSignal, onP?: (p: number) => void) {
  if (!m.hasAudio) return {}; const k = await cacheKey(m.path), d = path.join(dirC, 'audio'); await fsp.mkdir(d, { recursive: true }); const pcm = path.join(d, k + '.pcm'), pk = path.join(d, k + '.pk');
  if (!(await exists(pk))) await atomically(pcm, async t => { const w = fs.createWriteStream(t); const peaks: number[] = []; let mx = 0, n = 0, odd: Buffer | null = null; await ffmpeg(['-i', m.path, '-map', '0:a:0', '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '2', '-f', 's16le', '-'], { signal, onProgress: s => onP?.(s / m.duration), onData: b => { w.write(b); const q: Buffer = odd ? Buffer.concat([odd, b]) : b; const e = q.length & ~3; odd = e < q.length ? Buffer.from(q.subarray(e)) : null; for (let i = 0; i < e; i += 4) { const v = Math.abs(q.readInt16LE(i) + q.readInt16LE(i + 2)) >> 1; if (v > mx) mx = v; if (++n === 480) { peaks.push(Math.min(255, mx >> 7)); mx = 0; n = 0; } } } }); await new Promise<void>((r, j) => w.end((e?: Error | null) => (e ? j(e) : r()))); await fsp.writeFile(pk, Uint8Array.from(peaks)); });
  else if (!(await exists(pcm))) { await fsp.rm(pk); return makePcm(m, dirC, signal, onP); } return { pcm, peaks: pk };
}
export async function makeProxy(m: MediaItem, dirC: string, height: number, signal?: AbortSignal, onP?: (p: number) => void) {
  const k = await cacheKey(m.path), d = path.join(dirC, 'proxy'); await fsp.mkdir(d, { recursive: true }); const alpha = m.hasAlpha, out = path.join(d, `${k}-${height}.${alpha ? '709.webm' : 'mp4'}`); const s = `-2:'min(${height},trunc(ih/2)*2)'`;
  return atomically(out, t => ffmpeg(['-i', m.path, '-map', '0:v:0', '-an', '-vf', alpha ? `scale=${s}:out_color_matrix=bt709,format=yuva420p` : m.hdr ? toRgb(m, s) + ',format=yuv420p' : `scale=${s}${yuvMatrix(m) === 'bt709' ? ':in_color_matrix=bt709' : ''}:out_color_matrix=bt709,format=yuv420p`, ...(alpha ? ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-g', '12', '-auto-alt-ref', '0', '-colorspace', 'bt709'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-g', '12', '-bf', '0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart']), t], { signal, onProgress: q => onP?.(q / m.duration) }));
}
/** Hardware encoders are only offered after a real test encode succeeded on this machine. */
let enc: Promise<Record<string, boolean>> | null = null;
export const HW = ['h264_nvenc', 'hevc_nvenc', 'av1_nvenc', 'h264_qsv', 'hevc_qsv', 'av1_qsv', 'h264_amf', 'hevc_amf', 'av1_amf', 'h264_videotoolbox', 'hevc_videotoolbox', 'h264_vaapi', 'hevc_vaapi'];
export function encoders() { return (enc ??= (async () => { let l = ''; await ffmpeg(['-encoders'], { onData: b => (l += b) }); const has = (n: string) => new RegExp(`\\s${n}\\s`).test(l); const r: Record<string, boolean> = {}; for (const n of ['libx264', 'libx265', 'libsvtav1', 'libaom-av1', 'libvpx-vp9', 'prores_ks', 'libmp3lame', 'aac', 'libopus', 'flac', 'libvorbis']) r[n] = has(n); await Promise.all(HW.filter(has).map(async n => { r[n] = await ffmpeg([...(n.endsWith('vaapi') ? ['-vaapi_device', '/dev/dri/renderD128'] : []), '-f', 'lavfi', '-i', 'color=black:s=320x240:r=30:d=0.2', '-vf', n.endsWith('vaapi') ? 'format=nv12,hwupload' : 'format=yuv420p', '-c:v', n, '-f', 'null', '-']).then(() => true, () => false); })); return r; })()); }
export type { ChildProcess };
