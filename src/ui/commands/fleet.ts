/**
 * Fleet commands: deploy, abort/join, destination, transfer, refuel, probes, SRM sweeping, orders.
 *
 * Translated from FLTCOMM.PAS (the rules) with a redesigned interaction (dialogs).
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import './fleet.css';
import { h, clear } from '../dom';
import { choose, confirm, editLines, openDialog } from '../dialogs';
import type { UIContext } from '../ctx';
import {
  CargoArray, Empire, IDNumber, OrderStructure, ResourceTypes, Resources, ShipArray, XYCoord,
  Base, EmptyQuadrant, Flt, Indep, Limbo, MaxInt, MaxNoOfFleets, Pln, SRM,
  fgt, jmp, jtn, men, pen, ssp, tri, trn,
  id, loc, newResArray,
} from '../../engine/types';
import { lesserInt, round, trunc } from '../../engine/int';
import { fleetCargoSpace, fuelCapacity, noShips, sameID, thgLmt } from '../../engine/misc';
import { CargoSpace, FuelPerTon, ThingNames, TrnAdj } from '../../engine/datacnst';
import {
  LongFormat, ShortFormat,
  addName, empireName, enemyMine, getCargo, getCoord, getEmpireTechnology, getFleetFuel, getFleets, getName,
  getObject, getProbe, getShips, getStatus, getTrillum, launchProbe, myLord, objectName, putMine, scouted,
} from '../../engine/primintr';
import { balanceFleet } from '../../engine/intrface';
import { clrMineScout } from '../../engine/galaxy';
import { addNews, SRMClear, Trns2, TrnsShp } from '../../engine/news';
import {
  abortFleet, changeCompositionOfFleet, deployFleet, destroyFleet, refuelFleet, setFleetDestination,
} from '../../engine/fleet';
import {
  BadCommandOER, BadDestOER, BadResourceOER, BadTransferOER, NoOER,
  compileOrders, deCompileOrders, disposeOrders, fleetNextStatement, getFleetCode, initializeOrders,
  numberOfCommands, setFleetCode, setFleetNextStatement,
} from '../../engine/orders';

/* ------------------------------------------------------------------ GetGround */

/**
 * Pascal GetGround: a menu of what the fleet can exchange with in its sector — the scouted fleets
 * there (only the player's when `playerOnly`; the fleet itself only when `includeFleet`), then the
 * world/starbase (only the player's when `playerOnly`). Resolves null when cancelled (Exit).
 */
async function getGround(
  ui: UIContext, fltID: IDNumber, playerOnly: boolean, includeFleet: boolean, comName: string, promptLine: string,
): Promise<IDNumber | null> {
  const player = ui.player;
  const xyc = getCoord(fltID);
  const potentialGround: IDNumber[] = [];
  const items: { label: string; detail: string }[] = [];
  const addGround = (ground: IDNumber, emp: Empire): void => {
    potentialGround.push(ground);
    items.push({
      label: objectName(player, ground, LongFormat),
      detail: '(' + empireName(emp) + ')' + (sameID(ground, fltID) ? ' this fleet' : ''),
    });
  };

  const fleets = new Set(getFleets(xyc));
  if (!includeFleet) fleets.delete(fltID.index); // make sure given fleet is not chosen.

  // add fleets to menu
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (fleets.has(i)) {
      const flt2 = id(Flt, i);
      const emp = getStatus(flt2);
      if ((!playerOnly || emp === player) && scouted(player, flt2)) addGround(flt2, emp);
    }
  }

  // add object
  const obj2 = getObject(xyc);
  if (obj2.objTyp === Pln || obj2.objTyp === Base) {
    const emp = getStatus(obj2);
    if (emp === player || !playerOnly) addGround(obj2, emp);
  }

  if (potentialGround.length === 0) {
    // The original shows an empty menu that can only be left with <Esc>.
    ui.error('There is nothing in this sector for that, ' + myLord(player) + '.');
    return null;
  }

  const choice = await choose(comName, items, { intro: promptLine });
  return choice === null ? null : potentialGround[choice];
}

/* ------------------------------------------------------- InputNewDistribution */

/** Column titles of the original's distribution screen. */
const ShortNames: Record<number, string> = {
  [fgt]: 'fgt', [fgt + 1]: 'hk', [jmp]: 'jmp', [jtn]: 'jtn', [pen]: 'pen', [ssp]: 'str', [trn]: 'trn',
  [men]: 'men', [men + 1]: 'ninj', [men + 2]: 'amb', [men + 3]: 'che', [men + 4]: 'met', [men + 5]: 'sup', [tri]: 'tri',
};

