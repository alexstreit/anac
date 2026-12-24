/**
 * Logistics figures: what each world of the player makes, uses and lacks of the five stockpiled
 * goods, and which transport fleets are moving them about. Not in the original game.
 *
 * Read-only: everything here is worked out from the game state with the engine's own yearly
 * update (forecastWorld), so the numbers agree with the world report.
 */
import { G } from '../../engine/state';
import {
  Empire, IDNumber, ResourceTypes, IndusTypes, id, Pln, Base, Flt, MaxNoOfStarbases, MaxNoOfFleets, MaxResources,
  amb, che, met, sup, tri, trn, jtn, CheInd, MinInd, SupInd, TriInd,
  AgrTyp, CheTyp, MinTyp, RawTyp, RawSTyp, RsrTyp, TriTyp,
} from '../../engine/types';
import { CargoSpace, FltMovementRate, ISSP, TrnAdj } from '../../engine/datacnst';
import { distance, sameID, sameXY } from '../../engine/misc';
import {
  getCargo, getCoord, getISSP, getObject, getShips, getStatus, getType, typeOfFleet,
} from '../../engine/primintr';
import { estimatedDateOfArrival } from '../../engine/intrface';
import { getFleetDestination } from '../../engine/fleet';
import { forecastWorld } from '../../engine/update';
import { ALL, Route, routeLength } from './routeplan';
import { fleetRoute } from './route';

/** The goods of the matrix, in column order. */
export const GOODS: ResourceTypes[] = [che, met, sup, tri, amb];
export const GoodName: Record<number, string> = {
  [che]: 'Chemicals', [met]: 'Metals', [sup]: 'Supplies', [tri]: 'Trillum', [amb]: 'Ambrosia',
};
export const GoodShort: Record<number, string> = { [che]: 'Che', [met]: 'Met', [sup]: 'Sup', [tri]: 'Tri', [amb]: 'Amb' };

export type CellState = 'short' | 'out' | 'down' | 'flat' | 'up';
export const StateRank: Record<CellState, number> = { short: 0, out: 1, down: 2, flat: 3, up: 4 };

export interface Cell {
  res: ResourceTypes;
  stock: number;
  /** produced in the coming year */
  made: number;
  /** used up in the coming year, with the stock the world has */
  used: number;
  /** what it would use if nothing ran short */
  wanted: number;
  /** wanted but not there: what the world goes without */
  short: number;
  /** change of the stock in the coming year, before any deliveries */
  net: number;
  /** yearly average the supply runs deliver here (positive) or collect (negative) */
  run: number;
  /** net and run together */
  change: number;
  /** the store is at its limit: what is made beyond what is used is lost */
  full: boolean;
  /** years the stock lasts at this rate; null when it is not falling */
  years: number | null;
  state: CellState;
  /** index into the ISSP table when this world's production of the good can be set, else null */
  setting: number | null;
}

export interface WorldRow {
  obj: IDNumber;
  cells: Cell[]; // in GOODS order
}

/** Planets and base complexes of the player. */
export function ownWorlds(player: Empire): IDNumber[] {
  const out: IDNumber[] = [];
  for (let i = 1; i <= G.noOfPlanets; i++) if (G.setOfPlanetsOf[player].has(i)) out.push(id(Pln, i));
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[player].has(i) && G.setOfActiveStarbases.has(i)) out.push(id(Base, i));
  }
  return out;
}

/** The industry whose self-sufficiency setting governs a good (ambrosia has none). */
export function settingIndustry(res: ResourceTypes): IndusTypes | null {
  return res === che ? CheInd : res === met ? MinInd : res === sup ? SupInd : res === tri ? TriInd : null;
}

/**
 * Whether the self-sufficiency setting of this good does anything on this world
 * (see GetIndustrialDistribution): starbases have none; a farming world always
 * farms flat out; worlds designated for raw materials split their industry by
 * designation, whatever the settings of chemicals, metals and trillum say.
 */
export function canSet(obj: IDNumber, res: ResourceTypes): boolean {
  if (obj.objTyp !== Pln || settingIndustry(res) === null) return false;
  const typ = getType(obj);
  if (res === sup) return typ !== AgrTyp;
  return !(typ === AgrTyp || typ === CheTyp || typ === MinTyp || typ === RawTyp || typ === RawSTyp || (typ >= RsrTyp && typ <= TriTyp));
}

