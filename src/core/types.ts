/** Project data model. Everything here is plain JSON: it is what gets saved in a .cutz file. */
export type Ease = 'linear' | 'hold' | [number, number, number, number];
export interface Keyframe { t: number; v: number; e: Ease }
export type KfMap = Record<string, Keyframe[]>;

export interface MediaItem {
  id: string; name: string; path: string; kind: 'video' | 'audio' | 'image';
  duration: number; width: number; height: number; fps: number; hasAudio: boolean; hasVideo: boolean; hasAlpha: boolean;
  codec: string; size: number; colorSpace?: string; hdr?: boolean; /** lines in the file, before any rotation */ lines?: number;
  /** Set by the media pipeline (cache files; all can be regenerated). */
  thumb?: string; strip?: string; stripCount?: number; pcm?: string; peaks?: string; proxy?: string; proxyReady?: boolean;
  playable?: boolean; missing?: boolean; folder?: string;
  /** When this media was derived from another one by a processing job. */
  derivedFrom?: string; process?: string; hidden?: boolean;
}

export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'shape' | 'solid' | 'adjustment' | 'sequence';
export type TrackKind = 'video' | 'audio' | 'text' | 'effect';

export interface EffectInst { id: string; type: string; on: boolean; p: Record<string, number>; colors?: Record<string, string> }
export interface MaskInst { id: string; shape: 'rect' | 'ellipse' | 'linear' | 'mirror' | 'star' | 'heart' | 'path'; x: number; y: number; w: number; h: number; rot: number; feather: number; round: number; invert: boolean; path?: [number, number][] }
export interface Transition { type: string; dur: number; intensity: number; dir: number; ease: Ease; softness: number }
export interface AnimRef { preset: string; dur: number; intensity: number }

export interface Grade {
  exposure: number; brightness: number; contrast: number; saturation: number; vibrance: number; temperature: number; tint: number;
  highlights: number; shadows: number; whites: number; blacks: number; sharpness: number; clarity: number; vignette: number; grain: number;
  hsl: [number, number, number][];
  curves: { rgb: [number, number][]; r: [number, number][]; g: [number, number][]; b: [number, number][]; luma: [number, number][] };
  wheels: { lift: [number, number, number, number]; gamma: [number, number, number, number]; gain: [number, number, number, number] };
  lut?: { path: string; name: string } | null; lutMix: number;
  /** Per-channel affine produced by "match colours" / "auto". */
  match?: { gain: [number, number, number]; offset: [number, number, number] } | null;
}

export interface AudioProps {
  volume: number; pan: number; fadeIn: number; fadeOut: number; muted: boolean; pitch: number; preservePitch: boolean;
  eq: number[]; eqOn: boolean;
  comp: { on: boolean; threshold: number; ratio: number; attack: number; release: number; makeup: number };
  gate: { on: boolean; threshold: number };
  voice: string; voiceAmt: number;
}

export interface TextWord { text: string; start: number; end: number }
export interface TextStyle {
  text: string; font: string; size: number; weight: number; italic: boolean; underline: boolean; color: string; color2: string; gradient: boolean; gradientAngle: number;
  strokeWidth: number; strokeColor: string; shadow: boolean; shadowColor: string; shadowBlur: number; shadowX: number; shadowY: number;
  bg: boolean; bgColor: string; bgPad: number; bgRadius: number; letterSpacing: number; lineHeight: number; align: 'left' | 'center' | 'right'; curve: number; depth: number; depthColor: string;
  maxWidth: number; upper: boolean; glow: number;
  words?: TextWord[]; highlight: 'none' | 'color' | 'box' | 'scale' | 'reveal' | 'karaoke'; highlightColor: string;
}
export interface ShapeStyle { shape: string; w: number; h: number; fill: string; fill2: string; gradient: boolean; stroke: string; strokeWidth: number; round: number; svg?: string }

export interface FaceSample { t: number; box: [number, number, number, number]; le: [number, number]; re: [number, number]; mouth: [number, number]; chin: [number, number] }

export interface Clip {
  id: string; type: ClipType; name: string; mediaId?: string; seqId?: string; angle?: string;
  start: number; dur: number; in: number;
  speed: { rate: number; curve: [number, number][] | null; reverse: boolean };
  freeze?: number | null;
  x: number; y: number; scale: number; sx: number; sy: number; rot: number; opacity: number;
  crop: { l: number; t: number; r: number; b: number }; flipH: boolean; flipV: boolean; fit: 'contain' | 'cover' | 'stretch';
  blend: string; motionBlur: number; lens: number;
  grade: Grade; effects: EffectInst[]; masks: MaskInst[];
  chroma: { on: boolean; color: string; sim: number; smooth: number; spill: number };
  matte?: { mediaId: string; on: boolean; invert: boolean } | null;
  depth?: { mediaId: string; on: boolean; amount: number } | null;
  faces?: FaceSample[];
  animIn?: AnimRef | null; animOut?: AnimRef | null; animLoop?: AnimRef | null;
  trans?: Transition | null;
  audio: AudioProps; text?: TextStyle; shape?: ShapeStyle;
  kf: KfMap; group?: string; link?: string; caption?: boolean; disabled?: boolean;
  /** Media id used before a processed version was swapped in, so the user can always go back. */
  originalMedia?: string; label?: string;
}

export interface Track { id: string; kind: TrackKind; name: string; locked: boolean; hidden: boolean; muted: boolean; solo: boolean; volume: number; pan: number; h: number; duck: number; voice: boolean; clips: Clip[] }
export interface Marker { id: string; t: number; name: string; color: string; beat?: boolean }
export interface Sequence { id: string; name: string; tracks: Track[]; markers: Marker[]; multicam?: boolean }
export interface ProjectSettings { width: number; height: number; fps: number; background: string; masterVolume: number; limiter: boolean }
export interface Project {
  format: 1; id: string; name: string; created: number; modified: number; settings: ProjectSettings;
  media: MediaItem[]; sequences: Record<string, Sequence>; root: string; active: string;
}
