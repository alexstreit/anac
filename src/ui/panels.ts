/**
 * What the list views of the game screen show: which worlds, fleets, news items, empires and names
 * the player is told about, in which order, and the commands offered for a selected object.
 * Drawing them is the business of src/ui/next/ (nextscreen.ts, views.ts).
 *
 * Replaces the data side of the original's status windows: STAWIND.PAS (F3 worlds status),
 * FLTWIND.PAS (F5 fleets), NWSWIND.PAS (F7 news), EMPWIND.PAS (F8 empires) and NMSWIND.PAS
 * (F9 names). WHAT each window lists, in which order, and how much of a foreign empire is revealed
 * are game rules: the Initialize*DataArray procedures and GetEmpireStatusLine of INTRFACE.PAS are
 * reproduced here.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import type { CommandName, CommandParams, UIContext } from './ctx';
import { renderEmpiresView, renderNamesView, renderNewsView } from './next/views';
import { G } from '../engine/state';
import {
  Empire, IDNumber, Location, NameRecord, NewsRecord, XYCoord,
  EmptyQuadrant, Limbo, MaxNoOfFleets, MaxNoOfStarbases, id,
  Empire1, Empire8,
  LAM, fgt, ssp, trn, tri, cmm, frt, cmp, ter,
  CapTyp, TerTyp, ArtCls, TerCls, WrpTchLvl,
  Void, Con, Pln, Base, Gate, Flt, DestFlt,
} from '../engine/types';
import { round } from '../engine/int';
import { inGalaxy, sameID, sameXY, totalProd } from '../engine/misc';
import { TechDev, TechnologyName } from '../engine/datacnst';
import {
  LongFormat,
  empireActive, empireAge, getBaseType, getCapital, getCargo, getClass, getCoord, getCoordName, getDefns,
  getEfficiency, getEmpireTechnology, getFleetName, getFleets, getName, getObject, getPopulation, getShips,
  getStatus, getTech, getType, known, relativeX, relativeY, scouted,
} from '../engine/primintr';
import { getEmpireStatus, getNewsLine } from '../engine/intrface';
import { fleetNextStatement } from '../engine/orders';
import { ConsLack, Lack, LocalNews, getNewsList } from '../engine/news';

export interface PanelDef {
  id: string;
  title: string;
  key?: string;
  wide?: boolean;
  badge?(ui: UIContext): string;
  render(ui: UIContext, el: HTMLElement): void;
}

/* ================================================================== helpers */

/** Runs `f`; on an exception returns `fallback` (one bad row must not blank a panel). */
function safe<T>(f: () => T, fallback: T): T {
  try {
    return f();
  } catch (e) {
    console.error(e);
    return fallback;
  }
}

/** Pascal `Str(n/divisor:w:1)` without the padding (rounds halves away from zero; n >= 0). */
export function tenths(n: number, divisor: number): string {
  const t = Math.floor((n * 10) / divisor + 0.5);
  return `${Math.floor(t / 10)}.${t % 10}`;
}

/** STRG.PAS OrdinalString. */
function ordinalString(num: number): string {
  const ultim = num % 10;
  const penultim = Math.floor((num % 100) / 10);
  if (penultim === 1 || ultim > 3 || ultim === 0) return 'th';
  if (ultim === 3) return 'rd';
  if (ultim === 2) return 'nd';
  return 'st';
}

/**
 * QSORT.PAS QuickSortD: sorts elements first..last (1-based) of `a` in descending order of `key`.
 * Translated statement by statement because the sort is not stable: the order of equal keys in
 * the status windows is whatever this exact algorithm leaves behind.
 */
function quickSortD<T extends { key: number }>(a: T[], first: number, last: number): void {
  const sortD = (lo: number, hi: number): void => {
    let i = lo;
    let j = hi;
    const x = a[Math.floor((lo + hi) / 2)].key;
    do {
      while (a[i].key > x) i++;
      while (x > a[j].key) j--;
      if (i <= j) {
        const y = a[i];
        a[i] = a[j];
        a[j] = y;
        i++;
        j--;
      }
    } while (i <= j);
    if (lo < j) sortD(lo, j);
    if (i < hi) sortD(i, hi);
  };
  sortD(first - 1, last - 1);
}

