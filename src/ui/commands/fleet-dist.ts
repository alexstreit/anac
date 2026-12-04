/**
 * The ship / cargo distribution form used by Deploy and Transfer (Pascal InputNewDistribution,
 * FLTCOMM.PAS), in the new form style: one stepper per ship and cargo type, a live cargo-hold
 * meter and previews of what the engine can compute without side effects.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import { h } from '../dom';
import { openDialog } from '../dialogs';
import type { UIContext } from '../ctx';
import {
  CargoArray, Empire, IDNumber, ResourceTypes, Resources, ShipArray, XYCoord,
  Base, Flt, Limbo, Pln, SRM,
  fgt, jmp, jtn, men, pen, ssp, tri, trn,
  loc, newResArray,
} from '../../engine/types';
import { lesserInt, round } from '../../engine/int';
import { distance, fleetCargoSpace, fuelCapacity, fuelConsumption, noShips, thgLmt } from '../../engine/misc';
import { CargoSpace, FuelPerTon, ThingNames, TrnAdj } from '../../engine/datacnst';
import { empireName, getCoord, myLord } from '../../engine/primintr';
import { balanceFleet } from '../../engine/intrface';
import { addNews, Trns2, TrnsShp } from '../../engine/news';
import { meter, stepperRow, stickyFoot, type Stepper } from '../next/kit';

/** Plain names of the things a fleet can hold, [fgt..tri]. */
export const PlainNames: Record<number, string> = {
  [fgt]: 'Fighter squadrons', [fgt + 1]: 'Hunter-killers', [jmp]: 'Jumpships', [jtn]: 'Jumptransports',
  [pen]: 'Penetrators', [ssp]: 'Starships', [trn]: 'Transports',
  [men]: 'Legions', [men + 1]: 'Ninja legions', [men + 2]: 'Ambrosia', [men + 3]: 'Chemicals',
  [men + 4]: 'Metals', [men + 5]: 'Supplies', [tri]: 'Trillum',
};

/** Fuel figures are shown as whole numbers (the engine keeps fractions). */
export function fuelText(units: number): string {
  return String(Math.round(units));
}

export function plural(n: number, one: string, many = one + 's'): string {
  return n + ' ' + (n === 1 ? one : many);
}

