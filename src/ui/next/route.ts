/**
 * The route builder: set up a recurring cargo run for a fleet by choosing stops
 * and what to load and unload at each. It writes ordinary fleet orders (see
 * routeplan.ts), so the engine runs the route exactly as it runs typed orders.
 */
import { G } from '../../engine/state';
import {
  IDNumber, id, Pln, Base, FReady, ResourceTypes, men, nnj, amb, che, met, sup, tri, fgt, trn, jtn,
  MaxNoOfStarbases, OrderStructure,
} from '../../engine/types';
import { CargoSpace, FltMovementRate, ThingNames, TrnAdj } from '../../engine/datacnst';
import { distance, fuelCapacity, fuelConsumption, sameID } from '../../engine/misc';
import {
  getCoord, getShips, getCargo, getFleetStatus, objectName, myLord, typeOfFleet,
} from '../../engine/primintr';
import {
  disposeOrders, fleetNextStatement, getFleetCode, initializeOrders, numberOfCommands, setFleetCode,
  setFleetNextStatement,
} from '../../engine/orders';
import type { UIContext } from '../ctx';
import { h, clear } from '../dom';
import { choose, openDialog, confirm } from '../dialogs';
import { cap, segmented } from './kit';
import { ALL, Route, RouteAction, RouteStop, ordersToRoute, routeLength, routeStartStatement, routeToOrders } from './routeplan';
import './route.css';

const CARGO: ResourceTypes[] = [met, che, sup, tri, amb, men, nnj];

/** Short everyday words for cargo (the engine's names carry units: "megatons of metals"). */
const CargoWord: Record<number, string> = {
  [met]: 'metals', [che]: 'chemicals', [sup]: 'supplies', [tri]: 'trillum', [amb]: 'ambrosia',
  [men]: 'legions', [nnj]: 'ninja legions',
};
function word(res: ResourceTypes): string {
  return CargoWord[res] ?? ThingNames[res] ?? 'cargo';
}

function title(ui: UIContext, o: IDNumber): string {
  const short = objectName(ui.player, o, false);
  return cap(/^-?\d+,-?\d+$/.test(short.trim()) ? objectName(ui.player, o, true) : short);
}

function ownWorlds(ui: UIContext): IDNumber[] {
  const out: IDNumber[] = [];
  for (let i = 1; i <= G.noOfPlanets; i++) if (G.setOfPlanetsOf[ui.player].has(i)) out.push(id(Pln, i));
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[ui.player].has(i) && G.setOfActiveStarbases.has(i)) out.push(id(Base, i));
  }
  return out;
}

function actionText(a: RouteAction): string {
  const what = word(a.res);
  if (a.amount > 0) return a.amount >= ALL ? `Load as much as the hold takes: ${what}` : `Load ${a.amount} ${what}`;
  return -a.amount >= ALL ? `Unload all ${what}` : `Unload ${-a.amount} ${what}`;
}

/** One line describing a route, e.g. "Mines → Capital, repeating". */
export function routeSummary(ui: UIContext, route: Route): string {
  const names = route.stops.map((s) => title(ui, s.at));
  return names.join(' → ') + (route.repeat ? ', repeating' : '');
}

/** The route a fleet is on, or null if it has no orders or hand-written ones. */
export function fleetRoute(fltID: IDNumber): Route | null {
  if (fleetNextStatement(fltID) === 0) return null;
  return ordersToRoute(getFleetCode(fltID));
}