/** The TempList / ListMark / SortSection machinery shared by STAWIND and FLTWIND. */
class SectionList {
  readonly list: { key: number; id: IDNumber }[] = [];
  private listMark = 1;

  add(key: number, idn: IDNumber): void {
    this.list.push({ key, id: idn });
  }

  sortSection(): void {
    const listIndex = this.list.length;
    if (listIndex > this.listMark) quickSortD(this.list, this.listMark, listIndex);
    this.listMark = listIndex + 1;
  }
}

/** Objects the player can refer to in a sector (same rule as the map: MAPWIND.PAS GetMapObject). */
export function objectsAt(player: Empire, s: XYCoord): IDNumber[] {
  const out: IDNumber[] = [];
  const obj = getObject(s);
  if ((obj.objTyp === Pln || obj.objTyp === Base || obj.objTyp === Gate || obj.objTyp === Con) && known(player, obj)) out.push(obj);
  const fleets = getFleets(s);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (!fleets.has(i)) continue;
    const f = id(Flt, i);
    if (known(player, f) || scouted(player, f)) out.push(f);
  }
  return out;
}

export function coordText(s: XYCoord): string {
  return `${relativeX(s.x)},${relativeY(s.y)}`;
}

/* ================================================================== WORLDS */

/**
 * STAWIND.PAS InitializeStatusDataArray: the capital; then the player's other planets and
 * starbases; then the foreign planets and active starbases the player has SCOUTED. Each of the
 * two sections is sorted (QuickSortD) on the first word of its ElementRecord
 * `(Pop: Byte = Hi(population); Tech: TechLevel)`, i.e. on technology level, then population DIV 256.
 */
export function worldList(player: Empire): IDNumber[] {
  const capID = getCapital(player);
  const data: IDNumber[] = [capID];
  const temp = new SectionList();
  const add = (idn: IDNumber): void => {
    temp.add(getTech(idn) * 256 + ((getPopulation(idn) >> 8) & 0xff), idn);
  };

  for (let index = 1; index <= G.noOfPlanets; index++) {
    const idn = id(Pln, index);
    if (G.setOfPlanetsOf[player].has(index) && !sameID(idn, capID)) add(idn);
  }
  for (let index = 1; index <= MaxNoOfStarbases; index++) {
    const idn = id(Base, index);
    if (G.setOfStarbasesOf[player].has(index) && !sameID(idn, capID)) add(idn);
  }
  temp.sortSection();

  for (let index = 1; index <= G.noOfPlanets; index++) {
    const idn = id(Pln, index);
    if (!G.setOfPlanetsOf[player].has(index) && scouted(player, idn)) add(idn);
  }
  for (let index = 1; index <= MaxNoOfStarbases; index++) {
    const idn = id(Base, index);
    if (G.setOfActiveStarbases.has(index) && !G.setOfStarbasesOf[player].has(index) && scouted(player, idn)) add(idn);
  }
  temp.sortSection();

  for (const e of temp.list) data.push(e.id);
  return data;
}

/* ================================================================== FLEETS */

/**
 * FLTWIND.PAS InitializeFleetDataArray: the player's active fleets; the player's command bases
 * and fortresses; foreign active fleets the player has SCOUTED; foreign active fleets that are
 * not scouted but KNOWN. Each of the four sections is sorted (QuickSortD) on the first word of
 * its ElementRecord, the XYCoord, i.e. on y, then x, descending.
 */
