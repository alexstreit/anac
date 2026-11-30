/**
 * Redesigned "Deploy fleet" form (prototype of the new form style).
 *
 * Rules are those of FLTCOMM.PAS LaunchFleetCommand: you may take any ships and
 * cargo the launch site has, the cargo must fit in the fleet's transports
 * ("There aren't enough transports in the fleet."), an empty fleet is not
 * deployed, and the fleet is created with the engine's deployFleet.
 */
import {
  IDNumber, XYCoord, ShipArray, CargoArray, newResArray, fgt, trn, jtn, men, tri, loc, Limbo, EmptyQuadrant,
} from '../../engine/types';
import { CargoSpace, ThingNames, TrnAdj } from '../../engine/datacnst';
import { distance, fleetCargoSpace, noShips, sameID } from '../../engine/misc';
import { getShips, getCargo, getCoord, objectName, addName, myLord } from '../../engine/primintr';
import { deployFleet } from '../../engine/fleet';
import type { UIContext } from '../ctx';
import { h } from '../dom';
import { openDialog } from '../dialogs';

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export async function deployFleetSheet(ui: UIContext, fleetName: string, launchID: IDNumber, dest: XYCoord): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');
  fleetName = fleetName.substring(0, 1).toUpperCase() + fleetName.substring(1);
  const have: number[] = newResArray();
  const gs = getShips(launchID);
  const gc = getCargo(launchID);
  for (let t = fgt; t <= trn; t++) have[t] = gs[t];
  for (let t = men; t <= tri; t++) have[t] = gc[t];
  const take: number[] = newResArray();

  const meterFill = h('div', { class: 'nx-meter-fill' });
  const meterText = h('div', { class: 'nx-meter-text' });
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  const inputs: HTMLInputElement[] = [];

  const split = (): { sh: ShipArray; cr: CargoArray } => {
    const sh = newResArray();
    const cr = newResArray();
    for (let t = fgt; t <= trn; t++) sh[t] = take[t];
    for (let t = men; t <= tri; t++) cr[t] = take[t];
    return { sh, cr };
  };
  const update = (): void => {
    const capacity = take[trn] + take[jtn] * TrnAdj[jtn];
    let used = 0;
    for (let t = men; t <= tri; t++) used += take[t] / CargoSpace[t];
    const pct = capacity > 0 ? Math.min(100, (used / capacity) * 100) : used > 0 ? 100 : 0;
    meterFill.style.width = `${pct}%`;
    const over = used > capacity + 1e-9;
    meterFill.classList.toggle('over', over);
    meterText.textContent = capacity === 0 && used === 0
      ? 'No transports in the fleet — it cannot carry troops or cargo.'
      : `Cargo hold: ${used.toFixed(1)} of ${capacity.toFixed(1)} transport loads` + (over ? ' — too much!' : '');
    err.textContent = '';
    inputs.forEach((inp) => {
      const t = Number(inp.dataset.t);
      if (document.activeElement !== inp) inp.value = String(take[t]);
    });
  };

  const row = (t: number, note: string): HTMLElement => {
    const inp = h('input', {
      type: 'number', class: 'nx-step-input', min: 0, max: have[t], value: '0', inputMode: 'numeric',
      'aria-label': `${ThingNames[t]} to take, of ${have[t]}`, dataset: { t: String(t) },
      oninput: () => {
        let v = Math.trunc(Number(inp.value));
        if (!Number.isFinite(v) || v < 0) v = 0;
        take[t] = Math.min(have[t], v);
        update();
      },
      onblur: () => { inp.value = String(take[t]); },
    });
    inputs.push(inp);
    const step = Math.max(1, Math.round(have[t] / 10));
    const bump = (d: number): void => {
      take[t] = Math.max(0, Math.min(have[t], take[t] + d));
      update();
    };
    return h('div', { class: 'nx-step-row' },
      h('div', { class: 'nx-step-label' }, h('strong', null, cap(ThingNames[t])), h('span', null, `${have[t]} available${note ? ' · ' + note : ''}`)),
      h('div', { class: 'nx-stepper' },
        h('button', { type: 'button', 'aria-label': `Fewer ${ThingNames[t]}`, onclick: () => bump(-step) }, '−'),
        inp,
        h('button', { type: 'button', 'aria-label': `More ${ThingNames[t]}`, onclick: () => bump(step) }, '+'),
        h('button', { type: 'button', class: 'nx-all', onclick: () => { take[t] = take[t] === have[t] ? 0 : have[t]; update(); } }, 'All'),
      ),
    );
  };

  const ships = h('div', { class: 'nx-step-group' }, h('h4', null, 'Ships'));
  for (let t = fgt; t <= trn; t++) {
    if (have[t] > 0) ships.appendChild(row(t, t === trn ? 'carries 1 load each' : t === jtn ? `carries ${TrnAdj[jtn]} load each` : ''));
  }
  const cargo = h('div', { class: 'nx-step-group' }, h('h4', null, 'Troops and cargo'));
  let anyCargo = false;
  for (let t = men; t <= tri; t++) {
    if (have[t] > 0) {
      anyCargo = true;
      cargo.appendChild(row(t, `${CargoSpace[t]} per load`));
    }
  }
  const from = getCoord(launchID);
  const body = h('div', { class: 'nx-deploy' },
    h('p', { class: 'nx-sub' }, `From ${objectName(player, launchID, true)} · ${distance(from, dest)} sector${distance(from, dest) === 1 ? '' : 's'} to the destination`),
    ships,
    anyCargo ? cargo : null,
    h('div', { class: 'nx-deploy-foot' },
      h('div', { class: 'nx-meter', role: 'img', 'aria-label': 'Cargo hold use' }, meterFill),
      meterText,
      err),
  );

  const pending = openDialog<boolean>({
    title: `Deploy ${fleetName}`,
    body,
    width: 'min(96vw, 34rem)',
    class: 'nx-sheet-dialog',
    buttons: [
      {
        label: 'Deploy', kind: 'primary',
        action: () => {
          const { sh, cr } = split();
          if (noShips(sh)) { err.textContent = 'Choose at least some ships for the fleet.'; return undefined; }
          if (fleetCargoSpace(sh, cr) < 0) { err.textContent = "There aren't enough transports in the fleet."; return undefined; }
          return true;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => false },
    ],
  });
  update();
  const ok = await pending;
  if (ok) {
    const { sh, cr } = split();
    const fltID = deployFleet(player, launchID, sh, cr, dest);
    if (!sameID(fltID, EmptyQuadrant)) {
      addName(player, loc(Limbo, fltID), fleetName);
      ui.message(fleetName + ' deployed, ' + myLord(player) + '.');
      ui.refresh();
      ui.select(fltID);
      return;
    }
    ui.message('(ERROR: Discrepancy in SetOfActiveFleets.)');
  }
  ui.refresh();
}
