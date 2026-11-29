/**
 * Empire and world "design" commands: LAM launch, ISSP, technology trade, liberate,
 * designate, terraform, send and read messages.
 *
 * Translated from DESIGN.PAS. The rules, random draws (every MyLord call draws once)
 * and texts are the original's; the text-mode menus and prompts are replaced by dialogs.
 *
 * Based in part on Anacreon: Reconstruction 4021,
 * copyright (c) 1988-2003 George Moromisato. All rights reserved.
 */
import './design.css';
import { G } from '../../engine/state';
import {
  Empire, IDNumber, WorldTypes, WorldClass, TechnologyTypes, TechnologySet, EmpireSet,
  id, loc, EmptyQuadrant, Limbo, Pln, Base, Flt,
  MaxNoOfFleets, MaxNoOfStarbases, Empire1, Empire8, Indep,
  LAM, ion, fgt, trn, ter, cmp,
  CheInd, MinInd, SupInd, TriInd,
  AgrTyp, AmbTyp, BseTyp, BseSTyp, CapTyp, IndTyp, JmpTyp, JmpSTyp, MinTyp, NnjTyp, OutTyp,
  RawTyp, RawSTyp, StrTyp, StrSTyp, TrnTyp, TrnSTyp, RsrTyp, TerTyp, TriTyp,
  AmbCls, ArdCls, ArtCls, BarCls, DrtCls, GsGCls, IceCls, OcnCls, ParCls, PsnCls, UndCls, VlcCls,
} from '../../engine/types';
import { diff, inter, round } from '../../engine/int';
import { distance } from '../../engine/misc';
import {
  LongFormat, getDefns, putDefns, objectName, getCoord, getCoordName, known, scouted, getStatus,
  getISSP, setISSP, initializeISSP, getEmpireTechnology, setEmpireTechnology, empireActive,
  empireName, myLord, getFleets, setStatus, getCapital, getTech, getClass, getType, getBaseType,
  getEfficiency,
} from '../../engine/primintr';
import { designateWorld, terraformWorld } from '../../engine/intrface';
import { lamAttack } from '../../engine/attack';
import { addNews, NSellTech, GInd } from '../../engine/news';
import { sendMessage, getMessages, setMessageRead, MessageRecord } from '../../engine/mess';
import {
  ThingNames, TechnologyName, TypeName, IndusNames, PrincipalIndustry, MinTechForType, TechN,
  TechDev, TerraformPotentialClasses, MaxISSP, ISSP,
} from '../../engine/datacnst';
import { h, clear, pre } from '../dom';
import { choose, confirm, editLines, form, notice, openDialog, openDialogHandle, ChoiceItem } from '../dialogs';
import type { UIContext } from '../ctx';

/* ------------------------------------------------------------------ helpers */

/** `Line[1]:=UpCase(Line[1])` */
function upFirst(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s;
}

function paragraphs(lines: string[]): HTMLElement {
  return h('div', { class: 'dlg-text' }, lines.map((l) => h('p', null, l)));
}

/**
 * The original's "(y/N) ?" questions: anything but Y means no. Like confirm(), but No is
 * the default (focused) answer, so Enter declines as it did in the original.
 */
async function confirmNo(lines: string[], title: string): Promise<boolean> {
  const handle = openDialogHandle<boolean>({
    title,
    body: paragraphs(lines),
    class: 'danger',
    buttons: [
      { label: 'Yes', key: 'y', action: () => true },
      { label: 'No', kind: 'cancel', key: 'n', action: () => false },
    ],
  });
  const btns = handle.window.querySelectorAll<HTMLButtonElement>('.dlg-buttons button');
  btns[btns.length - 1]?.focus();
  return (await handle.promise) === true;
}

/* ---------------------------------------------------------------- LaunchLAM */

/**
 * `PROCEDURE LaunchLAM(BaseID: IDNumber)` — fire LAMs from one of the player's worlds at a
 * known enemy fleet, world or starbase within 5 sectors.
 */