export function fleetList(player: Empire): IDNumber[] {
  const temp = new SectionList();
  const add = (idn: IDNumber): void => {
    const c = getCoord(idn);
    temp.add(c.x + 256 * c.y, idn);
  };
  const isOwn = (i: number): boolean => G.setOfFleetsOf[player].has(i);
  const isEnemy = (i: number): boolean => G.setOfActiveFleets.has(i) && !isOwn(i);

  for (let index = 1; index <= MaxNoOfFleets; index++) {
    if (isOwn(index) && G.setOfActiveFleets.has(index)) add(id(Flt, index));
  }
  temp.sortSection();

  for (let index = 1; index <= MaxNoOfStarbases; index++) {
    const idn = id(Base, index);
    if (G.setOfStarbasesOf[player].has(index)) {
      const bt = getBaseType(idn);
      if (bt === cmm || bt === frt) add(idn);
    }
  }
  temp.sortSection();

  for (let index = 1; index <= MaxNoOfFleets; index++) {
    const idn = id(Flt, index);
    if (isEnemy(index) && scouted(player, idn)) add(idn);
  }
  temp.sortSection();

  for (let index = 1; index <= MaxNoOfFleets; index++) {
    const idn = id(Flt, index);
    if (isEnemy(index) && !scouted(player, idn) && known(player, idn)) add(idn);
  }
  temp.sortSection();

  return temp.list.map((e) => e.id);
}

/* ==================================================================== NEWS */

/**
 * NWSWIND.PAS InitNewsDataArray: first every item whose headline is not in LocalNews, then every
 * item whose headline is, each pass in list order.
 */
export function newsItems(player: Empire): { item: NewsRecord; index: number }[] {
  const list = getNewsList(player);
  const data: { item: NewsRecord; index: number }[] = [];
  list.forEach((item, index) => { if (!LocalNews.has(item.headline)) data.push({ item, index }); });
  list.forEach((item, index) => { if (LocalNews.has(item.headline)) data.push({ item, index }); });
  return data;
}

/**
 * GetNewsLine draws a random number for Lack / ConsLack items (LackArticle picks one of five
 * verbs). The original redrew — and re-rolled — on every repaint; here the wording of such an
 * item is rolled once and remembered, so redrawing a panel does not consume random numbers.
 * This is a display cache, not game state: it is dropped when the player, the year or the news
 * list itself changes. Only the part after the location name is kept, so a name the player
 * gives the place afterwards still shows up.
 */
interface LackCache {
  player: Empire;
  year: number;
  list: NewsRecord[];
  length: number;
  /** by index in the list: the text after the location name, or the whole line. */
  tail: Map<number, { tail: string; whole: boolean }>;
}
let lackCache: LackCache | null = null;

export function newsLine(player: Empire, item: NewsRecord, index: number): string {
  if (item.headline !== Lack && item.headline !== ConsLack) return getNewsLine(player, item);

  const list = getNewsList(player);
  const c = lackCache;
  // The list only grows during a turn; anything else (new turn, loaded game) starts afresh.
  if (!c || c.player !== player || c.year !== G.year || c.list !== list || list.length < c.length) {
    lackCache = { player, year: G.year, list, length: list.length, tail: new Map() };
  } else c.length = list.length;
  const cache = lackCache as LackCache;

  const locN = getName(player, item.loc1, LongFormat);
  let hit = cache.tail.get(index);
  if (!hit) {
    const line = getNewsLine(player, item);
    hit = line.startsWith(locN) ? { tail: line.slice(locN.length), whole: false } : { tail: line, whole: true };
    cache.tail.set(index, hit);
  }
  return hit.whole ? hit.tail : locN + hit.tail;
}

/** Where a news item happened, if it has a place the player can be shown. */
export function newsTarget(player: Empire, where: Location): { xy: XYCoord; id: IDNumber } | null {
  let target: IDNumber = EmptyQuadrant;
  let pos: XYCoord = where.xy;
  const t = where.id.objTyp;
  if (t === Pln || t === Base || t === Gate || t === Con || t === Flt) {
    if (t === Flt && !G.setOfActiveFleets.has(where.id.index)) return sameXY(pos, Limbo) ? null : { xy: pos, id: EmptyQuadrant };
    if (known(player, where.id) || scouted(player, where.id)) target = where.id;
    if (sameXY(pos, Limbo)) pos = getCoord(where.id);
  } else if (t !== Void) {
    if (sameXY(pos, Limbo)) return null;
  }
  if (sameXY(pos, Limbo) || !inGalaxy(pos.x, pos.y)) return null;
  if (sameID(target, EmptyQuadrant)) {
    // a bare sector: show what the player knows to be there
    const here = objectsAt(player, pos);
    if (here.length > 0 && here[0].objTyp !== Flt) target = here[0];
  }
  return { xy: pos, id: target };
}

/* ================================================================== EMPIRE */

