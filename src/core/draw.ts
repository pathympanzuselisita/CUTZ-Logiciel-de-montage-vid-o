/** Canvas2D rendering of text and vector shapes. Used by both the preview and the export process. */
import type { ShapeStyle, TextStyle } from './types.ts';
import { clamp } from './anim.ts';
type Cv = OffscreenCanvas; type Cx = OffscreenCanvasRenderingContext2D;
export const TEXT_ANIMS: Record<string, { fr: string; en: string }> = {
  typewriter: { fr: 'Machine à écrire', en: 'Typewriter' }, charfade: { fr: 'Lettres en fondu', en: 'Letter fade' }, charrise: { fr: 'Lettres montantes', en: 'Letters rise' }, charpop: { fr: 'Lettres pop', en: 'Letters pop' },
  wordpop: { fr: 'Mots pop', en: 'Words pop' }, wordrise: { fr: 'Mots montants', en: 'Words rise' }, chardrop: { fr: 'Lettres tombantes', en: 'Letters drop' }, charspin: { fr: 'Lettres tournantes', en: 'Letters spin' }, scramble: { fr: 'Décodage', en: 'Decode' }, wave: { fr: 'Vague', en: 'Wave' },
};
interface Unit { ch: string; x: number; y: number; w: number; line: number; word: number; i: number; lw: number }
export interface TextLayout { units: Unit[]; w: number; h: number; asc: number; lineH: number; words: { x: number; y: number; w: number }[] }
let scratch: Cx | null = null;
const cx0 = () => (scratch ??= new OffscreenCanvas(8, 8).getContext('2d')!);
export const fontCss = (s: TextStyle, k: number) => `${s.italic ? 'italic ' : ''}${s.weight} ${s.size * k}px "${s.font}", "Inter", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
const seg = typeof Intl !== 'undefined' && (Intl as any).Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemes = (s: string) => (seg ? [...seg.segment(s)].map(x => x.segment) : [...s]);

export function layout(s: TextStyle, k: number): TextLayout {
  const g = cx0(); g.font = fontCss(s, k); const ls = s.letterSpacing * k, max = s.maxWidth * k; const text = s.upper ? s.text.toLocaleUpperCase() : s.text;
  const mw = (t: string) => g.measureText(t).width + graphemes(t).length * ls;
  const lines: string[] = [];
  for (const para of text.split('\n')) { if (!max) { lines.push(para); continue; } let cur = ''; for (const w of para.split(' ')) { const n = cur ? cur + ' ' + w : w; if (cur && mw(n) > max) { lines.push(cur); cur = w; } else cur = n; } lines.push(cur); }
  const m = g.measureText('Hgjpqy|'), asc = m.fontBoundingBoxAscent || s.size * k * 0.9, desc = m.fontBoundingBoxDescent || s.size * k * 0.25, lineH = s.size * k * s.lineHeight;
  const widths = lines.map(l => mw(l) - (l ? ls : 0)), W = Math.max(1, ...widths); const units: Unit[] = [], words: TextLayout['words'] = []; let i = 0, wi = -1;
  lines.forEach((l, li) => {
    const x0 = s.align === 'left' ? 0 : s.align === 'right' ? W - widths[li] : (W - widths[li]) / 2; let pre = '', inWord = false, x = x0;
    for (const ch of graphemes(l)) { // prefix measurement keeps kerning exact
      const nx = x0 + mw(pre + ch), sp = /\s/.test(ch);
      if (!sp && !inWord) { wi++; words.push({ x, y: li * lineH, w: 0 }); inWord = true; } if (sp) inWord = false;
      units.push({ ch, x, y: li * lineH, w: nx - x, line: li, word: sp ? -1 : wi, i: i++, lw: widths[li] }); if (!sp) words[wi].w = nx - ls - words[wi].x; pre += ch; x = nx;
    }
  });
  return { units, w: W, h: lineH * (lines.length - 1) + asc + desc, asc, lineH, words };
}
function paint(g: Cx, s: TextStyle, box: [number, number, number, number]): string | CanvasGradient {
  if (!s.gradient) return s.color; const a = s.gradientAngle * Math.PI / 180, cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2, r = (Math.abs(Math.cos(a)) * box[2] + Math.abs(Math.sin(a)) * box[3]) / 2;
  const q = g.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r); q.addColorStop(0, s.color); q.addColorStop(1, s.color2); return q;
}
const eo = (p: number) => 1 - Math.pow(1 - p, 3);
export interface TextAnimState { in?: { p: string; u: number }; out?: { p: string; u: number }; loop?: { p: string; t: number } }
/** Draw styled text; k converts project pixels to output pixels, t is clip-local time (for word highlighting). */
export function drawText(cv: Cv, s: TextStyle, k: number, t: number, an: TextAnimState = {}): Cv {
  const L = layout(s, k); const pad = Math.ceil((s.strokeWidth + (s.shadow ? s.shadowBlur * 2 + Math.max(Math.abs(s.shadowX), Math.abs(s.shadowY)) : 0) + (s.bg ? s.bgPad : 0) + s.depth + s.glow * 2) * k + s.size * k * (Object.keys(an).length ? 0.9 : 0.25)) + 2;
  const curved = Math.abs(s.curve) > 0.5; const arc = curved ? s.curve * Math.PI / 180 : 0; const R = curved ? L.w / arc : 0; const sag = curved ? Math.abs(R) * (1 - Math.cos(Math.min(Math.abs(arc) / 2, Math.PI))) : 0;
  const W = Math.min(8192, Math.ceil((curved ? Math.max(L.w, Math.abs(arc) > Math.PI ? Math.abs(R) * 2 + s.size * k * 2 : L.w) : L.w) + pad * 2)), H = Math.min(8192, Math.ceil(L.h + sag + pad * 2 + (curved ? s.size * k : 0)));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const g = cv.getContext('2d')!; g.clearRect(0, 0, W, H); g.font = fontCss(s, k); g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  const ox = (W - L.w) / 2, oy = pad + L.asc;
  if (s.bg) { g.fillStyle = s.bgColor; const p = s.bgPad * k, seen = new Map<number, [number, number]>(); for (const u of L.units) { const e = seen.get(u.line); seen.set(u.line, e ? [Math.min(e[0], u.x), Math.max(e[1], u.x + u.w)] : [u.x, u.x + u.w]); } g.beginPath(); const x0 = Math.min(...[...seen.values()].map(e => e[0])), x1 = Math.max(...[...seen.values()].map(e => e[1])); g.roundRect(ox + x0 - p, pad - p * 0.6, x1 - x0 + p * 2, L.h + p * 1.2, s.bgRadius * k); g.fill(); }
  const fill = paint(g, s, [ox, pad, L.w, L.h]); const nChars = L.units.length || 1, nWords = L.words.length || 1; const words = s.words; const active = words ? words.findIndex((w, i) => t >= w.start && t < (words[i + 1]?.start ?? w.end + 0.3)) : -1;
  if (words && s.highlight === 'box' && active >= 0 && L.words[active]) { const w = L.words[active], q = s.size * k * 0.14; g.fillStyle = s.highlightColor; g.beginPath(); g.roundRect(ox + w.x - q, oy + w.y - L.asc * 0.92 - q * 0.3, w.w + q * 2, s.size * k * 1.12 + q * 0.6, s.size * k * 0.18); g.fill(); }
  const pose = (u: Unit) => {
    const r = { dx: 0, dy: 0, s: 1, r: 0, a: 1, ch: u.ch };
    const ap = (p: string, x: number) => {
      const byWord = p.startsWith('word'), n = byWord ? nWords : nChars, idx = byWord ? Math.max(0, u.word) : u.i, span = p === 'typewriter' ? 1 / n : Math.min(1, 0.35 + 1 / n), st = n > 1 ? (idx / (n - 1)) * (1 - span) : 0; const q = clamp((x - st) / span), e = eo(q), h = s.size * k;
      if (p === 'typewriter') r.a *= x * n >= idx + 0.5 || x >= 1 ? 1 : 0; else if (p === 'charfade') r.a *= q; else if (p === 'charrise' || p === 'wordrise') { r.dy += (1 - e) * h * 0.7; r.a *= q; } else if (p === 'charpop' || p === 'wordpop') { const b = q >= 1 ? 1 : 1 + 2.7 * Math.pow(q - 1, 3) + 1.7 * Math.pow(q - 1, 2); r.s *= Math.max(0, b); r.a *= clamp(q * 4); }
      else if (p === 'chardrop') { r.dy -= (1 - e) * h * 0.8; r.a *= q; } else if (p === 'charspin') { r.r += (1 - e) * -3.1; r.s *= e; r.a *= q; } else if (p === 'scramble') { r.a *= x > st * 0.6 ? 1 : 0; if (q < 1 && /\S/.test(u.ch)) r.ch = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&'[Math.floor(Math.abs(Math.sin(u.i * 91.7 + Math.floor(x * 40)) * 1e4)) % 37]; }
    };
    if (an.in) ap(an.in.p, an.in.u); if (an.out) ap(an.out.p, an.out.u); if (an.loop?.p === 'wave') r.dy += Math.sin(an.loop.t * 6.28 - u.i * 0.5) * s.size * k * 0.1;
    if (words && s.highlight !== 'none' && u.word >= 0) { if (s.highlight === 'scale' && u.word === active) r.s *= 1.15; if (s.highlight === 'reveal' && words[u.word] && t < words[u.word].start) r.a = 0; }
    return r;
  };
  const each = (f: (u: Unit, p: ReturnType<typeof pose>) => void) => {
    for (const u of L.units) {
      if (!u.ch.trim()) continue; const p = pose(u); if (p.a <= 0.001 || p.s <= 0.001) continue; g.save(); g.globalAlpha = p.a; const sc = s.highlight === 'scale' && words && u.word === active && p.s > 1; const wc = sc && L.words[active];
      let x = ox + u.x + u.w / 2, y = oy + u.y; if (wc) x = ox + wc.x + wc.w / 2 + (u.x + u.w / 2 - wc.x - wc.w / 2) * p.s;
      if (curved) { const a = (u.x + u.w / 2 - L.w / 2) / R; g.translate(W / 2 + Math.sin(a) * (R - u.y), oy + (arc > 0 ? 0 : sag) + R - (R - u.y) * Math.cos(a)); g.rotate(a); } else g.translate(x, y);
      g.translate(p.dx, p.dy - s.size * k * 0.32); g.rotate(p.r); g.scale(p.s, p.s); g.translate(-u.w / 2 + s.letterSpacing * k / 2, s.size * k * 0.32); f(u, p); g.restore();
    }
  };
  if (s.shadow || s.glow) { const sh = (c: string, b: number, x: number, y: number) => { g.save(); g.shadowColor = c; g.shadowBlur = b * k; g.shadowOffsetX = x * k; g.shadowOffsetY = y * k; each((_u, p) => { g.fillStyle = c; g.fillText(p.ch, 0, 0); if (s.strokeWidth) { g.strokeStyle = c; g.lineWidth = s.strokeWidth * 2 * k; g.strokeText(p.ch, 0, 0); } }); g.restore(); }; if (s.glow) { sh(s.color2, s.glow, 0, 0); sh(s.color2, s.glow * 2, 0, 0); } if (s.shadow) sh(s.shadowColor, s.shadowBlur, s.shadowX, s.shadowY); }
  if (s.depth) for (let d = Math.ceil(s.depth * k); d > 0; d--) each((_u, p) => { g.fillStyle = s.depthColor; g.fillText(p.ch, d * 0.7, d); });
  if (s.strokeWidth) each((_u, p) => { g.strokeStyle = s.strokeColor; g.lineWidth = s.strokeWidth * 2 * k; g.strokeText(p.ch, 0, 0); });
  each((u, p) => {
    let f: string | CanvasGradient = fill; const hl = words && u.word >= 0;
    if (hl && s.highlight === 'color' && u.word === active) f = s.highlightColor; if (hl && s.highlight === 'scale' && u.word === active) f = s.highlightColor; if (hl && s.highlight === 'karaoke' && words![u.word] && t >= words![u.word].start) f = s.highlightColor;
    if (typeof f !== 'string') { g.fillStyle = paint(g, s, [-u.x, pad - oy - u.y, L.w, L.h]); g.fillText(p.ch, 0, 0); } else { g.fillStyle = f; g.fillText(p.ch, 0, 0); }
    if (s.underline) { g.fillRect(-0.5, s.size * k * 0.1, u.w + 1, Math.max(1, s.size * k * 0.06)); }
  });
  return cv;
}

export const SHAPES: { id: string; fr: string; en: string; cat: 'shape' | 'arrow' | 'graphic' | 'bg' }[] = [
  { id: 'rect', fr: 'Rectangle', en: 'Rectangle', cat: 'shape' }, { id: 'ellipse', fr: 'Ellipse', en: 'Ellipse', cat: 'shape' }, { id: 'triangle', fr: 'Triangle', en: 'Triangle', cat: 'shape' }, { id: 'diamond', fr: 'Losange', en: 'Diamond', cat: 'shape' }, { id: 'pentagon', fr: 'Pentagone', en: 'Pentagon', cat: 'shape' }, { id: 'hexagon', fr: 'Hexagone', en: 'Hexagon', cat: 'shape' },
  { id: 'star', fr: 'Étoile', en: 'Star', cat: 'shape' }, { id: 'burst', fr: 'Éclat', en: 'Burst', cat: 'shape' }, { id: 'heart', fr: 'Cœur', en: 'Heart', cat: 'shape' }, { id: 'cross', fr: 'Croix', en: 'Cross', cat: 'shape' }, { id: 'ring', fr: 'Anneau', en: 'Ring', cat: 'shape' }, { id: 'line', fr: 'Ligne', en: 'Line', cat: 'shape' },
  { id: 'arrow', fr: 'Flèche', en: 'Arrow', cat: 'arrow' }, { id: 'arrow2', fr: 'Double flèche', en: 'Double arrow', cat: 'arrow' }, { id: 'chevron', fr: 'Chevron', en: 'Chevron', cat: 'arrow' }, { id: 'curvedarrow', fr: 'Flèche courbe', en: 'Curved arrow', cat: 'arrow' },
  { id: 'bubble', fr: 'Bulle', en: 'Speech bubble', cat: 'graphic' }, { id: 'thought', fr: 'Pensée', en: 'Thought bubble', cat: 'graphic' }, { id: 'ribbon', fr: 'Ruban', en: 'Ribbon', cat: 'graphic' }, { id: 'badge', fr: 'Badge', en: 'Badge', cat: 'graphic' }, { id: 'corners', fr: 'Coins de cadre', en: 'Frame corners', cat: 'graphic' }, { id: 'frame', fr: 'Cadre', en: 'Frame', cat: 'graphic' }, { id: 'check', fr: 'Coche', en: 'Check mark', cat: 'graphic' }, { id: 'play', fr: 'Lecture', en: 'Play', cat: 'graphic' }, { id: 'pin', fr: 'Repère', en: 'Map pin', cat: 'graphic' }, { id: 'bolt', fr: 'Éclair', en: 'Lightning', cat: 'graphic' }, { id: 'cloud', fr: 'Nuage', en: 'Cloud', cat: 'graphic' }, { id: 'sparkle', fr: 'Étincelle', en: 'Sparkle', cat: 'graphic' }, { id: 'scribble', fr: 'Soulignement', en: 'Scribble underline', cat: 'graphic' }, { id: 'circlemark', fr: 'Entourage', en: 'Hand-drawn circle', cat: 'graphic' },
  { id: 'bg-solid', fr: 'Uni', en: 'Solid', cat: 'bg' }, { id: 'bg-radial', fr: 'Radial', en: 'Radial', cat: 'bg' }, { id: 'bg-stripes', fr: 'Rayures', en: 'Stripes', cat: 'bg' }, { id: 'bg-dots', fr: 'Pois', en: 'Dots', cat: 'bg' }, { id: 'bg-grid', fr: 'Grille', en: 'Grid', cat: 'bg' }, { id: 'bg-rays', fr: 'Rayons', en: 'Sunburst', cat: 'bg' }, { id: 'bg-waves', fr: 'Vagues', en: 'Waves', cat: 'bg' }, { id: 'bg-mesh', fr: 'Dégradé maillé', en: 'Mesh gradient', cat: 'bg' }, { id: 'bg-checker', fr: 'Damier', en: 'Checker', cat: 'bg' },
];
function shapePath(id: string, w: number, h: number, r: number): Path2D {
  const p = new Path2D(), X = (x: number) => x * w, Y = (y: number) => y * h, poly = (a: number[][]) => { a.forEach(([x, y], i) => (i ? p.lineTo(X(x), Y(y)) : p.moveTo(X(x), Y(y)))); p.closePath(); };
  const ngon = (n: number, rot: number, inner = 1) => poly(Array.from({ length: inner === 1 ? n : n * 2 }, (_, i, l = inner === 1 ? n : n * 2) => { const a = rot + i / l * Math.PI * 2, q = i % 2 ? inner : 1; return [0.5 + Math.cos(a) * 0.5 * q, 0.5 + Math.sin(a) * 0.5 * q]; }));
  switch (id) {
    case 'ellipse': p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 7); break; case 'ring': p.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, 7); p.moveTo(w * 0.86, h / 2); p.ellipse(w / 2, h / 2, w * 0.36, h * 0.36, 0, Math.PI * 2, 0, true); break;
    case 'triangle': poly([[0.5, 0], [1, 1], [0, 1]]); break; case 'diamond': poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]); break; case 'pentagon': ngon(5, -Math.PI / 2); break; case 'hexagon': ngon(6, 0); break; case 'star': ngon(5, -Math.PI / 2, 0.42); break; case 'burst': ngon(16, 0, 0.78); break; case 'badge': ngon(24, 0, 0.92); break; case 'sparkle': p.moveTo(X(0.5), 0); for (const [cx, cy, x, y] of [[0.55, 0.45, 1, 0.5], [0.55, 0.55, 0.5, 1], [0.45, 0.55, 0, 0.5], [0.45, 0.45, 0.5, 0]]) p.quadraticCurveTo(X(cx), Y(cy), X(x), Y(y)); p.closePath(); break;
    case 'heart': p.moveTo(X(0.5), Y(1)); p.bezierCurveTo(X(-0.35), Y(0.42), X(0.12), Y(-0.22), X(0.5), Y(0.22)); p.bezierCurveTo(X(0.88), Y(-0.22), X(1.35), Y(0.42), X(0.5), Y(1)); p.closePath(); break;
    case 'cross': poly([[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]]); break; case 'line': p.rect(0, h * 0.46, w, h * 0.08); break;
    case 'arrow': poly([[0, 0.32], [0.58, 0.32], [0.58, 0.05], [1, 0.5], [0.58, 0.95], [0.58, 0.68], [0, 0.68]]); break; case 'arrow2': poly([[0, 0.5], [0.3, 0.1], [0.3, 0.35], [0.7, 0.35], [0.7, 0.1], [1, 0.5], [0.7, 0.9], [0.7, 0.65], [0.3, 0.65], [0.3, 0.9]]); break; case 'chevron': poly([[0, 0], [0.5, 0], [1, 0.5], [0.5, 1], [0, 1], [0.5, 0.5]]); break;
    case 'curvedarrow': p.moveTo(X(0.02), Y(0.95)); p.quadraticCurveTo(X(0.05), Y(0.2), X(0.68), Y(0.2)); p.lineTo(X(0.68), Y(0)); p.lineTo(X(1), Y(0.3)); p.lineTo(X(0.68), Y(0.6)); p.lineTo(X(0.68), Y(0.4)); p.quadraticCurveTo(X(0.22), Y(0.4), X(0.2), Y(0.95)); p.closePath(); break;
    case 'bubble': p.roundRect(0, 0, w, h * 0.78, Math.min(w, h) * 0.18); { const t = new Path2D(); t.moveTo(X(0.18), Y(0.76)); t.lineTo(X(0.14), Y(1)); t.lineTo(X(0.42), Y(0.76)); t.closePath(); p.addPath(t); } break;
    case 'thought': case 'cloud': for (const [x, y, q] of [[0.25, 0.5, 0.2], [0.45, 0.32, 0.24], [0.7, 0.4, 0.22], [0.8, 0.56, 0.17], [0.55, 0.58, 0.2], [0.35, 0.6, 0.18]]) { const e = new Path2D(); e.ellipse(X(x), Y(y), X(q), Y(q), 0, 0, 7); p.addPath(e); } if (id === 'thought') for (const [x, y, q] of [[0.25, 0.85, 0.06], [0.15, 0.95, 0.035]]) { const e = new Path2D(); e.ellipse(X(x), Y(y), X(q), Y(q), 0, 0, 7); p.addPath(e); } break;
    case 'ribbon': poly([[0, 0.2], [1, 0.2], [0.92, 0.5], [1, 0.8], [0, 0.8], [0.08, 0.5]]); break; case 'frame': p.rect(0, 0, w, h); { const m = Math.min(w, h) * 0.05; p.moveTo(m, m); p.lineTo(m, h - m); p.lineTo(w - m, h - m); p.lineTo(w - m, m); p.closePath(); } break;
    case 'corners': { const a = Math.min(w, h) * 0.22, m = Math.min(w, h) * 0.04; for (const [x, y, sx, sy] of [[0, 0, 1, 1], [w, 0, -1, 1], [0, h, 1, -1], [w, h, -1, -1]]) { const q = [[0, 0], [a, 0], [a, m], [m, m], [m, a], [0, a]]; const c = new Path2D(); q.forEach(([u, v], i) => (i ? c.lineTo(x + u * sx, y + v * sy) : c.moveTo(x + u * sx, y + v * sy))); c.closePath(); p.addPath(c); } break; }
    case 'check': poly([[0, 0.55], [0.14, 0.4], [0.37, 0.63], [0.86, 0.1], [1, 0.25], [0.37, 0.92]]); break; case 'play': poly([[0.1, 0], [1, 0.5], [0.1, 1]]); break; case 'bolt': poly([[0.6, 0], [0.15, 0.58], [0.45, 0.58], [0.35, 1], [0.88, 0.38], [0.55, 0.38]]); break;
    case 'pin': p.moveTo(X(0.5), h); p.bezierCurveTo(X(0.38), Y(0.72), X(0.1), Y(0.6), X(0.1), Y(0.37)); p.bezierCurveTo(X(0.1), Y(-0.12), X(0.9), Y(-0.12), X(0.9), Y(0.37)); p.bezierCurveTo(X(0.9), Y(0.6), X(0.62), Y(0.72), X(0.5), h); p.closePath(); p.moveTo(X(0.65), Y(0.36)); p.ellipse(X(0.5), Y(0.36), X(0.15), Y(0.14), 0, Math.PI * 2, 0, true); break;
    case 'scribble': p.moveTo(X(0), Y(0.35)); p.quadraticCurveTo(X(0.5), Y(0.12), X(1), Y(0.3)); p.quadraticCurveTo(X(0.5), Y(0.35), X(0.12), Y(0.62)); p.quadraticCurveTo(X(0.5), Y(0.5), X(0.86), Y(0.66)); p.quadraticCurveTo(X(0.5), Y(0.6), X(0.3), Y(0.85)); p.quadraticCurveTo(X(0.42), Y(0.52), X(0.7), Y(0.62)); p.quadraticCurveTo(X(0.4), Y(0.58), X(0.02), Y(0.76)); p.quadraticCurveTo(X(0.3), Y(0.42), X(0.75), Y(0.32)); p.quadraticCurveTo(X(0.4), Y(0.24), X(0), Y(0.35)); p.closePath(); break;
    case 'circlemark': for (let q = 0; q < 2; q++) for (let i = 0; i <= 80; i++) { const u = q ? 1 - i / 80 : i / 80, a = -2 + u * 7.1, m = 0.46 + 0.025 * Math.sin(a * 2.3) - (q ? 0.035 * (0.4 + 0.6 * Math.sin(u * Math.PI)) : 0) - u * 0.02; const x = X(0.5 + Math.cos(a) * m), y = Y(0.5 + Math.sin(a) * m); if (!q && !i) p.moveTo(x, y); else p.lineTo(x, y); } p.closePath(); break;
    default: p.roundRect(0, 0, w, h, Math.min(r, w / 2, h / 2));
  }
  return p;
}
export function drawShape(cv: Cv, s: ShapeStyle, k: number, frame?: [number, number], t = 0): Cv {
  const bg = s.shape.startsWith('bg-'); const w = (bg && frame ? frame[0] : s.w * k), h = (bg && frame ? frame[1] : s.h * k), m = bg ? 0 : Math.ceil(s.strokeWidth * k) + 2; const W = Math.max(1, Math.min(8192, Math.ceil(w + m * 2))), H = Math.max(1, Math.min(8192, Math.ceil(h + m * 2)));
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const g = cv.getContext('2d')!; g.clearRect(0, 0, W, H);
  if (bg) {
    const lin = g.createLinearGradient(0, 0, w, h); lin.addColorStop(0, s.fill); lin.addColorStop(1, s.fill2); g.fillStyle = s.gradient ? lin : s.fill; g.fillRect(0, 0, w, h); g.fillStyle = g.strokeStyle = s.fill2; const u = h / 12;
    if (s.shape === 'bg-radial') { const q = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2); q.addColorStop(0, s.fill2); q.addColorStop(1, s.fill); g.fillStyle = q; g.fillRect(0, 0, w, h); }
    if (s.shape === 'bg-stripes') { g.lineWidth = u * 0.7; for (let x = -h; x < w + h; x += u * 1.41 * 1.4) { g.beginPath(); g.moveTo(x, h + u); g.lineTo(x + h + u * 2, -u); g.stroke(); } }
    if (s.shape === 'bg-dots') for (let y = 0; y < 14; y++) for (let x = 0; x < w / u + 1; x++) { g.beginPath(); g.arc((x + (y % 2) / 2) * u, y * u * 0.9, u * 0.18, 0, 7); g.fill(); }
    if (s.shape === 'bg-grid') { g.lineWidth = Math.max(1, u * 0.04); for (let x = 0; x < w; x += u) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y < h; y += u) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } }
    if (s.shape === 'bg-rays') for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2 + t * 0.15; g.beginPath(); g.moveTo(w / 2, h / 2); g.arc(w / 2, h / 2, w + h, a, a + Math.PI / 16); g.fill(); }
    if (s.shape === 'bg-waves') for (let i = 0; i < 5; i++) { g.globalAlpha = 0.25; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w + 8; x += 8) g.lineTo(x, h * (0.35 + i * 0.13) + Math.sin(x / w * 7 + i * 1.3 + t * 0.8) * h * 0.05); g.lineTo(w, h); g.fill(); }
    if (s.shape === 'bg-mesh') for (let i = 0; i < 5; i++) { const x = w * (0.5 + 0.45 * Math.sin(i * 2.4 + t * 0.3)), y = h * (0.5 + 0.45 * Math.cos(i * 1.7 + t * 0.24)), q = g.createRadialGradient(x, y, 0, x, y, h * 0.75); q.addColorStop(0, i % 2 ? s.fill : s.fill2); q.addColorStop(1, 'transparent'); g.globalAlpha = 0.8; g.fillStyle = q; g.fillRect(0, 0, w, h); }
    if (s.shape === 'bg-checker') for (let y = 0; y < 12; y++) for (let x = 0; x < w / u; x++) if ((x + y) % 2) g.fillRect(x * u, y * u, u, u);
    g.globalAlpha = 1; return cv;
  }
  g.translate(m, m); const p = shapePath(s.shape, w, h, s.round * k); if (s.gradient) { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, s.fill); q.addColorStop(1, s.fill2); g.fillStyle = q; } else g.fillStyle = s.fill;
  if (s.strokeWidth) { g.lineWidth = s.strokeWidth * 2 * k; g.strokeStyle = s.stroke; g.lineJoin = 'round'; g.stroke(p); } g.fill(p); return cv;
}
