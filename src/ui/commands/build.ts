/**
 * Construction, warp link frequency, self-destruct and defense commands.
 *
 * Translated from CONSTR.PAS and the live commands of MSCCOMM.PAS
 * (SelfDestructCommand, DefenseCommand; the Holocaust / Artifact / Transaction
 * commands are commented out in the original and are not ported).
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import './build.css';
import { G } from '../../engine/state';
import {
  Base, Con, Flt, Gate,
  DpSpc, HiOrb, Orbit, SbOrb, Grnd,
  SRM, cmp, dis, che, met, sup, tri, fgt, jtn, trn,
  EmptyQuadrant, Limbo, MaxNoOfConstrSites, MaxNoOfFleets, MaxNoOfStargates, MaxNoOfStarbases,
  id, loc, newResArray,
} from '../../engine/types';
import type {
  CargoArray, CargoTypes, ConstrTypes, DefenseDistributionArray, Empire, IDNumber, ShellPos, ShipTypes, XYCoord,
} from '../../engine/types';
import { greaterInt, inter, trunc } from '../../engine/int';
import { sameID, thgLmt } from '../../engine/misc';
import { ConsCargoNeeded, ThingNames, YearsToBuild } from '../../engine/datacnst';
import {
  LongFormat, ShortFormat,
  addName, deleteName, empireName, getBaseType, getCargo, getConstrTimeLeft, getConstrType, getCoord,
  getCoordName, getDefenseSettings, getDefinedName, getEmpireTechnology, getFleets, getGateType, getPopulation, getStatus,
  getWarpLinkFreq, known, location2Index, myLord, objectName, setDefenseSettings, setWarpLinkFreq,
} from '../../engine/primintr';
import { construction, destroyConstruction } from '../../engine/intrface';
import { selfDestructObject } from '../../engine/sbase';
import type { UIContext } from '../ctx';
import { notice, openDialog, openDialogHandle } from '../dialogs';
import type { DialogHandle } from '../dialogs';
import { h } from '../dom';
import { cap, card, listRow, meter, stepperRow, stickyFoot } from '../next/kit';
import type { Meter, Stepper } from '../next/kit';
import { empireColor } from '../next/nextmap';

/** CONSTR.PAS ConsName: ARRAY [ConstrTypes] OF STRING [24] (SRM..dis). */
const ConsName: string[] = [];
ConsName[SRM] = 'SRM field';
ConsName[SRM + 1] = 'command base'; // cmm
ConsName[SRM + 2] = 'fortress'; // frt
ConsName[SRM + 3] = 'industrial complex'; // cmp
ConsName[SRM + 4] = 'outpost'; // out
ConsName[SRM + 5] = 'stargate'; // gte
ConsName[SRM + 6] = 'warp link'; // lnk
ConsName[SRM + 7] = 'jumpspace disrupter'; // dis

/**
 * What each construction is for, in one sentence. Every statement is something the engine does:
 * mines (FLEET UpdateFleet / MineFieldDamage), base scanners (INTRFACE InRangeOfStarbase), moving
 * bases (SBASE), the fortress boost and the gates (PassingThroughFortress / PassingThroughGate),
 * disrupters (InRangeOfDisrupter / InRangeOfMyDisrupter), base defenses (UPDATE).
 */
const ConsPurpose: string[] = [];
ConsPurpose[SRM] = 'A minefield. Enemy jumpship and hunter-killer fleets that enter the sector are stopped and lose ships.';
ConsPurpose[SRM + 1] = 'A starbase you can move. Its scanners watch everything within 5 sectors and it builds heavy defenses.';
ConsPurpose[SRM + 2] = 'The strongest starbase; it can move and scans 5 sectors. Fleets setting out from it cross their first 5 sectors at once.';
ConsPurpose[SRM + 3] = 'A factory city in space: billions of people and industry that produce like a world. It cannot move and has no scanners.';
ConsPurpose[SRM + 4] = 'A small listening post. Its scanners watch everything within 5 sectors; it is only lightly defended.';
ConsPurpose[SRM + 5] = 'Fleets leaving its sector reach any destination in a single year. Only empires that know its frequency can use it.';
ConsPurpose[SRM + 6] = 'A cheaper gate: fleets leaving its sector reach a stargate or warp link elsewhere in a single year. Guarded by a frequency.';
ConsPurpose[SRM + 7] = 'Stops enemy jumpship and hunter-killer fleets within 3 sectors, and speeds your warp fleets within 2. Guarded by a frequency.';

/** The raw materials a construction site consumes: `FOR ThgI:=che TO tri DO IF ThgI<>sup`. */
const ConsMaterials: CargoTypes[] = [che, met, tri];