function capitalise(s: string): string {
  return s.length ? s[0].toUpperCase() + s.substring(1) : s;
}

interface DistributionOptions {
  title: string;
  /** The original's headline, e.g. "X ready for transfer with Y". */
  intro: string;
  ok: string;
  /** Column captions. */
  groundCaption: string;
  fleetCaption: string;
}

/**
 * Pascal InputNewDistribution: the ship/cargo split between "the ground" (a world, starbase or
 * another fleet) and the fleet.
 *
 * The four arrays are IN/OUT: when the player confirms they are MUTATED IN PLACE to the new
 * distribution, the news for a foreign ground is sent, and true is returned. When the player
 * cancels, nothing is changed and false is returned (the original had no cancel here: <Esc>
 * ended the transfer and applied it).
 *
 * The three original operations are kept, with their exact arithmetic:
 *  - typing an amount  = GetChange (+n ground→fleet, -n fleet→ground);
 *  - "all" / Up arrow  = FillFleet;
 *  - "none"/ Down arrow = EmptyFleet.
 */
async function inputNewDistribution(
  ui: UIContext, grndID: IDNumber, groundStatus: Empire,
  grnShIO: ShipArray, grnCrIO: CargoArray, fltShIO: ShipArray, fltCrIO: CargoArray,
  opts: DistributionOptions,
): Promise<boolean> {
  const player = ui.player;
  const ownGround = groundStatus === player;
  const grnSh = grnShIO.slice();
  const grnCr = grnCrIO.slice();
  const fltSh = fltShIO.slice();
  const fltCr = fltCrIO.slice();
  /** ResTrans: ARRAY [fgt..tri] OF Integer — net amount moved from ground to fleet. */
  const resTrans = newResArray();

  const getCurrentValue = (thgI: ResourceTypes, sh: ShipArray, cr: CargoArray): Resources =>
    thgI <= trn ? sh[thgI] : cr[thgI];
  const setCurrentValue = (thgI: ResourceTypes, sh: ShipArray, cr: CargoArray, value: Resources): void => {
    if (thgI <= trn) sh[thgI] = value;
    else cr[thgI] = value;
  };

  /* ---- rows: what either side has, or what the empire's technology allows ---- */
  const techSet = getEmpireTechnology(player).techSet;
  const rowTypes: ResourceTypes[] = [];
  for (let thgI = fgt; thgI <= tri; thgI++) {
    const inFlt = getCurrentValue(thgI, fltSh, fltCr);
    const onGrn = ownGround ? getCurrentValue(thgI, grnSh, grnCr) : 0;
    if (inFlt > 0 || onGrn > 0 || techSet.has(thgI)) rowTypes.push(thgI);
  }

  /* ---- elements ---- */
  const errEl = h('div', { class: 'dlg-error', role: 'alert' });
  const fltSpaceEl = h('dd');
  const grnSpaceEl = h('dd');
  const inputs = new Map<ResourceTypes, HTMLInputElement>();
  const groundCells = new Map<ResourceTypes, HTMLElement>();
  const rowEls = new Map<ResourceTypes, HTMLElement>();
  const quickBtns = new Map<ResourceTypes, HTMLButtonElement[]>();

  const writeError = (line: string): void => {
    errEl.textContent = line;
  };

  /** UpdateDisplay. `keep` is an input the player is typing in (its text is left alone). */
  const updateDisplay = (keep?: HTMLInputElement): void => {
    for (const thgI of rowTypes) {
      const inFlt = getCurrentValue(thgI, fltSh, fltCr);
      const onGrn = getCurrentValue(thgI, grnSh, grnCr);
      const inp = inputs.get(thgI)!;
      if (inp !== keep) {
        inp.value = String(inFlt);
        inp.removeAttribute('aria-invalid');
      }
      groundCells.get(thgI)!.textContent = ownGround ? String(onGrn) : '????';
      // Nothing can be moved in a row where neither side (that the player may take from) has any.
      const inert = inFlt === 0 && (!ownGround || onGrn === 0);
      rowEls.get(thgI)!.classList.toggle('inert', inert);
      if (inp !== keep) inp.disabled = inert;
      for (const b of quickBtns.get(thgI)!) b.disabled = inert;
    }

    const fltCargoSpace = fleetCargoSpace(fltSh, fltCr);
    fltSpaceEl.textContent = fltCargoSpace + (fltCargoSpace < 0 ? '  (not enough transports)' : '');
    fltSpaceEl.classList.toggle('bad', fltCargoSpace < 0);
    if (grndID.objTyp === Flt && ownGround) {
      const grnCargoSpace = fleetCargoSpace(grnSh, grnCr);
      grnSpaceEl.textContent = grnCargoSpace + (grnCargoSpace < 0 ? '  (not enough transports)' : '');
      grnSpaceEl.classList.toggle('bad', grnCargoSpace < 0);
    }
  };

  /**
   * GetChange: move `trns` of `point` from the ground to the fleet (negative: fleet to ground).
   * Returns the original's error line, or null when the transfer was made.
   */
  const getChange = (point: ResourceTypes, trns: number): string | null => {
    const amountOnGrn = getCurrentValue(point, grnSh, grnCr);
    const amountInFlt = getCurrentValue(point, fltSh, fltCr);
    if (!Number.isFinite(trns) || Math.abs(trns) > 9999) {
      return 'Please, ' + myLord(player) + ', numbers from -9999 to 9999.';
    } else if (trns <= 0) {
      if (Math.abs(trns) > amountInFlt) return 'Not enough ' + ThingNames[point] + ' in fleet.';
    } else {
      if (!ownGround) return 'This is not ' + empireName(player) + ' territory.';
      else if (trns > amountOnGrn) return 'Not enough ' + ThingNames[point] + ' on ground.';
    }
    // PASCAL-BUG: ThgLmt silently destroys whatever would take either side above 9999.
    setCurrentValue(point, fltSh, fltCr, thgLmt(amountInFlt + trns));
    setCurrentValue(point, grnSh, grnCr, thgLmt(amountOnGrn - trns));
    resTrans[point] = resTrans[point] + trns;
    return null;
  };

  /**
   * FillFleet. Non-transport ships: all are transferred. Transports: all if the fleet's cargo
   * already fits, else only enough to carry it. Cargo: as much as fits in the free transports
   * (all of it if the transports are already full).
   */
  const fillFleet = (point: ResourceTypes): void => {
    const cargoSpaceAvail = fleetCargoSpace(fltSh, fltCr);
    let amountToMove = 0;
    const amountOnGrn = getCurrentValue(point, grnSh, grnCr);
    const amountInFlt = getCurrentValue(point, fltSh, fltCr);

    writeError('');
    if (!ownGround) writeError('This is not ' + empireName(player) + ' territory.');
    else if ((point >= fgt && point <= jmp) || point === pen || point === ssp) amountToMove = amountOnGrn;
    else if (point === jtn || point === trn) {
      if (cargoSpaceAvail >= 0) amountToMove = amountOnGrn;
      else amountToMove = lesserInt(amountOnGrn, round(-cargoSpaceAvail / TrnAdj[point]));
    } else if (cargoSpaceAvail > 0) amountToMove = lesserInt(cargoSpaceAvail * CargoSpace[point], amountOnGrn);
    else amountToMove = amountOnGrn;

    if (amountInFlt + amountToMove > 9999) amountToMove = 9999 - amountInFlt;

    setCurrentValue(point, fltSh, fltCr, thgLmt(amountInFlt + amountToMove));
    setCurrentValue(point, grnSh, grnCr, thgLmt(amountOnGrn - amountToMove));
    resTrans[point] = resTrans[point] + amountToMove;
  };

  /** EmptyFleet. Ships, or anything onto a world/base: all. Cargo into a fleet: what its transports can take. */
  const emptyFleet = (point: ResourceTypes): void => {
    const cargoSpaceAvail = fleetCargoSpace(grnSh, grnCr);
    const amountOnGrn = getCurrentValue(point, grnSh, grnCr);
    const amountInFlt = getCurrentValue(point, fltSh, fltCr);
    let amountToMove = 0;

    writeError('');
    if ((point >= fgt && point <= trn) || grndID.objTyp !== Flt) amountToMove = amountInFlt;
    else if (cargoSpaceAvail > 0) amountToMove = lesserInt(cargoSpaceAvail * CargoSpace[point], amountInFlt);

    if (amountOnGrn + amountToMove > 9999) amountToMove = 9999 - amountOnGrn;

    setCurrentValue(point, fltSh, fltCr, thgLmt(amountInFlt - amountToMove));
    setCurrentValue(point, grnSh, grnCr, thgLmt(amountOnGrn + amountToMove));
    // PASCAL-BUG: the amount is ADDED to ResTrans although it moves from the fleet to the ground,
    // so things left on foreign ground this way are not reported to its owner (see the news below).
    resTrans[point] = resTrans[point] + amountToMove;
  };

  /** "Half": leave half of what both sides hold together (of the fleet's own, on foreign ground) in the fleet. */
  const halfFleet = (point: ResourceTypes): void => {
    const amountInFlt = getCurrentValue(point, fltSh, fltCr);
    const total = amountInFlt + (ownGround ? getCurrentValue(point, grnSh, grnCr) : 0);
    writeError(getChange(point, lesserInt(trunc(total / 2), 9999) - amountInFlt) ?? '');
  };

  /** The amounts of the row whose field has the focus, as they were before the player began typing. */
  let snap: { point: ResourceTypes; inFlt: number; onGrn: number; trans: number } | null = null;
  const takeSnap = (point: ResourceTypes): void => {
    snap = {
      point,
      inFlt: getCurrentValue(point, fltSh, fltCr),
      onGrn: getCurrentValue(point, grnSh, grnCr),
      trans: resTrans[point],
    };
  };

  /**
   * Apply what is typed in a row's field. A plain number is the new amount in the fleet; "+n" / "-n"
   * is the original's relative transfer and is only applied when `commit` (Enter, leaving the
   * field, or OK). Returns false when the text is not (yet) applied.
   */
  const applyTyped = (point: ResourceTypes, commit: boolean): boolean => {
    const inp = inputs.get(point)!;
    const text = inp.value.trim();
    // Typing is one transfer from the amounts the row had when the field was entered, however
    // many keystrokes it takes: go back to them first.
    if (snap !== null && snap.point === point) {
      setCurrentValue(point, fltSh, fltCr, snap.inFlt);
      setCurrentValue(point, grnSh, grnCr, snap.onGrn);
      resTrans[point] = snap.trans;
    }
    const amountInFlt = getCurrentValue(point, fltSh, fltCr);
    let error: string | null = null;
    if (text === '') {
      // Empty line: no transfer.
      if (!commit) return false;
    } else if (/^[+-]\d+$/.test(text)) {
      if (!commit) return false;
      error = getChange(point, Number(text));
    } else if (/^\d+$/.test(text)) {
      const value = Number(text);
      // PORT-GUARD: an amount above 9999 cannot be held; refuse it rather than let ThgLmt destroy the surplus.
      if (value > 9999) error = 'Please, ' + myLord(player) + ', numbers from -9999 to 9999.';
      else if (value !== amountInFlt) error = getChange(point, value - amountInFlt);
    } else {
      error = 'Please, ' + myLord(player) + ', numbers from -9999 to 9999.';
    }
    writeError(error ?? '');
    if (error !== null) {
      inp.setAttribute('aria-invalid', 'true');
      updateDisplay(inp);
      return false;
    }
    if (commit) takeSnap(point);
    updateDisplay(commit ? undefined : inp);
    return true;
  };

  const pending = (point: ResourceTypes): boolean => {
    const inp = inputs.get(point)!;
    return !inp.disabled && inp.value.trim() !== String(getCurrentValue(point, fltSh, fltCr));
  };

  /* ---- table ---- */
  const tbody = h('tbody');
  const addSection = (title: string): void => {
    tbody.appendChild(h('tr', null, h('th', { class: 'section', colSpan: 5, scope: 'colgroup' }, title)));
  };
  let lastWasShip: boolean | null = null;
  for (const thgI of rowTypes) {
    const isShip = thgI <= trn;
    if (lastWasShip !== isShip) addSection(isShip ? 'Ships' : 'Cargo');
    lastWasShip = isShip;

    const name = ThingNames[thgI];
    const inp = h('input', {
      type: 'text', inputMode: 'numeric', class: 'num-input', maxLength: 6, autocomplete: 'off',
      'aria-label': capitalise(name) + ' in the fleet',
      title: 'Amount in the fleet; +n / -n transfers n from / to the ground. Up: all, Down: none.',
      onfocus: () => takeSnap(thgI),
      oninput: () => { applyTyped(thgI, false); },
      onchange: () => { applyTyped(thgI, true); },
      onblur: () => { snap = null; updateDisplay(); },
      onkeydown: (ev: KeyboardEvent) => {
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          fillFleet(thgI);
          takeSnap(thgI);
          updateDisplay();
          inp.select();
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          emptyFleet(thgI);
          takeSnap(thgI);
          updateDisplay();
          inp.select();
        } else if (ev.key === 'Enter' && pending(thgI)) {
          // Enter on an unapplied entry applies it (the dialog stays open).
          ev.preventDefault();
          ev.stopPropagation();
          applyTyped(thgI, true);
          inp.select();
        }
      },
    });
    inputs.set(thgI, inp);
    const grnCell = h('td', { class: 'num' });
    groundCells.set(thgI, grnCell);
    const mk = (label: string, title: string, act: () => void): HTMLButtonElement =>
      h('button', {
        type: 'button', class: 'mini', title, 'aria-label': title,
        onclick: () => { act(); snap = null; updateDisplay(); },
      }, label);
    const btns = [
      mk('none', 'Unload ' + name + ' from the fleet', () => emptyFleet(thgI)),
      mk('½', 'Put half of the ' + name + ' in the fleet', () => halfFleet(thgI)),
      mk('all', isShip ? 'Put all ' + name + ' in the fleet' : 'Load as many ' + name + ' as the transports can carry', () => fillFleet(thgI)),
    ];
    quickBtns.set(thgI, btns);
    const capacity = isShip
      ? (TrnAdj[thgI] > 0 ? 'carries ' + TrnAdj[thgI] : '')
      : CargoSpace[thgI] + ' per transport';
    const tr = h('tr', null,
      h('th', { scope: 'row' }, capitalise(name), h('span', { class: 'abbr' }, ShortNames[thgI] ?? '')),
      grnCell,
      h('td', { class: 'num' }, inp),
      h('td', null, h('span', { class: 'quick' }, btns)),
      h('td', { class: 'dim' }, capacity),
    );
    rowEls.set(thgI, tr);
    tbody.appendChild(tr);
  }

  const tableEl = h('table', { class: 'grid dist-table' },
    h('thead', null, h('tr', null,
      h('th', { scope: 'col' }, 'Ship / cargo'),
      h('th', { scope: 'col', class: 'num' }, opts.groundCaption),
      h('th', { scope: 'col', class: 'num' }, opts.fleetCaption),
      h('th', { scope: 'col' }, 'Quick'),
      h('th', { scope: 'col' }, 'Transport capacity'),
    )),
    tbody,
  );

  const foot = h('dl', { class: 'dist-foot' },
    h('dt', null, 'Cargo space left in ' + opts.fleetCaption + ' (transports):'), fltSpaceEl,
  );
  if (grndID.objTyp === Flt && ownGround) {
    foot.appendChild(h('dt', null, 'Cargo space left in ' + opts.groundCaption + ' (transports):'));
    foot.appendChild(grnSpaceEl);
  }

  const body = h('div', null,
    h('div', { class: 'dlg-text' }, h('p', null, opts.intro)),
    rowTypes.length
      ? h('div', { class: 'dist-scroll' }, tableEl)
      : h('p', { class: 'dim' }, 'There is nothing to transfer.'),
    foot,
    errEl,
    h('p', { class: 'dist-help' },
      'Type the amount the fleet should hold, or +### to transfer from ground to fleet and -### to transfer ' +
      'from fleet to ground. ' + (ownGround ? '' : 'What ' + opts.groundCaption + ' holds is not known; nothing can be taken from it. ')),
  );
  updateDisplay();

  const firstInput = rowTypes.map((t) => inputs.get(t)!).find((i) => !i.disabled);
  const result = await openDialog<'ok' | 'cancel'>({
    title: opts.title,
    body,
    width: 'min(96vw, 50rem)',
    focus: firstInput,
    buttons: [
      {
        label: opts.ok,
        kind: 'primary',
        action: () => {
          // apply whatever is still only typed
          for (const thgI of rowTypes) {
            if (pending(thgI) && !applyTyped(thgI, true)) {
              inputs.get(thgI)!.focus();
              return undefined;
            }
          }
          updateDisplay();
          if (fleetCargoSpace(fltSh, fltCr) < 0) {
            writeError("There aren't enough transports in the fleet.");
            return undefined;
          } else if (grndID.objTyp === Flt && fleetCargoSpace(grnSh, grnCr) < 0) {
            if (!ownGround) balanceFleet(grnSh, grnCr);
            else {
              writeError("There aren't enough transports left in the fleet.");
              return undefined;
            }
          }
          return 'ok';
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => 'cancel' },
    ],
  });
  if (result !== 'ok') return false;

  if (!ownGround) {
    // Send message if player left stuff.
    let thgI = fgt;
    while (thgI !== SRM && resTrans[thgI] >= 0) thgI++;

    if (thgI !== SRM) {
      const locn = loc(Limbo, grndID);
      addNews(groundStatus, TrnsShp, locn, player, 0, 0);
      for (thgI = fgt; thgI <= tri; thgI++) addNews(groundStatus, Trns2, locn, -resTrans[thgI], thgI, 0);
    }
  }

  for (let thgI = fgt; thgI <= tri; thgI++) {
    grnShIO[thgI] = grnSh[thgI];
    grnCrIO[thgI] = grnCr[thgI];
    fltShIO[thgI] = fltSh[thgI];
    fltCrIO[thgI] = fltCr[thgI];
  }
  return true;
}