export async function launchLAM(ui: UIContext, baseID: IDNumber): Promise<void> {
  const player = ui.player;
  const defns = getDefns(baseID);
  const basN = objectName(player, baseID, LongFormat);

  /* GetTarget */
  const question = 'What target shall we hit, ' + myLord(player) + '?';
  const baseXY = getCoord(baseID);

  /* CreateMenu */
  const potentialTarget: IDNumber[] = [];
  const items: ChoiceItem[] = [];
  const addTarget = (target: IDNumber, emp: Empire): void => {
    potentialTarget.push(target);
    if (target.objTyp === Flt && !scouted(player, target)) {
      items.push({ label: 'Enemy fleet at ' + getCoordName(getCoord(target)), detail: '(Unknown)' });
    } else {
      items.push({ label: objectName(player, target, LongFormat), detail: '(' + empireName(emp) + ')' });
    }
  };

  const targetFleets = diff(G.setOfActiveFleets, G.setOfFleetsOf[player]);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (targetFleets.has(i)) {
      const objID = id(Flt, i);
      const objXY = getCoord(objID);
      if (known(player, objID) && distance(baseXY, objXY) <= 5) addTarget(objID, getStatus(objID));
    }
  }
  for (let i = 1; i <= G.noOfPlanets; i++) {
    const objID = id(Pln, i);
    const objXY = getCoord(objID);
    const emp = getStatus(objID);
    if (known(player, objID) && emp !== player && distance(baseXY, objXY) <= 5) addTarget(objID, emp);
  }
  for (let i = 1; i <= MaxNoOfStarbases; i++) {
    if (G.setOfActiveStarbases.has(i)) {
      const objID = id(Base, i);
      const objXY = getCoord(objID);
      const emp = getStatus(objID);
      if (known(player, objID) && emp !== player && distance(baseXY, objXY) <= 5) addTarget(objID, emp);
    }
  }

  if (potentialTarget.length === 0) {
    ui.message('No targets can be reached from ' + basN + ', ' + myLord(player) + '.');
    ui.error('');
    return;
  }

  const pick = await choose('Launch LAMs', items, { intro: question, width: 'min(94vw, 36rem)' });
  if (pick === null) {
    ui.message('');
    ui.error('');
    return;
  }
  const target = potentialTarget[pick];

  // v2.0: the target's position is read before the attack (the fleet may not survive it).
  const targetXY = getCoord(target);
  const tarN = objectName(player, target, LongFormat);

  /* "There are n LAMs at X.  Launch how many?" */
  const input = h('input', {
    id: 'lam-count', type: 'number', class: 'num-input', value: '0', min: 0, max: defns[LAM], step: 1,
  });
  const err = h('div', { class: 'dlg-error', role: 'alert' });
  const a = await openDialog<number>({
    title: 'Launch LAMs',
    body: h('div', null,
      paragraphs(['LAMs at ' + basN + ' targetted on ' + tarN + '.']),
      h('div', { class: 'lam-count' },
        h('label', { for: 'lam-count' }, 'There are ' + defns[LAM] + ' LAMs at ' + basN + '.  Launch how many? '),
        input,
        h('button', { type: 'button', class: 'mini', title: `All (${defns[LAM]})`, onclick: () => { input.value = String(defns[LAM]); } }, 'all'),
      ),
      err,
    ),
    buttons: [
      {
        label: 'Launch',
        kind: 'primary',
        action: () => {
          const s = input.value.trim();
          const n = s === '' ? 0 : Number(s);
          if (!Number.isInteger(n)) {
            err.textContent = 'Please enter a whole number.';
          } else if (n < 0) {
            err.textContent = 'You must use a positive number, ' + myLord(player) + '!';
          } else if (n > defns[LAM]) {
            err.textContent = "There aren't that many LAMs at " + basN + ', ' + myLord(player) + '.';
          } else {
            return n;
          }
          input.select();
          return undefined;
        },
      },
      { label: 'Cancel', kind: 'cancel', action: () => -1 },
    ],
  });
  if (a === null || a < 0) {
    ui.message('');
    ui.error('');
    return;
  }

  // PORT-GUARD: with 0 LAMs the Pascal never calls LAMAttack and reports from uninitialised
  // ShipsDest/DefnsDest; zeros here.
  let shipsDest: number[] = [];
  let defnsDest: number[] = [];
  const lamToUse = a;
  if (lamToUse > 0) {
    ({ shipsDest, defnsDest } = lamAttack(player, lamToUse, target));
    defns[LAM] = defns[LAM] - a;
    putDefns(baseID, defns);
  }

  const lines: string[] = [];
  if (target.objTyp === Flt) {
    for (let resI = fgt; resI <= trn; resI++) {
      if ((shipsDest[resI] ?? 0) > 0) lines.push(shipsDest[resI] + ' ' + ThingNames[resI] + ' were destroyed.');
    }
    if (lines.length === 0) lines.push('No ships were destroyed.');
  } else {
    for (let resI = LAM; resI <= ion; resI++) {
      if ((defnsDest[resI] ?? 0) > 0) lines.push(defnsDest[resI] + ' ' + ThingNames[resI] + ' were destroyed.');
    }
    if (lines.length === 0) lines.push('No defenses were destroyed.');
  }
  ui.message('');
  ui.error('');
  void targetXY; // UMFleets(TargetXY.x,TargetXY.y,Map^): the refresh redraws the whole map
  ui.refresh();
  await notice(['LAMs at ' + basN + ' targetted on ' + tarN + '.', ...lines], 'Launch LAMs');
}

