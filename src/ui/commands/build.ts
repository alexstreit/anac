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
  getCoordName, getDefenseSettings, getDefinedName, getEmpireTechnology, getFleets, getPopulation, getStatus,
  getWarpLinkFreq, known, location2Index, myLord, objectName, setDefenseSettings, setWarpLinkFreq,
} from '../../engine/primintr';
import { construction, destroyConstruction } from '../../engine/intrface';
import { selfDestructObject } from '../../engine/sbase';
import type { UIContext } from '../ctx';
import { choose, confirm, notice, openDialog, openDialogHandle } from '../dialogs';
import type { DialogHandle } from '../dialogs';
import { h } from '../dom';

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

/** The raw materials a construction site consumes: `FOR ThgI:=che TO tri DO IF ThgI<>sup`. */
const ConsMaterials: CargoTypes[] = [che, met, tri];
const MaterialAbbr: Record<number, string> = { [che]: 'che', [met]: 'met', [tri]: 'tri' };

/** `Line[1]:=UpCase(Line[1])`. */
function upFirst(s: string): string {
  return s.length ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** STRG.PAS Noun: 'a '/'an ' + line. */
function noun(line: string): string {
  return ('AEIOUY'.includes(line.charAt(0).toUpperCase()) && line.length > 0 ? 'an ' : 'a ') + line;
}

/* ------------------------------------------------------------------------- */

/** `PROCEDURE AbortConstructionCommand(ConID: IDNumber)`. */
export async function abortConstructionCommand(ui: UIContext, conID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.error('');
  ui.message('');
  let conName = objectName(player, conID, LongFormat);
  const yes = await confirm('Are you sure you want to abort ' + conName + '?', {
    title: 'Abort Construction', ok: 'Abort construction', cancel: 'No', danger: true,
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
 * the empire's technology allows. Resolves null on abort.
 */
async function inputConstrType(ui: UIContext, player: Empire, xyc: XYCoord): Promise<ConstrTypes | null> {
  const { techSet: technology } = getEmpireTechnology(player);
  const potentialConstr: ConstrTypes[] = [];
  for (let conI = SRM; conI <= dis; conI++) {
    if (technology.has(conI)) potentialConstr.push(conI);
  }

  if (potentialConstr.length > 0) {
    const items = potentialConstr.map((conI) => ({
      label: upFirst(ConsName[conI]),
      detail:
        YearsToBuild[conI] + ' years; per year: ' +
        ConsMaterials.map((t) => ConsCargoNeeded[conI][t] + ' ' + MaterialAbbr[t]).join(', '),
      hint: ConsMaterials.map((t) => ConsCargoNeeded[conI][t] + ' ' + ThingNames[t] + ' per year.').join('\n'),
    }));
    const sel = await choose('Construction', items, {
      intro: ['What kind of construction do you wish to start at ' + getCoordName(xyc) + '?'],
      width: 'min(94vw, 42rem)',
    });
    return sel === null ? null : potentialConstr[sel];
  }
  ui.message(myLord(player) + ", you don't have the technology to build anything!");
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
  const needs = h('ul', { class: 'build-note' });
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
  await notice(h('div', { class: 'dlg-text' }, lines.map((l) => h('p', null, l)), needs), 'Construction');
}

/** `PROCEDURE ConstrStatusCommand`. */
export async function constrStatusCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  const tbl = h('table', { class: 'grid' });
  const groups = ['Needed per year', 'Held by our fleets there', 'Materials Needed'];
  tbl.appendChild(
    h('tr', null,
      h('th', { rowSpan: 2, scope: 'col' }, 'Site'),
      h('th', { rowSpan: 2, scope: 'col' }, 'Type'),
      h('th', { rowSpan: 2, scope: 'col', class: 'num' }, 'Date of Completion'),
      h('th', { rowSpan: 2, scope: 'col', class: 'num' }, 'Years left'),
      groups.map((g) => h('th', { colSpan: 3, scope: 'colgroup', class: 'group' }, g)),
    ),
  );
  tbl.appendChild(
    h('tr', null,
      groups.flatMap((g) =>
        ConsMaterials.map((t, i) =>
          h('th', { scope: 'col', class: 'num' + (i === 0 ? ' gstart' : ''), 'aria-label': g + ': ' + ThingNames[t] }, MaterialAbbr[t]))),
    ),
  );

  let handle: DialogHandle<true> | null = null;
  let noOfLines = 0;
  for (let i = 1; i <= MaxNoOfConstrSites; i++) {
    if (!G.setOfConstructionSitesOf[player].has(i)) continue;
    const conID = id(Con, i);
    const conName = objectName(player, conID, ShortFormat);
    const conType = getConstrType(conID);
    const timeLeft = getConstrTimeLeft(conID);

    // Materials aboard the player's fleets in the sector.
    const cargoAvail: CargoArray = newResArray();
    const conXY = getCoord(conID);
    const cargoFleets = inter(getFleets(conXY), G.setOfFleetsOf[player]);
    for (let j = 1; j <= MaxNoOfFleets; j++) {
      if (cargoFleets.has(j)) {
        const fltCargo = getCargo(id(Flt, j));
        for (let carI = che; carI <= tri; carI++) cargoAvail[carI] = thgLmt(cargoAvail[carI] + fltCargo[carI]);
      }
    }

    const go = (): void => {
      ui.focusSector(conXY);
      handle?.close(true);
    };
    const num = (v: number, first: boolean, cls = ''): HTMLElement =>
      h('td', { class: 'num ' + (first ? 'gstart ' : '') + cls }, String(v));
    const row = h('tr', { class: 'row', title: 'Show ' + conName + ' on the map', onclick: go },
      h('td', null, h('button', { type: 'button', class: 'link', onclick: (ev: Event) => { ev.stopPropagation(); go(); } }, conName)),
      h('td', null, ConsName[conType]),
      h('td', { class: 'num' }, String(G.year + timeLeft)),
      h('td', { class: 'num' }, String(timeLeft)),
      ConsMaterials.map((t, k) => num(ConsCargoNeeded[conType][t], k === 0)),
      ConsMaterials.map((t, k) => num(cargoAvail[t], k === 0)),
      ConsMaterials.map((t, k) => {
        const cargoNeeded = greaterInt(0, ConsCargoNeeded[conType][t] - cargoAvail[t]);
        return num(cargoNeeded, k === 0, cargoNeeded > 0 ? 'warn' : 'good');
      }),
    );
    tbl.appendChild(row);
    noOfLines++;
  }

  if (noOfLines === 0) {
    ui.message(myLord(player) + ', there are no active construction sites.');
    return;
  }

  const body = h('div', null,
    h('div', { class: 'build-scroll scroll-body' }, tbl),
    h('p', { class: 'build-note dim' },
      '“Materials Needed” is what a site still lacks this year: its yearly need less what our fleets in its sector hold. ' +
      'Select a site to show it on the map.'),
  );
  handle = openDialogHandle<true>({
    title: 'Construction Status',
    body,
    width: 'min(96vw, 60rem)',
    buttons: [{ label: 'Close', kind: 'primary', action: () => true }],
  });
  await handle.promise;
}

/* ------------------------------------------------------------------------- */

/**
 * `PROCEDURE WarpLinkFreqList(Player; VAR ID)` — menu of the known stargates with the frequency
 * the player has set for each. Resolves EmptyQuadrant when there is none or the player exits.
 */
async function warpLinkFreqList(ui: UIContext, player: Empire, initial: IDNumber): Promise<IDNumber> {
  const potentialID: IDNumber[] = [];
  const items: { label: string; detail: string }[] = [];
  for (let i = 1; i <= MaxNoOfStargates; i++) {
    const obj = id(Gate, i);
    if (known(player, obj)) {
      const emp = getStatus(obj);
      potentialID.push(obj);
      items.push({
        label: objectName(player, obj, LongFormat) + ' (' + empireName(emp) + ')',
        detail: 'frequency ' + getWarpLinkFreq(player, obj),
      });
    }
  }

  if (potentialID.length > 0) {
    const sel = await choose('Warp Link Frequencies', items, {
      intro: ['Which frequency do you wish to change?'],
      initial: Math.max(0, potentialID.findIndex((p) => sameID(p, initial))),
      width: 'min(94vw, 36rem)',
    });
    return sel === null ? EmptyQuadrant : potentialID[sel];
  }
  ui.message('There are no known stargates in the galaxy, ' + myLord(player));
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

    const input = h('input', {
      type: 'text', class: 'text-input', maxLength: 4, inputMode: 'numeric', autocomplete: 'off', spellcheck: false,
      value: '',
    });
    const err = h('div', { class: 'dlg-error', role: 'alert' });
    const newFreq = await openDialog<number>({
      title: 'Warp Link Frequency',
      body: h('div', null,
        h('div', { class: 'dlg-text' }, h('p', null, 'Our current frequency for ' + str + ' is ' + getWarpLinkFreq(player, gateID))),
        h('label', { class: 'dlg-question' }, 'Please enter the new frequency : ', input),
        err,
      ),
      buttons: [
        {
          label: 'OK',
          kind: 'primary',
          action: () => {
            // Val(Response,NewFreq,Error)
            const s = input.value;
            const n = /^ *[+-]?\d+$/.test(s) ? Number(s) : NaN;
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
    await notice(lines, 'Warp Link Frequency');
  }
}

/* ------------------------------------------------------------------------- */

/** The checks of MSCCOMM.PAS GetBaseToDestroy; null when the object may be destroyed. */
function destroyError(player: Empire, objID: IDNumber): string | null {
  if (getStatus(objID) !== player) {
    return '"' + upFirst(objectName(player, objID, ShortFormat)) + '" is not a part of ' + empireName(player) + ', ' + myLord(player) + '.';
  }
  if ((objID.objTyp !== Base || getBaseType(objID) === cmp) && objID.objTyp !== Gate) {
    return myLord(player) + ', only bases, and stargates can be destroyed.';
  }
  return null;
}

/** GetBaseToDestroy: 'What object do you wish to destroy? ' Resolves null on abort. */
async function getBaseToDestroy(ui: UIContext, player: Empire): Promise<IDNumber | null> {
  const question = 'What object do you wish to destroy? ';
  const candidates: IDNumber[] = [];
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfStarbasesOf[player].has(i)) candidates.push(id(Base, i));
  }
  for (let i = 1; i <= MaxNoOfStargates; i++) {
    if (G.setOfActiveGates.has(i)) candidates.push(id(Gate, i));
  }
  const valid = candidates.filter((c) => destroyError(player, c) === null);

  let objID: IDNumber | null;
  if (valid.length > 0) {
    const selected = ui.selection?.id ?? EmptyQuadrant;
    const sel = await choose('Self-Destruct', valid.map((c) => ({
      label: upFirst(objectName(player, c, LongFormat)),
      detail: getCoordName(getCoord(c)),
    })), {
      intro: [question],
      initial: Math.max(0, valid.findIndex((c) => sameID(c, selected))),
    });
    objID = sel === null ? null : valid[sel];
  } else {
    objID = await ui.pickObject(question, (c) => destroyError(player, c));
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
  const abortBtn = { label: 'Abort self-destruct', kind: 'cancel' as const, key: 'n', action: () => false };
  const handle = openDialogHandle<boolean>({
    title: 'Self-Destruct',
    body: h('div', { class: 'dlg-text' }, lines.map((l) => h('p', null, l))),
    class: 'danger',
    buttons: [{ label: 'Yes, destroy ' + baseN, key: 'y', action: () => true }, abortBtn],
  });
  const btns = handle.window.querySelectorAll<HTMLButtonElement>('.dlg-buttons button');
  btns[btns.length - 1]?.focus();
  const ans = await handle.promise;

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
const ShellHeads = ['DeepSp', 'HighOrb', 'Orbit', 'SubOrb', 'Ground'];
const ShellLong = ['deep space', 'high orbit', 'orbit', 'sub-orbit', 'ground'];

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

/** `PROCEDURE DefenseCommand`. */
export async function defenseCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  const defSet = getDefenseSettings(player);
  const dist = defSet.shellDefDist;

  const inputs: HTMLInputElement[][] = [];
  const totals: HTMLElement[] = [];
  const err = h('div', { class: 'dlg-error', role: 'alert' });

  const preview = (orbI: ShellPos, shpI: ShipTypes): number =>
    changePercent(inputs[orbI][shpI].value, dist[orbI][shpI]);
  const paintTotal = (shpI: ShipTypes): void => {
    let total = 0;
    for (let orbI = DpSpc; orbI <= Grnd; orbI++) total += preview(orbI, shpI);
    const cell = totals[shpI];
    cell.textContent = total === 100 ? String(total) : total + ' (must be 100)';
    cell.className = 'num total ' + (total === 100 ? '' : 'warn');
  };
  /** UpdateLine for every ship type: show the stored values. */
  const paintAll = (): void => {
    for (let shpI = fgt; shpI <= trn; shpI++) {
      for (let orbI = DpSpc; orbI <= Grnd; orbI++) inputs[orbI][shpI].value = String(dist[orbI][shpI]);
      paintTotal(shpI);
    }
  };
  const commit = (orbI: ShellPos, shpI: ShipTypes): void => {
    dist[orbI][shpI] = preview(orbI, shpI);
    inputs[orbI][shpI].value = String(dist[orbI][shpI]);
    paintTotal(shpI);
  };

  for (const orbI of Shells) inputs[orbI] = [];
  const tbl = h('table', { class: 'grid defense-grid' });
  tbl.appendChild(
    h('tr', null,
      h('th', { scope: 'col' }, 'Ship type'),
      Shells.map((orbI) => h('th', { scope: 'col', class: 'num', title: ShellLong[orbI] }, ShellHeads[orbI])),
      h('th', { scope: 'col', class: 'num' }, '(Total)'),
    ),
  );
  for (let shpI = fgt; shpI <= trn; shpI++) {
    const s = shpI;
    const tr = h('tr', null, h('th', { scope: 'row' }, ThingNames[s] + ':'));
    for (const orbI of Shells) {
      const inp = h('input', {
        type: 'text', class: 'num-input', inputMode: 'numeric', maxLength: 8, autocomplete: 'off',
        'aria-label': ThingNames[s] + ', ' + ShellLong[orbI] + ' (percent)',
        oninput: () => { err.textContent = ''; paintTotal(s); },
        onchange: () => commit(orbI, s),
        onfocus: () => inp.select(),
      });
      inputs[orbI][s] = inp;
      tr.appendChild(h('td', { class: 'num' }, inp));
    }
    const total = h('td', { class: 'num total', 'aria-live': 'polite' });
    totals[s] = total;
    tr.appendChild(total);
    tbl.appendChild(tr);
  }
  paintAll();

  const body = h('div', null,
    h('div', { class: 'dlg-text' },
      h('p', null, 'Percentage of each ship type that defends each orbital shell of our worlds.')),
    h('div', { class: 'build-scroll' }, tbl),
    err,
    h('p', { class: 'build-note dim' },
      'The total for each ship type must be 100, and only fighter squadrons, transports and jumptransports ' +
      'can be on the ground. Settings that break these rules are normalized: ground percentages that are not ' +
      'allowed move to SubOrb, a shortfall is added to SubOrb, and an excess is scaled down.'),
  );

  const done = await openDialog<boolean>({
    title: 'Defenses',
    body,
    width: 'min(96vw, 52rem)',
    buttons: [
      {
        label: 'Done',
        kind: 'primary',
        action: () => {
          for (let shpI = fgt; shpI <= trn; shpI++) {
            for (let orbI = DpSpc; orbI <= Grnd; orbI++) commit(orbI, shpI);
          }
          // The original's Esc: check, tell, normalize; leave only when nothing was wrong.
          const errorString = checkForIllegalAmounts(dist);
          normalize(dist);
          paintAll();
          if (errorString !== null) {
            err.textContent = errorString;
            inputs[DpSpc][fgt].focus();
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