/* ---------------------------------------------------------------- MAIN ROUTINES */

export async function launchFleetCommand(ui: UIContext, fleetName: string, launchID: IDNumber, dest: XYCoord): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  const fltSh: ShipArray = newResArray();
  const fltCr: CargoArray = newResArray();

  const grnSh = getShips(launchID).slice();
  const grnCr = getCargo(launchID).slice();
  const groundStatus = getStatus(launchID);

  // FleetName[1]:=UpCase(FleetName[1]);
  fleetName = fleetName.substring(0, 1).replace(/[a-z]/, (c) => c.toUpperCase()) + fleetName.substring(1);
  const grnName = objectName(player, launchID, LongFormat);

  await inputNewDistribution(ui, launchID, groundStatus, grnSh, grnCr, fltSh, fltCr, {
    title: 'Deploy Fleet',
    intro: fleetName + ' ready to be deployed from ' + grnName + '.',
    ok: 'Deploy',
    groundCaption: objectName(player, launchID, ShortFormat),
    fleetCaption: fleetName,
  });

  // (When cancelled the new fleet is still empty, so nothing is deployed.)
  if (!noShips(fltSh)) {
    const fltID = deployFleet(player, launchID, fltSh, fltCr, dest);
    if (!sameID(fltID, EmptyQuadrant)) {
      addName(player, loc(Limbo, fltID), fleetName);
      ui.message(fleetName + ' deployed, ' + myLord(player) + '.');
    } else {
      ui.message('(ERROR: Discrepancy in SetOfActiveFleets.)');
    }
    ui.error('');
  }

  ui.refresh();
}