/** `Line[1]:=UpCase(Line[1])`. */
function upFirst(s: string): string {
  return s.length ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** STRG.PAS Noun: 'a '/'an ' + line. */
function noun(line: string): string {
  return ('AEIOUY'.includes(line.charAt(0).toUpperCase()) && line.length > 0 ? 'an ' : 'a ') + line;
}

function years(n: number): string {
  return n + (n === 1 ? ' year' : ' years');
}

/** 'a, b and c'. */
function listWords(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/** 'chemicals', 'metals', 'trillum': ThingNames without the unit ('megatons of chemicals'). */
function materialName(t: CargoTypes): string {
  return ThingNames[t].replace(/^.* of /, '');
}

/** 'megatons' / 'kilotons'. */
function materialUnit(t: CargoTypes): string {
  return ThingNames[t].includes(' of ') ? ThingNames[t].replace(/ of .*$/, '') : '';
}

function count(n: number): string {
  return n.toLocaleString('en-US');
}

/**
 * '110 megatons of chemicals, 500 megatons of metals and 80 kilotons of trillum' for the materials
 * with a non-zero quantity; `short` leaves the units out.
 */
function materialWords(qty: (t: CargoTypes) => number, short = false): string {
  return listWords(ConsMaterials.filter((t) => qty(t) > 0).map((t) => count(qty(t)) + ' ' + (short ? materialName(t) : ThingNames[t])));
}

function errorBox(): HTMLElement {
  return h('div', { class: 'bd-error', role: 'alert' });
}

/**
 * A question whose "yes" destroys something. `defaultNo` reproduces the original's (y/N) prompts:
 * the safe answer has the focus and Enter does not confirm.
 */
async function dangerConfirm(o: {
  title: string; lines: string[]; yes: string; no: string; defaultNo?: boolean;
}): Promise<boolean> {
  const handle = openDialogHandle<boolean>({
    title: o.title,
    body: h('div', { class: 'dlg-text bd-danger-text' }, o.lines.map((l, i) => h('p', { class: i === 0 ? 'bd-lead' : '' }, l))),
    class: 'danger bd-danger',
    buttons: [
      { label: o.yes, kind: o.defaultNo ? 'normal' : 'primary', key: 'y', action: () => true },
      { label: o.no, kind: 'cancel', key: 'n', action: () => false },
    ],
  });
  if (o.defaultNo) {
    const btns = handle.window.querySelectorAll<HTMLButtonElement>('.dlg-buttons button');
    btns[btns.length - 1]?.focus();
  }
  return (await handle.promise) === true;
}

/* ------------------------------------------------------------------------- */

/** `PROCEDURE AbortConstructionCommand(ConID: IDNumber)`. */
export async function abortConstructionCommand(ui: UIContext, conID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.error('');
  ui.message('');
  let conName = objectName(player, conID, LongFormat);
  const conType = getConstrType(conID);
  const total = YearsToBuild[conType];
  const done = total - getConstrTimeLeft(conID);
  const yes = await dangerConfirm({
    title: 'Abort construction',
    lines: [
      'Are you sure you want to abort ' + conName + '?',
      'The ' + ConsName[conType] + ' will not be built. ' +
        (done > 0
          ? 'The ' + years(done) + ' of work done so far and the materials used for it are lost.'
          : 'No work has been done on it yet, so nothing but the site is lost.'),
    ],
    yes: 'Abort construction',
    no: 'Keep building',
  });
  if (yes) {
    conName = upFirst(conName);
    ui.message(conName + ' aborted, ' + myLord(player) + '.');
    destroyConstruction(conID);
    ui.refresh();
  }
}

/**
 * `PROCEDURE InputConstrType(Player; VAR ConsType; VAR Abort)` — the menu of construction types
 * the empire's technology allows (types it lacks are not listed). Resolves null on abort.
 */
async function inputConstrType(ui: UIContext, player: Empire, xyc: XYCoord): Promise<ConstrTypes | null> {
  const { techSet: technology } = getEmpireTechnology(player);
  const potentialConstr: ConstrTypes[] = [];
  for (let conI = SRM; conI <= dis; conI++) {
    if (technology.has(conI)) potentialConstr.push(conI);
  }

  if (potentialConstr.length > 0) {
    let sel = 0;
    const options = h('div', { class: 'bd-options', role: 'radiogroup', 'aria-label': 'Kind of construction' });
    potentialConstr.forEach((conI, i) => {
      const n = YearsToBuild[conI];
      const radio = h('input', {
        type: 'radio', name: 'bd-constr', class: 'bd-radio', checked: i === 0,
        onchange: () => { sel = i; },
      });
      options.appendChild(h('label', { class: 'bd-option' },
        radio,
        h('span', { class: 'bd-option-body' },
          h('span', { class: 'bd-option-head' }, h('strong', null, upFirst(ConsName[conI])), h('span', { class: 'bd-pill' }, years(n))),
          h('span', { class: 'bd-option-what' }, ConsPurpose[conI]),
          h('span', { class: 'bd-option-cost' },
            'Each year: ' + materialWords((t) => ConsCargoNeeded[conI][t]) + '. ' +
            'Over ' + years(n) + ': ' + materialWords((t) => ConsCargoNeeded[conI][t] * n, true) + '.'))));
    });
    const body = h('div', null,
      h('p', { class: 'nx-sub bd-intro' }, 'What kind of construction do you wish to start at ' + getCoordName(xyc) + '?'),
      options,
      stickyFoot(h('p', { class: 'bd-foot-note' },
        'The materials are taken each year from your fleets waiting in the sector. In a year when they hold too little, nothing is used and no work is done.')),
    );
    const ok = await openDialog<boolean>({
      title: 'New construction site',
      body,
      width: 'min(96vw, 36rem)',
      buttons: [
        { label: 'Start construction', kind: 'primary', action: () => true },
        { label: 'Cancel', kind: 'cancel', action: () => false },
      ],
    });
    return ok === true ? potentialConstr[sel] : null;
  }
  // (one adviser line, shown in both places: MyLord draws a random title each time it is called)
  const line = myLord(player) + ", you don't have the technology to build anything!";
  ui.message(line);
  await notice([
    line,
    'Construction becomes possible when the empire masters a technology such as SRM fields, outposts or command bases.',
  ], 'New construction site');
  return null;
}

/**
 * `PROCEDURE ConstructCommand(XY: XYCoord)` — the sector has already been chosen and checked
 * empty (ParameterData: XYParm, NotEmpty).
 */
export async function constructCommand(ui: UIContext, xyc: XYCoord): Promise<void> {
  const player = ui.player;
  const consType = await inputConstrType(ui, player, xyc);
  if (consType === null) return;

  // PASCAL-BUG: when every construction slot is in use Construction does nothing and leaves
  // ConID uninitialised; the command reports the start of the construction all the same.
  const conID = construction(player, consType, xyc);
  const coordN = getCoordName(xyc);
  const timeN = String(YearsToBuild[consType]);

  const lines: string[] = [
    'Starting construction of ' + noun(ConsName[consType]) + ' at ' + coordN + '.',
    'Construction will take approximately ' + timeN + ' years to finish and will ' +
      'require the following quantities of raw material:',
  ];
  const needs = h('ul', { class: 'bd-needs' });
  for (let thgI = che; thgI <= tri; thgI++) {
    if (thgI !== sup) needs.appendChild(h('li', null, ConsCargoNeeded[consType][thgI] + ' ' + ThingNames[thgI] + ' per year.'));
  }

  // A name given to the empty sector now names the construction site.
  const conNamePtr = location2Index(player, loc(xyc, EmptyQuadrant));
  if (conNamePtr !== null) {
    const conName = getDefinedName(player, conNamePtr).defName;
    deleteName(player, conName);
    // PORT-GUARD: with no site created ConID is garbage in the Pascal; do not name a void object.
    if (!sameID(conID, EmptyQuadrant)) addName(player, loc(Limbo, conID), conName);
  }

  ui.refresh();
  await notice(
    h('div', { class: 'dlg-text' },
      lines.map((l) => h('p', null, l)),
      needs,
      h('p', { class: 'nx-sub' },
        'Send a fleet carrying these materials to the site and leave it there. “Site status” in the Build commands shows what each site still lacks.')),
    'Construction',
  );
}

/** Materials aboard the player's fleets in the sector of a site (CONSTR.PAS ConstrStatusCommand). */
function materialsAtSite(player: Empire, conXY: XYCoord): CargoArray {
  const cargoAvail: CargoArray = newResArray();
  const cargoFleets = inter(getFleets(conXY), G.setOfFleetsOf[player]);
  for (let j = 1; j <= MaxNoOfFleets; j++) {
    if (cargoFleets.has(j)) {
      const fltCargo = getCargo(id(Flt, j));
      for (let carI = che; carI <= tri; carI++) cargoAvail[carI] = thgLmt(cargoAvail[carI] + fltCargo[carI]);
    }
  }
  return cargoAvail;
}

/** `PROCEDURE ConstrStatusCommand`. */
export async function constrStatusCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  const list = h('div', { class: 'bd-sites' });

  let handle: DialogHandle<true> | null = null;
  let noOfLines = 0;
  let noShort = 0;
  for (let i = 1; i <= MaxNoOfConstrSites; i++) {
    if (!G.setOfConstructionSitesOf[player].has(i)) continue;
    const conID = id(Con, i);
    const conName = objectName(player, conID, ShortFormat);
    const conType = getConstrType(conID);
    const timeLeft = getConstrTimeLeft(conID);
    const total = YearsToBuild[conType];

    const conXY = getCoord(conID);
    const cargoAvail = materialsAtSite(player, conXY);

    const go = (): void => {
      ui.focusSector(conXY);
      handle?.close(true);
    };

    const progress = meter('Construction progress');
    progress.set((total - timeLeft) / total,
      timeLeft + ' of ' + years(total) + ' left · ready in ' + (G.year + timeLeft) + ' if supplied every year');

    const rows = h('div', { class: 'bd-mats' });
    const short: string[] = [];
    for (const t of ConsMaterials) {
      const need = ConsCargoNeeded[conType][t];
      const cargoNeeded = greaterInt(0, need - cargoAvail[t]);
      if (cargoNeeded > 0) short.push(count(cargoNeeded) + ' ' + ThingNames[t]);
      rows.appendChild(h('div', { class: 'bd-mat' },
        h('strong', null, cap(materialName(t))),
        h('span', null, count(need) + ' ' + materialUnit(t) + ' needed · ' + count(cargoAvail[t]) + ' held'),
        cargoNeeded > 0
          ? h('span', { class: 'bd-short' }, count(cargoNeeded) + ' short')
          : h('span', { class: 'bd-enough' }, '✓ enough')));
    }
    if (short.length) noShort++;

    list.appendChild(card(
      h('button', { type: 'button', class: 'bd-site-head', title: 'Show ' + conName + ' on the map', onclick: go },
        h('span', { class: 'bd-site-name' },
          h('h3', null, upFirst(ConsName[conType])),
          h('span', { class: 'nx-sub' },
            (conName === getCoordName(conXY) ? 'Sector ' : '“' + conName + '” · sector ') + getCoordName(conXY))),
        h('span', { class: 'bd-site-go' }, 'Show ›')),
      progress.el,
      h('h4', { class: 'nx-sec' }, 'Materials this year · held by our fleets there'),
      rows,
      short.length
        ? h('p', { class: 'bd-warn' }, h('span', { 'aria-hidden': 'true' }, '⚠ '),
          'Short of ' + listWords(short) + '. Unless a fleet brings them before the year ends, no work is done this year.')
        : h('p', { class: 'bd-ok' }, h('span', { 'aria-hidden': 'true' }, '✓ '), 'Supplied: work will go ahead this year.'),
    ));
    noOfLines++;
  }

  if (noOfLines === 0) {
    const line = myLord(player) + ', there are no active construction sites.';
    ui.message(line);
    await notice([
      line,
      'To start one, tap an empty sector on the map and choose “Build here”.',
    ], 'Construction status');
    return;
  }

  const body = h('div', null,
    h('p', { class: 'nx-sub bd-intro' },
      noOfLines + (noOfLines === 1 ? ' site' : ' sites') + ' · ' +
      (noShort === 0 ? 'all supplied for this year' : noShort + ' short of materials')),
    list,
  );
  handle = openDialogHandle<true>({
    title: 'Construction status',
    body,
    width: 'min(96vw, 36rem)',
    buttons: [{ label: 'Close', kind: 'primary', action: () => true }],
  });
  await handle.promise;
}

/* ------------------------------------------------------------------------- */

/** 'Stargate', 'Warp link' or 'Jumpspace disrupter'. */
function gateKind(obj: IDNumber): string {
  return upFirst(ConsName[getGateType(obj)] ?? 'stargate');
}

/**
 * `PROCEDURE WarpLinkFreqList(Player; VAR ID)` — the known stargates with the frequency the
 * player has set for each. Resolves EmptyQuadrant when there is none or the player exits.
 */
async function warpLinkFreqList(ui: UIContext, player: Empire, initial: IDNumber): Promise<IDNumber> {
  const potentialID: IDNumber[] = [];
  for (let i = 1; i <= MaxNoOfStargates; i++) {
    const obj = id(Gate, i);
    if (known(player, obj)) potentialID.push(obj);
  }

  if (potentialID.length > 0) {
    let handle: DialogHandle<IDNumber> | null = null;
    let focus: HTMLElement | undefined;
    const list = h('div', { class: 'nx-list' });
    for (const obj of potentialID) {
      const emp = getStatus(obj);
      const row = listRow({
        title: upFirst(objectName(player, obj, LongFormat)),
        sub: gateKind(obj) + ' · ' + (emp === player ? 'yours' : empireName(emp)),
        right: 'Frequency ' + getWarpLinkFreq(player, obj),
        color: empireColor(emp),
        own: emp === player,
        onClick: () => handle?.close(obj),
      });
      if (!focus || sameID(obj, initial)) focus = row;
      list.appendChild(row);
    }
    handle = openDialogHandle<IDNumber>({
      title: 'Warp link frequencies',
      body: h('div', null,
        h('p', { class: 'nx-sub bd-intro' },
          'Which frequency do you wish to change? A gate, link or disrupter serves us only while our number for it matches its owner’s.'),
        list),
      width: 'min(96vw, 34rem)',
      focus,
      buttons: [{ label: 'Close', kind: 'cancel', action: () => EmptyQuadrant }],
    });
    return (await handle.promise) ?? EmptyQuadrant;
  }
  const line = 'There are no known stargates in the galaxy, ' + myLord(player);
  ui.message(line);
  await notice([
    line + '.',
    'Stargates, warp links and disrupters we build or discover will be listed here with our frequency for each.',
  ], 'Warp link frequencies');
  return EmptyQuadrant;
}

/** `PROCEDURE WarpLinkFrequencyCommand`. */
export async function warpLinkFrequencyCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  let last: IDNumber = EmptyQuadrant;
  for (;;) {
    const gateID = await warpLinkFreqList(ui, player, last);
    if (sameID(gateID, EmptyQuadrant)) return;
    last = gateID;
    ui.message('');
    ui.error('');
    const str = objectName(player, gateID, LongFormat);
    const own = getStatus(gateID) === player;

    const input = h('input', {
      type: 'text', class: 'nx-step-input bd-freq', maxLength: 4, inputMode: 'numeric', autocomplete: 'off', spellcheck: false,
      value: String(getWarpLinkFreq(player, gateID)), 'aria-label': 'New frequency, 0 to 9999',
      oninput: () => { err.textContent = ''; },
    });
    const err = errorBox();
    /** Val(Response,NewFreq,Error): the typed number, or NaN. */
    const typed = (): number => (/^ *[+-]?\d+$/.test(input.value) ? Number(input.value) : NaN);
    const bump = (d: number): void => {
      const n = typed();
      const from = Number.isNaN(n) ? getWarpLinkFreq(player, gateID) : n;
      input.value = String(Math.max(0, Math.min(9999, from + d)));
      err.textContent = '';
    };
    const newFreq = await openDialog<number>({
      title: 'Warp link frequency',
      body: h('div', null,
        h('div', { class: 'dlg-text' }, h('p', null, 'Our current frequency for ' + str + ' is ' + getWarpLinkFreq(player, gateID))),
        h('div', { class: 'nx-step-row bd-freq-row' },
          h('div', { class: 'nx-step-label' }, h('strong', null, 'New frequency'), h('span', null, 'A number from 0 to 9999')),
          h('div', { class: 'nx-stepper' },
            h('button', { type: 'button', 'aria-label': 'One lower', onclick: () => bump(-1) }, '−'),
            input,
            h('button', { type: 'button', 'aria-label': 'One higher', onclick: () => bump(1) }, '+'))),
        h('p', { class: 'nx-sub' }, own
          ? 'This is our device: any empire that knows or guesses this number can use it too.'
          : 'This device belongs to ' + empireName(getStatus(gateID)) + ': we can use it only while our number is the one they have set.'),
        err,
      ),
      width: 'min(96vw, 30rem)',
      focus: input,
      buttons: [
        {
          label: 'Set frequency',
          kind: 'primary',
          action: () => {
            // Val(Response,NewFreq,Error)
            const n = typed();
            if (Number.isNaN(n) || n < 0 || n > 9999) {
              err.textContent = 'Frequency must be between 0 and 9999.';
              input.select();
              return undefined;
            }
            return n;
          },
        },
        { label: 'Cancel', kind: 'cancel', action: () => -1 },
      ],
    });
    if (newFreq === null || newFreq < 0) continue; // Esc: frequency unchanged

    setWarpLinkFreq(player, gateID, newFreq);
    ui.refresh();
    const lines = ['Our warp link frequency for ' + str + ' has been set to ' + getWarpLinkFreq(player, gateID)];
    if (getStatus(gateID) === player) {
      lines.push('Please be careful how you divulge this frequency, as other empires who know or guess it will have access to our device.');
    } else {
      lines.push('If this is not the same frequency that ' + empireName(getStatus(gateID)) + ' has configured, we will still not be able to use this device.');
    }
    await notice(lines, 'Warp link frequency');
  }
}

