/** Application state. The project is immutable (immer); undo history keeps whole snapshots, which share structure. */
import { create } from 'zustand'; import { produce, setAutoFreeze } from 'immer'; import { useSyncExternalStore } from 'react';
import type { Clip, MediaItem, Project, Sequence } from '../core/types.ts'; import { findClip } from '../core/timeline.ts'; import { seqDur, snapFrame } from '../core/time.ts'; import { call, T, type Job, type Settings , type Update } from './lib.ts';
setAutoFreeze(false);
export type Tool = 'select' | 'razor' | 'slip';
export type LibTab = 'media' | 'audio' | 'text' | 'captions' | 'stickers' | 'effects' | 'transitions' | 'filters' | 'templates' | 'ai';
export interface Toast { id: number; kind: 'info' | 'ok' | 'error'; text: string; action?: { label: string; run: () => void } }
export interface Hist { p: Project; label: string; key?: string; at: number }
export type Dialog = { k: 'export' } | { k: 'settings'; tab?: string } | { k: 'models' } | { k: 'record'; mode: 'mic' | 'cam' | 'screen' } | { k: 'jobs' } | { k: 'ai'; op: string } | { k: 'confirm'; title: string; text: string; ok: string; danger?: boolean; done: (v: boolean) => void } | { k: 'prompt'; title: string; value: string; done: (v: string | null) => void } | { k: 'missing' } | { k: 'project' } | { k: 'pasteattrs' } | { k: 'tutorial' } | { k: 'graph' } | { k: 'model'; id: string; name: string; mb: number; done: (v: boolean) => void };
export interface State {
  settings: Settings; screen: 'home' | 'editor'; project: Project | null; past: Hist[]; future: Hist[]; dirty: number; savedAt: number; saving: boolean;
  sel: string[]; tool: Tool; zoom: number; tab: LibTab; insp: string; playing: boolean; dialogs: Dialog[]; toasts: Toast[]; update: Update; updateLater: boolean; jobs: Record<string, Job>; range: [number, number] | null; favs: Set<string>; clipboard: Clip[]; ripple: boolean; overlay: 'transform' | 'crop' | 'mask' | 'track' | 'points' | 'none'; overlayData: any; fonts: { family: string; path: string; weight?: string; bundled?: boolean; custom?: boolean }[]; fontRev: number; scopes: boolean; menu: { x: number; y: number; items: MenuItem[] } | null; full: boolean; pickMedia: string[]; mixer: boolean;
}
export interface MenuItem { label?: string; icon?: string; key?: string; run?: () => void; off?: boolean; danger?: boolean; sep?: boolean; sub?: MenuItem[]; on?: boolean }
export const useS = create<State>(() => ({ settings: {} as Settings, screen: 'home', project: null, past: [], future: [], dirty: 0, savedAt: 0, saving: false, sel: [], tool: 'select', zoom: 60, tab: 'media', insp: '', playing: false, dialogs: [], toasts: [], update: { state: 'idle' }, updateLater: false, jobs: {}, range: null, favs: new Set(), clipboard: [], ripple: false, overlay: 'transform', overlayData: null, fonts: [], fontRev: 0, scopes: false, menu: null, full: false, pickMedia: [], mixer: false }));
export const get = useS.getState, set = useS.setState;

// ---- playhead: outside React so that playback does not re-render the whole app -----------------------
let time = 0; const subs = new Set<() => void>();
export const now = () => time;
export function setTime(t: number) { t = Math.max(0, t); if (t === time) return; time = t; for (const f of subs) f(); }
export const onTime = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** Current time, optionally quantised so that a component re-renders less often. */
export const useTime = (step = 0) => useSyncExternalStore(onTime, () => (step ? Math.round(time / step) * step : time));

// ---- project access -----------------------------------------------------------------------------------
export const seq = (p = get().project): Sequence => p!.sequences[p!.active];
export const useSeq = () => useS(s => s.project!.sequences[s.project!.active]);
export const media = (id?: string): MediaItem | undefined => get().project?.media.find(m => m.id === id);
export const clipOf = (id: string): Clip | null => (get().project ? findClip(seq(), id)?.clip ?? null : null);
export const useSel = (): Clip[] => { const q = useSeq(), sel = useS(s => s.sel); return sel.map(i => findClip(q, i)?.clip).filter(Boolean) as Clip[]; };
export const selClips = () => get().sel.map(clipOf).filter(Boolean) as Clip[];
export const fps = () => get().project!.settings.fps;
export const duration = () => (get().project ? seqDur(seq()) : 0);
export const mediaDur = (c: Clip): number => { if (c.type === 'sequence') return c.seqId ? seqDur(get().project!.sequences[c.seqId]) : Infinity; const m = media(c.mediaId); return m && m.kind !== 'image' ? m.duration : Infinity; };