/* ------------------------------------------------------------ ChangeISSPCom */

/** GetISSPLine's ISSPStr, without the percentage (taken from the ISSP table). */
const ISSPNote: string[] = [
  'imports 99% of need',
  'imports 90% of need',
  'imports 75% of need',
  'imports 50% of need',
  'imports 25% of need',
  'no import/export',
  'exports 33% of production',
  'exports 50% of production',
  'exports 67% of production',
  'exports 75% of production',
  'exports 80% of production',
];

/**
 * `PROCEDURE ChangeISSPCom(World: IDNumber)` — change the Industrial Self-Sufficiency
 * Percentage of the four raw-material industries of a world of the empire.
 */
export async function changeISSPCom(ui: UIContext, world: IDNumber): Promise<void> {
  const inds = [CheInd, MinInd, SupInd, TriInd];
  const labels = ['Chemical industry:', 'Mining industry:', 'Supply industry:', 'Trillum industry:'];
  const options: string[] = [];
  for (let i = 0; i <= MaxISSP; i++) options.push(round(ISSP[i] * 100) + '%  (' + ISSPNote[i] + ')');

  /* GetISSPArray */
  const newISSP = inds.map((ind) => getISSP(world, ind));

  const v = await form(
    'ISSP: ' + objectName(ui.player, world, LongFormat),
    inds.map((_, i) => ({ key: 'i' + i, label: labels[i], type: 'select' as const, value: newISSP[i], options })),
    {
      intro:
        'The Industrial Self-Sufficiency Percentage of a given industry is defined ' +
        'for all raw material industries as the percent of total raw materials ' +
        'needed by a given world, that are actually produced on that world.  For ' +
        'example, if a world produces 50% of the metals that it needs, its ISSP for ' +
        'the mining industry is said to be 50.',
      width: 'min(94vw, 40rem)',
    },
  );
  if (v !== null) {
    /* SetISSPArray */
    inds.forEach((ind, i) => setISSP(world, ind, v['i' + i] as number));
  }
  ui.message('');
  ui.error('');
  ui.refresh();
}

/* ----------------------------------------------------------- SellTechnology */

/** `PlyTechSet * (TechDev[Tech]-TechDev[Pred(Tech)])` */
function tradableTechnologies(plyTechSet: TechnologySet, tech: number): TechnologySet {
  // PORT-GUARD: Pred(PreTchLvl) is outside the TechDev table (garbage in the Pascal); empty set here.
  const prev: TechnologySet = tech > 0 ? TechDev[tech - 1] : new Set();
  return inter(plyTechSet, diff(TechDev[tech], prev));
}

/**
 * `PROCEDURE SellTechnology` — give one of the player's technologies to another empire:
 * any technology the player has that belongs to the other empire's current tech level.
 */
