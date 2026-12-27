import type { AudioProps, Clip, ClipType, Grade, Project, Sequence, ShapeStyle, TextStyle, Track, TrackKind } from './types.ts';

let n = 0;
export const uid = (p = 'i') => p + Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 7);

export const HSL_NAMES: [string, string][] = [['Rouge', 'Red'], ['Orange', 'Orange'], ['Jaune', 'Yellow'], ['Vert', 'Green'], ['Cyan', 'Cyan'], ['Bleu', 'Blue'], ['Violet', 'Purple'], ['Magenta', 'Magenta']];
const lin = (): [number, number][] => [[0, 0], [1, 1]];
export const defGrade = (): Grade => ({
  exposure: 0, brightness: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, sharpness: 0, clarity: 0, vignette: 0, grain: 0,
  hsl: HSL_NAMES.map(() => [0, 0, 0]), curves: { rgb: lin(), r: lin(), g: lin(), b: lin(), luma: lin() },
  wheels: { lift: [0, 0, 0, 0], gamma: [0, 0, 0, 0], gain: [0, 0, 0, 0] }, lut: null, lutMix: 1, match: null,
});
export const EQ_FREQS = [60, 170, 400, 1000, 2500, 6000, 12000];
export const defAudio = (): AudioProps => ({
  volume: 1, pan: 0, fadeIn: 0, fadeOut: 0, muted: false, pitch: 0, preservePitch: true, eq: EQ_FREQS.map(() => 0), eqOn: false,
  comp: { on: false, threshold: -18, ratio: 3, attack: 10, release: 120, makeup: 0 }, gate: { on: false, threshold: -50 }, voice: 'none', voiceAmt: 0.6,
});
export const defText = (text = 'Texte'): TextStyle => ({
  text, font: 'Inter', size: 96, weight: 700, italic: false, underline: false, color: '#ffffff', color2: '#7c5cff', gradient: false, gradientAngle: 90,
  strokeWidth: 0, strokeColor: '#000000', shadow: false, shadowColor: '#000000', shadowBlur: 12, shadowX: 0, shadowY: 6, bg: false, bgColor: '#000000', bgPad: 24, bgRadius: 16,
  letterSpacing: 0, lineHeight: 1.2, align: 'center', curve: 0, depth: 0, depthColor: '#3b2a99', maxWidth: 0, upper: false, glow: 0, highlight: 'none', highlightColor: '#ffd60a',
});
export const defShape = (shape = 'rect'): ShapeStyle => ({ shape, w: 400, h: 400, fill: '#7c5cff', fill2: '#19d3c5', gradient: false, stroke: '#ffffff', strokeWidth: 0, round: 0 });

export function newClip(type: ClipType, over: Partial<Clip> = {}): Clip {
  return {
    id: uid('c'), type, name: type, start: 0, dur: 5, in: 0, speed: { rate: 1, curve: null, reverse: false },
    x: 0, y: 0, scale: 1, sx: 1, sy: 1, rot: 0, opacity: 1, crop: { l: 0, t: 0, r: 0, b: 0 }, flipH: false, flipV: false, fit: 'contain',
    blend: 'normal', motionBlur: 0, lens: 0, grade: defGrade(), effects: [], masks: [], chroma: { on: false, color: '#00ff00', sim: 0.3, smooth: 0.1, spill: 0.5 },
    audio: defAudio(), kf: {}, ...over,
  };
}
export const newTrack = (kind: TrackKind, name = ''): Track => ({ id: uid('t'), kind, name, locked: false, hidden: false, muted: false, solo: false, volume: 1, pan: 0, h: kind === 'video' ? 64 : kind === 'audio' ? 52 : 34, duck: 0, voice: false, clips: [] });
export const newSequence = (name: string): Sequence => ({ id: uid('s'), name, tracks: [newTrack('video'), newTrack('audio')], markers: [] });
export function newProject(name: string, s: Partial<Project['settings']> = {}): Project {
  const seq = newSequence(name);
  return { format: 1, id: uid('p'), name, created: Date.now(), modified: Date.now(), settings: { width: 1920, height: 1080, fps: 30, background: '#000000', masterVolume: 1, limiter: true, ...s }, media: [], sequences: { [seq.id]: seq }, root: seq.id, active: seq.id };
}

/** Fill in fields missing from older or hand-written project files, so opening never crashes. */
export function normalizeProject(raw: any): Project {
  if (!raw || raw.format !== 1 || !raw.sequences || !raw.sequences[raw.root]) throw new Error('Fichier de projet invalide / invalid project file');
  const base = newProject(raw.name || 'Projet');
  const p: Project = { ...base, ...raw, settings: { ...base.settings, ...raw.settings }, media: raw.media ?? [] };
  if (!p.sequences[p.active]) p.active = p.root;
  for (const s of Object.values(p.sequences)) {
    s.markers ??= [];
    s.tracks = (s.tracks ?? []).map(t => ({ ...newTrack(t.kind), ...t, clips: (t.clips ?? []).map(c => {
      const d = newClip(c.type);
      const m = { ...d, ...c, grade: { ...d.grade, ...c.grade }, audio: { ...d.audio, ...c.audio }, speed: { ...d.speed, ...c.speed }, crop: { ...d.crop, ...c.crop }, chroma: { ...d.chroma, ...c.chroma } };
      if (m.type === 'text') m.text = { ...defText(), ...c.text };
      if (m.type === 'shape') m.shape = { ...defShape(), ...c.shape };
      return m;
    }) }));
  }
  return p;
}