export async function abortFleetCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  const fltName = objectName(player, fltID, ShortFormat);
  // get non-empire ground
  const ground = await getGround(ui, fltID, false, false, 'Abort Fleet:',
    'What do you wish to join the fleet with, ' + myLord(player) + '?');

  if (ground !== null) {
    const grnName = objectName(player, ground, LongFormat);
    let ok = true;

    if (getStatus(ground) !== player) {
      ok = await confirm([
        myLord(player) + ', ' + grnName + ' is not part of ' + empireName(player) + '.',
        'Are you sure you want to abort the fleet?',
      ], { title: 'Abort Fleet:', danger: true });
    }

    const grnShp = getShips(ground);
    const fltShp = getShips(fltID);
    let shI = trn;
    while (shI >= fgt && grnShp[shI] + fltShp[shI] <= 9999) shI--;

    // (The original asked this second question even after a "no" to the first.)
    if (ok && shI >= fgt) {
      ok = await confirm([
        myLord(player) + ', an object cannot hold so many ships--some will be lost.',
        'Are you sure you want to abort the fleet?',
      ], { title: 'Abort Fleet:', danger: true });
    }

    if (ok) {
      abortFleet(fltID, ground, true);
      destroyFleet(fltID);

      if (ground.objTyp === Flt) ui.message(fltName + ' has been joined with ' + grnName + ', ' + myLord(player) + '.');
      else ui.message(fltName + ' has been aborted to ' + grnName + ', ' + myLord(player) + '.');
    }
  }
  ui.refresh();
}