export async function sellTechnology(ui: UIContext): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  /* GetEmpireToSell */
  const plyTechSet = getEmpireTechnology(player).techSet;
  const potentialEmpire: Empire[] = [];
  for (let empI = Empire1; empI <= Empire8; empI++) {
    if (empireActive(empI) && empI !== player) {
      const { tech } = getEmpireTechnology(empI);
      if (tradableTechnologies(plyTechSet, tech).size > 0) potentialEmpire.push(empI);
    }
  }
  if (potentialEmpire.length === 0) {
    ui.message('Unfortunately, ' + myLord(player) + ', you have nothing that others would want.');
    return;
  }
  const e = await choose('Trade Technology', potentialEmpire.map((x) => empireName(x)), {
    intro: 'Which empire do you wish to transfer technology to?',
  });
  if (e === null) {
    ui.message('');
    return;
  }
  const emp = potentialEmpire[e];

  /* GetTechnologyToSell */
  const potentialTechnologies = tradableTechnologies(plyTechSet, getEmpireTechnology(emp).tech);
  const potentialTechnology: TechnologyTypes[] = [];
  for (let tchI = LAM; tchI <= ter; tchI++) {
    if (potentialTechnologies.has(tchI)) potentialTechnology.push(tchI);
  }
  const t = await choose(
    'Trade Technology: ' + empireName(emp),
    potentialTechnology.map((x) => upFirst(TechnologyName[x] + ' technology')),
    { intro: 'Which technology do you wish to transfer?' },
  );
  if (t === null) {
    ui.message('');
    return;
  }
  const newTechnology = potentialTechnology[t];

  const { tech, techSet } = getEmpireTechnology(emp);
  techSet.add(newTechnology);
  setEmpireTechnology(emp, tech, techSet);
  addNews(emp, NSellTech, loc(Limbo, EmptyQuadrant), player, newTechnology, 0);
  ui.message('Transfer of ' + TechnologyName[newTechnology] + ' technology to ' + empireName(emp) + ' completed.');
  ui.refresh();
}

/* ------------------------------------------------- GrantIndependenceCommand */

/**
 * `PROCEDURE GrantIndependenceCommand(WorldID: IDNumber)` — make a world independent, or give
 * it to an empire that has a (scouted) fleet in the world's sector.
 */
export async function grantIndependenceCommand(ui: UIContext, worldID: IDNumber): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  /* GetNewEmpire */
  const fleets = getFleets(getCoord(worldID));
  const potentialEmpire: Empire[] = [Indep];
  const empiresAdded = new Set<Empire>([player]);
  for (let i = 1; i <= MaxNoOfFleets; i++) {
    if (fleets.has(i)) {
      const fltID = id(Flt, i);
      const fltEmp = getStatus(fltID);
      if (!empiresAdded.has(fltEmp) && scouted(player, fltID)) {
        potentialEmpire.push(fltEmp);
        empiresAdded.add(fltEmp);
      }
    }
  }
  const worldN = objectName(player, worldID, LongFormat);
  const e = await choose('Liberate: ' + worldN, potentialEmpire.map((x) => empireName(x)), {
    intro: 'Which empire do you wish to give this world to?',
  });
  if (e === null) return;
  const emp = potentialEmpire[e];

  const line = emp === Indep
    ? 'Do you really want to grant independence to ' + worldN + '?'
    : 'Do you really want to give ' + worldN + ' to ' + empireName(emp) + '?';
  if (!(await confirmNo([line], 'Liberate'))) return;

  if (emp === Indep && worldID.objTyp !== Base) designateWorld(worldID, IndTyp);
  else designateWorld(worldID, getType(worldID));
  initializeISSP(worldID);
  setStatus(worldID, emp);
  addNews(emp, GInd, loc(Limbo, worldID), player, 0, 0);
  if (emp === Indep) ui.message(worldN + ' is now independent.');
  else ui.message(worldN + ' is now part of the empire of ' + empireName(emp) + '.');
  ui.refresh();
}

/* --------------------------------------------------------- DesignateCommand */

/** ARRAY [WorldTypes] OF String32 */
const TypeN: string[] = [
  'an agricultural world',
  'an ambrosia world',
  'a base planet',
  'a specialized base planet',
  'the capital of the empire',
  'a chemical factory world',
  'an independent world',
  'a jumpship complex',
  'a specialized jumpship complex',
  'a metal-mining world',
  'a ninja world',
  'an outpost',
  'a mining world',
  'a specialized mining world',
  'a starship complex',
  'a specialized starship complex',
  'a warpship complex',
  'a specialized warpship complex',
  'a research university world',
  'a terraforming world',
  'a trillum-mining world',
];

/** Types that can never be chosen as a designation. */
const NeverDesignated = new Set<WorldTypes>([OutTyp, BseSTyp, JmpSTyp, StrSTyp, TrnSTyp, RawSTyp, TerTyp]);

/**
 * `PROCEDURE DesignateCommand(World: IDNumber)` — redesignate a world. Designating a new
 * capital automatically turns the old one into a base planet (DesignateWorld).
 */