export function settingPercent(setting: number): number {
  return Math.round(ISSP[setting] * 100);
}

function stateOf(short: number, change: number, years: number | null): CellState {
  if (short > 0) return 'short';
  if (years !== null && years <= 2) return 'out';
  // (A stock that lasts more than a century is not a concern: much else will change first.)
  if (change < 0) return years !== null && years > 99 ? 'flat' : 'down';
  if (change > 0) return 'up';
  return 'flat';
}

/** The row of one world. `runs`: yearly deliveries by world and good, from runTotals(). */
export function worldRow(obj: IDNumber, runs: Map<string, number> = new Map()): WorldRow {
  const now = forecastWorld(obj);
  const plenty = forecastWorld(obj, { plenty: true });
  const stock = getCargo(obj);
  const cells = GOODS.map((res): Cell => {
    const made = now ? now.made[res] : 0;
    const used = now ? now.used[res] : 0;
    const net = now ? now.cargo[res] - stock[res] : 0;
    const wanted = Math.max(used, plenty ? plenty.used[res] : 0);
    const run = Math.round(runs.get(runKey(obj, res)) ?? 0);
    // Going without: it wants more than it used, and what is left over could not have covered it.
    const left = now ? now.cargo[res] : stock[res];
    let short = wanted - used > left ? wanted - used - left : 0;
    short = Math.max(0, short - Math.max(0, run));
    // At the storage limit the stock cannot grow: show what the world could give away instead.
    const full = !!now && stock[res] + made - used > MaxResources;
    const change = (full ? made - used : net) + run;
    const years = change < 0 && stock[res] > 0 ? Math.max(1, Math.floor(stock[res] / -change)) : null;
    const ind = settingIndustry(res);
    return {
      res, stock: stock[res], made, used, wanted, short, net, run, change, full, years,
      state: stateOf(short, change, years),
      setting: ind !== null && canSet(obj, res) ? getISSP(obj, ind) : null,
    };
  });
  return { obj, cells };
}

/** What the world will make of each good once its industry has finished adjusting to the settings. */
export function settledMade(obj: IDNumber): { made: number[]; indus: number[] } | null {
  const f = forecastWorld(obj, { settled: true });
  return f ? { made: f.made, indus: f.indus } : null;
}

/* ==================================================================== RUNS */

export interface RunFlow {
  at: IDNumber;
  res: ResourceTypes;
  /** per circuit: positive = delivered to the world, negative = collected from it */
  amount: number;
}

export interface Run {
  fleet: IDNumber;
  route: Route | null;
  /** years for one circuit of a repeating route (0 for a single delivery) */
  circuit: number;
  flows: RunFlow[];
  /** where it is heading now and when it gets there (null: it is not moving) */
  next: { at: IDNumber | null; years: number } | null;
  /** transport loads the fleet can carry */
  hold: number;
  aboard: number[];
}

function runKey(obj: IDNumber, res: ResourceTypes): string {
  return `${obj.objTyp}:${obj.index}:${res}`;
}

function isGood(res: ResourceTypes): boolean {
  return GOODS.includes(res);
}

/** Go round a route twice with an empty hold and note what moves on the second circuit. */
function routeFlows(route: Route, hold: number): RunFlow[] {
  const aboard = new Map<ResourceTypes, number>();
  const space = (): number => {
    let free = hold;
    for (const [r, n] of aboard) free -= n / CargoSpace[r];
    return free;
  };
  const flows: RunFlow[] = [];
  for (let lap = 0; lap < 2; lap++) {
    for (const stop of route.stops) {
      const unload = stop.actions.filter((a) => a.amount < 0);
      const load = stop.actions.filter((a) => a.amount > 0);
      for (const a of unload) {
        const n = Math.min(-a.amount, aboard.get(a.res) ?? 0);
        aboard.set(a.res, (aboard.get(a.res) ?? 0) - n);
        if (lap === 1 && n > 0 && isGood(a.res)) flows.push({ at: stop.at, res: a.res, amount: n });
      }
      for (const a of load) {
        const n = Math.max(0, Math.min(a.amount, Math.floor(space() * CargoSpace[a.res])));
        aboard.set(a.res, (aboard.get(a.res) ?? 0) + n);
        if (lap === 1 && n > 0 && isGood(a.res)) flows.push({ at: stop.at, res: a.res, amount: -n });
      }
    }
    if (!route.repeat) break;
  }
  return flows;
}

