/** Local SQLite store (built into the Electron runtime): settings, project index, presets, favourites. */
import { DatabaseSync } from 'node:sqlite'; import path from 'node:path';
let db: DatabaseSync;
export function openDb(dir: string) { db = new DatabaseSync(path.join(dir, 'cutz.db')); db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, created INTEGER, modified INTEGER, duration REAL DEFAULT 0, width INTEGER, height INTEGER);
CREATE TABLE IF NOT EXISTS presets(id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created INTEGER);
CREATE TABLE IF NOT EXISTS favorites(kind TEXT, id TEXT, PRIMARY KEY(kind,id));`); }
export const closeDb = () => { try { db.close(); } catch { /* already closed */ } };
export const kvGet = <T,>(k: string, d: T): T => { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k) as any; return r ? JSON.parse(r.v) : d; };
export const kvSet = (k: string, v: unknown) => { db.prepare('INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)); };
export const all = (q: string, ...a: any[]) => db.prepare(q).all(...a) as any[]; export const run = (q: string, ...a: any[]) => db.prepare(q).run(...a);
