/**
 * The Stock and Runs pages of the Worlds view: a worlds-by-goods matrix of what
 * each world makes, uses and lacks; the production setting of each good; the
 * transport fleets moving goods about; and a quick way to set up a supply run.
 * Not in the original game. The figures come from logistics.ts.
 */
import './logistics.css';
import {
  IDNumber, ResourceTypes, ShipArray, CargoArray, EmptyQuadrant, Limbo, MaxResources, loc, newResArray, trn, jtn, tri, amb, Base, Pln,
  CapTyp,
} from '../../engine/types';
import { CargoSpace, FltMovementRate, IndusNames, MaxISSP, PrincipalIndustry, TrnAdj, TypeName } from '../../engine/datacnst';
import { distance, sameID } from '../../engine/misc';
import {
  addName, getCargo, getCoord, getIndus, getShips, getType, myLord, name2Index, objectName, setISSP,
} from '../../engine/primintr';
import { deployFleet } from '../../engine/fleet';
import { setFleetCode, setFleetNextStatement } from '../../engine/orders';
import type { UIContext } from '../ctx';
import { h, clear } from '../dom';
import { openDialog } from '../dialogs';
import { coordText } from '../panels';
import { cap, segmented, stepperRow } from './kit';
import {
  ALL, Cell, CellState, GOODS, GoodName, GoodShort, Run, StateRank, Supplier, WorldRow, canSet, loadsFor, ownWorlds, runTotals,
  runsAt, settingIndustry, settingPercent, settledMade, suppliers, supplyRuns, worldRow,
} from './logistics';
import { Route, routeToOrders } from './routeplan';
import { routeSummary } from './route';

/** Display choices; not game state. */
let tab: 'all' | ResourceTypes = 'all';
let worstFirst = true;
let sel: { obj: IDNumber; res: ResourceTypes } | null = null;

const NORMAL = 5; // index of 100% in the ISSP table
const StateWord: Record<CellState, string> = { short: 'Short now', out: 'Runs out soon', down: 'Falling', up: 'Surplus', flat: 'Steady' };

const num = (n: number): string => Math.round(n).toLocaleString('en-US');
const signed = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '') + num(Math.abs(n));
/** Beyond a century the count means nothing: industry and population will have changed long before. */
const yearsText = (y: number): string => (y > 99 ? '99+ yr' : `${y} yr`);
const plural = (n: number, word: string): string => `${num(n)} ${word}${n === 1 ? '' : 's'}`;

function title(ui: UIContext, o: IDNumber): string {
  const short = objectName(ui.player, o, false);
  return cap(/^-?\d+,-?\d+$/.test(short.trim()) ? objectName(ui.player, o, true) : short);
}

function kind(o: IDNumber): string {
  if (o.objTyp === Base) return 'Starbase';
  const t = getType(o);
  return t === CapTyp ? 'Capital' : cap(TypeName[t]);
}

function who(ui: UIContext, o: IDNumber, extra = ''): HTMLElement {
  return h('span', { class: 'lg-who' },
    h('strong', null, title(ui, o)),
    h('span', null, `${kind(o)} · ${coordText(getCoord(o))}`),
    extra ? h('span', { class: 'lg-run' }, extra) : null);
}

/** The two lines of a cell: the yearly figure, and what qualifies it. */
function cellText(c: Cell): [string, string, boolean] {
  if (c.state === 'short') return [signed(-c.short), 'short', false];
  const top = c.change === 0 ? '·' : signed(c.change);
  if (c.run) return [top, `⟳ ${num(Math.abs(c.run))}`, true];
  if (c.full) return [top, 'full', false];
  return [top, c.years !== null ? yearsText(c.years) : '\u00a0', false];
}

function cellLabel(ui: UIContext, row: WorldRow, c: Cell): string {
  const what = c.state === 'short' ? `short by ${num(c.short)} a year` : `${signed(c.change)} a year`;
  return `${title(ui, row.obj)}, ${GoodName[c.res]}: ${what}${c.years !== null ? `, ${c.years} years left` : ''}`;
}