/* ------------------------------------------------------------------------- */

/**
 * The checks of MSCCOMM.PAS GetBaseToDestroy: the object must be part of the player's empire
 * ('"X" is not a part of …') and be a base other than an industrial complex, or a stargate
 * ('…only bases, and stargates can be destroyed.'). Only objects that pass are offered, so the
 * error lines (and the random title MyLord draws for each) are never needed.
 */
function mayDestroy(player: Empire, objID: IDNumber): boolean {
  if (getStatus(objID) !== player) return false;
  if ((objID.objTyp !== Base || getBaseType(objID) === cmp) && objID.objTyp !== Gate) return false;
  return true;
}

/**
 * GetBaseToDestroy: 'What object do you wish to destroy? ' — the player's bases and gates that
 * pass the original's checks, as a list. Resolves null on abort or when there is nothing to list.
 */
async function getBaseToDestroy(ui: UIContext, player: Empire): Promise<IDNumber | null> {
  const question = 'What object do you wish to destroy?';
  const candidates: IDNumber[] = [];
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[player].has(i)) candidates.push(id(Base, i));
  }
  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) candidates.push(id(Gate, i));
  }
  const valid = candidates.filter((c) => mayDestroy(player, c));

  let objID: IDNumber | null = null;
  if (valid.length > 0) {
    const selected = ui.selection?.id ?? EmptyQuadrant;
    let handle: DialogHandle<IDNumber | false> | null = null;
    let focus: HTMLElement | undefined;
    const list = h('div', { class: 'nx-list' });
    for (const c of valid) {
      const isBase = c.objTyp === Base;
      const row = listRow({
        title: upFirst(objectName(player, c, LongFormat)),
        sub: (isBase ? upFirst(ConsName[getBaseType(c)] ?? 'starbase') : gateKind(c)) + ' · sector ' + getCoordName(getCoord(c)),
        right: isBase ? count(getPopulation(c) * 10) + ' million people' : '',
        color: empireColor(player),
        own: true,
        onClick: () => handle?.close(c),
      });
      if (!focus || sameID(c, selected)) focus = row;
      list.appendChild(row);
    }
    handle = openDialogHandle<IDNumber | false>({
      title: 'Self-destruct',
      body: h('div', null,
        h('p', { class: 'nx-sub bd-intro' }, question + ' You will be asked to confirm; nothing is destroyed by choosing.'),
        list),
      width: 'min(96vw, 34rem)',
      focus,
      buttons: [{ label: 'Cancel', kind: 'cancel', action: () => false }],
    });
    const r = await handle.promise;
    objID = r === null || r === false ? null : r;
  } else {
    // Nothing the original's checks would accept: say so instead of asking for an object.
    // (No MyLord here: the original draws a title only when it rejects a choice.)
    await notice([
      'Only bases and stargates can be destroyed.',
      'We have no command base, fortress, outpost or gate to destroy. (Industrial complexes cannot be destroyed this way.)',
    ], 'Self-destruct');
  }
  ui.message('');
  ui.error('');
  return objID;
}