/** One line of the empire window: what `player` is told about an empire. */
export interface EmpireReport {
  emp: Empire;
  own: boolean;
  capital: IDNumber;
  /** Technology level of the capital. */
  capTech: number;
  /** Planets and starbases. */
  planets: number;
  /** Ship yard industry, in tenths. */
  sInd: number;
  /** Population in 10 millions. */
  totalPop: number;
  /** Ships by type (fgt..trn), or null when the strengths are not reported ('----'). */
  ships: number[] | null;
}

/**
 * EMPWIND.PAS DrawEmpireWindow + INTRFACE.PAS GetEmpireStatusLine: the player's own empire first,
 * then every other active empire whose capital the player KNOWS; ship strengths are reported only
 * when that capital is SCOUTED. An empire whose report cannot be read is listed as `null` data.
 */
export function empireReports(player: Empire): (EmpireReport | { emp: Empire; failed: true })[] {
  const out: (EmpireReport | { emp: Empire; failed: true })[] = [];
  const line = (emp: Empire, full: boolean): void => {
    try {
      const capital = getCapital(emp);
      const s = getEmpireStatus(emp);
      const ships: number[] = [];
      for (let shpI = fgt; shpI <= trn; shpI++) ships[shpI] = s.totalShips[shpI];
      out.push({
        emp, own: emp === player, capital, capTech: getTech(capital), planets: s.planets, sInd: s.sInd, totalPop: s.totalPop,
        ships: full ? ships : null,
      });
    } catch (e) {
      console.error(e);
      out.push({ emp, failed: true });
    }
  };
  line(player, true);
  for (let empI = Empire1; empI <= Empire8; empI++) {
    const show = safe(() => {
      if (!empireActive(empI)) return null;
      const capID = getCapital(empI);
      if (known(player, capID) && empI !== player) return scouted(player, capID);
      return null;
    }, null);
    if (show !== null) line(empI, show);
  }
  return out;
}

/** The figures of PROLOG.PAS SetUpPlayer.EmpireStatus, the player's yearly summary. */
export interface OwnEmpireStatus {
  /** Years on the throne, counting this one, and its ordinal suffix ('st', 'nd', …). */
  age: number;
  ageSuffix: string;
  worlds: number;
  /** Population in 10 millions. */
  totalPop: number;
  avrgInd: number;
  avrgEff: number;
  tech: number;
  /** Technologies of the empire's own level, and those of earlier levels. */
  mastered: string[];
  older: string[];
  /** Ships by type (fgt..trn) on worlds, bases and active fleets. */
  ships: number[];
}

/** PROLOG.PAS SetUpPlayer.EmpireStatus: the player's own summary, as figures. */
export function ownEmpireStatus(player: Empire): OwnEmpireStatus {
  let totalWorlds = 0;
  let totalPop = 0;
  let totalEff = 0;
  let totalInd = 0;
  const totalShips: number[] = [];
  for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] = 0;

  // add up totals
  const addWorld = (idn: IDNumber): void => {
    totalWorlds = totalWorlds + 1;
    totalPop = totalPop + getPopulation(idn);
    totalEff = totalEff + getEfficiency(idn);
    totalInd = totalInd + totalProd(getPopulation(idn), getTech(idn));
    const ships = getShips(idn);
    for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] += ships[shpI];
  };
  for (let i = 1; i <= G.noOfPlanets; i++) if (G.setOfPlanetsOf[player].has(i)) addWorld(id(Pln, i));
  for (let i = 1; i <= MaxNoOfStarbases; i++) if (G.setOfStarbasesOf[player].has(i)) addWorld(id(Base, i));
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (G.setOfFleetsOf[player].has(i) && G.setOfActiveFleets.has(i)) {
      const ships = getShips(id(Flt, i));
      for (let shpI = fgt; shpI <= trn; shpI++) totalShips[shpI] += ships[shpI];
    }
  }

  // get other data
  const { tech, techSet } = getEmpireTechnology(player);
  let avrgEff = 0;
  let avrgInd = 0;
  if (totalWorlds > 0) {
    avrgEff = round(totalEff / totalWorlds);
    avrgInd = round(totalInd / totalWorlds);
  }
  const age = empireAge(player) + 1;

  // PORT-GUARD: the original indexes TechDev[Pred(Tech)], which is out of range at pre-tech level.
  const below = tech > 0 ? TechDev[tech - 1] : new Set<number>();
  const mastered: string[] = [];
  const older: string[] = [];
  for (let tchI = LAM; tchI <= ter; tchI++) {
    if (!techSet.has(tchI)) continue;
    if (below.has(tchI)) older.push(TechnologyName[tchI]);
    else mastered.push(TechnologyName[tchI]);
  }
  return {
    age, ageSuffix: ordinalString(age), worlds: totalWorlds, totalPop, avrgInd, avrgEff, tech, mastered, older, ships: totalShips,
  };
}