export async function designateCommand(ui: UIContext, world: IDNumber): Promise<void> {
  const player = ui.player;
  const worldN = objectName(player, world, LongFormat);
  const capID = getCapital(player);
  const cls = getClass(world);

  let typ: WorldTypes = AgrTyp;
  let exit = false;
  let ok: boolean;
  do {
    ok = true;
    const intro = [
      myLord(player) + ', ' + worldN + ' is currently ' + TypeN[getType(world)] + '.',
      'What shall its new designation be?',
    ];

    /* GetDesignation: every type a player can designate; those the original left out of
       its menu (tech level, ambrosia class) are shown disabled with the reason. */
    const tech = getTech(world);
    const current = getType(world);
    const potentialType: WorldTypes[] = [];
    const items: ChoiceItem[] = [];
    for (let typI = AgrTyp; typI <= TriTyp; typI++) {
      if (NeverDesignated.has(typI)) continue;
      let reason: string | null = null;
      if (!(MinTechForType[typI] <= tech)) reason = 'requires ' + TechN[MinTechForType[typI]] + ' tech level';
      else if (!(typI !== AmbTyp || cls === AmbCls || cls === ParCls)) reason = 'only on ambrosia or paradise worlds';
      let industry: string;
      if (typI === RsrTyp) industry = '(research)';
      else if (typI === RawTyp) industry = 'raw material mining';
      else if (typI === CapTyp) industry = 'administration';
      else industry = IndusNames[PrincipalIndustry[typI]];
      potentialType.push(typI);
      items.push({
        label: upFirst(TypeName[typI]) + (typI === current ? '  (current)' : ''),
        detail: reason === null ? industry : 'not available: ' + reason,
        disabled: reason !== null,
        hint: reason === null ? 'Main industry: ' + industry : upFirst(reason),
      });
    }
    const pick = await choose('Designate: World Type / Main Industry', items, {
      intro,
      initial: Math.max(0, potentialType.indexOf(current)),
      width: 'min(94vw, 40rem)',
    });
    exit = pick === null;

    if (pick !== null) {
      typ = potentialType[pick];
      if (typ === CapTyp) {
        ok = await confirmNo([
          myLord(player) + ', changing the capital will result in short-term loss of ' +
            'efficiency and increased unrest among the people of the empire.',
          'Are you sure about this order?',
        ], 'Designate');
      } else if (world.objTyp === Base && getBaseType(world) === cmp
                 && !(typ === BseTyp || typ === JmpTyp || typ === StrTyp || typ === TrnTyp || typ === NnjTyp)) {
        ok = await confirmNo([
          'But ' + myLord(player) + ', an industrial complex would be wasted on such a trivial designation.',
          'Are you sure that you want to continue?',
        ], 'Designate');
      } else if (typ === RsrTyp && getTech(world) < getTech(capID)) {
        ok = await confirmNo([
          'But ' + myLord(player) + ', ' + worldN + ' is not yet as advanced as the capital. ' +
            "As a university world it wouldn't be of much use.",
          'Are you sure that you want to continue?',
        ], 'Designate');
      } else if ((typ === MinTyp || typ === RawTyp || typ === TriTyp)
                 && (cls === GsGCls || cls === IceCls || cls === OcnCls || cls === PsnCls)) {
        ok = await confirmNo([
          myLord(player) + ', the environment of ' + worldN + ' is not really suited to large scale mining operations.',
          'Are you sure about this command?',
        ], 'Designate');
      } else if (typ === AgrTyp
                 && (cls === ArdCls || cls === ArtCls || cls === BarCls || cls === DrtCls || cls === IceCls
                     || cls === PsnCls || cls === UndCls || cls === VlcCls)) {
        ok = await confirmNo([
          'I hope you will reconsider, ' + myLord(player) + ', ' + worldN + ' would not be an ideal agricultural world.',
          'Are you sure about this command?',
        ], 'Designate');
      }
    }
  } while (!ok);

  ui.message('');
  ui.error('');
  if (exit) return;

  if (typ !== getType(world)) designateWorld(world, typ);
  const effStr = String(getEfficiency(world));
  ui.refresh();
  await notice([
    worldN + ' has been designated as ' + TypeN[typ] + '.',
    'All industries are being re-distributed.  New efficiency: ' + effStr + '%',
  ], 'Designate');
}

/* --------------------------------------------------------- TerraformCommand */