/** `PROCEDURE SelfDestructCommand`. */
export async function selfDestructCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  const objID = await getBaseToDestroy(ui, player);
  if (objID === null) return;

  const baseN = upFirst(objectName(player, objID, LongFormat));
  const popN = String(getPopulation(objID) * 10);

  const lines: string[] = objID.objTyp === Base
    ? [
        baseN + ' reports: Destruct sequence activated...',
        'Are you sure about this, ' + myLord(player) + '?  Destruction of the base will ' +
          'result in the deaths of ' + popN + ' million people and will destroy all ships ' +
          'in the sector.',
      ]
    : [
        'Atomic charges set on ' + baseN + '...',
        'Are you sure about this, ' + myLord(player) + '?  It took us many years to build ' +
          'this structure.',
      ];
  lines.push('Give destruct confirmation?');

  // (y/N): the default answer is No; Enter does not confirm.
  const ans = await dangerConfirm({
    title: 'Self-destruct', lines, yes: 'Yes, destroy ' + baseN, no: 'Abort self-destruct', defaultNo: true,
  });

  if (ans === true) {
    selfDestructObject(objID);
    ui.refresh();
    ui.message(baseN + ' has been destroyed, ' + myLord(player) + '.');
  } else {
    ui.message('Self-destruct aborted, ' + myLord(player) + '.');
  }
}

