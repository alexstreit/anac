/**
 * Turn sequencing: what happens between one player's turn and the next.
 *
 * Translated from the main program ANACREON.PAS (SetUpTurn, UpdateTurn,
 * UpdateTurnAfterEmpireDestroyed, NoMorePlayers, UpdateEmpireTimeLimit) and the
 * non-interactive parts of PROLOG.PAS SetUpPlayer (EmpireNews, EmpireStatus).
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { G } from './state';
import { round, diff, inter } from './int';
import {
  Empire, Empire1, Empire8, Indep, IDNumber, id, Void, Pln, Base, Flt, MaxInt,
  MaxNoOfStarbases, MaxNoOfFleets, fgt, trn, LAM, ter, TechnologyTypes,
} from './types';
import { TechDev, TechN, TechnologyName, ThingNames } from './datacnst';
import { totalProd } from './misc';
import {
  empireActive, empirePlayer, empireName, empireAge, myLord, nextEmpire, getCapital,
  getPopulation, getEfficiency, getTech, getShips, getEmpireTechnology,
} from './primintr';
import { clearScoutSet, scoutFleets, scoutObjects, updateProbes, destroyEmpire } from './intrface';
import { eraseNews } from './news';
import { updateAllFleets } from './fleet';
import { movePlayerStarbases } from './sbase';
import { resetEmpiresToMove } from './environ';
import { updateUniverse } from './update';
import { implementNPE } from './npe';

/** ANACREON.PAS UpdateEmpireTimeLimit. */
function updateEmpireTimeLimit(player: Empire): void {
  const e = G.universe.empireData[player];
  if (1.0 * e.timeLeft + G.timePerTurn < MaxInt) e.timeLeft += G.timePerTurn;
}

/** ANACREON.PAS SetUpTurn: refresh what the empire can see, and resolve its probes. */
export function setUpTurn(player: Empire): void {
  clearScoutSet(player);
  scoutFleets(player);
  scoutObjects(player);
  updateProbes(player);
}

/** ANACREON.PAS NoMorePlayers: true when no active player empire is left. */
export function noMorePlayers(): boolean {
  let emp: Empire = Empire1;
  while (emp !== Indep && (!empireActive(emp) || !empirePlayer(emp))) emp++;
  return emp === Indep;
}

/** The non-player empires' turn and the end-of-round update in asynchronous-turn mode. */
function asyncRound(): void {
  resetEmpiresToMove();
  // Non-player empires take their turn.
  for (let emp = Empire1; emp <= Empire8; emp++) {
    if (empireActive(emp) && !empirePlayer(emp)) {
      // PASCAL-BUG: the original scouts for `Player` (the human who just moved), not `Emp`.
      clearScoutSet(G.player);
      scoutFleets(G.player);
      scoutObjects(G.player);
      updateProbes(G.player);
      implementNPE(emp);
      eraseNews(emp);
    }
  }
  for (let emp = Empire1; emp <= Empire8; emp++) {
    if (empireActive(emp)) {
      updateAllFleets(emp, emp);
      movePlayerStarbases(emp);
    }
  }
  updateUniverse();
}

/**
 * ANACREON.PAS UpdateTurn(VAR Player): called when G.player has finished a turn.
 * Moves fleets, lets the computer empires play, runs the yearly update when the
 * round wraps, and leaves G.player set to the next player empire to move.
 */
export function updateTurn(): void {
  if (empireActive(G.player)) {
    updateEmpireTimeLimit(G.player);
    eraseNews(G.player); // clear news for next year
    if (!G.asyncTurns) {
      updateAllFleets(G.player, nextEmpire(G.player));
      movePlayerStarbases(nextEmpire(G.player));
    }
  }
  G.empiresToMove.delete(G.player);

  if (!G.asyncTurns) {
    advanceSequential(true);
  } else {
    if (G.empiresToMove.size === 0) asyncRound(); // all players done with turn
    G.player = Empire1;
  }
}

function advanceSequential(npesPlay: boolean): void {
  // PORT-GUARD: the original loops forever if no active player empire exists; callers
  // check noMorePlayers() first, and this bound makes a slip harmless.
  for (let guard = 0; guard < 1000; guard++) {
    G.player++;
    // Update the Universe
    if (G.player === Indep) {
      G.player = Empire1;
      resetEmpiresToMove();
      updateUniverse();
    }
    if (npesPlay && empireActive(G.player) && !empirePlayer(G.player)) {
      const p = G.player;
      clearScoutSet(p);
      scoutFleets(p);
      scoutObjects(p);
      updateProbes(p);
      implementNPE(p);
      eraseNews(p);
      updateAllFleets(p, nextEmpire(p));
      movePlayerStarbases(nextEmpire(p));
    }
    if (empireActive(G.player) && empirePlayer(G.player)) return;
  }
}

/** ANACREON.PAS UpdateTurnAfterEmpireDestroyed(VAR Player). */
export function updateTurnAfterEmpireDestroyed(): void {
  if (!G.asyncTurns) {
    updateAllFleets(Indep, nextEmpire(G.player));
    movePlayerStarbases(nextEmpire(G.player));
  }
  G.empiresToMove.delete(G.player);
  if (!G.asyncTurns) {
    // Note: in the original the computer empires do NOT play in this pass.
    advanceSequential(false);
  } else {
    if (G.empiresToMove.size === 0) asyncRound();
    G.player = Empire1;
  }
}