async function addAction(stopName: string): Promise<RouteAction | null> {
  const dir = segmented({ label: 'At this stop', options: ['Load onto the fleet', 'Unload from the fleet'], value: 0 });
  const what = h('select', { id: 'route-res' }, CARGO.map((r) => h('option', { value: String(r) }, cap(word(r)))));
  const all = h('input', { type: 'checkbox', id: 'route-all', checked: true });
  const amount = h('input', { type: 'number', class: 'num-input', id: 'route-amount', min: 1, max: ALL, value: '500', disabled: true, inputMode: 'numeric' });
  const allLabel = h('span', null, 'As much as fits');
  all.addEventListener('change', () => { amount.disabled = all.checked; });
  const sync = (): void => { allLabel.textContent = dir.get() === 0 ? 'As much as fits' : 'Everything aboard'; };
  dir.el.addEventListener('change', sync);
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  const ok = await openDialog<boolean>({
    title: `Cargo at ${stopName}`,
    width: 'min(96vw, 30rem)',
    body: h('div', { class: 'rt-add' },
      dir.el,
      h('label', { class: 'dlg-question', for: 'route-res' }, 'What', what),
      h('label', { class: 'nx-toggle', for: 'route-all' }, all, allLabel),
      h('label', { class: 'dlg-question', for: 'route-amount' }, 'Or an exact amount each visit', amount),
      h('p', { class: 'nx-sub' }, 'If the world has less than this, or the hold is full, the fleet takes or leaves what it can and carries on.'),
      err),
    buttons: [
      {
        label: 'Add', kind: 'primary',
        action: () => {
          if (!all.checked) {
            const n = Math.trunc(Number(amount.value));
            if (!Number.isFinite(n) || n < 1 || n > ALL) { err.textContent = `Enter an amount from 1 to ${ALL}.`; return undefined; }
          }
          return true;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => false },
    ],
  });
  if (!ok) return null;
  const n = all.checked ? ALL : Math.trunc(Number(amount.value));
  return { res: Number(what.value) as ResourceTypes, amount: dir.get() === 0 ? n : -n };
}

/** Fleet > Route: build, change or cancel a fleet's recurring route. */
export async function routeCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');
  const fleetName = title(ui, fltID);
  const hadOrders = fleetNextStatement(fltID) !== 0;
  const oldCode: OrderStructure = hadOrders ? getFleetCode(fltID) : initializeOrders();
  const existing = hadOrders ? ordersToRoute(oldCode) : null;
  if (hadOrders && !existing) {
    const go = await confirm([
      `${fleetName} has orders that were written by hand and cannot be shown as a route.`,
      'Setting up a route will replace them.',
    ], { title: 'Route', ok: 'Replace them', cancel: 'Keep the orders' });
    if (!go) return;
  }
  const route: Route = existing ? { repeat: existing.repeat, stops: existing.stops.map((s) => ({ ...s, actions: s.actions.map((a) => ({ ...a })) })) }
    : { stops: [], repeat: true };

  const worlds = ownWorlds(ui);
  const sh = getShips(fltID);
  const cr = getCargo(fltID);
  const hold = sh[trn] + sh[jtn] * TrnAdj[jtn];
  const speed = FltMovementRate[typeOfFleet(fltID)] || 1;
  const tankYears = Math.floor(fuelCapacity(sh) / Math.max(1, fuelConsumption(sh, cr)));

  const list = h('div', { class: 'rt-stops' });
  const foot = h('div', { class: 'rt-foot' });
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  const repeatBox = h('input', { type: 'checkbox', id: 'route-repeat', checked: route.repeat, onchange: () => { route.repeat = repeatBox.checked; paint(); } });

  const pickWorld = async (from: IDNumber | null): Promise<IDNumber | null> => {
    const origin = getCoord(from ?? fltID);
    const sorted = worlds.filter((w) => !from || !sameID(w, from)).sort((a, b) => distance(origin, getCoord(a)) - distance(origin, getCoord(b)));
    if (!sorted.length) return null;
    const c = await choose('Add a stop', sorted.map((w) => {
      const d = distance(origin, getCoord(w));
      return { label: title(ui, w), detail: d === 0 ? 'here' : `${d} sector${d === 1 ? '' : 's'} away` };
    }), { intro: 'Routes stop at your own worlds and starbases, where the fleet can load and unload.', width: 'min(96vw, 32rem)' });
    return c === null ? null : sorted[c];
  };

  function paint(): void {
    clear(list);
    route.stops.forEach((stop, i) => {
      const prev = i > 0 ? route.stops[i - 1] : route.repeat && route.stops.length > 1 ? route.stops[route.stops.length - 1] : null;
      const legs = prev ? distance(getCoord(prev.at), getCoord(stop.at)) : distance(getCoord(fltID), getCoord(stop.at));
      const years = Math.max(legs > 0 ? 1 : 0, Math.ceil(legs / speed));
      const acts = h('ul', { class: 'rt-acts' });
      stop.actions.forEach((a, k) => {
        acts.appendChild(h('li', null,
          h('span', { class: a.amount > 0 ? 'rt-load' : 'rt-unload', 'aria-hidden': 'true' }, a.amount > 0 ? '▲' : '▼'),
          h('span', null, actionText(a)),
          h('button', { type: 'button', class: 'mini', 'aria-label': `Remove: ${actionText(a)}`, onclick: () => { stop.actions.splice(k, 1); paint(); } }, '✕')));
      });
      if (!stop.actions.length) acts.appendChild(h('li', { class: 'dim' }, stop.refuel ? 'Refuel only' : 'Pass through — nothing happens here'));
      const refuel = h('input', { type: 'checkbox', checked: stop.refuel || stop.actions.length > 0, disabled: stop.actions.length > 0,
        onchange: () => { stop.refuel = refuel.checked; paint(); } });
      list.appendChild(h('div', { class: 'nx-card rt-stop' },
        h('div', { class: 'rt-stop-head' },
          h('div', null, h('span', { class: 'rt-num' }, String(i + 1)), h('strong', null, title(ui, stop.at))),
          h('span', { class: 'nx-sub' }, legs === 0 ? (i === 0 ? 'the fleet is here' : 'same sector') : `${legs} sector${legs === 1 ? '' : 's'} · about ${years} year${years === 1 ? '' : 's'}`)),
        acts,
        h('label', { class: 'nx-toggle rt-refuel' }, refuel, stop.actions.length ? 'Refuels here (always, where cargo moves)' : 'Top up fuel here'),
        h('div', { class: 'nx-actions' },
          h('button', { type: 'button', class: 'nx-act', onclick: async () => {
            const a = await addAction(title(ui, stop.at));
            if (a) { stop.actions.push(a); stop.refuel = true; paint(); }
          } }, '+ Load or unload'),
          i > 0 ? h('button', { type: 'button', class: 'nx-act', 'aria-label': `Move stop ${i + 1} earlier`, onclick: () => { route.stops.splice(i - 1, 0, route.stops.splice(i, 1)[0]); paint(); } }, '↑') : null,
          h('button', { type: 'button', class: 'nx-act', 'aria-label': `Remove stop ${i + 1}`, onclick: () => { route.stops.splice(i, 1); paint(); } }, 'Remove stop'))));
    });
    list.appendChild(h('button', { type: 'button', class: 'nx-act primary rt-addstop', disabled: worlds.length === 0, onclick: async () => {
      const w = await pickWorld(route.stops.length ? route.stops[route.stops.length - 1].at : null);
      if (w) { route.stops.push({ at: w, actions: [], refuel: true } as RouteStop); paint(); }
    } }, route.stops.length ? '+ Add another stop' : '+ Add the first stop'));

    clear(foot);
    const len = routeLength(route);
    const loopYears = Math.max(route.stops.length > 1 ? route.stops.length : 0, Math.ceil(len / speed));
    const lines: string[] = [];
    if (route.stops.length > 1) lines.push(`${route.repeat ? 'One circuit' : 'The trip'} is ${len} sector${len === 1 ? '' : 's'}: about ${loopYears} year${loopYears === 1 ? '' : 's'} for this fleet.`);
    lines.push(hold > 0 ? `The hold takes ${hold.toFixed(hold % 1 ? 1 : 0)} transport loads (for example ${Math.floor(hold * CargoSpace[met])} metals).` : 'This fleet has no transports, so it cannot carry cargo.');
    lines.push(`A full tank lasts about ${tankYears} year${tankYears === 1 ? '' : 's'}; the fleet refuels at stops marked for it, if the world has trillum.`);
    for (const l of lines) foot.appendChild(h('p', { class: 'nx-sub' }, l));
    err.textContent = '';
  }
  paint();

  type Result = 'set' | 'clear' | 'cancel';
  const res = await openDialog<Result>({
    title: `Route for ${fleetName}`,
    width: 'min(96vw, 36rem)',
    body: h('div', { class: 'rt' },
      h('p', { class: 'nx-sub' }, 'The fleet visits the stops in order. Each time it arrives it unloads, loads and refuels as set here, then moves on by itself.'),
      list,
      h('label', { class: 'nx-toggle', for: 'route-repeat' }, repeatBox, 'Repeat: after the last stop, go back to the first and start again'),
      h('div', { class: 'nx-deploy-foot' }, foot, err)),
    buttons: [
      {
        label: 'Set route', kind: 'primary',
        action: () => {
          if (route.stops.length === 0) { err.textContent = 'Add at least one stop.'; return undefined; }
          if (route.repeat && route.stops.length < 2) { err.textContent = 'A repeating route needs at least two stops.'; return undefined; }
          for (let i = 1; i < route.stops.length; i++) {
            if (sameID(route.stops[i].at, route.stops[i - 1].at)) { err.textContent = `Stops ${i} and ${i + 1} are the same place.`; return undefined; }
          }
          return 'set';
        },
      },
      ...(existing ? [{ label: 'Cancel the route', action: (): Result => 'clear' }] : []),
      { label: 'Close', kind: 'cancel' as const, action: (): Result => 'cancel' },
    ],
  });

  if (res === 'set') {
    const code = routeToOrders(route);
    disposeOrders(oldCode);
    setFleetCode(fltID, code);
    setFleetNextStatement(fltID, routeStartStatement(route, getCoord(fltID), getFleetStatus(fltID) === FReady));
    ui.message(`Route set for ${fleetName}, ${myLord(player)}: ${routeSummary(ui, route)}. It starts when the year ends.`);
  } else if (res === 'clear') {
    disposeOrders(oldCode);
    setFleetCode(fltID, oldCode);
    setFleetNextStatement(fltID, 0);
    ui.message(`${fleetName} no longer follows a route, ${myLord(player)}.`);
  }
  void numberOfCommands;
  void fgt;
  ui.refresh();
}
