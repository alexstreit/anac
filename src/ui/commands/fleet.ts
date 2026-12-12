/**
 * Fleet commands: deploy, abort/join, destination, transfer, refuel, probes, SRM sweeping, orders.
 *
 * Translated from FLTCOMM.PAS (the rules) with a redesigned interaction (phone-first forms).
 * The ship/cargo distribution form is in ./fleet-dist.ts.
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import './fleet.css';
import { h } from '../dom';
import { confirm, editLines, openDialog, openDialogHandle, type DialogHandle } from '../dialogs';
import type { UIContext } from '../ctx';
import {
  CargoArray, Empire, IDNumber, OrderStructure, ShipArray, XYCoord,
  Base, EmptyQuadrant, Flt, Indep, Limbo, MaxNoOfFleets, Pln,
  fgt, tri, trn,
  id, loc, newResArray,
} from '../../engine/types';
import { lesserInt, trunc } from '../../engine/int';
import { distance, fuelCapacity, fuelConsumption, noShips, sameID, sameXY } from '../../engine/misc';
import { FuelPerTon } from '../../engine/datacnst';
import {
  LongFormat, ShortFormat,
  addName, empireName, enemyMine, getCargo, getCoord, getFleetFuel, getFleets, getLocation, getName,
  getObject, getProbe, getShips, getStatus, getTrillum, launchProbe, myLord, objectName, putMine, scouted,
} from '../../engine/primintr';
import { estimatedDateOfArrival } from '../../engine/intrface';
import { clrMineScout } from '../../engine/galaxy';
import { addNews, SRMClear } from '../../engine/news';
import {
  abortFleet, changeCompositionOfFleet, deployFleet, destroyFleet, getFleetDestination, refuelFleet, setFleetDestination,
} from '../../engine/fleet';
import {
  BadCommandOER, BadDestOER, BadResourceOER, BadTransferOER, NoOER,
  compileOrders, deCompileOrders, disposeOrders, fleetNextStatement, getFleetCode, initializeOrders,
  numberOfCommands, setFleetCode, setFleetNextStatement,
} from '../../engine/orders';
import { cap, meter, ownerChip, stat, statGrid, stepperRow, stickyFoot } from '../next/kit';
import { empireColor } from '../next/nextmap';
import { PlainNames, fuelText, inputNewDistribution, plural } from './fleet-dist';

/* ------------------------------------------------------------------ GetGround */

/**
 * Pascal GetGround: a menu of what the fleet can exchange with in its sector — the scouted fleets
 * there (only the player's when `playerOnly`; the fleet itself only when `includeFleet`), then the
 * world/starbase (only the player's when `playerOnly`). Shown as a list of cards; resolves null
 * when cancelled (Exit).
 */