/* =================================================================== NAMES */

/**
 * NMSWIND.PAS InitNamesDataArray: the names of fleets first, then every other name, each pass in
 * list order.
 */
export function nameList(player: Empire): NameRecord[] {
  const names = G.universe.empireData[player].names.filter((n) => n.name !== '');
  return [...names.filter((n) => n.coord.id.objTyp === Flt), ...names.filter((n) => n.coord.id.objTyp !== Flt)];
}

/** NMSWIND.PAS GetNameLine: what the name refers to. */
export function nameRefersTo(player: Empire, n: NameRecord): string {
  if (n.coord.id.objTyp === Flt) return getFleetName(player, n.coord.id);
  if (n.coord.id.objTyp === DestFlt) return '(destroyed)';
  return getCoordName(n.coord.xy);
}

/** What selecting a name shows: the fleet, or the sector (and the known object in it). */
export function nameTarget(player: Empire, n: NameRecord): { xy: XYCoord; id: IDNumber } | null {
  const t = n.coord.id.objTyp;
  if (t === DestFlt) return null;
  if (t === Flt) return G.setOfActiveFleets.has(n.coord.id.index) ? { xy: getCoord(n.coord.id), id: n.coord.id } : null;
  return newsTarget(player, n.coord);
}

/* ==================================================================== INFO */

export interface Action {
  label: string;
  cmd: CommandName;
  pre: CommandParams;
  title?: string;
}

/** Is there a world/base or a scouted other fleet in the fleet's sector (PLAYTURN.PAS NoPlaceToTra)? */
function placeToTransfer(player: Empire, flt: IDNumber): boolean {
  const xy1 = getCoord(flt);
  const obj2 = getObject(xy1);
  if (obj2.objTyp === Pln || obj2.objTyp === Base) return true;
  const fleets = getFleets(xy1);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (i !== flt.index && fleets.has(i) && scouted(player, id(Flt, i))) return true;
  }
  return false;
}

/** PLAYTURN.PAS NoPlaceToRef. */
function placeToRefuel(player: Empire, flt: IDNumber): boolean {
  const xy1 = getCoord(flt);
  const obj2 = getObject(xy1);
  if ((obj2.objTyp === Pln || obj2.objTyp === Base) && getStatus(obj2) === player && getCargo(obj2)[tri] > 0) return true;
  const fleets = getFleets(xy1);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (!fleets.has(i)) continue;
    const f = id(Flt, i);
    if (getStatus(f) === player && getCargo(f)[tri] > 0) return true;
  }
  return false;
}

/** PLAYTURN.PAS NoTarget. */
function hasTarget(player: Empire, flt: IDNumber): boolean {
  const xy1 = getCoord(flt);
  const obj2 = getObject(xy1);
  if (!sameID(obj2, EmptyQuadrant) && getStatus(obj2) !== player) return true;
  const fleets = getFleets(xy1);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (fleets.has(i) && !G.setOfFleetsOf[player].has(i) && scouted(player, id(Flt, i))) return true;
  }
  return false;
}

