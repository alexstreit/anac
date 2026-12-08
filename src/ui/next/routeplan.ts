/**
 * Recurring fleet routes, expressed in the game's own fleet orders.
 *
 * A route is a list of stops at the player's worlds or starbases; at each stop
 * the fleet loads and/or unloads cargo. It compiles to exactly the orders a
 * player could type in the orders editor:
 *
 *     DEST <stop 1>      (the fleet goes there; orders resume on arrival)
 *     TRAN -9999 MET     (unload: negative; the engine caps it at what there is)
 *     TRAN 9999 SUP      (load: positive; capped by stock and cargo space)
 *     DEST <stop 2>
 *     ...
 *     REPEAT
 *
 * Engine facts this relies on (FLEET.PAS ExecuteFleetOrders / ExecuteTransCOM):
 *  - A transfer only happens at a world or base of the fleet's own empire.
 *  - Amounts are capped at what is available and what fits, and the fleet carries on.
 *  - Every transfer at a world also tops up the fleet's fuel from that world's
 *    trillum, even a transfer of zero. A stop with nothing to move therefore
 *    gets `TRAN 0 TRI` when "refuel" is wanted.
 */
import {
  CommandRecord, OrderStructure, IDNumber, XYCoord, ResourceTypes, loc, Limbo, NoLocation, NoRes, EmptyQuadrant,
  DestCOM, TransCOM, RepeatCOM, Pln, Base, tri, MaxResources,
} from '../../engine/types';
import { sameID, sameXY, distance } from '../../engine/misc';
import { getCoord, getObject } from '../../engine/primintr';

export const ALL = MaxResources; // "as much as possible": the engine caps it

export interface RouteAction {
  res: ResourceTypes;
  /** positive = load onto the fleet, negative = unload */
  amount: number;
}

export interface RouteStop {
  /** a world or starbase */
  at: IDNumber;
  actions: RouteAction[];
  /** top up fuel here even if nothing is moved */
  refuel: boolean;
}

export interface Route {
  stops: RouteStop[];
  repeat: boolean;
}

/** The orders for a route. */
export function routeToOrders(route: Route): OrderStructure {
  const code: OrderStructure = [];
  const cmd = (c: Partial<CommandRecord>): void => {
    code.push({ typ: DestCOM, loc: NoLocation, res: NoRes, trns: 0, ...c });
  };
  for (const stop of route.stops) {
    cmd({ typ: DestCOM, loc: loc(Limbo, stop.at) });
    // Unload before loading, so the hold is free for what is picked up.
    const unload = stop.actions.filter((a) => a.amount < 0);
    const load = stop.actions.filter((a) => a.amount > 0);
    for (const a of [...unload, ...load]) cmd({ typ: TransCOM, res: a.res, trns: a.amount });
    if (stop.refuel && unload.length + load.length === 0) cmd({ typ: TransCOM, res: tri, trns: 0 });
  }
  if (route.repeat && route.stops.length > 0) cmd({ typ: RepeatCOM });
  return code;
}

function stopObject(l: { xy: XYCoord; id: IDNumber }): IDNumber | null {
  let o = l.id;
  if (sameID(o, EmptyQuadrant) && !sameXY(l.xy, Limbo)) o = getObject(l.xy);
  return o.objTyp === Pln || o.objTyp === Base ? o : null;
}

/**
 * Read orders back as a route. Returns null when the orders contain anything a
 * route cannot express (waits, sweeps, transfers before the first destination,
 * destinations that are not worlds), i.e. they were written by hand.
 */
export function ordersToRoute(code: OrderStructure): Route | null {
  const route: Route = { stops: [], repeat: false };
  let cur: RouteStop | null = null;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c.typ === DestCOM) {
      const o = stopObject(c.loc);
      if (!o) return null;
      cur = { at: o, actions: [], refuel: false };
      route.stops.push(cur);
    } else if (c.typ === TransCOM) {
      if (!cur) return null;
      if (c.trns === 0) cur.refuel = true;
      else cur.actions.push({ res: c.res, amount: c.trns });
    } else if (c.typ === RepeatCOM) {
      if (i !== code.length - 1) return null;
      route.repeat = true;
    } else return null;
  }
  // A stop where cargo moves refuels anyway; show that as "refuel" too.
  for (const s of route.stops) if (s.actions.length) s.refuel = true;
  return route.stops.length ? route : null;
}

/** The sectors of a route, in order. */
export function routePoints(route: Route): XYCoord[] {
  return route.stops.map((s) => getCoord(s.at));
}

/** Sectors travelled in one circuit (or one pass, when not repeating). */
export function routeLength(route: Route): number {
  const pts = routePoints(route);
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += distance(pts[i - 1], pts[i]);
  if (route.repeat && pts.length > 1) d += distance(pts[pts.length - 1], pts[0]);
  return d;
}

/**
 * Which statement the fleet should start from: normally the first, but when it
 * is already sitting at the first stop, skip the "go there" order so that it
 * starts loading at once instead of losing a year.
 */
export function routeStartStatement(route: Route, fleetXY: XYCoord, fleetReady: boolean): number {
  if (fleetReady && route.stops.length && sameXY(getCoord(route.stops[0].at), fleetXY)) return 2;
  return 1;
}