async function getGround(
  ui: UIContext, fltID: IDNumber, playerOnly: boolean, includeFleet: boolean, comName: string, promptLine: string,
  detail?: (ground: IDNumber) => string,
): Promise<IDNumber | null> {
  const player = ui.player;
  const xyc = getCoord(fltID);
  const potentialGround: IDNumber[] = [];
  const empires: Empire[] = [];
  const addGround = (ground: IDNumber, emp: Empire): void => {
    potentialGround.push(ground);
    empires.push(emp);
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

  let handle: DialogHandle<number> | null = null;
  const cards = potentialGround.map((ground, i) => {
    const emp = empires[i];
    const what = sameID(ground, fltID) ? 'This fleet itself'
      : ground.objTyp === Flt ? 'Fleet in this sector'
        : ground.objTyp === Base ? 'Starbase in this sector' : 'World in this sector';
    const extra = detail ? detail(ground) : '';
    return h('button', {
      type: 'button', class: 'nx-row fl-ground' + (emp === player ? ' own' : ''),
      onclick: () => handle?.close(i),
    },
      h('i', { class: 'nx-dot', style: { background: empireColor(emp) }, 'aria-hidden': 'true' }),
      h('span', { class: 'nx-row-main' },
        h('strong', null, cap(objectName(player, ground, LongFormat))),
        h('span', null, what + (extra ? ' · ' + extra : ''))),
      h('span', { class: 'nx-row-right' }, ownerChip(emp, player)));
  });
  handle = openDialogHandle<number>({
    title: comName,
    body: h('div', null, h('p', { class: 'fl-intro' }, promptLine), h('div', { class: 'fl-grounds' }, cards)),
    width: 'min(96vw, 30rem)',
    focus: cards[0],
    buttons: [{ label: 'Cancel', kind: 'cancel', action: () => -1 }],
  });
  const choice = await handle.promise;
  return choice === null || choice < 0 ? null : potentialGround[choice];
}

/** A short name for use in a sentence: bare coordinates become "sector 3,4". */
function placeName(name: string): string {
  return /^-?\d+,-?\d+$/.test(name.trim()) ? 'sector ' + name.trim() : name;
}

/** "3 sectors away, arriving in about 2 years" for a fleet (or moving starbase) that has a destination. */
function travelText(fltID: IDNumber): string {
  const d = distance(getCoord(fltID), getFleetDestination(fltID));
  if (d === 0) return '';
  const eda = estimatedDateOfArrival(fltID);
  return plural(d, 'sector') + ' away, arriving in about ' + plural(eda, 'year');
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
  const destName = getName(player, loc(dest, EmptyQuadrant), ShortFormat);

  await inputNewDistribution(ui, launchID, groundStatus, grnSh, grnCr, fltSh, fltCr, {
    title: 'Deploy ' + fleetName,
    intro: fleetName + ' is ready to be deployed from ' + grnName + ' to ' + destName + '.',
    ok: 'Deploy',
    groundName: placeName(objectName(player, launchID, ShortFormat)),
    fleetName,
    newFleet: true,
    fleetFuel: 0,
    dest,
  });

  // (When cancelled the new fleet is still empty, so nothing is deployed.)
  if (!noShips(fltSh)) {
    const fltID = deployFleet(player, launchID, fltSh, fltCr, dest);
    ui.error('');
    if (!sameID(fltID, EmptyQuadrant)) {
      addName(player, loc(Limbo, fltID), fleetName);
      // PORT: every ship was taken from the fleet it was split from, so nothing is left of that one.
      if (launchID.objTyp === Flt && noShips(getShips(launchID))) destroyFleet(launchID);
      const travel = travelText(fltID);
      ui.message(fleetName + ' deployed, ' + myLord(player) + (travel ? ': ' + travel + '.' : '.'));
      ui.refresh();
      ui.select(fltID);
      return;
    }
    ui.message('(ERROR: Discrepancy in SetOfActiveFleets.)');
  }

  ui.refresh();
}

export async function abortFleetCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  const fltName = objectName(player, fltID, ShortFormat);
  // get non-empire ground
  const ground = await getGround(ui, fltID, false, false, 'Disband ' + fltName,
    'What do you wish to join the fleet with, ' + myLord(player) + '? All its ships, cargo and fuel go there ' +
    'and ' + fltName + ' ceases to exist.');

  if (ground !== null) {
    const grnName = objectName(player, ground, LongFormat);
    const groundEmp = getStatus(ground);
    let ok = true;

    if (groundEmp !== player) {
      ok = await confirm([
        myLord(player) + ', ' + grnName + ' is not part of ' + empireName(player) + '.',
        'Every ship and all the cargo of ' + fltName + ' would be handed over to ' +
          (groundEmp === Indep ? 'its independent rulers' : empireName(groundEmp)) + ', and you cannot take them back.',
        'Are you sure you want to abort the fleet?',
      ], { title: 'Give the fleet away?', ok: 'Hand it over', cancel: 'Keep the fleet', danger: true });
    }

    const grnShp = getShips(ground);
    const fltShp = getShips(fltID);
    let shI = trn;
    while (shI >= fgt && grnShp[shI] + fltShp[shI] <= 9999) shI--;

    // (The original asked this second question even after a "no" to the first.)
    if (ok && shI >= fgt) {
      // On the player's own ground the types can be named; what foreign ground holds is not known.
      const which: string[] = [];
      if (groundEmp === player) {
        for (let t = fgt; t <= trn; t++) {
          if (grnShp[t] + fltShp[t] > 9999) which.push((grnShp[t] + fltShp[t] - 9999) + ' ' + PlainNames[t].toLowerCase());
        }
      }
      ok = await confirm([
        myLord(player) + ', an object cannot hold so many ships--some will be lost.',
        'Nothing can hold more than 9999 ships of one kind' +
          (which.length ? ': ' + which.join(', ') + ' would be destroyed.' : '; the surplus would be destroyed.'),
        'Are you sure you want to abort the fleet?',
      ], { title: 'Ships will be lost', ok: 'Abort anyway', cancel: 'Keep the fleet', danger: true });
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

  // After the change: how far it is and when the engine expects the fleet there.
  const travel = travelText(fltID);
  ui.message('New destination for ' + fltName + ': ' + newDestName +
    (travel ? ' — ' + travel + '.' : ' — it is already there and will stay.'));
  ui.error('');
  ui.refresh();
}

export async function transferFleetCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  const fltName = objectName(player, fltID, ShortFormat);
  const ground = await getGround(ui, fltID, false, false, 'Transfer: ' + fltName,
    'What shall I use as the target of the transfer, ' + myLord(player) + '?');
  if (ground !== null) {
    const grnName = objectName(player, ground, LongFormat);

    const fltSh = getShips(fltID).slice();
    const grnSh = getShips(ground).slice();
    const fltCr = getCargo(fltID).slice();
    const grnCr = getCargo(ground).slice();

    const groundStatus = getStatus(ground);

    const done = await inputNewDistribution(ui, ground, groundStatus, grnSh, grnCr, fltSh, fltCr, {
      title: 'Transfer: ' + fltName,
      intro: fltName + ' is ready for transfer with ' + grnName + '.',
      ok: 'Transfer',
      groundName: placeName(objectName(player, ground, ShortFormat)),
      fleetName: fltName,
      newFleet: false,
      fleetFuel: getFleetFuel(fltID),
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
  const fltN = objectName(player, fltID, ShortFormat);
  let result = '';

  // can only refuel at empire worlds
  const ground = await getGround(ui, fltID, true, true, 'Refuel ' + fltN,
    'Where shall I refuel from, ' + myLord(player) + '?',
    (g) => (sameID(g, fltID) ? 'its own cargo: ' : 'has ') + getTrillum(g) + ' kt of trillum');
  if (ground !== null) {
    const tonsOnGround = getTrillum(ground);
    const fltSh = getShips(fltID);
    const fltFuel = getFleetFuel(fltID);
    const maxFuel = fuelCapacity(fltSh);
    const tonsNeeded = trunc((maxFuel - fltFuel) / FuelPerTon) + 1;
    const maxTri = lesserInt(tonsNeeded, tonsOnGround);

    const own = sameID(fltID, ground);
    const grnN = objectName(player, ground, LongFormat);
    const grnShort = own ? 'the cargo hold' : placeName(objectName(player, ground, ShortFormat));

    const headline = own
      ? fltN + ' ready to refuel with trillum in cargo.'
      : fltN + ' ready to refuel with trillum from ' + grnN + '.';

    // GetTrillumToUse. (The original took an empty or 0 entry as "the maximum" and refused more
    // than the maximum or a negative amount; the stepper offers exactly 1..maximum, starting at
    // the maximum.)
    const tank = meter('Fuel tank of ' + fltN);
    const after = h('p', { class: 'fl-preview' });
    const err = h('div', { class: 'dlg-error', role: 'alert' });
    const maxTriN = String(maxTri);
    const update = (tons: number): void => {
      err.textContent = '';
      // RefuelFleet: each kiloton gives FuelPerTon units; the tank cannot hold more than its capacity.
      let fuel = fltFuel + 1.0 * tons * FuelPerTon;
      if (fuel > maxFuel) fuel = maxFuel;
      const full = fuel >= maxFuel;
      tank.set(maxFuel > 0 ? fuel / maxFuel : 0,
        'Tank: ' + fuelText(fltFuel) + ' now, ' + fuelText(fuel) + ' of ' + fuelText(maxFuel) + ' after refuelling' + (full ? ' (full).' : '.'),
        false);
      const cargo = getCargo(fltID).slice();
      if (own) cargo[tri] = cargo[tri] - tons;
      const years = trunc(fuel / fuelConsumption(fltSh, cargo));
      after.textContent = 'That is fuel for about ' + plural(years, 'year') + '. ' +
        (own ? 'The cargo hold' : cap(grnShort)) + ' keeps ' + (tonsOnGround - tons) + ' kt of trillum.';
    };
    const stepper = stepperRow({
      label: 'Trillum to use',
      note: 'kilotons · at most ' + maxTriN + ': ' + (tonsNeeded <= tonsOnGround ? 'that fills the tank' : 'all that ' + grnShort + ' has'),
      min: lesserInt(1, maxTri), max: maxTri, value: maxTri, allLabel: 'Max',
      onChange: update,
    });
    const body = h('div', { class: 'fl-refuel', tabIndex: -1 },
      h('p', { class: 'fl-intro' }, headline),
      statGrid(
        stat('Fuel now', fuelText(fltFuel)),
        stat('Tank holds', fuelText(maxFuel)),
        stat('Uses a year', fuelText(fuelConsumption(fltSh, getCargo(fltID)))),
        stat(own ? 'Trillum in cargo' : 'Trillum there', tonsOnGround + ' kt', tonsOnGround === 0 ? 'bad' : ''),
      ),
      maxTri === 0 ? h('p', { class: 'fl-preview fl-warn' }, 'There is no trillum to refuel with.')
        : fltFuel >= maxFuel ? h('p', { class: 'fl-preview fl-warn' }, 'The tank is already full: refuelling now uses up 1 kt of trillum for nothing.')
          : null,
      stepper.el,
      stickyFoot(tank.el, after, err),
    );
    update(maxTri);
    if (maxTri === 0) stepper.el.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input').forEach((c) => { c.disabled = true; });

    const trillum = await openDialog<number>({
      title: 'Refuel ' + fltN,
      body,
      width: 'min(96vw, 30rem)',
      focus: body,
      buttons: [
        {
          label: 'Refuel',
          kind: 'primary',
          action: () => {
            let triInp = stepper.get();
            if (triInp === 0) {
              triInp = maxTri; // Maximum used as default.
            } else if (triInp > maxTri) {
              err.textContent = 'The maximum amount allowable is ' + maxTriN + ' tons, ' + myLord(player) + '.';
              return undefined;
            } else if (triInp < 0) {
              err.textContent = 'That is a most bizarre request, ' + myLord(player) + '.';
              return undefined;
            }
            return triInp;
          },
        },
        { label: 'Cancel', kind: 'cancel', action: () => -1 },
      ],
    });
    // (The original could not be left without refuelling; Cancel here changes nothing.)
    if (trillum !== null && trillum >= 0) {
      refuelFleet(fltID, ground, trillum);
      result = fltN + ' refuelled with ' + trillum + ' kt of trillum from ' + (own ? 'its cargo' : grnN) + ', ' + myLord(player) +
        ': the tank now holds ' + fuelText(getFleetFuel(fltID)) + ' of ' + fuelText(maxFuel) + '.';
    }
  }

  ui.message(result);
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
    // GetProbe counts the ready probes down: what it returns now is the next one, if any.
    const left = getProbe(player);
    ui.message('Probe #' + pNumN + ' launched to ' + locN + '. ' +
      (left === 0 ? 'That was the last probe that was ready.' : 'More probes are ready.'));
    ui.error('');
  }
  ui.refresh();
}

export async function mineSweeperCommand(ui: UIContext, fltID: IDNumber): Promise<void> {
  const player = ui.player;
  const xyc = getCoord(fltID);
  const emp = enemyMine(xyc);
  const fltN = objectName(player, fltID, ShortFormat);
  const here = getName(player, loc(xyc, EmptyQuadrant), ShortFormat);
  if (emp === Indep) {
    ui.message('No SRMs found, ' + myLord(player) + ': there is no mine field at ' + here + ' for ' + fltN + ' to clear.');
  } else {
    if (emp !== player) addNews(enemyMine(xyc), SRMClear, loc(xyc, EmptyQuadrant), player, 0, 0);
    putMine(xyc, Indep);
    clrMineScout(xyc);

    ui.message('Mine sweeping completed, ' + myLord(player) + ': ' + fltN + ' has cleared the SRM field at ' + here + '.');
  }
  ui.refresh();
}

/** Pascal SourceError: the message for a compile error, with what to do about it. */
function sourceErrorLine(error: number, lineNo: number, offending: string): string {
  const lineNumStr = String(lineNo);
  const quoted = offending ? ' (“' + offending + '”)' : '';
  switch (error) {
    case BadCommandOER:
      return 'Unknown command in line ' + lineNumStr + quoted + '. A line must begin with DESTination, TRANsfer, SRMSweep, WAIT or REPEat.';
    case BadDestOER:
      return 'Unknown destination in line ' + lineNumStr + quoted + '. After DESTination write one of your names for a place or fleet, or coordinates like 12,7 — without blanks.';
    case BadResourceOER:
      return 'Unknown resource in line ' + lineNumStr + quoted + '. Write TRANsfer, an amount and a resource code, e.g. TRANsfer 100 MET.';
    case BadTransferOER:
      return 'Bad transfer value in line ' + lineNumStr + quoted + '. The amount must be a whole number: 100 loads 100, -100 unloads 100.';
    default: return 'Error in line ' + lineNumStr + quoted;
  }
}

/** The open orders editor (the textarea of the top-most dialog). */
function ordersEditor(): HTMLTextAreaElement | null {
  const editors = document.querySelectorAll<HTMLTextAreaElement>('#modal-root textarea.editor');
  return editors.length ? editors[editors.length - 1] : null;
}

/** Add `line` to the orders as a line of its own, after the line the cursor is in. */
function insertOrderLine(line: string, thenType: boolean): void {
  const ta = ordersEditor();
  if (!ta) return;
  const text = ta.value;
  // end of the line the cursor is in
  let at = text.indexOf('\n', ta.selectionEnd);
  if (at < 0) at = text.length;
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const currentEmpty = text.substring(lineStart, at).trim() === '';
  const before = currentEmpty ? text.substring(0, lineStart) : text.substring(0, at) + '\n';
  ta.value = before + line + text.substring(at);
  const caret = before.length + line.length;
  ta.setSelectionRange(caret, caret);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  // Only lines that still need something typed bring up the keyboard.
  if (thenType) ta.focus();
  ta.scrollTop = ta.scrollHeight;
}

/** Put a resource code where the cursor is. */
function insertOrderWord(word: string): void {
  const ta = ordersEditor();
  if (!ta) return;
  const text = ta.value;
  const start = ta.selectionStart;
  const end = ta.selectionEnd;
  const lead = start > 0 && !/[ \n]/.test(text[start - 1]) ? ' ' : '';
  ta.value = text.substring(0, start) + lead + word + text.substring(end);
  const caret = start + lead.length + word.length;
  ta.setSelectionRange(caret, caret);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
}

/** [fgt..tri]: the codes of ORDERS.PAS ResourceName, with what they stand for. */
const OrderResourceCodes = ['FGT', 'HKR', 'JMP', 'JTN', 'PEN', 'STR', 'TRN', 'MEN', 'NNJ', 'AMB', 'CHE', 'MET', 'SUP', 'TRI'];

/**
 * A plain-language guide to the order language (ORDERS.PAS ParseLine, FLEET.PAS ExecuteFleetOrders)
 * with examples that can be tapped into the editor.
 */
function ordersHelp(ui: UIContext, fltID: IDNumber): HTMLElement {
  const player = ui.player;
  const example = (line: string, says: string, thenType: boolean): HTMLElement =>
    h('button', { type: 'button', class: 'fl-ex', title: 'Add this line to the orders', onclick: () => insertOrderLine(line, thenType) },
      h('code', null, line.trim() === line ? line : line + '…'), h('span', null, says));

  // Places the fleet knows a (blank-free) name for: where it is and where it is going.
  const places: string[] = [];
  const addPlace = (xyc: XYCoord): void => {
    if (sameXY(xyc, Limbo)) return;
    const name = getName(player, loc(xyc, EmptyQuadrant), ShortFormat).trim();
    const back = getLocation(player, name);
    const known = !(sameID(back.id, EmptyQuadrant) && sameXY(back.xy, Limbo));
    if (name && !name.includes(' ') && known && !places.includes(name)) places.push(name);
  };
  addPlace(getCoord(fltID));
  addPlace(getFleetDestination(fltID));

  const examples = h('div', { class: 'fl-exs', role: 'group', 'aria-label': 'Example orders' },
    ...places.map((p) => example('DESTination ' + p, 'fly to ' + p, false)),
    example('DESTination ', 'fly to a place: type its name or x,y', true),
    example('TRANsfer 100 MET', 'load 100 metals from your world or base here', false),
    example('TRANsfer -100 MET', 'unload 100 metals there', false),
    example('SRMSweep', 'clear the mine field here (needs 100 starships)', false),
    example('WAIT', 'stop here until next year', false),
    example('REPEat', 'start again from the first line', false),
  );

  const codes = h('div', { class: 'fl-codes', role: 'group', 'aria-label': 'Resource codes' },
    OrderResourceCodes.map((code, i) =>
      h('button', { type: 'button', class: 'fl-code', title: 'Put ' + code + ' where the cursor is', onclick: () => insertOrderWord(code) },
        h('code', null, code), h('span', null, PlainNames[fgt + i].toLowerCase()))));

  const how = h('details', { class: 'nx-details' }, h('summary', null, 'How orders work'),
    h('ul', { class: 'fl-how' },
      h('li', null, 'Each time the fleet arrives at its destination it works down the list, up to and including the next DESTination or WAIT, and carries on from there the next time.'),
      h('li', null, 'TRANsfer only works at one of your own worlds or starbases. A positive amount loads, a negative amount unloads; the fleet never takes more than is there or than its transports can carry.'),
      h('li', null, 'Only the first four letters of an order count (DEST, TRAN, SRMS, WAIT, REPE) and capitals do not matter.'),
      h('li', null, 'A place is one word: one of your names for a world, base or fleet, or coordinates such as 12,7.'),
      h('li', null, 'Giving an empty list cancels the fleet\'s orders.')));
  const res = h('details', { class: 'nx-details' }, h('summary', null, 'Resource codes for TRANsfer'), codes);

  return h('div', { class: 'fl-orders-help' },
    h('p', { class: 'fl-intro' }, 'Orders are a list the fleet follows by itself, one order per line. Tap an example to add it, then change it as you like.'),
    examples, res, how);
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
  const edited = editLines('Orders for ' + objectName(player, fltID, ShortFormat), source, {
    intro: ordersHelp(ui, fltID),
    ok: 'Give orders',
    rows: 6,
    validate: (lines) => {
      const r = compileOrders(player, lines);
      if (r.error !== NoOER) {
        const offending = (lines[r.lineNo - 1] ?? '').trim();
        selectEditorLine(r.lineNo);
        return sourceErrorLine(r.error, r.lineNo, offending);
      }
      code = r.code;
      return null;
    },
  });
  // editLines puts the focus in the editor; start at the top of the guide instead, and on touch
  // screens do not bring up the keyboard before the player wants to type.
  const ta = ordersEditor();
  const win = ta?.closest<HTMLElement>('.dlg-window');
  if (ta && win) {
    if (window.matchMedia('(pointer: coarse)').matches) { ta.blur(); win.focus(); }
    const scroller = win.querySelector<HTMLElement>('.dlg-body');
    if (scroller) scroller.scrollTop = 0;
  }
  const abort = (await edited) === null;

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
      ui.message('Orders to ' + fltN + ' completed, ' + myLord(player) + ': ' +
        plural(numberOfCommands(code), 'order') + ', carried out each time it arrives.');
    }
    setFleetCode(fltID, code);
  }

  ui.refresh();
}

/** Select line `lineNo` (1-based) in the open orders editor, so the error is easy to find. */
function selectEditorLine(lineNo: number): void {
  const ta = ordersEditor();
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