/** Context actions for the selected object. game.ts validates again and reports errors. */
export function objectActions(player: Empire, obj: IDNumber): Action[] {
  const a: Action[] = [];
  const pre: CommandParams = { obj1: obj };
  const own = getStatus(obj) === player;

  if (obj.objTyp === Flt) {
    if (own && G.setOfActiveFleets.has(obj.index)) {
      a.push({ label: 'Change destination', cmd: 'FDestCom', pre });
      if (safe(() => placeToTransfer(player, obj), true)) {
        a.push({ label: 'Transfer', cmd: 'FTransCom', pre, title: 'Transfer ships and cargo' });
        a.push({ label: 'Abort / join', cmd: 'FAbortCom', pre, title: 'Disband the fleet into the world or fleet here' });
      }
      if (safe(() => placeToRefuel(player, obj), true)) a.push({ label: 'Refuel', cmd: 'FFuelCom', pre });
      a.push({ label: 'Route', cmd: 'RouteCom', pre, title: 'Set up a recurring cargo run between your worlds' });
      a.push({ label: 'Orders', cmd: 'OrderCom', pre, title: 'Write standing orders for the fleet' });
      if (safe(() => fleetNextStatement(obj) !== 0, false)) a.push({ label: 'Cancel orders', cmd: 'CancelOrdCom', pre });
      if (safe(() => hasTarget(player, obj), true)) {
        a.push({ label: 'Attack', cmd: 'AttackCom', pre });
        a.push({ label: 'Auto attack', cmd: 'AutoAttackCom', pre });
      }
      if (safe(() => getShips(obj)[ssp] >= 100, false)) a.push({ label: 'Sweep SRMs', cmd: 'SRMSweepCom', pre });
    }
    a.push({ label: 'Name', cmd: 'NAddCom', pre });
    return a;
  }

  if (obj.objTyp === Pln || obj.objTyp === Base) {
    if (own) {
      a.push({ label: 'Deploy fleet', cmd: 'FLaunchCom', pre: { obj2: obj } });
      a.push({ label: 'Production', cmd: 'ProdInfoCom', pre });
      const typ = getType(obj);
      if (typ !== CapTyp && typ !== TerTyp && !(obj.objTyp === Base && getBaseType(obj) !== cmp)) {
        a.push({ label: 'Designate', cmd: 'DesignateCom', pre, title: 'Change the designation of the world' });
      }
      a.push({ label: 'ISSP', cmd: 'SelfSufCom', pre, title: 'Industrial self-sufficiency percentages' });
      if (safe(() => getDefns(obj)[LAM] > 0, false)) a.push({ label: 'Launch LAMs', cmd: 'LAMCom', pre });
      if (obj.objTyp === Base && safe(() => { const bt = getBaseType(obj); return bt === cmm || bt === frt; }, false)) {
        a.push({ label: 'Move starbase', cmd: 'FDestCom', pre });
      }
      if (obj.objTyp === Pln && safe(() => {
        const cls = getClass(obj);
        return getEmpireTechnology(player).techSet.has(ter) && typ !== CapTyp && cls !== ArtCls && cls !== TerCls && getTech(obj) >= WrpTchLvl;
      }, false)) {
        a.push({ label: 'Terraform', cmd: 'TerraCom', pre });
      }
    } else {
      a.push({ label: 'Probe', cmd: 'ProbeCom', pre: { coord: getCoord(obj) }, title: 'Send a probe to this sector' });
    }
    a.push({ label: 'Name', cmd: 'NAddCom', pre });
    return a;
  }

  if (obj.objTyp === Con && own) a.push({ label: 'Abort construction', cmd: 'CAbortCom', pre });
  if (obj.objTyp === Con || obj.objTyp === Gate) a.push({ label: 'Name', cmd: 'NAddCom', pre });
  return a;
}

/* ================================================================== panels */

/**
 * The list views the shell asks for by id. They are drawn by src/ui/next/views.ts; the map
 * selection, worlds and fleets views are part of the shell itself (src/ui/next/nextscreen.ts).
 */
export const panels: PanelDef[] = [
  {
    id: 'news', title: 'News', key: 'F7',
    badge: (ui) => {
      const n = safe(() => getNewsList(ui.player).length, 0);
      return n > 0 ? String(n) : '';
    },
    render: (ui, el) => renderNewsView(ui, el),
  },
  { id: 'empire', title: 'Empire', key: 'F8', render: (ui, el) => renderEmpiresView(ui, el) },
  { id: 'names', title: 'Names', key: 'F9', render: (ui, el) => renderNamesView(ui, el) },
];