/* ------------------------------------------------------------------------- */

const Shells: ShellPos[] = [DpSpc, HiOrb, Orbit, SbOrb, Grnd];
const ShellName: string[] = [];
ShellName[DpSpc] = 'Deep space';
ShellName[HiOrb] = 'High orbit';
ShellName[Orbit] = 'Orbit';
ShellName[SbOrb] = 'Sub-orbit';
ShellName[Grnd] = 'Ground';
const ShellNote: string[] = [];
ShellNote[DpSpc] = 'the outermost shell, met first';
ShellNote[HiOrb] = '';
ShellNote[Orbit] = '';
ShellNote[SbOrb] = 'takes whatever is left over';
ShellNote[Grnd] = 'the last line, on the surface';

/** Only fgt, trn and jtn can be on the ground. */
function groundAllowed(shpI: ShipTypes): boolean {
  return shpI === fgt || shpI === trn || shpI === jtn;
}

/** `PROCEDURE Normalize(VAR Defenses: DefenseDistributionArray)` — mutates `defenses`. */
function normalize(defenses: DefenseDistributionArray): void {
  for (let shpI = fgt; shpI <= trn; shpI++) {
    // First, clean any ships off the ground that shouldn't be there.
    if (!(shpI === fgt || shpI === trn || shpI === jtn)) {
      defenses[SbOrb][shpI] = defenses[SbOrb][shpI] + defenses[Grnd][shpI];
      defenses[Grnd][shpI] = 0;
    }

    // Now, count the total ships for all orbits.
    let total = 0;
    for (let orbI = DpSpc; orbI <= Grnd; orbI++) total += defenses[orbI][shpI];

    // If there's less than 100%, dump the rest in Suborbit.
    if (total < 100) defenses[SbOrb][shpI] = defenses[SbOrb][shpI] + (100 - total);

    // If there's more than 100%: even out the numbers, re-add them, dump extras into sub-orbit.
    if (total > 100) {
      for (let orbI = DpSpc; orbI <= Grnd; orbI++) {
        defenses[orbI][shpI] = trunc((defenses[orbI][shpI] / total) * 100);
      }
      total = 0;
      for (let orbI = DpSpc; orbI <= Grnd; orbI++) total += defenses[orbI][shpI];
      if (total < 100) defenses[SbOrb][shpI] = defenses[SbOrb][shpI] + 100 - total;
    }
  }
}