export async function changeDestinationCommand(ui: UIContext, fltID: IDNumber, newDestination: XYCoord): Promise<void> {
  const player = ui.player;
  setFleetDestination(fltID, newDestination);

  const fltName = objectName(player, fltID, ShortFormat);
  const newDestName = getName(player, loc(newDestination, EmptyQuadrant), ShortFormat);

  ui.message('New destination for ' + fltName + ': ' + newDestName);
  ui.error('');
  ui.refresh();
}

export async function transferFleetCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  const ground = await getGround(ui, fltID, false, false, 'Transfer Fleet:',
    'What shall I use as the target of the transfer, ' + myLord(player) + '?');
  if (ground !== null) {
    const fltName = objectName(player, fltID, ShortFormat);
    const grnName = objectName(player, ground, LongFormat);

    const fltSh = getShips(fltID).slice();
    const grnSh = getShips(ground).slice();
    const fltCr = getCargo(fltID).slice();
    const grnCr = getCargo(ground).slice();

    const groundStatus = getStatus(ground);

    const done = await inputNewDistribution(ui, ground, groundStatus, grnSh, grnCr, fltSh, fltCr, {
      title: 'Transfer Fleet',
      intro: fltName + ' ready for transfer with ' + grnName,
      ok: 'Transfer',
      groundCaption: objectName(player, ground, ShortFormat),
      fleetCaption: fltName,
    });

    // Cancel leaves everything as it was (in the original <Esc> ended the transfer and applied it;
    // even an unchanged distribution re-fuels the fleet from a world's trillum, so the engine is
    // not called at all when the player backs out).
    if (done) {
      changeCompositionOfFleet(fltID, ground, fltSh, fltCr, grnSh, grnCr);

      ui.message('Transfer from ' + fltName + ' to ' + grnName + ' completed.');
      ui.error('');
    }
  }
  ui.refresh();
}