function sortRows(rows: WorldRow[], ui: UIContext): WorldRow[] {
  const gi = tab === 'all' ? -1 : GOODS.indexOf(tab);
  const rank = (r: WorldRow): number => (gi < 0 ? Math.min(...r.cells.map((c) => StateRank[c.state])) : StateRank[r.cells[gi].state]);
  const name = (r: WorldRow): string => title(ui, r.obj);
  return [...rows].sort((a, b) => (worstFirst ? rank(a) - rank(b) : 0) || name(a).localeCompare(name(b)));
}

/* ==================================================================== STOCK */

export function renderStock(ui: UIContext, host: HTMLElement): void {
  const paint = (scrollToDetail = false): void => {
    clear(host);
    const runs = supplyRuns(ui.player);
    const totals = runTotals(runs);
    const worlds = ownWorlds(ui.player);
    const rows = worlds.map((o) => worldRow(o, totals));
    if (sel && !worlds.some((o) => sameID(o, sel!.obj))) sel = null;
    // Ambrosia only gets a column when some world has, makes or needs it.
    const goods = GOODS.filter((res, gi) => res !== amb || rows.some((r) => r.cells[gi].stock || r.cells[gi].made || r.cells[gi].wanted));
    if (tab !== 'all' && !goods.includes(tab)) tab = 'all';

    const pick = (obj: IDNumber, res: ResourceTypes): void => { sel = { obj, res }; paint(true); };

    // chips
    const chip = (key: 'all' | ResourceTypes, label: string, alert: boolean): HTMLElement =>
      h('button', {
        type: 'button', class: 'nx-chip' + (tab === key ? ' on' : '') + (alert ? ' lg-alert' : ''), 'aria-pressed': String(tab === key),
        onclick: () => { tab = key; if (key !== 'all' && sel) sel = { obj: sel.obj, res: key }; paint(); },
      }, label);
    host.appendChild(h('div', { class: 'nx-chips lg-chips', role: 'group', 'aria-label': 'Good' },
      chip('all', 'All', false),
      goods.map((res) => chip(res, GoodName[res], rows.some((r) => StateRank[r.cells[GOODS.indexOf(res)].state] <= 1)))));
    host.appendChild(h('div', { class: 'lg-sortline' },
      h('span', null, tab === 'all' ? 'Change of each stock in the coming year' : `${GoodName[tab]} in the coming year`),
      h('button', { type: 'button', onclick: () => { worstFirst = !worstFirst; paint(); } }, worstFirst ? 'Worst first ▾' : 'By name ▾')));

    const matrix = h('div', { class: 'lg-matrix' });
    const sorted = sortRows(rows, ui);
    if (tab === 'all') {
      matrix.style.setProperty('--goods', String(goods.length));
      matrix.appendChild(h('div', { class: 'lg-row lg-head' }, h('span', null, 'World'),
        goods.map((res) => h('button', { type: 'button', title: `Show ${GoodName[res].toLowerCase()} in detail`, onclick: () => { tab = res; if (sel) sel = { obj: sel.obj, res }; paint(); } }, GoodShort[res]))));
      for (const row of sorted) {
        matrix.appendChild(h('div', { class: 'lg-row' }, who(ui, row.obj),
          goods.map((res) => {
            const c = row.cells[GOODS.indexOf(res)];
            const [top, sub, isRun] = cellText(c);
            const on = !!sel && sel.res === res && sameID(sel.obj, row.obj);
            return h('button', {
              type: 'button', class: `lg-cell lg-${c.state}` + (on ? ' on' : ''), 'aria-label': cellLabel(ui, row, c),
              onclick: () => pick(row.obj, res),
            },
              c.setting !== null && c.setting !== NORMAL ? h('span', { class: 'lg-dial', 'aria-hidden': 'true' }, c.setting > NORMAL ? '▲' : '▼') : null,
              h('b', null, top), h('small', { class: isRun ? 'lg-run' : '' }, sub));
          })));
      }
      matrix.appendChild(h('div', { class: 'lg-row lg-total' },
        h('span', { class: 'lg-who' }, h('strong', null, 'Empire'), h('span', null, 'made less wanted')),
        goods.map((res) => {
          const gi = GOODS.indexOf(res);
          const n = rows.reduce((s, r) => s + r.cells[gi].made - r.cells[gi].wanted, 0);
          return h('span', { class: `lg-cell lg-${n > 0 ? 'up' : n < 0 ? 'out' : 'flat'}` }, h('b', null, n === 0 ? '·' : signed(n)), h('small', null, '\u00a0'));
        })));
    } else {
      const res = tab;
      const gi = GOODS.indexOf(res);
      matrix.appendChild(h('div', { class: 'lg-row lg-one lg-head' }, ['World', 'Store', 'Made', 'Wants', 'Net', 'Set'].map((t) => h('span', null, t))));
      const tot = { stock: 0, made: 0, wanted: 0 };
      for (const row of sorted) {
        const c = row.cells[gi];
        tot.stock += c.stock; tot.made += c.made; tot.wanted += c.wanted;
        const [top, sub] = cellText(c);
        const on = !!sel && sel.res === res && sameID(sel.obj, row.obj);
        matrix.appendChild(h('button', { type: 'button', class: 'lg-row lg-one' + (on ? ' on' : ''), 'aria-label': cellLabel(ui, row, c), onclick: () => pick(row.obj, res) },
          who(ui, row.obj, c.run ? `⟳ ${num(Math.abs(c.run))} a year ${c.run > 0 ? 'in' : 'out'}` : ''),
          h('span', null, num(c.stock)),
          h('span', null, num(c.made)),
          h('span', null, num(c.wanted)),
          h('span', { class: `lg-net lg-${c.state}` }, h('b', null, top), h('small', null, c.run ? (c.years !== null ? yearsText(c.years) : '\u00a0') : sub)),
          h('span', { class: 'lg-set' + (c.setting !== null && c.setting !== NORMAL ? ' off' : '') }, c.setting === null ? '–' : `${settingPercent(c.setting)}%`)));
      }
      const n = tot.made - tot.wanted;
      matrix.appendChild(h('div', { class: 'lg-row lg-one lg-total' },
        h('span', { class: 'lg-who' }, h('strong', null, 'Empire')),
        h('span', null, num(tot.stock)), h('span', null, num(tot.made)), h('span', null, num(tot.wanted)),
        h('span', { class: `lg-net lg-${n > 0 ? 'up' : n < 0 ? 'out' : 'flat'}` }, h('b', null, signed(n))), h('span', null, '')));
    }
    host.appendChild(matrix);

    if (!rows.length) {
      host.appendChild(h('p', { class: 'nx-hint' }, 'You have no worlds.'));
      return;
    }
    if (sel) {
      const row = rows.find((r) => sameID(r.obj, sel!.obj))!;
      const card = detailCard(ui, rows, runs, row, row.cells[GOODS.indexOf(sel.res)], paint);
      host.appendChild(card);
      if (scrollToDetail) requestAnimationFrame(() => card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    } else {
      host.appendChild(h('p', { class: 'nx-hint' }, 'Tap a figure to see what is behind it, change how much the world makes, or set up a supply run.'));
    }
    host.appendChild(legend());
  };
  paint();
}

function flowLine(label: string, value: string, cls = ''): HTMLElement[] {
  return [h('span', { class: cls }, label), h('span', { class: cls }, value)];
}

function detailCard(ui: UIContext, rows: WorldRow[], runs: Run[], row: WorldRow, c: Cell, repaint: () => void): HTMLElement {
  const obj = row.obj;
  const res = c.res;
  const good = GoodName[res].toLowerCase();
  const name = title(ui, obj);
  const card = h('div', { class: 'nx-card lg-detail' },
    h('div', { class: 'lg-detail-head' },
      h('h3', null, `${GoodName[res]} at ${name}`),
      h('span', { class: `lg-pill lg-${c.state}` }, StateWord[c.state])));

  const flow = h('div', { class: 'lg-flow' },
    flowLine('In store', num(c.stock)),
    flowLine('Made here in the coming year', num(c.made)),
    flowLine(c.wanted > c.used ? 'Used, with what there is' : 'Used here', num(c.used)),
    c.wanted > c.used ? flowLine('Would use if it had enough', num(c.wanted)) : [],
    c.run ? flowLine(c.run > 0 ? 'Delivered by supply runs, a year' : 'Collected by supply runs, a year', num(Math.abs(c.run))) : [],
    c.state === 'short' ? flowLine('Going without', signed(-c.short), 'sum') : flowLine(c.full ? 'To spare each year' : 'Change in the coming year', signed(c.change), 'sum'),
    c.years !== null && c.state !== 'short' ? flowLine('Lasts', c.years > 99 ? 'over 99 years' : plural(c.years, 'year')) : []);
  card.appendChild(flow);
  if (c.full) {
    card.appendChild(h('p', { class: 'nx-sub' }, `The store is full: a world holds at most ${num(MaxResources)} of anything, and what is made beyond that is lost. This is ${good} a supply run could take elsewhere.`));
  }
  if (c.state === 'short') {
    card.appendChild(h('p', { class: 'nx-sub' }, `Whatever needs ${good} here is cut back: ships, defenses, new industry or, for supplies, the people.`));
  }

  const here = runsAt(runs, obj, res);
  for (const r of here) {
    const f = r.flows.find((x) => x.res === res && sameID(x.at, obj))!;
    const what = `${f.amount > 0 ? 'brings' : 'takes'} ${num(Math.abs(f.amount))}`;
    card.appendChild(h('button', { type: 'button', class: 'lg-link', onclick: () => { ui.select(r.fleet); ui.showTab('info'); } },
      r.circuit ? `⟳ ${title(ui, r.fleet)} ${what} every ${plural(r.circuit, 'year')} ›` : `➤ ${title(ui, r.fleet)} ${what}, once, in ${plural(r.next?.years ?? 1, 'year')} ›`));
  }

  // The production setting.
  card.appendChild(h('h4', { class: 'nx-sec' }, 'Production here'));
  const ind = settingIndustry(res);
  if (ind === null) {
    card.appendChild(h('p', { class: 'nx-sub' }, 'Ambrosia has no setting. Only worlds designated for ambrosia make it.'));
  } else if (c.setting === null || !canSet(obj, res)) {
    card.appendChild(h('p', { class: 'nx-sub' }, obj.objTyp !== Pln
      ? `${name} is a starbase: its industry cannot be set, and what it lacks has to be brought in.`
      : `How much ${good} ${name} makes follows from its designation (${TypeName[getType(obj)]}); there is no setting for it here.`));
  } else {
    const setting = c.setting;
    const step = (d: number): void => { setISSP(obj, ind, Math.max(0, Math.min(MaxISSP, setting + d))); repaint(); };
    card.appendChild(h('div', { class: 'lg-stepper', role: 'group', 'aria-label': `${GoodName[res]} production` },
      h('button', { type: 'button', 'aria-label': 'Make less', disabled: setting <= 0, onclick: () => step(-1) }, '−'),
      h('div', null, h('strong', null, `${settingPercent(setting)}%`), h('span', null, 'of its own need')),
      h('button', { type: 'button', 'aria-label': 'Make more', disabled: setting >= MaxISSP, onclick: () => step(1) }, '+')));
    const settled = settledMade(obj);
    if (settled) {
      const lines = [`At this setting ${name} makes ${num(c.made)} in the coming year and about ${num(settled.made[res])} a year once its industry has adjusted, which takes some years.`];
      const main = PrincipalIndustry[getType(obj)];
      if (main !== ind) {
        const nowLevel = getIndus(obj)[main];
        const then = settled.indus[main];
        lines.push(then === nowLevel
          ? `Its ${IndusNames[main]} stay at ${num(nowLevel)}.`
          : `Its ${IndusNames[main]} are at ${num(nowLevel)} and head for ${num(then)}: making more raw material takes industry from them, making less gives it back.`);
      }
      card.appendChild(h('p', { class: 'nx-sub' }, lines.join(' ')));
    }
  }

  // Who could supply it.
  if (c.state === 'short' || c.state === 'out' || c.state === 'down') {
    card.appendChild(h('h4', { class: 'nx-sec' }, 'Who could supply it'));
    const need = c.state === 'short' ? c.short : -c.change;
    const list = suppliers(rows, obj, res, need).slice(0, 4);
    if (!list.length) {
      card.appendChild(h('p', { class: 'nx-sub' }, `None of your other worlds has ${good} to spare. No fleet will fix that: raise production somewhere, or designate a world for it.`));
    }
    for (const s of list) {
      card.appendChild(h('div', { class: 'lg-supplier' },
        h('strong', null, title(ui, s.obj)),
        h('button', { type: 'button', class: 'nx-act primary', onclick: () => void setUpRun(ui, s, obj, res, need).then(repaint) }, 'Set up run'),
        h('span', null, `${plural(s.sectors, 'sector')} away · ${s.spare > 0 ? `${signed(s.spare)} a year` : 'no surplus'} · ${num(s.stock)} in store`)));
    }
  }
  return card;
}

function legend(): HTMLElement {
  const item = (cls: string, top: string, sub: string, text: string, dial = ''): HTMLElement[] => [
    h('span', { class: `lg-cell lg-${cls}` }, dial ? h('span', { class: 'lg-dial' }, dial) : null, h('b', null, top), h('small', { class: sub.startsWith('⟳') ? 'lg-run' : '' }, sub || '\u00a0')),
    h('span', null, text),
  ];
  return h('details', { class: 'nx-details' }, h('summary', null, 'How to read the figures'),
    h('div', { class: 'lg-legend' },
      item('short', '−240', 'short', 'Short now: the world wants this much more than it has, so its yards, defenses or people go without.'),
      item('out', '−90', '1 yr', 'Runs out within two years.'),
      item('down', '−60', '9 yr', 'Falling, with years of stock left.'),
      item('up', '+310', '', 'Growing.'),
      item('up', '+2,700', 'full', 'The store is at its limit; this much a year is made and lost unless a fleet takes it away.'),
      item('flat', '·', '', 'Steady, or not used here.'),
      item('up', '+40', '⟳ 300', 'A supply run delivers or collects this much a year, on average; the figure above includes it.'),
      item('up', '+22', '', 'Production here is set above (▲) or below (▼) the normal 100%.', '▲')),
    h('p', { class: 'nx-sub' }, 'The figures are a forecast of the coming year made with the game’s own rules, as in the world report. “Wants” is what the world would use if nothing ran short.'));
}

/* ================================================================ SUPPLY RUN */

function freeName(ui: UIContext, res: ResourceTypes): string {
  for (let n = 1; n < 1000; n++) {
    const name = `${GoodShort[res]} run ${n}`;
    if (name2Index(ui.player, name) === null) return name;
  }
  return `${GoodShort[res]} run`;
}

/** A new fleet of transports from `from`, already loaded, on a repeating route to `to` and back. */
async function setUpRun(ui: UIContext, from: Supplier, to: IDNumber, res: ResourceTypes, need: number): Promise<void> {
  const player = ui.player;
  const fromName = title(ui, from.obj);
  const toName = title(ui, to);
  const good = GoodName[res].toLowerCase();
  if (from.transports + from.jumpTransports === 0) {
    await openDialog<true>({
      title: 'No transports',
      body: h('div', { class: 'dlg-text' },
        h('p', null, `${fromName} has no transports or jumptransports to carry ${good}.`),
        h('p', null, 'Build some there, or bring a transport fleet and give it a route with the fleet’s Route command.')),
      buttons: [{ label: 'OK', kind: 'primary', action: () => true }],
    });
    return;
  }
  const sectors = distance(getCoord(from.obj), getCoord(to));
  const types: { ship: number; label: string; have: number; perShip: number; speed: number }[] = [];
  if (from.transports) types.push({ ship: trn, label: 'Transports', have: from.transports, perShip: 1, speed: FltMovementRate[0] });
  if (from.jumpTransports) types.push({ ship: jtn, label: 'Jumptransports', have: from.jumpTransports, perShip: TrnAdj[jtn], speed: 10 });
  let ti = 0;

  const info = h('div', { class: 'lg-plan' });
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  const circuit = (): number => Math.max(2, Math.ceil((2 * sectors) / types[ti].speed));
  const wantedShips = (): number => Math.max(1, Math.ceil(loadsFor(res, need * circuit()) / types[ti].perShip));
  const count = stepperRow({
    label: 'Ships', note: '', min: 1, max: types[ti].have, value: Math.min(types[ti].have, wantedShips()), step: 1, allLabel: 'All',
    onChange: () => paint(),
  });
  const typeSeg = types.length > 1
    ? segmented({ label: 'Carried by', options: types.map((t) => `${t.label} (${num(t.have)})`), value: 0, onChange: (i) => { ti = i; count.setMax(types[i].have); count.set(Math.min(types[i].have, wantedShips())); } })
    : null;
  function paint(): void {
    const t = types[ti];
    const perTrip = Math.floor(count.get() * t.perShip * CargoSpace[res]);
    const yearly = Math.floor(perTrip / circuit());
    clear(info);
    const add = (...els: (HTMLElement | null)[]): void => { for (const e of els) if (e) info.appendChild(e); };
    add(
      h('p', null, `${plural(sectors, 'sector')} each way: a round trip takes ${plural(circuit(), 'year')}.`),
      h('p', null, `${plural(count.get(), 'ship')} carry up to ${num(perTrip)} ${good} a trip, about ${num(yearly)} a year. ${toName} needs about ${num(need)} a year.`),
      wantedShips() > t.have ? h('p', { class: 'warn' }, `Covering all of it would take ${num(wantedShips())}; ${fromName} has ${num(t.have)}.`) : null,
      from.spare < need ? h('p', { class: 'warn' }, `${fromName} gains only ${num(from.spare)} a year, so its store of ${num(from.stock)} will run down. Raise its production to keep the run going.`) : null,
      h('p', { class: 'nx-sub' }, `The fleet loads now, unloads everything at ${toName}, comes back for more and keeps going. It refuels at both ends. Change or cancel it later with the fleet’s Route command.`));
  }
  paint();

  const ok = await openDialog<boolean>({
    title: `${GoodName[res]}: ${fromName} → ${toName}`,
    width: 'min(96vw, 32rem)',
    body: h('div', { class: 'lg-run-form' }, typeSeg ? typeSeg.el : h('p', { class: 'nx-sub' }, `Carried by ${types[0].label.toLowerCase()}; ${fromName} has ${num(types[0].have)}.`), count.el, info, err),
    buttons: [
      { label: 'Start the run', kind: 'primary', action: () => true },
      { label: 'Cancel', kind: 'cancel', action: () => false },
    ],
  });
  if (!ok) return;

  const t = types[ti];
  const sh: ShipArray = newResArray();
  const cr: CargoArray = newResArray();
  sh[t.ship] = Math.min(count.get(), getShips(from.obj)[t.ship]);
  if (sh[t.ship] <= 0) return;
  // Load now, so the first delivery does not wait a year for the loading order. (Trillum is kept
  // back for the fleet's own tanks when trillum is the cargo.)
  const stock = getCargo(from.obj)[res];
  cr[res] = Math.max(0, Math.min(res === tri ? Math.floor(stock / 2) : stock, Math.floor(sh[t.ship] * t.perShip * CargoSpace[res])));
  const fleetName = freeName(ui, res);
  const fltID = deployFleet(player, from.obj, sh, cr, getCoord(to));
  if (sameID(fltID, EmptyQuadrant)) {
    ui.error(`You have no free fleet to give, ${myLord(player)}: every fleet number is in use.`);
    return;
  }
  addName(player, loc(Limbo, fltID), fleetName);
  const route: Route = {
    repeat: true,
    stops: [
      { at: from.obj, refuel: true, actions: [{ res, amount: ALL }] },
      { at: to, refuel: true, actions: [{ res, amount: -ALL }] },
    ],
  };
  // Orders: 1 go to the supplier, 2 load, 3 go to the customer, 4 unload, 5 repeat. The fleet is
  // loaded and on its way to the customer, so it carries on from the unloading.
  setFleetCode(fltID, routeToOrders(route));
  setFleetNextStatement(fltID, 4);
  ui.message(`${fleetName} is on its way, ${myLord(player)}: ${routeSummary(ui, route)}.`);
  ui.refresh();
}

/* ===================================================================== RUNS */

export function renderRuns(ui: UIContext, host: HTMLElement): void {
  const runs = supplyRuns(ui.player);
  if (!runs.length) {
    host.appendChild(h('p', { class: 'nx-hint' },
      'No fleet is carrying goods between your worlds. Set one up from a red or yellow figure on the Stock page, or give any transport fleet a route with its Route command.'));
    return;
  }
  host.appendChild(h('p', { class: 'nx-hint' }, 'Fleets carrying goods between your worlds, soonest arrival first.'));
  const list = h('div', { class: 'nx-list' });
  for (const r of runs) {
    const sh = getShips(r.fleet);
    const ships = [sh[trn] ? plural(sh[trn], 'transport') : '', sh[jtn] ? plural(sh[jtn], 'jumptransport') : ''].filter(Boolean).join(', ');
    const moves = r.flows.filter((f) => f.amount > 0).map((f) => `${num(f.amount)} ${GoodName[f.res].toLowerCase()} to ${title(ui, f.at)}`);
    const aboard = GOODS.filter((g) => r.aboard[g] > 0).map((g) => `${num(r.aboard[g])} ${GoodName[g].toLowerCase()}`);
    const where = r.next
      ? `${r.next.at ? title(ui, r.next.at) : 'next stop'} in ${plural(r.next.years, 'year')}`
      : `waiting at ${coordText(getCoord(r.fleet))}`;
    list.appendChild(h('button', { type: 'button', class: 'nx-row lg-runrow', onclick: () => { ui.select(r.fleet); ui.showTab('info'); } },
      h('span', { class: 'nx-row-main' },
        h('strong', null, title(ui, r.fleet)),
        h('span', { class: 'lg-route' }, r.route ? routeSummary(ui, r.route) : `One delivery to ${r.next?.at ? title(ui, r.next.at) : 'its destination'}`),
        h('span', null, r.circuit ? `${moves.join('; ') || 'nothing delivered'} every ${plural(r.circuit, 'year')}` : `Brings ${aboard.join(', ')}`),
        h('span', null, `${ships || 'no transports'}${r.circuit && aboard.length ? ` · aboard: ${aboard.join(', ')}` : ''}`)),
      h('span', { class: 'nx-row-right' }, h('strong', null, where))));
  }
  host.appendChild(list);
}
