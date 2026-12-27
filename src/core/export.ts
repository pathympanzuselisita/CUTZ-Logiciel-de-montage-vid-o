/** Export settings → FFmpeg encoder arguments. Pure, shared by the UI (estimates) and the render process. */
export interface ExportSettings {
  format: 'mp4' | 'mov' | 'mkv' | 'webm' | 'gif' | 'mp3' | 'wav' | 'flac' | 'm4a' | 'ogg' | 'png' | 'jpg'; codec: 'h264' | 'h265' | 'av1' | 'vp9' | 'prores'; width: number; height: number; fps: number;
  rate: 'quality' | 'bitrate'; crf: number; bitrate: number; audioBitrate: number; hw: string; alpha: boolean; from: number; to: number; path: string; speed: 'fast' | 'balanced' | 'best'; loudness: number | null; burnSubs: boolean;
}
export const AUDIO_ONLY = ['mp3', 'wav', 'flac', 'm4a', 'ogg']; export const STILL = ['png', 'jpg'];
export const CODECS: Record<string, string[]> = { mp4: ['h264', 'h265', 'av1'], mov: ['h264', 'h265', 'prores'], mkv: ['h264', 'h265', 'av1', 'vp9', 'prores'], webm: ['vp9', 'av1'] };
export const canAlpha = (s: Pick<ExportSettings, 'format' | 'codec'>) => (s.format === 'webm' && s.codec === 'vp9') || (s.codec === 'prores' && /mov|mkv/.test(s.format)) || s.format === 'png' || s.format === 'gif';
export const RES: [string, number][] = [['480p', 480], ['720p', 720], ['1080p', 1080], ['1440p (2K)', 1440], ['2160p (4K)', 2160], ['4320p (8K)', 4320]];
export interface Preset { id: string; name: string; w: number; h: number; fps: number; bitrate: number; loud: number; note?: [string, string] }
export const PRESETS: Preset[] = [
  { id: 'youtube', name: 'YouTube 1080p', w: 1920, h: 1080, fps: 30, bitrate: 12, loud: -14 }, { id: 'youtube4k', name: 'YouTube 4K', w: 3840, h: 2160, fps: 30, bitrate: 45, loud: -14 }, { id: 'shorts', name: 'YouTube Shorts', w: 1080, h: 1920, fps: 30, bitrate: 12, loud: -14 }, { id: 'tiktok', name: 'TikTok', w: 1080, h: 1920, fps: 30, bitrate: 12, loud: -14 }, { id: 'reels', name: 'Instagram Reels', w: 1080, h: 1920, fps: 30, bitrate: 10, loud: -14 }, { id: 'igpost', name: 'Instagram 4:5', w: 1080, h: 1350, fps: 30, bitrate: 8, loud: -14 }, { id: 'facebook', name: 'Facebook', w: 1920, h: 1080, fps: 30, bitrate: 8, loud: -14 }, { id: 'twitch', name: 'Twitch', w: 1920, h: 1080, fps: 60, bitrate: 8, loud: -14 },
];
export const defExport = (w: number, h: number, fps: number, dur: number): ExportSettings => ({ format: 'mp4', codec: 'h264', width: w, height: h, fps, rate: 'quality', crf: 20, bitrate: 12, audioBitrate: 192, hw: '', alpha: false, from: 0, to: dur, path: '', speed: 'balanced', loudness: null, burnSubs: true });
export function encoderName(s: ExportSettings): string { return s.hw && s.codec !== 'prores' && s.codec !== 'vp9' ? `${{ h264: 'h264', h265: 'hevc', av1: 'av1' }[s.codec]}_${s.hw}` : { h264: 'libx264', h265: 'libx265', av1: 'libsvtav1', vp9: 'libvpx-vp9', prores: 'prores_ks' }[s.codec]; }
const T = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
/** Arguments placed after the inputs (video from stdin as input 0, audio as input 1 when present). */
export function encodeArgs(s: ExportSettings, audio: boolean): string[] {
  const a = !audio ? ['-an'] : s.format === 'webm' ? ['-c:a', 'libopus', '-b:a', s.audioBitrate + 'k'] : s.codec === 'prores' ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'aac', '-b:a', s.audioBitrate + 'k']; const map = ['-map', '0:v', ...(audio ? ['-map', '1:a'] : [])];
  if (s.format === 'gif') return ['-filter_complex', `[0:v]split[a][b];[a]palettegen=${s.alpha ? 'reserve_transparent=1' : 'reserve_transparent=0'}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle${s.alpha ? ':alpha_threshold=128' : ''}`, '-loop', '0', '-an'];
  const e = encoderName(s), v: string[] = ['-c:v', e], q = s.rate === 'quality', br = Math.round(s.bitrate * 1000), rate = ['-b:v', br + 'k', '-maxrate', Math.round(br * 1.5) + 'k', '-bufsize', br * 2 + 'k']; const alpha = s.alpha && canAlpha(s); let pix = 'yuv420p';
  if (e === 'libx264' || e === 'libx265') { v.push('-preset', { fast: 'veryfast', balanced: 'medium', best: 'slow' }[s.speed], ...(q ? ['-crf', String(s.crf + (e === 'libx265' ? 3 : 0))] : rate)); if (e === 'libx265') { v.push('-x265-params', 'log-level=error'); if (s.format !== 'mkv') v.push('-tag:v', 'hvc1'); } else v.push('-profile:v', 'high'); }
  else if (e === 'libsvtav1') v.push('-preset', { fast: '10', balanced: '7', best: '4' }[s.speed], ...(q ? ['-crf', String(s.crf + 10)] : ['-b:v', br + 'k']));
  else if (e === 'libvpx-vp9') { v.push('-row-mt', '1', '-tile-columns', '2', '-deadline', 'good', '-cpu-used', { fast: '6', balanced: '4', best: '1' }[s.speed], ...(q ? ['-b:v', '0', '-crf', String(s.crf + 11)] : ['-b:v', br + 'k'])); if (alpha) { pix = 'yuva420p'; v.push('-auto-alt-ref', '0'); } }
  else if (e === 'prores_ks') { v.push('-profile:v', alpha ? '4' : '3', '-vendor', 'apl0'); pix = alpha ? 'yuva444p10le' : 'yuv422p10le'; }
  else if (e.endsWith('nvenc')) v.push('-preset', { fast: 'p2', balanced: 'p5', best: 'p7' }[s.speed], ...(q ? ['-rc', 'vbr', '-cq', String(s.crf + 1), '-b:v', '0'] : ['-rc', 'vbr', ...rate]));
  else if (e.endsWith('qsv')) v.push(...(q ? ['-global_quality', String(s.crf + 2)] : rate)); else if (e.endsWith('amf')) v.push('-quality', { fast: 'speed', balanced: 'balanced', best: 'quality' }[s.speed], ...(q ? ['-rc', 'cqp', '-qp_i', String(s.crf), '-qp_p', String(s.crf + 2)] : rate)); else if (e.endsWith('videotoolbox')) v.push(...(q ? ['-q:v', String(Math.round(100 - s.crf * 1.8))] : rate)); else v.push(...(q ? ['-qp', String(s.crf)] : rate));
  return [...map, '-vf', `scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=${e.endsWith('vaapi') ? 'nv12,hwupload' : pix}`, ...v, ...T, ...a, ...(/mp4|mov/.test(s.format) ? ['-movflags', '+faststart'] : [])];
}
export function audioArgs(s: ExportSettings): string[] { return { mp3: ['-c:a', 'libmp3lame', '-b:a', s.audioBitrate + 'k'], wav: ['-c:a', 'pcm_s16le'], flac: ['-c:a', 'flac'], m4a: ['-c:a', 'aac', '-b:a', s.audioBitrate + 'k'], ogg: ['-c:a', 'libvorbis', '-b:a', s.audioBitrate + 'k'] }[s.format as 'mp3']; }
/** Size estimate in bytes. For quality mode it is a bits-per-pixel heuristic, refined during rendering from the real output. */
export function estimateSize(s: ExportSettings): number {
  const d = Math.max(0, s.to - s.from), px = s.width * s.height; if (STILL.includes(s.format)) return px * (s.format === 'png' ? 1.6 : 0.25); const au = { wav: 192000, flac: 105000 }[s.format as 'wav'] ?? s.audioBitrate * 125; if (AUDIO_ONLY.includes(s.format)) return d * au; if (s.format === 'gif') return px * s.fps * d * 0.28;
  if (s.codec === 'prores') return d * (px * s.fps * (s.alpha ? 5.3 : 3.5) / 8 + 192000); if (s.rate === 'bitrate') return d * (s.bitrate * 125000 + au); const eff = { h264: 1, h265: 0.6, av1: 0.45, vp9: 0.62 }[s.codec] ?? 1; return d * (px * s.fps * 0.095 * Math.pow(2, (20 - s.crf) / 6) * eff / 8 + au);
}
