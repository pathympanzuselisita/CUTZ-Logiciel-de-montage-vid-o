import { contextBridge, ipcRenderer, webUtils } from 'electron';
const EV = ['job', 'media', 'open-file', 'close-request', 'update'];
contextBridge.exposeInMainWorld('cutz', {
  invoke: async (ch: string, ...a: unknown[]) => { const r = await ipcRenderer.invoke('api', ch, a); if (r.ok) return r.v; throw new Error(r.e); },
  on: (ev: string, cb: (d: unknown) => void) => { if (!EV.includes(ev)) throw new Error('event'); const f = (_: unknown, d: unknown) => cb(d); ipcRenderer.on(ev, f); return () => ipcRenderer.off(ev, f); },
  pathFor: (f: File) => webUtils.getPathForFile(f), platform: process.platform, test: !!process.env.CUTZ_TEST,
});