/**
 * `PROCEDURE CheckForIllegalAmounts(Defenses; VAR ErrorBool; VAR ErrorStr)` — returns the error
 * text (the last one found, as in the Pascal) or null when the distribution is legal.
 */
function checkForIllegalAmounts(defenses: DefenseDistributionArray): string | null {
  let errorStr: string | null = null;
  for (let shpI = fgt; shpI <= trn; shpI++) {
    let total = 0;
    for (let orbI = DpSpc; orbI <= Grnd; orbI++) total += defenses[orbI][shpI];

    if (total !== 100) errorStr = 'Total for each ship type must be 100 .. Normalizing';
    if (defenses[Grnd][shpI] !== 0 && !(shpI === fgt || shpI === trn || shpI === jtn)) {
      errorStr = 'Only fgt, trn and jtn can be on the ground .. Normalizing';
    }
  }
  return errorStr;
}

/**
 * ChangePercent: the new setting for a cell from the typed text. An empty or non-numeric entry
 * keeps the old value (the Pascal asks again until Val succeeds); a value outside 0..100 becomes 0.
 */
function changePercent(text: string, old: number): number {
  if (text === '') return old;
  if (!/^ *[+-]?\d+$/.test(text)) return old;
  let newPercent = Number(text);
  if (newPercent > 100 || newPercent < 0) newPercent = 0;
  return newPercent;
}

