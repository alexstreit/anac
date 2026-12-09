/**
 * Saved games. Stored in the browser's IndexedDB (a save is too large for
 * localStorage once a few exist) and exportable to / importable from files.
 */
import { G, GameState, serializeGame, deserializeGame } from '../engine/state';

export interface SaveInfo {
  /** Slot name, unique. */
  name: string;
  savedAt: number;
  year: number;
  scenario: string;
  empires: string[];
  auto: boolean;
}

interface SaveRecord extends SaveInfo {
  data: string;
}

const DB_NAME = 'anacreon';
const STORE = 'saves';
export const AUTOSAVE_NAME = 'Autosave';

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'name' });
      };
      req.onsuccess = () => {
        const d = req.result;
        /* Phones close the connection when the page is put in the background; forget it so the next save reopens. */
        const forget = (): void => { if (dbPromise === opening) dbPromise = null; };
        d.onclose = forget;
        d.onversionchange = () => { forget(); d.close(); };
        resolve(d);
      };
      req.onerror = () => reject(req.error ?? new Error('Could not open the save database'));
      req.onblocked = () => reject(new Error('The save database is busy'));
    });
    dbPromise = opening;
    opening.catch(() => { if (dbPromise === opening) dbPromise = null; });
  }
  return dbPromise;
}

function txOnce<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error ?? new Error('Save database error'));
        t.onabort = () => reject(t.error ?? new Error('Save database error'));
      }),
  );
}

/** One transaction; a stale connection (closed behind our back) is reopened and the work tried once more. */
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  try {
    return await txOnce(mode, fn);
  } catch {
    const stale = dbPromise;
    dbPromise = null;
    void stale?.then((d) => d.close()).catch(() => undefined);
    return txOnce(mode, fn);
  }
}

/* Where the browser refuses the database altogether (some embedded views), saves go to localStorage instead. */
const LS_PREFIX = 'anacreon.save.';

function lsAll(): SaveRecord[] {
  const out: SaveRecord[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(LS_PREFIX)) continue;
      try { out.push(JSON.parse(localStorage.getItem(k) ?? '') as SaveRecord); } catch { /* a damaged slot is skipped */ }
    }
  } catch { /* no storage at all */ }
  return out;
}
function lsGet(name: string): SaveRecord | undefined {
  try {
    const v = localStorage.getItem(LS_PREFIX + name);
    return v ? (JSON.parse(v) as SaveRecord) : undefined;
  } catch { return undefined; }
}
function lsDelete(name: string): void {
  try { localStorage.removeItem(LS_PREFIX + name); } catch { /* nothing to remove */ }
}

function describe(state: GameState, name: string, auto: boolean): SaveInfo {
  const empires: string[] = [];
  state.universe.empireData.forEach((e, i) => {
    if (i < 8 && e.inUse && e.isAPlayer) empires.push(e.empireName);
  });
  return { name, savedAt: Date.now(), year: state.year, scenario: state.scenaFilename, empires, auto };
}

/** Save the current game under `name` (overwrites). */
export async function saveGame(name: string, auto = false): Promise<void> {
  const rec: SaveRecord = { ...describe(G, name, auto), data: serializeGame(G) };
  try {
    await idb('readwrite', (s) => s.put(rec));
    lsDelete(name);
  } catch (e) {
    try {
      localStorage.setItem(LS_PREFIX + name, JSON.stringify(rec));
    } catch {
      throw new Error(`this browser would not store it (${(e as Error).message}). Tick "Also download as a file" to keep the game.`);
    }
  }
}

export async function listSaves(): Promise<SaveInfo[]> {
  let all: SaveRecord[] = [];
  try {
    all = await idb<SaveRecord[]>('readonly', (s) => s.getAll() as IDBRequest<SaveRecord[]>);
  } catch { /* fall through to the local copies */ }
  const local = lsAll();
  const names = new Set(local.map((r) => r.name));
  return [...local, ...all.filter((r) => !names.has(r.name))]
    .map(({ data: _data, ...info }) => info)
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** Load a save; returns the state (not installed) or null if missing. */
export async function loadGame(name: string): Promise<GameState | null> {
  let rec = lsGet(name);
  if (!rec) rec = await idb<SaveRecord | undefined>('readonly', (s) => s.get(name) as IDBRequest<SaveRecord | undefined>);
  return rec ? deserializeGame(rec.data) : null;
}

export async function deleteSave(name: string): Promise<void> {
  lsDelete(name);
  try { await idb('readwrite', (s) => s.delete(name)); } catch { /* nothing stored there */ }
}

/** Download the current game as a file. */
export function exportGameToFile(filename: string): void {
  const blob = new Blob([serializeGame(G)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.endsWith('.json') ? filename : filename + '.anacreon.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** Let the player choose a previously exported file; resolves with the state or null. */
export function importGameFromFile(): Promise<GameState | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file
        .text()
        .then((text) => {
          const state = deserializeGame(text);
          if (!state || typeof state !== 'object' || !state.universe || !state.sector) {
            throw new Error('That file is not an Anacreon saved game.');
          }
          resolve(state);
        })
        .catch(reject);
    };
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/* ------------------------------------------------------------- preferences */

export interface Prefs {
  uiScale: number;
  mapZoom: number;
  showNames: boolean;
  showCourses: boolean;
  confirmEndTurn: boolean;
  autoSave: boolean;
  yearlyReport: boolean;
}

const PREFS_KEY = 'anacreon.prefs';
const defaults: Prefs = { uiScale: 1, mapZoom: 16, showNames: true, showCourses: true, confirmEndTurn: true, autoSave: true, yearlyReport: true };

export function loadPrefs(): Prefs {
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return { ...defaults };
  }
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* preferences are a convenience; ignore storage failures */
  }
}
