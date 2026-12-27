/** Bridge to the main process, translations and small helpers. */
import type { MediaItem } from '../core/types.ts';
interface Bridge { invoke(ch: string, ...a: unknown[]): Promise<any>; on(ev: string, cb: (d: any) => void): () => void; pathFor(f: File): string; platform: string }
declare global { interface Window { cutz: Bridge } }
export const call = <T = any>(ch: string, ...a: unknown[]): Promise<T> => window.cutz.invoke(ch, ...a);
export const murl = (f: string) => { const [p, q] = f.split(/\?(?=\d+$)/); return 'app://cutz/media?p=' + encodeURIComponent(p) + (q ? '&v=' + q : ''); };
export interface Settings { lang: 'fr' | 'en'; theme: 'dark' | 'light'; projectsDir: string; cacheDir: string; proxy: 'auto' | 'always' | 'never'; proxyHeight: number; previewScale: number; cacheMaxGB: number; hw: boolean; mode: 'beginner' | 'advanced'; shortcuts: Record<string, string>; uiScale: number; reducedMotion: boolean; highContrast: boolean; aiThreads: number; aiDevice: 'cpu' | 'gpu'; layout: Record<string, number>; tutorialDone: boolean; snap: boolean; autoUpdate: boolean; autoQuality: boolean }
export interface Update { state: 'off' | 'idle' | 'checking' | 'none' | 'downloading' | 'ready' | 'error'; version?: string; percent?: number; error?: string }
export interface Job { id: string; kind: string; label: string; status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'; progress: number; eta?: number | null; detail?: string; error?: string; result?: any; at: number }
export interface ProjRow { id: string; name: string; path: string; created: number; modified: number; duration: number; width: number; height: number; thumb: string; missing: boolean }
let lang: 'fr' | 'en' = 'fr';
export const setLang = (l: 'fr' | 'en') => { lang = l; document.documentElement.lang = l; };
export const T = (fr: string, en: string) => (lang === 'fr' ? fr : en);
export const L = (o: { fr: string; en: string }) => o[lang];
export const TT = (p: [string, string]) => p[lang === 'fr' ? 0 : 1];
export const bytes = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(2) + ' ' + T('Go', 'GB') : n > 1e6 ? (n / 1e6).toFixed(1) + ' ' + T('Mo', 'MB') : Math.ceil(n / 1e3) + ' ' + T('Ko', 'KB'));
export const secs = (s: number) => (s < 1 ? T('moins d’1 s', 'under 1 s') : s < 90 ? Math.round(s) + ' s' : s < 5400 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1) + ' h');
export const mmss = (t: number) => { const s = Math.max(0, Math.round(t)); return (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0'); };
export const cls = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const OP_NAMES: Record<string, [string, string]> = { export: ['Export', 'Export'], prepare: ['Préparation', 'Preparing'], proxy: ['Aperçu allégé', 'Proxy'], model: ['Téléchargement du modèle', 'Model download'], font: ['Police', 'Font'], extract: ['Extraction audio', 'Audio extraction'], pack: ['Archive du projet', 'Project archive'], track: ['Suivi de mouvement', 'Motion tracking'], scan: ['Analyse des plans', 'Shot analysis'], faces: ['Analyse des visages', 'Face analysis'], transcribe: ['Transcription', 'Transcription'], translate: ['Traduction', 'Translation'], tts: ['Synthèse vocale', 'Text-to-speech'], llm: ['Assistant de script', 'Script assistant'], matte: ['Détourage', 'Background removal'], segment: ['Détourage d’objet', 'Object cut-out'], inpaint: ['Suppression d’objet', 'Object removal'], upscale: ['Agrandissement', 'Upscaling'], rife: ['Interpolation IA', 'AI interpolation'], colorize: ['Colorisation', 'Colourisation'], depth: ['Profondeur 3D', '3D depth'], 'denoise-voice': ['Débruitage voix', 'Voice denoise'], separate: ['Séparation voix/musique', 'Vocal separation'], dereverb: ['Suppression d’écho', 'Echo removal'], stabilize: ['Stabilisation', 'Stabilisation'], 'denoise-video': ['Débruitage vidéo', 'Video denoise'], restore: ['Restauration', 'Restoration'], flow: ['Interpolation (flux optique)', 'Interpolation (optical flow)'], image: ['Image générée', 'Generated image'] };
export const opName = (k: string) => (OP_NAMES[k] ? TT(OP_NAMES[k]) : k);
export const srcOf = (m: MediaItem) => (m.proxyReady && m.proxy ? m.proxy : m.kind === 'image' && m.proxy && !m.playable ? m.proxy : m.playable ? m.path : null);