// ---- editing --------------------------------------------------------------------------------------------
const MAX = 200; let base: Project | null = null;
function push(prev: Project, label: string, key?: string) {
  const { past } = get(), l = past[past.length - 1];
  if (key && l?.key === key && Date.now() - l.at < 900) { l.at = Date.now(); set(s => ({ future: [], dirty: s.dirty + 1 })); return; }
  set(s => ({ past: [...s.past.slice(-MAX), { p: prev, label, key, at: Date.now() }], future: [], dirty: s.dirty + 1 }));
}
/** Apply a change as one undoable step. Steps sharing `key` in quick succession are merged (sliders, typing). */
export function edit(label: string, f: (p: Project, s: Sequence) => void, key?: string) {
  const prev = get().project; if (!prev) return; const next = produce(prev, p => { f(p as Project, (p as Project).sequences[prev.active]); }); if (next === prev) return;
  set({ project: next }); push(prev, label, key); const q = next.sequences[next.active]; const sel = get().sel.filter(i => findClip(q, i)); if (sel.length !== get().sel.length) set({ sel });
}
/** Changes that must not be undoable: media cache paths, background job results. */
export function patch(f: (p: Project) => void) { const g = (p: Project) => produce(p, d => { f(d as Project); }); const st = get(); if (!st.project) return; if (base) base = g(base); set({ project: g(st.project), past: st.past.map(h => ({ ...h, p: g(h.p) })), future: st.future.map(h => ({ ...h, p: g(h.p) })), dirty: st.dirty + 1 }); }
/** Interactive drags: every move is recomputed from the state at the start, then committed as one step. */
export const drag = {
  begin() { base = get().project; },
  move(f: (p: Project, s: Sequence) => void) { if (!base) return; const b = base; set({ project: produce(b, p => { f(p as Project, (p as Project).sequences[b.active]); }) }); },
  end(label: string) { const b = base; base = null; if (b && get().project !== b) push(b, label); },
  cancel() { if (base) set({ project: base }); base = null; }, get on() { return !!base; }, get base() { return base; },
};
export function undo(n = 1) { const { past, future, project } = get(); if (!past.length || base) return; const h = past[past.length - n]; if (!h) return; const moved = past.slice(past.length - n); const fut: Hist[] = [...future]; let cur = project!; for (let i = moved.length - 1; i >= 0; i--) { fut.push({ ...moved[i], p: cur, key: undefined }); cur = moved[i].p; } set({ project: h.p, past: past.slice(0, -n), future: fut, dirty: get().dirty + 1 }); fixSel(); }
export function redo() { const { past, future, project } = get(); const h = future[future.length - 1]; if (!h || base) return; set({ project: h.p, future: future.slice(0, -1), past: [...past, { ...h, p: project!, key: undefined }], dirty: get().dirty + 1 }); fixSel(); }
function fixSel() { const q = seq(); set({ sel: get().sel.filter(i => findClip(q, i)) }); }

// ---- feedback -----------------------------------------------------------------------------------------------
let tn = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) { const id = ++tn; set(s => ({ toasts: [...s.toasts.slice(-3), { id, kind, text, action }] })); setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), kind === 'error' ? 9000 : 4500); }
export const open = (d: Dialog) => set(s => ({ dialogs: [...s.dialogs, d] }));
export const close = () => set(s => ({ dialogs: s.dialogs.slice(0, -1) }));
export const confirm = (title: string, text: string, ok = 'OK', danger = false) => new Promise<boolean>(done => open({ k: 'confirm', title, text, ok, danger, done }));
export const prompt = (title: string, value = '') => new Promise<string | null>(done => open({ k: 'prompt', title, value, done }));
/** Run an async action: missing AI models are offered for download and the action then restarts by itself. */
export async function run<R>(f: () => Promise<R>): Promise<R | undefined> {
  for (;;) try { return await f(); } catch (e: any) {
    const m = String(e?.message ?? e), q = m.match(/^MODEL:([\w-]+):(.+):(\d+)$/);
    if (q) { const ok = await new Promise<boolean>(done => open({ k: 'model', id: q[1], name: q[2], mb: +q[3], done })); if (ok) continue; return; }
    if (!/Annulé|Cancelled/.test(m)) { toast(m.replace(/ \/ /, ' — '), 'error'); console.error(e); } return;
  }
}
export async function setSettings(p: Partial<Settings>) { set(s => ({ settings: { ...s.settings, ...p } })); await call('settings:set', p); }

// ---- time helpers --------------------------------------------------------------------------------------------
export const frame = (t: number) => snapFrame(t, fps());
export const canEdit = () => { const s = get(); if (!s.project) return false; return true; };
export const lockedMsg = () => toast(T('Cette piste est verrouillée.', 'This track is locked.'));