/** ARRAY [WorldClass] OF String16 */
const ClassN: string[] = [
  'Ambrosia',
  'Arid',
  'Artificial',
  'Barren',
  'Class j',
  'Class k',
  'Class l',
  'Class m',
  'Desert',
  'Earth-like',
  'Forest world',
  'Gas Giant',
  'Hostile life',
  'Ice world',
  'Jungle world',
  'Ocean world',
  'Paradise',
  'Poisonous',
  'Ancient ruins',
  'Underground',
  'Terraforming',
  'Volcanic',
];

/** `PROCEDURE TerraformCommand(WorldID: IDNumber)` — start terraforming a world to another class (v2.0). */
export async function terraformCommand(ui: UIContext, worldID: IDNumber): Promise<void> {
  const player = ui.player;
  const worldN = objectName(player, worldID, LongFormat);

  let cls: WorldClass = getClass(worldID);
  let exit = false;
  let ok: boolean;
  do {
    ok = true;
    // (In the Pascal GetNewClass writes its choice into the same variable that the header
    // line prints, so after a declined warning the "Current class" line names the class just
    // chosen. The world's real class is shown here.)
    cls = getClass(worldID);
    const intro = [
      myLord(player) + ', ' + worldN + ' is ready for your orders.',
      'Current class: ' + ClassN[cls],
      'To what class shall we terraform it?',
    ];

    /* GetNewClass */
    const potentialClass: WorldClass[] = [];
    for (let i = 1; i <= 10; i++) {
      const classI = TerraformPotentialClasses[cls][i];
      if (classI !== cls) potentialClass.push(classI);
    }
    if (potentialClass.length === 0) {
      // The original shows an empty menu that can only be left.
      await notice([intro[0], intro[1], 'Available Classes: none'], 'Terraform');
      exit = true;
    } else {
      const pick = await choose('Terraform: Available Classes', potentialClass.map((c) => ClassN[c]), { intro });
      exit = pick === null;
      if (pick !== null) {
        cls = potentialClass[pick];
        ok = await confirmNo([
          myLord(player) + ', terraforming will not be complete for several ' +
            'years and industry will stop completely during the process.',
          'Additionally, our dramatic changes to the biosphere could backfire, ' +
            'leaving the planet a desolate wasteland.',
          'Billions of people will likely emigrate from the planet.',
          'I would ask you to consider the lives you will be displacing.',
          'Are you sure about this command?',
        ], 'Terraform');
      }
    }
  } while (!ok);

  ui.message('');
  ui.error('');
  if (exit) return;

  if (cls !== getClass(worldID)) terraformWorld(worldID, cls);
  ui.refresh();
  await notice([
    'All industries on ' + worldN + ' are being dismantled and the process of terraforming has begun.',
    'Target class: ' + ClassN[cls] + '.',
  ], 'Terraform');
}

/* ------------------------------------------------------- SendMessageCommand */

/** The original editor word-wraps; a line holds at most 80 characters (LineStr). */
function wrapLines(lines: string[], width = 80): string[] {
  const out: string[] = [];
  for (let line of lines) {
    while (line.length > width) {
      let cut = line.lastIndexOf(' ', width);
      if (cut <= 0) cut = width;
      out.push(line.slice(0, cut).trimEnd());
      line = line.slice(cut).trimStart();
    }
    out.push(line);
  }
  return out;
}

/** `PROCEDURE SendMessageCommand` — write a message to one or more empires (or to oneself). */
export async function sendMessageCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  ui.message('');
  ui.error('');

  /* GetEmpires */
  const potentialEmpire: Empire[] = [];
  for (let emp = Empire1; emp <= Empire8; emp++) {
    if (empireActive(emp)) potentialEmpire.push(emp);
  }
  if (potentialEmpire.length === 0) return;
  const v = await form(
    'Send Message',
    potentialEmpire.map((emp) => ({
      key: 'e' + emp,
      label: empireName(emp) + (emp === player ? '  (your own empire)' : ''),
      type: 'check' as const,
      value: false,
    })),
    {
      intro: 'Which empire(s) do you wish to send a message to?',
      ok: 'Write message',
      validate: (f) => (potentialEmpire.some((emp) => f['e' + emp] === true) ? null : 'Choose at least one empire.'),
    },
  );
  if (v === null) return;
  const empires: EmpireSet = new Set();
  for (const emp of potentialEmpire) if (v['e' + emp] === true) empires.add(emp);

  const names: string[] = [];
  for (let emp = Empire1; emp <= Empire8; emp++) if (empires.has(emp)) names.push(empireName(emp));
  const intro = names.length === 1
    ? ['Ready to send message to ' + names[0] + '.']
    : ['Ready to send messages to:', ...names];

  const text = await editLines('Send Message', [], { intro: paragraphs(intro), ok: 'Send message', rows: 19, cols: 80 });
  if (text !== null) {
    sendMessage(player, empires, wrapLines(text));
    ui.message('Message sent, ' + myLord(player) + '.');
  } else {
    ui.message('Message aborted, ' + myLord(player) + '.');
  }
  ui.refresh();
}