export async function refuelFleetCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;

  // can only refuel at empire worlds
  const ground = await getGround(ui, fltID, true, true, 'Refuel Fleet:',
    'Where shall I refuel from, ' + myLord(player) + '?');
  if (ground !== null) {
    const tonsOnGround = getTrillum(ground);
    const fltSh = getShips(fltID);
    const fltFuel = getFleetFuel(fltID);
    const maxFuel = fuelCapacity(fltSh);
    const tonsNeeded = trunc((maxFuel - fltFuel) / FuelPerTon) + 1;
    const maxTri = lesserInt(tonsNeeded, tonsOnGround);

    const fltN = objectName(player, fltID, ShortFormat);
    const grnN = objectName(player, ground, LongFormat);

    const headline = sameID(fltID, ground)
      ? fltN + ' ready to refuel with trillum in cargo.'
      : fltN + ' ready to refuel with trillum from ' + grnN + '.';

    // GetTrillumToUse
    const maxTriN = String(maxTri);
    const inp = h('input', {
      id: 'refuel-tons', type: 'text', inputMode: 'numeric', class: 'num-input', maxLength: 6, autocomplete: 'off',
      value: maxTriN,
    });
    const err = h('div', { class: 'dlg-error', role: 'alert' });
    const trillum = await openDialog<number>({
      title: 'Refuel Fleet:',
      body: h('div', null,
        h('div', { class: 'dlg-text' }, h('p', null, headline)),
        h('div', { class: 'refuel-row' },
          h('label', { for: 'refuel-tons' }, 'Tons of trillum (max: ' + maxTriN + ' tons ):'),
          inp,
          h('button', { type: 'button', class: 'mini', title: 'Use the maximum', onclick: () => { inp.value = maxTriN; err.textContent = ''; inp.focus(); } }, 'max'),
        ),
        h('p', { class: 'dim' }, 'Leave empty (or 0) to use the maximum.'),
        err,
      ),
      buttons: [
        {
          label: 'Refuel',
          kind: 'primary',
          action: () => {
            // InputIntegerDisplayScreen: '' is 0, anything that is not a number is -MaxInt.
            const text = inp.value.trim();
            let triInp = text === '' ? 0 : /^[+-]?\d+$/.test(text) ? Number(text) : -MaxInt;
            if (triInp === 0) {
              triInp = maxTri; // Maximum used as default.
            } else if (triInp > maxTri) {
              err.textContent = 'The maximum amount allowable is ' + maxTriN + ' tons, ' + myLord(player) + '.';
              inp.select();
              return undefined;
            } else if (triInp < 0) {
              err.textContent = 'That is a most bizarre request, ' + myLord(player) + '.';
              inp.select();
              return undefined;
            }
            return triInp;
          },
        },
        { label: 'Cancel', kind: 'cancel', action: () => -1 },
      ],
    });
    // (The original could not be left without refuelling; Cancel here changes nothing.)
    if (trillum !== null && trillum >= 0) refuelFleet(fltID, ground, trillum);
  }

  ui.message('');
  ui.error('');
  ui.refresh();
}