/** Years a fleet of this speed takes for one circuit of a route (a year at least for every stop). */
export function circuitYears(route: Route, speed: number): number {
  return Math.max(route.stops.length > 1 ? route.stops.length : 1, Math.ceil(routeLength(route) / Math.max(1, speed)));
}

/**
 * The player's fleets that carry goods between their own worlds: every fleet on a
 * route that moves goods, and every other fleet with goods aboard that is heading
 * for one of the player's worlds.
 */
export function supplyRuns(player: Empire): Run[] {
  const out: Run[] = [];
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (!G.setOfActiveFleets.has(i) || !G.setOfFleetsOf[player].has(i)) continue;
    const fleet = id(Flt, i);
    const sh = getShips(fleet);
    const cr = getCargo(fleet);
    const hold = sh[trn] + sh[jtn] * TrnAdj[jtn];
    const here = getCoord(fleet);
    const dest = getFleetDestination(fleet);
    const moving = !sameXY(dest, here);
    const destObj = getObject(dest);
    const destWorld = (destObj.objTyp === Pln || destObj.objTyp === Base) && getStatus(destObj) === player ? destObj : null;
    const next = moving ? { at: destWorld, years: Math.max(1, estimatedDateOfArrival(fleet)) } : null;
    const route = fleetRoute(fleet);
    if (route && route.repeat) {
      const flows = routeFlows(route, hold);
      if (!flows.length) continue;
      out.push({ fleet, route, circuit: circuitYears(route, FltMovementRate[typeOfFleet(fleet)] || 1), flows, next, hold, aboard: cr.slice() });
    } else if (moving && destWorld && GOODS.some((r) => cr[r] > 0)) {
      // One delivery: what is aboard, to where it is going.
      const flows = GOODS.filter((r) => cr[r] > 0).map((r): RunFlow => ({ at: destWorld, res: r, amount: cr[r] }));
      out.push({ fleet, route, circuit: 0, flows, next, hold, aboard: cr.slice() });
    }
  }
  return out.sort((a, b) => (a.next?.years ?? 99) - (b.next?.years ?? 99));
}

/** Yearly average delivered to (positive) or collected from (negative) each world, by runKey. Repeating runs only. */
export function runTotals(runs: Run[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of runs) {
    if (!r.circuit) continue;
    for (const f of r.flows) m.set(runKey(f.at, f.res), (m.get(runKey(f.at, f.res)) ?? 0) + f.amount / r.circuit);
  }
  return m;
}

/** The runs that load or unload this good at this world. */
export function runsAt(runs: Run[], obj: IDNumber, res: ResourceTypes): Run[] {
  return runs.filter((r) => r.flows.some((f) => f.res === res && sameID(f.at, obj)));
}

/* ================================================================ SUPPLIERS */

export interface Supplier {
  obj: IDNumber;
  sectors: number;
  /** yearly surplus after what runs already collect */
  spare: number;
  stock: number;
  /** transports and jumptransports standing at the world */
  transports: number;
  jumpTransports: number;
}

/** Worlds that have this good to spare, nearest first. */
export function suppliers(rows: WorldRow[], to: IDNumber, res: ResourceTypes, need = 0): Supplier[] {
  const gi = GOODS.indexOf(res);
  const toXY = getCoord(to);
  const out: Supplier[] = [];
  for (const row of rows) {
    if (sameID(row.obj, to)) continue;
    const c = row.cells[gi];
    if (c.change <= 0 && c.stock < 200) continue;
    if (c.state === 'short' || c.state === 'out') continue;
    const sh = getShips(row.obj);
    out.push({ obj: row.obj, sectors: distance(toXY, getCoord(row.obj)), spare: Math.max(0, c.change), stock: c.stock, transports: sh[trn], jumpTransports: sh[jtn] });
  }
  // First the worlds whose yearly surplus covers the need, then the rest; nearest first in both.
  const rank = (x: Supplier): number => (x.spare > 0 && x.spare >= need ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || a.sectors - b.sectors || b.spare - a.spare);
}

/** Transport loads needed to carry this much of a good. */
export function loadsFor(res: ResourceTypes, amount: number): number {
  return Math.ceil(amount / CargoSpace[res]);
}

export { ALL };