/* ------------------------------------------------------- ReadMessageCommand */

/** DisplayMessage's command line. */
function messageHeading(player: Empire, curMes: number, noOfMes: number, mes: MessageRecord): string {
  const strg1 = noOfMes > 1 ? '(' + curMes + ' of ' + noOfMes + ') ' : '';
  if (mes.intercepted) return strg1 + 'Intercepted message from ' + empireName(mes.sender) + '.';
  if (mes.sender !== player) return strg1 + 'Message from ' + empireName(mes.sender) + '.';
  return strg1 + 'Time capsule from the past.';
}

/**
 * `PROCEDURE ReadMessageCommand` — read this year's messages (most recent first). A message
 * is marked as read by the player when it is displayed; the first one at once.
 */
export async function readMessageCommand(ui: UIContext): Promise<void> {
  const player = ui.player;
  const message = getMessages(player);
  const noOfMessages = message.length;
  if (noOfMessages === 0) {
    ui.message('You have not received any messages this year, ' + myLord(player) + '.');
    return;
  }

  let curMess = 1;
  const head = h('div', { class: 'msg-head', role: 'status' });
  const text = pre('', 'msg-text');
  text.tabIndex = 0;
  const list = h('ul', { class: 'msg-list', 'aria-label': 'Messages' });
  const itemButtons: HTMLButtonElement[] = [];

  const paintList = (): void => {
    message.forEach((mes, i) => {
      const btn = itemButtons[i];
      if (!btn) return;
      const unread = !mes.readBy.has(player);
      clear(btn);
      let what: string;
      if (mes.intercepted) what = 'Intercepted: ' + empireName(mes.sender);
      else if (mes.sender !== player) what = empireName(mes.sender);
      else what = 'Time capsule';
      btn.appendChild(h('span', { class: unread ? 'msg-unread' : '' }, i + 1 + '. ' + what));
      btn.appendChild(h('span', { class: 'msg-flag' + (unread ? ' warn' : ' dim') }, unread ? '* unread' : 'read'));
      btn.setAttribute('aria-current', String(i + 1 === curMess));
    });
  };
  /** DisplayMessage + SetMessageRead */
  const display = (n: number): void => {
    curMess = n;
    const mes = message[curMess - 1];
    const line = messageHeading(player, curMess, noOfMessages, mes);
    ui.message(line);
    head.textContent = line;
    text.textContent = mes.mesText.join('\n');
    text.scrollTop = 0;
    setMessageRead(player, mes);
    paintList();
    itemButtons[curMess - 1]?.scrollIntoView({ block: 'nearest' });
  };

  if (noOfMessages > 1) {
    message.forEach((_, i) => {
      const btn = h('button', { type: 'button', onclick: () => display(i + 1) });
      itemButtons.push(btn);
      list.appendChild(h('li', null, btn));
    });
  }
  display(curMess);

  await openDialog<true>({
    title: 'Read Messages',
    body: h('div', { class: 'msg-reader' + (noOfMessages > 1 ? '' : ' single') },
      noOfMessages > 1 ? list : null,
      h('div', { class: 'msg-view' }, head, text),
    ),
    width: 'min(96vw, 62rem)',
    focus: itemButtons[0] ?? text,
    buttons: [
      ...(noOfMessages > 1
        ? [
            { label: 'Previous (PgUp)', key: 'PageUp', action: (): undefined => { if (curMess > 1) display(curMess - 1); return undefined; } },
            { label: 'Next (PgDn)', key: 'PageDown', action: (): undefined => { if (curMess < noOfMessages) display(curMess + 1); return undefined; } },
          ]
        : []),
      { label: 'Close', kind: 'primary' as const, action: () => true as const },
    ],
  });
  ui.refresh();
}