export async function launchProbeCommand(ui: UIContext, coord: XYCoord): Promise<void> {
  const player = ui.player;
  const pNum = getProbe(player);
  if (pNum === 0) {
    ui.message("I'm sorry, " + myLord(player) + ' there are no more probes available.');
    ui.error('');
  } else {
    launchProbe(player, pNum, coord);

    const pNumN = String(11 - pNum);
    const locN = getName(player, loc(coord, EmptyQuadrant), LongFormat);
    ui.message('Probe #' + pNumN + ' launched to ' + locN);
    ui.error('');
  }
  ui.refresh();
}

export async function mineSweeperCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  const xyc = getCoord(fltID);
  const emp = enemyMine(xyc);
  if (emp === Indep) {
    ui.message('No SRMs found, ' + myLord(player) + '.');
  } else {
    if (emp !== player) addNews(enemyMine(xyc), SRMClear, loc(xyc, EmptyQuadrant), player, 0, 0);
    putMine(xyc, Indep);
    clrMineScout(xyc);

    ui.message('Mine sweeping completed, ' + myLord(player) + '.');
  }
  ui.refresh();
}

/** Pascal SourceError: the message for a compile error. */
function sourceErrorLine(error: number, lineNo: number): string {
  const lineNumStr = String(lineNo);
  switch (error) {
    case BadCommandOER: return 'Unknown command in line ' + lineNumStr;
    case BadDestOER: return 'Unknown destination in line ' + lineNumStr;
    case BadResourceOER: return 'Unknown resource in line ' + lineNumStr;
    case BadTransferOER: return 'Bad transfer value in line ' + lineNumStr;
    default: return 'Error in line ' + lineNumStr;
  }
}

