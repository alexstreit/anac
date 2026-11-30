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
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'name' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not open the save database'));
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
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
  await tx('readwrite', (s) => s.put(rec));
}

export async function listSaves(): Promise<SaveInfo[]> {
  const all = await tx<SaveRecord[]>('readonly', (s) => s.getAll() as IDBRequest<SaveRecord[]>);
  return all
    .map(({ data: _data, ...info }) => info)
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** Load a save; returns the state (not installed) or null if missing. */
export async function loadGame(name: string): Promise<GameState | null> {
  const rec = await tx<SaveRecord | undefined>('readonly', (s) => s.get(name) as IDBRequest<SaveRecord | undefined>);
  return rec ? deserializeGame(rec.data) : null;
}

export async function deleteSave(name: string): Promise<void> {
  await tx('readwrite', (s) => s.delete(name));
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
  /** Use the redesigned interface (preview). */
  newInterface: boolean;
}

const PREFS_KEY = 'anacreon.prefs';
const defaults: Prefs = { uiScale: 1, mapZoom: 16, showNames: true, showCourses: true, confirmEndTurn: true, autoSave: true, yearlyReport: true, newInterface: true };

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
