/** Automatic updates from the project's GitHub releases. Downloads are checked against the SHA-512 of the release; nothing about the user is sent. */
import { app } from 'electron'; import { autoUpdater, CancellationToken } from 'electron-updater';
export interface Update { state: 'off' | 'idle' | 'checking' | 'none' | 'downloading' | 'ready' | 'error'; version?: string; percent?: number; error?: string }
let u: Update = { state: 'idle' }, tell: (u: Update) => void = () => {}, wired = false, busy: Promise<unknown> | null = null, token: CancellationToken | null = null;
const put = (n: Update) => { u = n; tell(u); };
/** Only an installed Windows application or an AppImage can replace itself. */
const able = () => app.isPackaged && (process.platform === 'win32' || !!process.env.APPIMAGE);
export const updateState = (): Update => (able() ? u : { state: 'off' });
function wire() {
  if (wired) return; wired = true; autoUpdater.autoDownload = false; autoUpdater.autoInstallOnAppQuit = true; autoUpdater.allowDowngrade = false; autoUpdater.logger = null;
  if (process.env.CUTZ_TEST && process.env.CUTZ_UPDATE_URL) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.CUTZ_UPDATE_URL });
  autoUpdater.on('download-progress', p => put({ ...u, state: 'downloading', percent: p.percent })); autoUpdater.on('error', () => { /* reported by the promise in check() */ });
}
export function check(): Promise<Update> {
  if (!able()) return Promise.resolve(updateState()); if (u.state === 'ready') return Promise.resolve(u); wire();
  busy ??= (async () => {
    put({ state: 'checking' });
    try {
      const r = await autoUpdater.checkForUpdates(); if (!r?.isUpdateAvailable) return put({ state: 'none' });
      const version = r.updateInfo.version; put({ state: 'downloading', version, percent: 0 }); token = new CancellationToken(); await autoUpdater.downloadUpdate(token); put({ state: 'ready', version });
    } catch (e: any) { const m = String(e?.message ?? e).split('\n')[0]; /* no release published yet is not a failure */ if (/No published versions|latest(-linux)?\.yml|\b404\b/.test(m)) put({ state: 'none' }); else put({ state: 'error', error: m.slice(0, 200) }); } finally { busy = null; token = null; }
  })();
  return busy.then(() => u);
}
export const stopUpdate = () => { token?.cancel(); };
/** Installs silently and starts the new version. The caller has saved the project. */
export function install() { if (u.state !== 'ready') throw new Error('Aucune mise à jour prête / no update ready'); setImmediate(() => autoUpdater.quitAndInstall(true, true)); }
export function startUpdates(on: (u: Update) => void, wanted: () => boolean) { tell = on; if (!able()) return; const go = () => { if (wanted()) void check(); }; setTimeout(go, process.env.CUTZ_TEST ? 500 : 8000); setInterval(go, 6 * 3600e3).unref(); }