/**
 * `PROCEDURE DefenseCommand` — one ship type is open at a time (five shells, a meter that shows
 * what they add up to); the closed ones summarise their setting, so the list doubles as the
 * overview of the original's grid.
 */
export async function defenseCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  const defSet = getDefenseSettings(player);
  const dist = defSet.shellDefDist;

  const steppers: Stepper[][] = [];
  for (const orbI of Shells) steppers[orbI] = [];
  const heads: HTMLButtonElement[] = [];
  const bodies: HTMLElement[] = [];
  const summaries: HTMLElement[] = [];
  const badges: HTMLElement[] = [];
  const meters: Meter[] = [];
  const overall = h('div', { class: 'bd-def-overall', 'aria-live': 'polite' });
  const err = errorBox();
  let open: ShipTypes = fgt;

  const totalOf = (shpI: ShipTypes): number => {
    let total = 0;
    for (let orbI = DpSpc; orbI <= Grnd; orbI++) total += dist[orbI][shpI];
    return total;
  };
  const legal = (shpI: ShipTypes): boolean =>
    totalOf(shpI) === 100 && (dist[Grnd][shpI] === 0 || groundAllowed(shpI));

  const paintOverall = (): void => {
    const wrong: string[] = [];
    for (let shpI = fgt; shpI <= trn; shpI++) {
      if (!legal(shpI)) wrong.push(cap(ThingNames[shpI]) + ' (' + totalOf(shpI) + '%)');
    }
    overall.textContent = wrong.length === 0
      ? '✓ Every ship type adds up to 100%.'
      : '⚠ Not yet right: ' + wrong.join(', ') + '.';
    overall.classList.toggle('bd-warn', wrong.length > 0);
  };
  const paint = (shpI: ShipTypes): void => {
    const total = totalOf(shpI);
    const parts = Shells.filter((orbI) => dist[orbI][shpI] !== 0).map((orbI) => ShellName[orbI] + ' ' + dist[orbI][shpI] + '%');
    summaries[shpI].textContent = parts.length ? parts.join(' · ') : 'Nothing assigned';
    const ok = legal(shpI);
    badges[shpI].textContent = (ok ? '✓ ' : '⚠ ') + total + '%';
    badges[shpI].className = 'bd-pill ' + (ok ? 'bd-enough' : 'bd-short');
    let text: string;
    if (total === 100) text = 'Adds up to 100%.';
    else if (total < 100) text = 'Adds up to ' + total + '% — ' + (100 - total) + '% unassigned. “Done” adds the rest to Sub-orbit.';
    else text = 'Adds up to ' + total + '% — ' + (total - 100) + '% too much. “Done” scales the shares down to fit.';
    if (dist[Grnd][shpI] !== 0 && !groundAllowed(shpI)) text += ' These ships cannot be on the ground: “Done” moves them to Sub-orbit.';
    meters[shpI].set(total / 100, text, total > 100);
    paintOverall();
  };
  /** UpdateLine for every ship type: show the stored values. */
  const paintAll = (): void => {
    for (let shpI = fgt; shpI <= trn; shpI++) {
      for (const orbI of Shells) steppers[orbI][shpI].set(dist[orbI][shpI]);
      lockGround(shpI);
      paint(shpI);
    }
  };
  /** A ground share that the rules forbid can be removed but not entered. */
  const lockGround = (shpI: ShipTypes): void => {
    if (groundAllowed(shpI)) return;
    const off = dist[Grnd][shpI] === 0;
    steppers[Grnd][shpI].el.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input').forEach((c) => { c.disabled = off; });
  };
  const show = (shpI: ShipTypes): void => {
    open = shpI;
    for (let s = fgt; s <= trn; s++) {
      bodies[s].hidden = s !== open;
      heads[s].setAttribute('aria-expanded', String(s === open));
      heads[s].parentElement?.classList.toggle('open', s === open);
    }
  };

  const list = h('div', { class: 'bd-defs' });
  for (let shpI = fgt; shpI <= trn; shpI++) {
    const s = shpI;
    const body = h('div', { class: 'bd-def-body', id: 'bd-def-' + s });
    for (const orbI of Shells) {
      // The value the cell had when typing began: ChangePercent falls back to it.
      let committed = dist[orbI][s];
      const st = stepperRow({
        label: ShellName[orbI],
        note: orbI === Grnd && !groundAllowed(s) ? 'only fighters, transports and jumptransports' : ShellNote[orbI],
        min: 0, max: 100, value: dist[orbI][s], step: 5, allLabel: null,
        onChange: (v) => { dist[orbI][s] = v; err.textContent = ''; paint(s); },
      });
      st.input.setAttribute('aria-label', ThingNames[s] + ', ' + ShellName[orbI].toLowerCase() + ' (percent)');
      st.input.addEventListener('focus', () => { committed = dist[orbI][s]; st.input.select(); });
      // Typed text follows the original's ChangePercent (these run after the stepper's own handlers).
      st.input.addEventListener('input', () => { dist[orbI][s] = changePercent(st.input.value, committed); err.textContent = ''; paint(s); });
      st.input.addEventListener('blur', () => { st.set(dist[orbI][s]); });
      steppers[orbI][s] = st;
      body.appendChild(st.el);
    }
    meters[s] = meter(ThingNames[s] + ': share assigned');
    body.appendChild(meters[s].el);

    summaries[s] = h('span', { class: 'bd-def-sum' });
    badges[s] = h('span', { class: 'bd-pill' });
    const head = h('button', {
      type: 'button', class: 'bd-def-head', 'aria-controls': 'bd-def-' + s,
      onclick: () => { show(s); head.scrollIntoView({ block: 'nearest' }); },
    }, h('span', { class: 'bd-def-name' }, h('strong', null, cap(ThingNames[s])), summaries[s]), badges[s]);
    heads[s] = head;
    bodies[s] = body;
    list.appendChild(h('div', { class: 'bd-def' }, head, body));
  }
  show(open);
  paintAll();

  const body = h('div', null,
    h('p', { class: 'nx-sub bd-intro' },
      'Percentage of each ship type that defends each orbital shell of our worlds. Tap a ship type to change it; each must add up to 100%.'),
    list,
    stickyFoot(overall, err),
  );

  const done = await openDialog<boolean>({
    title: 'Defenses',
    body,
    width: 'min(96vw, 36rem)',
    focus: heads[open],
    buttons: [
      {
        label: 'Done',
        kind: 'primary',
        action: () => {
          const wrong: ShipTypes[] = [];
          for (let shpI = fgt; shpI <= trn; shpI++) if (!legal(shpI)) wrong.push(shpI);
          // The original's Esc: check, tell, normalize; leave only when nothing was wrong.
          const errorString = checkForIllegalAmounts(dist);
          normalize(dist);
          paintAll();
          if (errorString !== null) {
            err.textContent = errorString + '. Corrected: ' + wrong.map((w) => ThingNames[w]).join(', ') +
              '. Check the new figures and press Done again.';
            if (wrong.length) show(wrong[0]);
            heads[open].focus();
            return undefined;
          }
          return true;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => false },
    ],
  });

  if (done === true) {
    setDefenseSettings(player, defSet);
    ui.refresh();
  }
}
