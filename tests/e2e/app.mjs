/** Launches the built app with Playwright on a throwaway profile. Works on Linux (needs an X display) and Windows. */
import { createRequire } from 'node:module'; import { execSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const req = createRequire(import.meta.url); let pw; try { pw = req('playwright'); } catch { pw = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
/** CUTZ_EXE tests a packaged application instead of the working copy. */
export async function launch(o = {}) {
  const exe = o.exe ?? process.env.CUTZ_EXE;
  const dir = o.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'cutz-e2e-')); const env = { ...process.env, CUTZ_USER_DATA: path.join(dir, 'user'), CUTZ_TEST: '1', CUTZ_TEST_SAVE: path.join(dir, 'out'), CUTZ_DEBUG: '1', ...(o.env ?? {}) }; if (!o.gpu) env.CUTZ_SOFTWARE_GL = '1'; delete env.ELECTRON_RUN_AS_NODE; fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  const app = await pw._electron.launch({ executablePath: exe ?? req('electron'), args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...(exe ? [] : ['.']), '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(o.args ?? [])], env, cwd: process.cwd(), timeout: 60000 });
  const log = []; app.process().stderr.on('data', d => String(d).includes('dbus') || log.push(String(d))); app.process().stdout.on('data', d => String(d).includes('dbus') || log.push(String(d))); const p = await app.firstWindow(); p.setDefaultTimeout(9000); const errs = []; p.on('pageerror', e => errs.push(e.stack ?? String(e))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text() + ' ' + (m.location()?.url ?? '')); }); await p.waitForSelector('.home,.editor', { timeout: 40000 });
  /* Windows runs the app through a shell: only its own pid really ends it */ const pid = await app.evaluate(() => process.pid); const kill = () => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } try { app.process().kill('SIGKILL'); } catch { /* closed */ } };
  return { kill, app, p, dir, errs, log, out: path.join(dir, 'out') };
}
