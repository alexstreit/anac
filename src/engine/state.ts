/**
 * The game state.
 *
 * Everything the original kept in global variables (Universe^, Sector, the
 * active-object sets, ENVIRON.PAS's Year/Player/..., news, messages, NPE data,
 * RandSeed) lives in ONE object, `G`, so that saving a game is just
 * serialising `G` and loading is replacing it.
 *
 * Rules:
 *  - All persistent game state goes in GameState. No module-level mutable
 *    game state anywhere else.
 *  - Arrays in GameState must be dense (no holes) so they survive JSON.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import {
  Empire, Empire1, Indep, EmpireSet, FleetSet, PlanetSet,
  SectorRecord, UniverseRecord, NewsRecord, MessageRecord,
  MaxSizeOfGalaxy, newSectorRecord, newUniverseRecord,
} from './types';
import { NPEDataRecord, NoNPE } from './npetypes';

export interface GameState {
  /** Save format version of this port. */
  saveVersion: number;

  /* DATASTRC */
  universe: UniverseRecord;

  /* GALAXY: sector[x][y], both 0..sizeOfGalaxy (row/column 0 is outside the galaxy) */
  sector: SectorRecord[][];
  sizeOfGalaxy: number;

  /* TYPES global sets */
  setOfActiveFleets: FleetSet;
  /** [Empire1..Indep] */
  setOfFleetsOf: FleetSet[];
  setOfActivePlanets: PlanetSet;
  setOfPlanetsOf: PlanetSet[];
  setOfActiveStarbases: Set<number>;
  setOfStarbasesOf: Set<number>[];
  setOfActiveGates: Set<number>;
  setOfActiveConstructionSites: Set<number>;
  setOfConstructionSitesOf: Set<number>[];
  noOfPlanets: number;

  /* ENVIRON */
  year: number;
  player: Empire;
  empiresToMove: EmpireSet;
  scenaFilename: string;
  timePerTurn: number;
  autoSave: boolean;
  pauseActive: boolean;
  asyncTurns: boolean;
  reEnterGame: boolean;

  /* NEWS: per empire [Empire1..Indep], in the original linked-list order */
  news: NewsRecord[][];

  /* MESS: MessageList in the original linked-list order */
  messageList: MessageRecord[];

  /* NPETYPES: NPEData [Empire1..Indep] */
  npeData: NPEDataRecord[];

  /* System unit */
  randSeed: number;

  /**
   * Module-owned persistent state that does not exist in the units above
   * (e.g. the scenario text database of SCENA.PAS). Keyed by module name.
   * Values must be JSON-friendly (Sets are allowed).
   */
  ext: Record<string, unknown>;
}

function perEmpire<T>(make: () => T): T[] {
  const a: T[] = [];
  for (let e: Empire = Empire1; e <= Indep; e++) a.push(make());
  return a;
}

/** Pascal InitializeSector(SectorSize): a zeroed (size+1) x (size+1) grid. */
export function newSectorGrid(sectorSize: number): SectorRecord[][] {
  if (sectorSize > MaxSizeOfGalaxy) sectorSize = MaxSizeOfGalaxy;
  const grid: SectorRecord[][] = [];
  for (let x = 0; x <= sectorSize; x++) {
    const col: SectorRecord[] = [];
    for (let y = 0; y <= sectorSize; y++) col.push(newSectorRecord());
    grid.push(col);
  }
  return grid;
}

export function newGameState(): GameState {
  return {
    saveVersion: 1,
    universe: newUniverseRecord(),
    sector: newSectorGrid(0),
    sizeOfGalaxy: 0,
    setOfActiveFleets: new Set(),
    setOfFleetsOf: perEmpire(() => new Set<number>()),
    setOfActivePlanets: new Set(),
    setOfPlanetsOf: perEmpire(() => new Set<number>()),
    setOfActiveStarbases: new Set(),
    setOfStarbasesOf: perEmpire(() => new Set<number>()),
    setOfActiveGates: new Set(),
    setOfActiveConstructionSites: new Set(),
    setOfConstructionSitesOf: perEmpire(() => new Set<number>()),
    noOfPlanets: 0,
    year: 0,
    player: Empire1,
    empiresToMove: new Set(),
    scenaFilename: '',
    timePerTurn: 0,
    autoSave: true,
    pauseActive: true,
    asyncTurns: false,
    reEnterGame: false,
    news: perEmpire(() => [] as NewsRecord[]),
    messageList: [],
    npeData: perEmpire(() => ({ typ: NoNPE, data: null }) as NPEDataRecord),
    randSeed: 0,
    ext: {},
  };
}

/** The one and only game state. Reassigned (never mutated wholesale) by setG. */
export let G: GameState = newGameState();

export function setG(state: GameState): void {
  G = state;
}

/** Pascal InitializeSector: (re)allocate the sector grid of the current game. */
export function initializeSector(sectorSize: number): void {
  if (sectorSize > MaxSizeOfGalaxy) sectorSize = MaxSizeOfGalaxy;
  G.sector = newSectorGrid(sectorSize);
  G.sizeOfGalaxy = sectorSize;
}

/* ------------------------------------------------------------ serialisation */

/** Serialise a game state to a JSON string (Sets are preserved). */
export function serializeGame(state: GameState = G): string {
  return JSON.stringify(state, (_k, v) => (v instanceof Set ? { $set: [...v] } : v));
}

/** Parse a string produced by serializeGame. Does not install it; call setG. */
export function deserializeGame(json: string): GameState {
  return JSON.parse(json, (_k, v) =>
    v && typeof v === 'object' && Array.isArray(v.$set) && Object.keys(v).length === 1 ? new Set(v.$set) : v,
  ) as GameState;
}

/** Deep copy of any state value (Sets preserved). */
export function clone<T>(v: T): T {
  return structuredClone(v);
}

/* -------------------------------------------------------------------- hooks */

/**
 * The engine never touches the screen. Where the original engine code drew
 * something (e.g. "Kingdom of X is moving..."), it calls a hook instead. The
 * UI replaces these.
 */
export const hooks = {
  /** A short progress/status line. */
  status(_msg: string): void {},
};