/** A reminder of the order language (ORDERS.PAS ParseLine, FLEET.PAS ExecuteFleetOrders). */
function ordersHelp(): HTMLElement {
  const text = [
    'One order per line. Only the first four letters of an order count; case does not matter.',
    '',
    '  DESTination <place>       head for a named place or coordinates (one word, no blanks)',
    '  TRANsfer <n> <resource>   at one of your worlds or bases: +n loads n, -n unloads n',
    '  SRMSweep                  clear the SRM field in the sector (needs 100 starships)',
    '  WAIT                      do nothing more until next year',
    '  REPEat                    start again from the first order',
    '',
    'Resources: FGT HKR JMP JTN PEN STR TRN  MEN NNJ AMB CHE MET SUP TRI',
    'Orders are carried out each time the fleet has arrived, up to and including the next',
    'DESTination or WAIT. Removing every line cancels the orders.',
  ];
  const el = h('pre', { class: 'lines orders-help dim' });
  clear(el);
  el.textContent = text.join('\n');
  return el;
}

export async function fleetOrdersCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  let com = fleetNextStatement(fltID);
  let source: string[] = [];
  let oldCode: OrderStructure;
  if (com !== 0) {
    // ASSERT: Fleet already has orders
    oldCode = getFleetCode(fltID);
    source = deCompileOrders(player, oldCode);
    while (source.length && source[source.length - 1].trim() === '') source.pop();
  } else {
    com = 1;
    oldCode = initializeOrders();
  }

  // Edit / compile until the orders compile or the player gives up. A compile error is shown
  // under the editor (which stays open), with the offending line selected.
  let code: OrderStructure = initializeOrders();
  const edited = await editLines('Anacreon: Orders — ' + objectName(player, fltID, ShortFormat), source, {
    intro: ordersHelp(),
    ok: 'Give orders',
    rows: 10,
    validate: (lines) => {
      const r = compileOrders(player, lines);
      if (r.error !== NoOER) {
        const offending = (lines[r.lineNo - 1] ?? '').trim();
        selectEditorLine(r.lineNo);
        return sourceErrorLine(r.error, r.lineNo) + (offending ? ':  ' + offending : '');
      }
      code = r.code;
      return null;
    },
  });
  const abort = edited === null;

  if (!abort) {
    disposeOrders(oldCode);
    const fltN = objectName(player, fltID, LongFormat);
    if (numberOfCommands(code) === 0) {
      disposeOrders(code);
      setFleetNextStatement(fltID, 0);
      ui.message('All orders to ' + fltN + ' cancelled, ' + myLord(player) + '.');
    } else {
      // PASCAL-BUG: when existing orders are edited the fleet keeps its old next-statement
      // number, even if the new orders have fewer statements.
      setFleetNextStatement(fltID, com);
      ui.message('Orders to ' + fltN + ' completed, ' + myLord(player) + '.');
    }
    setFleetCode(fltID, code);
  }

  ui.refresh();
}

/** Select line `lineNo` (1-based) in the open orders editor, so the error is easy to find. */
function selectEditorLine(lineNo: number): void {
  const editors = document.querySelectorAll<HTMLTextAreaElement>('#modal-root textarea.editor');
  const ta = editors.length ? editors[editors.length - 1] : null;
  if (!ta || lineNo < 1) return;
  const lines = ta.value.split('\n');
  let start = 0;
  for (let i = 0; i < lineNo - 1 && i < lines.length; i++) start += lines[i].length + 1;
  const end = start + (lines[lineNo - 1]?.length ?? 0);
  ta.focus();
  ta.setSelectionRange(start, end);
}

export async function fleetCancelOrdersCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');
  const code = getFleetCode(fltID);
  disposeOrders(code);
  setFleetNextStatement(fltID, 0);
  const fltN = objectName(player, fltID, LongFormat);
  ui.message('All orders to ' + fltN + ' cancelled, ' + myLord(player) + '.');
  ui.refresh();
}