export interface DistributionOptions {
  title: string;
  /** One sentence saying what is about to happen. */
  intro: string;
  ok: string;
  /** Short names of the two sides. */
  groundName: string;
  fleetName: string;
  /** Deploy: the fleet does not exist yet (it starts with an empty tank and must get some ships). */
  newFleet: boolean;
  /** Fuel the fleet has now (0 for a new fleet). */
  fleetFuel: number;
  /** Deploy: where the fleet will go (for the distance). */
  dest?: XYCoord;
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
 *  - the stepper (−, +, typing the amount the fleet should hold) = one GetChange per row, from
 *    the amounts the row had when the form opened (or after its last All / None);
 *  - "All"  = FillFleet;
 *  - "None" = EmptyFleet.
 */
export async function inputNewDistribution(
  ui: UIContext, grndID: IDNumber, groundStatus: Empire,
  grnShIO: ShipArray, grnCrIO: CargoArray, fltShIO: ShipArray, fltCrIO: CargoArray,
  opts: DistributionOptions,
): Promise<boolean> {
  const player = ui.player;
  const ownGround = groundStatus === player;
  const groundIsFleet = grndID.objTyp === Flt;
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

  /* ---- rows: every type that either side (that the player may take from) has ---- */
  const rowTypes: ResourceTypes[] = [];
  for (let thgI = fgt; thgI <= tri; thgI++) {
    const inFlt = getCurrentValue(thgI, fltSh, fltCr);
    const onGrn = ownGround ? getCurrentValue(thgI, grnSh, grnCr) : 0;
    if (inFlt > 0 || onGrn > 0) rowTypes.push(thgI);
  }

  /* ---- elements ---- */
  const errEl = h('div', { class: 'dlg-error', role: 'alert' });
  const holdMeter = meter('Cargo hold of ' + opts.fleetName);
  const groundMeter = groundIsFleet && ownGround ? meter('Cargo hold of ' + opts.groundName) : null;
  const fuelEl = h('p', { class: 'fl-preview' });
  const fateEl = h('p', { class: 'fl-preview fl-warn' });
  interface Row {
    stepper: Stepper; stepOpts: Parameters<typeof stepperRow>[0]; note: HTMLElement; all: HTMLButtonElement | null; none: HTMLButtonElement;
    /** The amounts the stepper counts from. */
    base: { inFlt: number; onGrn: number; trans: number };
  }
  const rows = new Map<ResourceTypes, Row>();
  let syncing = false;

  const writeError = (line: string): void => {
    errEl.textContent = line;
  };

  const takeBase = (point: ResourceTypes): void => {
    rows.get(point)!.base = {
      inFlt: getCurrentValue(point, fltSh, fltCr),
      onGrn: getCurrentValue(point, grnSh, grnCr),
      trans: resTrans[point],
    };
  };

  const holdText = (sh: ShipArray, cr: CargoArray, m: ReturnType<typeof meter>, who: string): void => {
    const capacity = sh[trn] + sh[jtn] * TrnAdj[jtn];
    let used = 0;
    for (let thgI = men; thgI <= tri; thgI++) used += cr[thgI] / CargoSpace[thgI];
    // The rule is the engine's: FleetCargoSpace (rounded to whole transports) must not be negative.
    const over = fleetCargoSpace(sh, cr) < 0;
    const fig = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));
    m.set(
      capacity > 0 ? used / capacity : used > 0 ? 1 : 0,
      capacity === 0 && used === 0
        ? who + ': no transports, so no room for troops or cargo.'
        : who + ': cargo fills ' + fig(used) + ' of ' + fig(capacity) + ' transport loads' + (over ? ' — too much!' : ''),
      over,
    );
  };

  /** UpdateDisplay. */
  const updateDisplay = (): void => {
    syncing = true;
    for (const thgI of rowTypes) {
      const row = rows.get(thgI)!;
      const inFlt = getCurrentValue(thgI, fltSh, fltCr);
      const onGrn = getCurrentValue(thgI, grnSh, grnCr);
      const isShip = thgI <= trn;
      const b = row.base;
      // What the stepper can reach with one GetChange from the base amounts.
      const max = ownGround ? lesserInt(9999, b.inFlt + b.onGrn) : b.inFlt;
      row.stepper.setMax(max);
      // − / + move cargo by about a tenth of the fleet's hold at a time (ships: a tenth of what there is).
      if (!isShip) {
        const loads = fltSh[trn] + fltSh[jtn] * TrnAdj[jtn];
        row.stepOpts.step = loads > 0 ? CargoSpace[thgI] * Math.max(1, Math.round(loads / 10)) : undefined;
      }
      if (row.stepper.get() !== inFlt) row.stepper.set(inFlt);
      // Nothing can be moved in a row where neither side (that the player may take from) has any.
      const inert = inFlt === 0 && (!ownGround || onGrn === 0);
      row.stepper.el.classList.toggle('inert', inert);
      row.stepper.el.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')
        .forEach((c) => { c.disabled = inert; });

      const parts: string[] = [];
      parts.push(ownGround
        ? onGrn + (groundIsFleet ? ' in ' : ' at ') + opts.groundName
        : '???? ' + (groundIsFleet ? 'in ' : 'at ') + opts.groundName);
      if (isShip) {
        if (TrnAdj[thgI] > 0) parts.push('carries ' + TrnAdj[thgI] + ' load each');
      } else {
        parts.push(CargoSpace[thgI] + ' per transport load');
      }
      // PASCAL-BUG (ThgLmt): whatever would take a side above 9999 is destroyed. Say so.
      const lost = ownGround ? b.inFlt + b.onGrn - (inFlt + onGrn) : 0;
      row.note.textContent = parts.join(' · ');
      if (lost > 0) {
        row.note.appendChild(h('span', { class: 'fl-lost' },
          ' Warning: ' + lost + ' would be lost — nothing can hold more than 9999.'));
      }
    }
    syncing = false;

    holdText(fltSh, fltCr, holdMeter, opts.fleetName);
    if (groundMeter) holdText(grnSh, grnCr, groundMeter, opts.groundName);

    // Previews (pure arithmetic of MISC.PAS FuelCapacity / FuelConsumption).
    const fleetEmpty = noShips(fltSh);
    if (fleetEmpty) {
      fuelEl.textContent = '';
    } else {
      const capacity = fuelCapacity(fltSh);
      const perYear = fuelConsumption(fltSh, fltCr);
      let line = 'Fuel: tank holds ' + fuelText(capacity) + ', uses ' + fuelText(perYear) + ' a year — a full tank lasts ' +
        plural(Math.trunc(capacity / perYear), 'year') + '.';
      if (ownGround && (grndID.objTyp === Pln || grndID.objTyp === Base)) {
        // ChangeCompositionOfFleet tops the tank up from the trillum left on the ground.
        const tonsNeeded = round((capacity - opts.fleetFuel) / FuelPerTon);
        const tonsOnGround = grnCr[tri];
        if (tonsNeeded > 0) {
          line += tonsOnGround >= tonsNeeded
            ? ' Filling it takes ' + tonsNeeded + ' kt of trillum from ' + opts.groundName + '.'
            : ' There is only ' + tonsOnGround + ' kt of trillum left at ' + opts.groundName + ': the tank will not be full (' +
              tonsNeeded + ' kt needed).';
        }
      }
      fuelEl.textContent = line;
    }
    if (opts.newFleet) fateEl.textContent = '';
    else if (fleetEmpty) fateEl.textContent = 'No ships are left in ' + opts.fleetName + ': it will be disbanded.';
    else if (groundIsFleet && noShips(grnSh)) fateEl.textContent = 'No ships are left in ' + opts.groundName + ': it will be merged into ' + opts.fleetName + '.';
    else fateEl.textContent = '';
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

  /**
   * The stepper: the fleet should hold `value`. One GetChange from the row's base amounts,
   * however many taps or keystrokes it takes.
   */
  const applyStepper = (point: ResourceTypes, value: number): void => {
    if (syncing) return;
    const b = rows.get(point)!.base;
    setCurrentValue(point, fltSh, fltCr, b.inFlt);
    setCurrentValue(point, grnSh, grnCr, b.onGrn);
    resTrans[point] = b.trans;
    writeError(value !== b.inFlt ? getChange(point, value - b.inFlt) ?? '' : '');
    updateDisplay();
  };

  /* ---- rows ---- */
  const shipGroup = h('div', { class: 'nx-step-group' }, h('h4', null, 'Ships'));
  const cargoGroup = h('div', { class: 'nx-step-group' }, h('h4', null, 'Troops and cargo'));
  let anyShips = false;
  let anyCargo = false;
  for (const thgI of rowTypes) {
    const isShip = thgI <= trn;
    const name = PlainNames[thgI];
    const label = name + ' in ' + opts.fleetName;
    const stepOpts: Parameters<typeof stepperRow>[0] = {
      label, max: 0, value: 0, allLabel: null,
      onChange: (v) => applyStepper(thgI, v),
    };
    const stepper = stepperRow(stepOpts);
    // The visible label is just the name; the full phrase stays as the accessible name of the field.
    const strong = stepper.el.querySelector('.nx-step-label strong')!;
    strong.textContent = name;
    if (thgI === men + 2 || thgI === tri) strong.appendChild(h('span', { class: 'fl-unit' }, ' kilotons'));
    else if (thgI > men + 2) strong.appendChild(h('span', { class: 'fl-unit' }, ' megatons'));
    const note = stepper.el.querySelector<HTMLElement>('.nx-step-label > span')!;
    const quick = (text: string, title: string, act: () => void): HTMLButtonElement =>
      h('button', {
        type: 'button', class: 'nx-all', title, 'aria-label': title,
        onclick: () => { act(); takeBase(thgI); updateDisplay(); },
      }, text);
    const none = quick('None',
      groundIsFleet && !isShip
        ? 'Move as much ' + name.toLowerCase() + ' to ' + opts.groundName + ' as its transports can take'
        : 'Leave no ' + name.toLowerCase() + ' in ' + opts.fleetName,
      () => emptyFleet(thgI));
    // Nothing can be taken from foreign ground, so there is no "All" there.
    const all = ownGround
      ? quick('All',
        isShip ? 'Put all ' + name.toLowerCase() + ' in ' + opts.fleetName
          : 'Load as much ' + name.toLowerCase() + ' as the transports of ' + opts.fleetName + ' can carry',
        () => fillFleet(thgI))
      : null;
    const ctl = stepper.el.querySelector('.nx-stepper')!;
    ctl.insertBefore(none, ctl.firstChild);
    if (all) ctl.appendChild(all);
    rows.set(thgI, { stepper, stepOpts, note, all, none, base: { inFlt: 0, onGrn: 0, trans: 0 } });
    takeBase(thgI);
    if (isShip) { shipGroup.appendChild(stepper.el); anyShips = true; } else { cargoGroup.appendChild(stepper.el); anyCargo = true; }
  }

  const startOver = (): void => {
    for (let thgI = fgt; thgI <= tri; thgI++) {
      grnSh[thgI] = grnShIO[thgI];
      grnCr[thgI] = grnCrIO[thgI];
      fltSh[thgI] = fltShIO[thgI];
      fltCr[thgI] = fltCrIO[thgI];
      resTrans[thgI] = 0;
    }
    for (const thgI of rowTypes) takeBase(thgI);
    writeError('');
    updateDisplay();
  };

  const subParts: string[] = [];
  if (opts.dest) {
    const d = distance(getCoord(grndID), opts.dest);
    subParts.push(d === 0 ? 'The destination is this very sector.' : 'The destination is ' + plural(d, 'sector') + ' away.');
  }
  subParts.push('Set how much ' + opts.fleetName + ' should hold; the rest stays ' + (groundIsFleet ? 'in ' : 'at ') + opts.groundName + '.');
  if (!ownGround) {
    subParts.push('This is not ' + empireName(player) + ' territory: you can leave ships and cargo there, ' +
      'but not take any, and what it holds is unknown (????).');
  }

  // (Focus goes to the form itself, not a number field: on a phone that would pop up the keyboard.)
  const body = h('div', { class: 'nx-deploy fl-dist', tabIndex: -1 },
    h('p', { class: 'fl-intro' }, opts.intro),
    h('p', { class: 'nx-sub' }, subParts.join(' ')),
    rowTypes.length === 0 ? h('p', { class: 'nx-sub' }, 'There is nothing to transfer.') : null,
    anyShips ? shipGroup : null,
    anyCargo ? cargoGroup : null,
    rowTypes.length
      ? h('p', { class: 'fl-reset' }, h('button', { type: 'button', class: 'fl-link', onclick: startOver }, 'Start over'))
      : null,
    stickyFoot(holdMeter.el, groundMeter ? groundMeter.el : null, fuelEl, fateEl, errEl),
  );
  updateDisplay();

  const result = await openDialog<'ok' | 'cancel'>({
    title: opts.title,
    body,
    width: 'min(96vw, 34rem)',
    class: 'nx-sheet-dialog',
    focus: body,
    buttons: [
      {
        label: opts.ok,
        kind: 'primary',
        action: () => {
          updateDisplay();
          if (opts.newFleet && noShips(fltSh) && fleetCargoSpace(fltSh, fltCr) >= 0) {
            // (The original silently deployed nothing; a fleet needs ships.)
            writeError('Choose at least some ships for the fleet, ' + myLord(player) + '.');
            return undefined;
          }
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
