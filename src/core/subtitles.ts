import type { TextWord } from './types.ts';
export interface Cue { start: number; end: number; text: string; words?: TextWord[] }
const pad = (n: number, l = 2) => String(n).padStart(l, '0');
function fmt(t: number, sep: string, cs = false) {
  const u = Math.round(t * (cs ? 100 : 1000)), k = cs ? 100 : 1000; const s = Math.floor(u / k);
  return `${cs ? Math.floor(s / 3600) : pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}${sep}${pad(u % k, cs ? 2 : 3)}`;
}
const parseT = (s: string) => { const p = s.trim().replace(',', '.').split(':').map(Number); return p.reduce((a, b) => a * 60 + b, 0); };
export const toSRT = (c: Cue[]) => c.map((q, i) => `${i + 1}\n${fmt(q.start, ',')} --> ${fmt(q.end, ',')}\n${q.text}\n`).join('\n');
export const toVTT = (c: Cue[]) => 'WEBVTT\n\n' + c.map(q => `${fmt(q.start, '.')} --> ${fmt(q.end, '.')}\n${q.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n');
export function toASS(c: Cue[], w = 1920, h = 1080, font = 'Arial', size = 64) {
  return `[Script Info]\nTitle: Cutz\nScriptType: v4.00+\nPlayResX: ${w}\nPlayResY: ${h}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,${font},${size},&H00FFFFFF,&H0000D6FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,2,60,60,${Math.round(h * 0.08)},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` +
    c.map(q => { const body = q.words?.length ? q.words.map((x, i, l) => `{\\k${Math.max(1, Math.round(((l[i + 1]?.start ?? x.end) - x.start) * 100))}}${x.text}`).join(' ') : q.text.replace(/\n/g, '\\N'); return `Dialogue: 0,${fmt(q.start, '.', true)},${fmt(q.end, '.', true)},Default,,0,0,0,,${body}`; }).join('\n') + '\n';
}
export function parseSubs(src: string): Cue[] {
  src = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (/^\[Script Info\]/m.test(src) || /^Dialogue:/m.test(src)) {
    const out: Cue[] = []; let f = ['Layer', 'Start', 'End', 'Style', 'Name', 'MarginL', 'MarginR', 'MarginV', 'Effect', 'Text']; let ev = false;
    for (const l of src.split('\n')) {
      if (/^\[/.test(l)) ev = /^\[Events\]/i.test(l);
      if (ev && /^Format:/i.test(l)) f = l.slice(7).split(',').map(x => x.trim());
      if (!/^Dialogue:/.test(l)) continue;
      const p = l.slice(9).split(','); const v = [...p.slice(0, f.length - 1), p.slice(f.length - 1).join(',')];
      const g = (k: string) => v[f.indexOf(k)] ?? '';
      out.push({ start: parseT(g('Start')), end: parseT(g('End')), text: g('Text').replace(/\{[^}]*\}/g, '').replace(/\\[Nn]/g, '\n').trim() });
    }
    return out.filter(c => c.text && c.end > c.start).sort((a, b) => a.start - b.start);
  }
  const out: Cue[] = [];
  for (const b of src.split(/\n\s*\n/)) {
    const L = b.split('\n'); const i = L.findIndex(l => l.includes('-->')); if (i < 0) continue;
    const m = L[i].match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/); if (!m) continue;
    const text = L.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
    if (text) out.push({ start: parseT(m[1]), end: parseT(m[2]), text });
  }
  return out;
}
/** Group timed words into readable captions. */
export function wordsToCues(words: TextWord[], maxWords = 6, maxChars = 32, maxGap = 0.7): Cue[] {
  const out: Cue[] = []; let cur: TextWord[] = [];
  const flush = () => { if (cur.length) out.push({ start: cur[0].start, end: Math.max(cur[cur.length - 1].end, cur[0].start + 0.2), text: cur.map(w => w.text).join(' '), words: cur }); cur = []; };
  for (const w of words) {
    const last = cur[cur.length - 1];
    if (last && (cur.length >= maxWords || w.start - last.end > maxGap || cur.map(x => x.text).join(' ').length + w.text.length + 1 > maxChars || /[.!?…]$/.test(last.text))) flush();
    cur.push(w);
  }
  flush();
  for (let i = 0; i < out.length - 1; i++) out[i].end = Math.min(out[i].end + 0.15, out[i + 1].start);
  return out;
}
/** After a manual correction, spread the new words over the old timing (keeps timing of unchanged words). */
export function retimeWords(old: TextWord[] | undefined, text: string, dur: number): TextWord[] {
  const nw = text.split(/\s+/).filter(Boolean); if (!nw.length) return [];
  if (old && old.length === nw.length) return nw.map((t, i) => ({ ...old[i], text: t }));
  const a = old?.[0]?.start ?? 0, b = old?.[old.length - 1]?.end ?? dur; const tot = nw.reduce((s, w) => s + w.length + 1, 0); let x = a;
  return nw.map(w => { const d = (b - a) * (w.length + 1) / tot; const r = { text: w, start: x, end: x + d }; x += d; return r; });
}
