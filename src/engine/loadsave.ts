/**
 * Game initialisation and clean-up.
 *
 * Translated from LOADSAVE.PAS — only the procedures that are not file I/O:
 * InitializeUniverse (with its nested InitializeIndependentRecord) and
 * CleanUpUniverse. LoadGame / SaveGame and all the Load* / Save* section
 * procedures are NOT ported: saving a game is serialising `G` (state.ts).
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G, clone, initializeSector } from './state';
import {
  Empire, Empire1, Empire8, Indep, Flt, MaxNoOfFleets, MaxNoOfPlanets, id, newUniverseRecord,
} from './types';
import { InitDefenseRecord } from './datacnst';
import { NPEDataRecord, NoNPE } from './npetypes';
import { deleteAllNames, empireActive, empirePlayer } from './primintr';
import { eraseNews } from './news';
import { deleteAllMessages } from './mess';
import { cleanUpNPE } from './npe';
import { destroyFleet } from './fleet';

function perEmpire<T>(make: () => T): T[] {
  const a: T[] = [];
  for (let e: Empire = Empire1; e <= Indep; e++) a.push(make());
  return a;
}

/**
 * Pascal: PROCEDURE InitializeUniverse(StartingYear: Integer; Size: Byte; Planets: Byte);
 *
 * Sets up the main data structure. Initially the universe is blank: there are
 * no active planets, starbases, constructions, gates or fleets, and the galaxy
 * is empty (no nebulae or mines). Also initialises some globals: the universe
 * starts out on the given year and the time per turn is 5 minutes (300 sec.).
 *
 * `G` is reset IN PLACE (the object identity of G is kept); every array is
 * left dense and every record freshly allocated.
 *
 * Not touched (as in Pascal): G.player, G.empiresToMove, G.scenaFilename,
 * G.autoSave, G.pauseActive, G.asyncTurns, G.reEnterGame, G.randSeed, G.ext,
 * G.saveVersion.
 *
 * Port note: the original always calls CleanUpUniverse before re-initialising
 * a universe that was in use (PROLOG.PAS), which frees the messages, the
 * fleets, the names and the NPE data. In the port those would otherwise
 * survive in G, so this function also empties G.messageList, G.news[Indep]
 * and G.npeData; calling cleanUpUniverse() first is therefore not required.
 */
export function initializeUniverse(startingYear: number, size: number, planets: number): void {
  // FillChar(Universe^,SizeOf(Universe^),0)
  G.universe = newUniverseRecord();
  // FillChar(GlobalSets,SizeOf(GlobalSets),0)
  G.setOfActiveFleets = new Set();
  G.setOfFleetsOf = perEmpire(() => new Set<number>());
  G.setOfActivePlanets = new Set();
  G.setOfPlanetsOf = perEmpire(() => new Set<number>());
  G.setOfActiveStarbases = new Set();
  G.setOfStarbasesOf = perEmpire(() => new Set<number>());
  G.setOfActiveGates = new Set();
  G.setOfActiveConstructionSites = new Set();
  G.setOfConstructionSitesOf = perEmpire(() => new Set<number>());

  // Port-level clean-up (see the note above; CleanUpUniverse in the original).
  G.messageList = [];
  G.npeData = perEmpire(() => ({ typ: NoNPE, data: null }) as NPEDataRecord);
  G.news[Indep] = [];

  G.year = startingYear;
  G.timePerTurn = 300;

  if (planets > MaxNoOfPlanets) G.noOfPlanets = MaxNoOfPlanets;
  else G.noOfPlanets = planets;

  initializeSector(size);
  initializeIndependentRecord();

  for (let emp: Empire = Empire1; emp <= Empire8; emp++) eraseNews(emp);
}

/**
 * Pascal (nested in InitializeUniverse): PROCEDURE InitializeIndependentRecord;
 * Fills in the data for planets that are independent.
 */
function initializeIndependentRecord(): void {
  const e = G.universe.empireData[Indep];
  e.empireName = 'Independent';
  e.defenseSettings = clone(InitDefenseRecord);
}

/**
 * Pascal: PROCEDURE CleanUpUniverse;
 *
 * Disposes of all dynamic variables allocated for the data base: messages,
 * fleets, and each active empire's news, names and NPE data.
 * CleanUpSector (FreeMem of the sector rows) has no counterpart: the grid is
 * simply replaced by the next initializeUniverse.
 */
export function cleanUpUniverse(): void {
  deleteAllMessages();

  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (G.setOfActiveFleets.has(i)) destroyFleet(id(Flt, i));
  }

  for (let emp: Empire = Empire1; emp <= Empire8; emp++) {
    if (empireActive(emp)) {
      eraseNews(emp);
      deleteAllNames(emp);

      if (!empirePlayer(emp)) cleanUpNPE(emp);
    }
  }
}