/**
 * PROLOG.PAS EmpireNews: if the empire's capital has been taken (its capital ID
 * is Void, with Index = the conquering empire), returns the farewell letter and
 * destroys the empire. Returns null when the empire still has its capital.
 */
export function capitalLostLetter(player: Empire): string[] | null {
  const capID: IDNumber = getCapital(player);
  if (capID.objTyp !== Void) return null;
  const otherEmp = capID.index as Empire;
  const lord = myLord(player);
  const lines = [
    `${lord},`,
    '',
    'I regret that I must communicate the dreadful news in this impersonal way,',
    'but by the time you read this I will most likely be either dead or',
    'imprisoned.  While you slept peacefully, our capital was attacked by the',
    `${empireName(otherEmp)} Empire.  Though our men and women fought bravely,`,
    'the strength of our adversary overwhelmed us and we were forced to surrender.',
    '',
    'I have arranged an honorable course of action for Your Majesty; you will find',
    `necessary materials by your bedside.  Good luck, ${myLord(player)}.`,
    '',
    '                                       - Your Loyal Servant',
  ];
  if (empireActive(player)) destroyEmpire(player);
  return lines;
}

function ordinalString(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return 'th';
  switch (n % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

export interface EmpireStatusData {
  totalWorlds: number;
  /** in hundredths of a billion, as stored */
  totalPop: number;
  avrgEff: number;
  avrgInd: number;
  tech: number;
  /** technologies mastered beyond those of the previous technology level */
  newTechs: TechnologyTypes[];
  /** indexed fgt..trn */
  totalShips: number[];
  /** year of reign, starting at 1 */
  age: number;
}

/** The figures of PROLOG.PAS EmpireStatus (worlds, bases and fleets of the empire). */
export function empireStatus(player: Empire): EmpireStatusData {
  let totalWorlds = 0;
  let totalPop = 0;
  let totalEff = 0;
  let totalInd = 0;
  const totalShips: number[] = [];
  for (let s = fgt; s <= trn; s++) totalShips[s] = 0;
  const add = (o: IDNumber, world: boolean): void => {
    if (world) {
      totalWorlds += 1;
      totalPop += getPopulation(o);
      totalEff += getEfficiency(o);
      totalInd += totalProd(getPopulation(o), getTech(o));
    }
    const ships = getShips(o);
    for (let s = fgt; s <= trn; s++) totalShips[s] += ships[s];
  };
  for (let i = 1; i <= G.noOfPlanets; i++) if (G.setOfPlanetsOf[player].has(i)) add(id(Pln, i), true);
  for (let i = 1; i <= MaxNoOfStarbases; i++) if (G.setOfStarbasesOf[player].has(i)) add(id(Base, i), true);
  const fleets = inter(G.setOfFleetsOf[player], G.setOfActiveFleets);
  for (let i = 1; i <= MaxNoOfFleets; i++) if (fleets.has(i)) add(id(Flt, i), false);

  const { tech, techSet } = getEmpireTechnology(player);
  // PORT-GUARD: Pred(Tech) of the lowest level does not exist; treat it as the empty set.
  const below = tech > 0 ? TechDev[tech - 1] : new Set<TechnologyTypes>();
  const tempTechSet = diff(techSet, below);
  const newTechs: TechnologyTypes[] = [];
  for (let t = LAM; t <= ter; t++) if (tempTechSet.has(t)) newTechs.push(t);
  return {
    totalWorlds, totalPop,
    avrgEff: totalWorlds > 0 ? round(totalEff / totalWorlds) : 0,
    avrgInd: totalWorlds > 0 ? round(totalInd / totalWorlds) : 0,
    tech, newTechs, totalShips, age: empireAge(player) + 1,
  };
}

/** PROLOG.PAS EmpireStatus as the original text report. */
export function empireStatusReport(player: Empire): string[] {
  const { totalWorlds, totalPop, avrgEff, avrgInd, tech, newTechs, totalShips, age } = empireStatus(player);
  const foundStr = `${age}${ordinalString(age)}`;

  const out: string[] = [];
  out.push(`${empireName(player)} Empire Status Report      ${G.year}`);
  out.push('');
  out.push(`In the year of our Lord ${G.year}, the ${foundStr} year of your reign, the empire of`);
  out.push(
    `${empireName(player)} consists of ${totalWorlds} world${totalWorlds > 1 ? 's' : ''} with a total population of ${(totalPop / 100).toFixed(1).padStart(5)} billion.`,
  );
  out.push(`The average industrial production is ${avrgInd} and the average efficiency is ${avrgEff}%.`);
  out.push('');
  if (newTechs.length === 0) {
    out.push(`None of the potential technologies of the ${TechN[tech]} level have been`);
    out.push('developed.');
  } else {
    out.push('The empire has mastered the following technologies:');
    let line = '';
    for (const t of newTechs) {
      const s = '     ' + TechnologyName[t];
      if (1 + line.length + s.length >= 77) {
        out.push(line);
        line = '';
      }
      line += s;
    }
    out.push(line);
  }
  out.push('');
  out.push('The military force of the empire consists of the following:');
  out.push('');
  for (let s = fgt; s <= trn; s++) out.push(`${ThingNames[s].padStart(24)}: ${totalShips[s].toFixed(0).padStart(6)}`);
  return out;
}
